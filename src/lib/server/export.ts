import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { vorlageVon } from '#lib/kopfbereich.ts';
import type { ExportStatus } from '#lib/typen.ts';
import { hash, NichtGefunden, type Ablage } from './ablage.ts';
import { einbindungen, type Einbindung } from './einbindungen.ts';
import { SatzFehler, setze } from './satz.ts';
import { schloss } from './schloss.ts';
import type { SatzVorlage, Vorlagen } from './vorlagen.ts';

/** Erhöhen, wenn sich der Aufruf ändert: dann entstehen alle Exporte neu. */
const STAND = 4;

/** Gleiche Regeln wie in der Vorschau: Listen und Überschriften brauchen keine Leerzeile davor. */
const FORMAT =
	'markdown+lists_without_preceding_blankline-blank_before_header-blank_before_blockquote+autolink_bare_uris';

/** Gilt für jede Vorlage. Danach kommen deren Vorgaben, dann der Kopfbereich der Notiz. */
const VORGABEN = { papersize: 'a4', lang: 'de' };

interface Ergebnis {
	schluessel: string;
	pdf: boolean;
	meldung: string | null;
}

export class ExportFehler extends Error {}

/** Eine einzelne H1 ganz oben ist der Titel, sofern der Kopfbereich keinen nennt. */
export function ersteZeileIstTitel(text: string): boolean {
	const kopf = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/.exec(text);
	if (kopf && /^title\s*:/m.test(kopf[1])) return false;
	const rumpf = text
		.slice(kopf?.[0].length ?? 0)
		.replace(/^( {0,3})(`{3,}|~{3,})[\s\S]*?^ {0,3}\2[`~]*\s*$/gm, 'code');
	return /^\s*# /.test(rumpf) && (rumpf.match(/^ {0,3}# /gm)?.length ?? 0) === 1 && !/^=+\s*$/m.test(rumpf);
}

/** Zieht die Fehlerzeilen aus dem TeX-Protokoll. */
export function texFehler(log: string): string | null {
	const zeilen = log.split('\n');
	const funde: string[] = [];
	zeilen.forEach((z, i) => {
		if (z.startsWith('! ') || /^\S+:\d+: /.test(z)) {
			const stelle = zeilen.slice(i + 1, i + 8).find((s) => /^l\.\d+/.test(s));
			funde.push(stelle && !/^\S+:\d+: /.test(z) ? `${z}\n${stelle}` : z);
		} else if (/^Missing character/.test(z)) funde.push(z);
	});
	return funde.length ? [...new Set(funde)].slice(0, 8).join('\n').slice(0, 2000) : null;
}

const einpacken = (dateien: { pfad: string; quelle: string }[]) =>
	Promise.all(dateien.map(async (d) => ({ pfad: d.pfad, inhalt: (await readFile(d.quelle)).toString('base64') })));

export class Exporter {
	readonly #ablage: Ablage;
	readonly #vorlagen: Vorlagen;
	readonly #ordner: string;
	readonly #socket: string;
	readonly #reihe = schloss();
	readonly #laufend = new Map<string, Promise<Ergebnis>>();
	readonly #timer = new Map<string, NodeJS.Timeout>();

	constructor(ablage: Ablage, vorlagen: Vorlagen, ordner: string, socket: string) {
		this.#ablage = ablage;
		this.#vorlagen = vorlagen;
		this.#ordner = ordner;
		this.#socket = socket;
	}

	#ziel(rel: string) {
		return path.join(this.#ordner, hash(rel).slice(0, 32));
	}

	/** Inhalt und eingebundene Dateien bestimmen, ob ein Export noch gilt. */
	async #stand(rel: string, inhalt: string) {
		const dateien = await einbindungen(this.#ablage.ordner, rel, inhalt);
		const id = vorlageVon(inhalt);
		const vorlage = await this.#vorlagen.fuerSatz(id);
		if (!vorlage) throw new ExportFehler(`Die Vorlage „${id}“ ist nicht installiert`);
		const schluessel = hash([String(STAND), inhalt, vorlage.stand, ...dateien.map((d) => `${d.pfad}:${d.stand}`)].join('\0'));
		return { schluessel, dateien, vorlage };
	}

