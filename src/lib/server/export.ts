import { access, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { eigenerMainfont, ersteZeileIstTitel, schriftVon, vorlageVon } from '#lib/kopfbereich.ts';
import { schriftDerVorlage, schriftMit } from '#lib/schriften.ts';
import type { ExportStatus } from '#lib/typen.ts';
import { hash, type Ablage } from './ablage.ts';
import { einbindungen, type Einbindung } from './einbindungen.ts';
import { SatzFehler, setze } from './satz.ts';
import { schloss } from './schloss.ts';
import type { SatzVorlage, Vorlagen } from './vorlagen.ts';

/** Erhöhen, wenn sich der Aufruf ändert: dann entstehen alle Exporte neu. */
const STAND = 6;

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

/** Was der Satzdienst für die Schrift der Notiz braucht */
interface Satzschrift {
	stand: string;
	vorgaben: Record<string, unknown>;
	dateien: { pfad: string; quelle: string }[];
	hinweise: string[];
}

/** Zeichen, die einer Schrift fehlen, kommen aus diesen beiden. Der Satzdienst bringt sie mit. */
const ERSATZ = '\\directlua{luaotfload.add_fallback("lakritzelersatz",{"file:lmroman10-regular.otf:mode=node;","file:DejaVuSans.ttf:mode=node;"})}\n';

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
	readonly #schriften: string;
	readonly #socket: string;
	readonly #reihe = schloss();
	readonly #laufend = new Map<string, Promise<Ergebnis>>();

	constructor(ablage: Ablage, vorlagen: Vorlagen, ordner: string, socket: string, schriften: string) {
		this.#ablage = ablage;
		this.#vorlagen = vorlagen;
		this.#ordner = ordner;
		this.#socket = socket;
		this.#schriften = schriften;
	}

	#ziel(rel: string) {
		return path.join(this.#ordner, hash(rel).slice(0, 32));
	}

	/** Null: Es bleibt bei der Schrift der Vorlage. */
	async #schrift(inhalt: string, id: string, vorlage: SatzVorlage): Promise<Satzschrift | null> {
		const wahl = schriftVon(inhalt);
		if (!wahl || eigenerMainfont(inhalt)) return null;
		const leer: Satzschrift = { stand: '', vorgaben: {}, dateien: [], hinweise: [] };
		const s = schriftMit(wahl);
		if (!s) return { ...leer, hinweise: [`Die Schrift „${wahl}“ gibt es hier nicht. Das PDF hat die Schrift der Vorlage.`] };
		if (s === schriftDerVorlage(id)) return null;
		const haupt = vorlage.dateien.find((d) => d.pfad === vorlage.haupt);
		if (haupt && !(await readFile(haupt.quelle, 'utf8')).includes('$mainfont$')) {
			return { ...leer, hinweise: ['Diese Vorlage legt ihre Schrift selbst fest, die gewählte wirkt nur auf dem Blatt.'] };
		}
		// Die LaTeX-Schrift liegt dem Satzdienst schon vor. Leere Optionen verdrängen die der Vorlage.
		if (!s.datei) return { ...leer, vorgaben: { mainfont: 'Latin Modern Roman', mainfontoptions: [], sansfont: 'Latin Modern Sans', sansfontoptions: [] } };
		const ordner = path.join(this.#schriften, s.id);
		const namen = (await readdir(ordner)).filter((n) => /\.(?:ttf|otf)$/.test(n)).sort();
		const staende = await Promise.all(namen.map(async (n) => `${n}:${(await stat(path.join(ordner, n))).size}`));
		const optionen = ['Extension=.ttf', 'UprightFont=*-Regular', 'BoldFont=*-Bold', 'ItalicFont=*-Italic', 'BoldItalicFont=*-BoldItalic', '`RawFeature={fallback=lakritzelersatz}`{=latex}'];
		return {
			stand: staende.join('|'),
			vorgaben: {
				mainfont: s.datei, mainfontoptions: optionen,
				// Überschriften stehen in manchen Klassen in der serifenlosen Schrift.
				sansfont: s.datei, sansfontoptions: optionen
			},
			dateien: namen.map((n) => ({ pfad: n, quelle: path.join(ordner, n) })),
			hinweise: []
		};
	}

	/** Inhalt und eingebundene Dateien bestimmen, ob ein Export noch gilt. */
	async #stand(rel: string, inhalt: string) {
		const dateien = await einbindungen(this.#ablage.ordner, rel, inhalt);
		const id = vorlageVon(inhalt);
		const vorlage = await this.#vorlagen.fuerSatz(id);
		if (!vorlage) throw new ExportFehler(`Die Vorlage „${id}“ ist nicht installiert`);
		const schrift = await this.#schrift(inhalt, id, vorlage);
		const schluessel = hash([String(STAND), inhalt, vorlage.stand, ...(schrift ? [schrift.stand] : []), ...dateien.map((d) => `${d.pfad}:${d.stand}`)].join('\0'));
		return { schluessel, dateien, vorlage, schrift };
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

	async verwerfen(rel: string) {
		await rm(this.#ziel(rel), { recursive: true, force: true });
	}

	/** Liefert die fertige Datei (TeX mit Diagrammen oder Schriften als ZIP) und baut sie vorher, falls sie fehlt oder veraltet ist. */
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
		const { schluessel, dateien, vorlage, schrift } = await this.#stand(rel, inhalt);
		const id = `${rel}\0${schluessel}`;
		const laeuft = this.#laufend.get(id);
		if (laeuft) return laeuft;
		const da = await this.#vorhanden(rel);
		if (da?.schluessel === schluessel) return da;
		const lauf = this.#reihe(() => this.#erzeugen(rel, inhalt, schluessel, dateien, vorlage, schrift)).finally(() => this.#laufend.delete(id));
		this.#laufend.set(id, lauf);
		return lauf;
	}

	async #erzeugen(rel: string, inhalt: string, schluessel: string, dateien: Einbindung[], vorlage: SatzVorlage, schrift: Satzschrift | null): Promise<Ergebnis> {
		// Eine Datei der Vorlage mit demselben Namen ginge vor.
		const belegt = new Set(vorlage.dateien.map((d) => d.pfad));
		const schriften = await einpacken((schrift?.dateien ?? []).filter((d) => !belegt.has(d.pfad)));
		const satz = await setze(this.#socket, {
			markdown: inhalt,
			format: FORMAT,
			vorgaben: { ...VORGABEN, ...vorlage.vorgaben, ...schrift?.vorgaben },
			...(schrift?.dateien.length && { vorspann: ERSATZ }),
			anheben: ersteZeileIstTitel(inhalt),
			ordner: path.posix.dirname(rel),
			dateien: await einpacken(dateien),
			vorlage: { haupt: vorlage.haupt, dateien: [...(await einpacken(vorlage.dateien)), ...schriften] }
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
		const meldung = [...(schrift?.hinweise ?? []), ...satz.hinweise, ...(problem ? [problem] : [])].join('\n').slice(0, 4000) || null;
		const beilagen = [...satz.diagramme, ...schriften];
		const ergebnis: Ergebnis = { schluessel, pdf: satz.pdf !== null, meldung };
		await this.#ablegen(this.#ziel(rel), {
			'notiz.tex': satz.tex,
			// Mit Diagrammen oder einer mitgelieferten Schrift besteht das TeX aus mehreren Dateien.
			'notiz.zip':
				satz.tex === null || !beilagen.length
					? null
					: Buffer.from(zipSync(Object.fromEntries([
							['notiz.tex', strToU8(satz.tex)],
							...beilagen.map((d) => [d.pfad, new Uint8Array(Buffer.from(d.inhalt, 'base64'))])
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