	async #vorhanden(rel: string): Promise<Ergebnis | null> {
		try {
			return JSON.parse(await readFile(path.join(this.#ziel(rel), 'status.json'), 'utf8'));
		} catch {
			return null;
		}
	}

	async status(rel: string): Promise<ExportStatus> {
		const { inhalt } = await this.#ablage.lesen(rel);
		const stand = await this.#stand(rel, inhalt).catch((e) => {
			if (e instanceof ExportFehler) return e.message;
			throw e;
		});
		if (typeof stand === 'string') return { zustand: 'fehler', meldung: stand };
		const { schluessel } = stand;
		if (this.#laufend.has(`${rel}\0${schluessel}`)) return { zustand: 'laeuft', meldung: null };
		const da = await this.#vorhanden(rel);
		if (da?.schluessel !== schluessel) return { zustand: 'fehlt', meldung: null };
		return { zustand: da.pdf ? 'fertig' : 'fehler', meldung: da.meldung };
	}

	/** Baut den Export im Hintergrund, sobald eine Weile nicht mehr getippt wurde. */
	spaeterBauen(rel: string, ms = 8_000) {
		clearTimeout(this.#timer.get(rel));
		const t = setTimeout(() => {
			this.#timer.delete(rel);
			this.bauen(rel).catch((e) => {
				if (!(e instanceof NichtGefunden)) console.error(`Export von ${rel} fehlgeschlagen:`, (e as Error).message);
			});
		}, ms);
		t.unref();
		this.#timer.set(rel, t);
	}

	async verwerfen(rel: string) {
		clearTimeout(this.#timer.get(rel));
		this.#timer.delete(rel);
		await rm(this.#ziel(rel), { recursive: true, force: true });
	}

	/** Liefert die fertige Datei (TeX mit Diagrammen als ZIP) und baut sie vorher, falls sie fehlt oder veraltet ist. */
	async holen(rel: string, art: 'pdf' | 'tex'): Promise<string> {
		const e = await this.bauen(rel);
		if (art === 'pdf' && !e.pdf) throw new ExportFehler(e.meldung ?? 'LaTeX hat kein PDF erzeugt');
		const zip = path.join(this.#ziel(rel), 'notiz.zip');
		if (art === 'tex' && (await access(zip).then(() => true, () => false))) return zip;
		const datei = path.join(this.#ziel(rel), `notiz.${art}`);
		await access(datei).catch(() => {
			throw new ExportFehler(e.meldung ?? 'Der Export ist fehlgeschlagen');
		});
		return datei;
	}

	async bauen(rel: string): Promise<Ergebnis> {
		const { inhalt } = await this.#ablage.lesen(rel);
		const { schluessel, dateien, vorlage } = await this.#stand(rel, inhalt);
		const id = `${rel}\0${schluessel}`;
		const laeuft = this.#laufend.get(id);
		if (laeuft) return laeuft;
		const da = await this.#vorhanden(rel);
		if (da?.schluessel === schluessel) return da;
		const lauf = this.#reihe(() => this.#erzeugen(rel, inhalt, schluessel, dateien, vorlage)).finally(() => this.#laufend.delete(id));
		this.#laufend.set(id, lauf);
		return lauf;
	}

	async #erzeugen(rel: string, inhalt: string, schluessel: string, dateien: Einbindung[], vorlage: SatzVorlage): Promise<Ergebnis> {
		const satz = await setze(this.#socket, {
			markdown: inhalt,
			format: FORMAT,
			vorgaben: { ...VORGABEN, ...vorlage.vorgaben },
			anheben: ersteZeileIstTitel(inhalt),
			ordner: path.posix.dirname(rel),
			dateien: await einpacken(dateien),
			vorlage: { haupt: vorlage.haupt, dateien: await einpacken(vorlage.dateien) }
		}).catch((e) => {
			// Nicht als Ergebnis ablegen: Beim nächsten Versuch kann der Dienst wieder da sein.
			if (e instanceof SatzFehler) throw new ExportFehler(e.message);
			throw e;
		});
		const ende = satz.log.trim();
		const problem =
			satz.tex === null
				? ende.slice(0, 2000) || 'Pandoc ist fehlgeschlagen'
				: (texFehler(satz.log) ?? (satz.pdf ? null : ende.slice(-1500) || 'LaTeX ist fehlgeschlagen'));
		const meldung = [...satz.hinweise, ...(problem ? [problem] : [])].join('\n').slice(0, 4000) || null;
		const ergebnis: Ergebnis = { schluessel, pdf: satz.pdf !== null, meldung };
		await this.#ablegen(this.#ziel(rel), {
			'notiz.tex': satz.tex,
			// Mit Diagrammen besteht das TeX aus mehreren Dateien.
			'notiz.zip':
				satz.tex === null || !satz.diagramme.length
					? null
					: Buffer.from(zipSync(Object.fromEntries([
							['notiz.tex', strToU8(satz.tex)],
							...satz.diagramme.map((d) => [d.pfad, new Uint8Array(Buffer.from(d.inhalt, 'base64'))])
						]))),
			'notiz.pdf': satz.pdf === null ? null : Buffer.from(satz.pdf, 'base64'),
			'status.json': JSON.stringify(ergebnis)
		});
		return ergebnis;
	}

	async #ablegen(ziel: string, dateien: Record<string, string | Buffer | null>) {
		const neu = `${ziel}.neu`;
		await rm(neu, { recursive: true, force: true });
		await mkdir(neu, { recursive: true });
		for (const [name, daten] of Object.entries(dateien)) {
			if (daten !== null) await writeFile(path.join(neu, name), daten);
		}
		await rm(ziel, { recursive: true, force: true });
		await rename(neu, ziel);
	}
}
