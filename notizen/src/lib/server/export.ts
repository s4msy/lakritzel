import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ExportStatus } from '#lib/typen.ts';
import { hash, NichtGefunden, type Ablage } from './ablage.ts';
import { schloss } from './schloss.ts';

/** Erhöhen, wenn sich Vorlage oder Aufruf ändern: dann entstehen alle Exporte neu. */
const VORLAGE = 1;

/** Gleiche Regeln wie in der Vorschau: Listen und Überschriften brauchen keine Leerzeile davor. */
const FORMAT =
	'markdown+lists_without_preceding_blankline-blank_before_header-blank_before_blockquote+autolink_bare_uris';

/** Vorgaben, die jede Notiz im Kopfbereich überschreiben kann. */
const VORGABEN = {
	documentclass: 'scrartcl',
	classoption: ['parskip=half'],
	papersize: 'a4',
	fontsize: '11pt',
	geometry: ['margin=2.5cm'],
	lang: 'de',
	colorlinks: true
};

interface Ergebnis {
	schluessel: string;
	pdf: boolean;
	meldung: string | null;
}

export class ExportFehler extends Error {}

function starte(befehl: string, args: string[], cwd: string, extra: NodeJS.ProcessEnv = {}) {
	return new Promise<{ code: number; ausgabe: string }>((ok, fehler) => {
		// Bewusst ohne process.env: TeX-Code aus Notizen soll keine Zugangsdaten sehen.
		const env = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8', ...extra } as NodeJS.ProcessEnv;
		const p = spawn(befehl, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
		let ausgabe = '';
		const sammeln = (d: Buffer) => (ausgabe = (ausgabe + d).slice(-200_000));
		p.stdout.on('data', sammeln);
		p.stderr.on('data', sammeln);
		const wecker = setTimeout(() => {
			ausgabe += '\nAbgebrochen: Der Export hat länger als 2 Minuten gedauert.';
			try {
				process.kill(-p.pid!, 'SIGKILL');
			} catch {
				/* schon beendet */
			}
		}, 120_000);
		p.on('error', (e) => {
			clearTimeout(wecker);
			fehler(new ExportFehler(`${befehl} lässt sich nicht starten: ${e.message}`));
		});
		p.on('close', (code) => {
			clearTimeout(wecker);
			ok({ code: code ?? 1, ausgabe });
		});
	});
}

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

export class Exporter {
	readonly #ablage: Ablage;
	readonly #ordner: string;
	readonly #reihe = schloss();
	readonly #laufend = new Map<string, Promise<Ergebnis>>();
	readonly #timer = new Map<string, NodeJS.Timeout>();

	constructor(ablage: Ablage, ordner: string) {
		this.#ablage = ablage;
		this.#ordner = ordner;
	}

	#ziel(rel: string) {
		return path.join(this.#ordner, hash(rel).slice(0, 32));
	}

	/** Inhalt und eingebundene lokale Bilder bestimmen, ob ein Export noch gilt. */
	async #schluessel(rel: string, inhalt: string) {
		const teile = [String(VORLAGE), inhalt];
		for (const [, ziel] of inhalt.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)) {
			if (/^[a-z]+:/i.test(ziel)) continue;
			let bild = ziel;
			try {
				bild = decodeURIComponent(ziel);
			} catch {
				/* wörtlich nehmen */
			}
			const info = await stat(path.resolve(this.#ablage.ordner, path.dirname(rel), bild)).catch(() => null);
			teile.push(`${bild}:${info?.mtimeMs}:${info?.size}`);
		}
		return hash(teile.join('\0'));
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
		const schluessel = await this.#schluessel(rel, inhalt);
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

	/** Liefert die fertige Datei und baut sie vorher, falls sie fehlt oder veraltet ist. */
	async holen(rel: string, art: 'pdf' | 'tex'): Promise<string> {
		const e = await this.bauen(rel);
		if (art === 'pdf' && !e.pdf) throw new ExportFehler(e.meldung ?? 'LaTeX hat kein PDF erzeugt');
		const datei = path.join(this.#ziel(rel), `notiz.${art}`);
		await access(datei).catch(() => {
			throw new ExportFehler(e.meldung ?? 'Der Export ist fehlgeschlagen');
		});
		return datei;
	}

	async bauen(rel: string): Promise<Ergebnis> {
		const { inhalt } = await this.#ablage.lesen(rel);
		const schluessel = await this.#schluessel(rel, inhalt);
		const id = `${rel}\0${schluessel}`;
		const laeuft = this.#laufend.get(id);
		if (laeuft) return laeuft;
		const da = await this.#vorhanden(rel);
		if (da?.schluessel === schluessel) return da;
		const lauf = this.#reihe(() => this.#erzeugen(rel, inhalt, schluessel)).finally(() => this.#laufend.delete(id));
		this.#laufend.set(id, lauf);
		return lauf;
	}

	async #erzeugen(rel: string, inhalt: string, schluessel: string): Promise<Ergebnis> {
		const bau = await mkdtemp(path.join(tmpdir(), 'notiz-'));
		try {
			await writeFile(path.join(bau, 'notiz.md'), inhalt);
			await writeFile(path.join(bau, 'vorgaben.json'), JSON.stringify(VORGABEN));
			const pandoc = await starte(
				'pandoc',
				[
					'notiz.md', '-f', FORMAT, '-t', 'latex', '-s', '-o', 'notiz.tex',
					'--pdf-engine=lualatex', '--metadata-file=vorgaben.json',
					...(ersteZeileIstTitel(inhalt) ? ['--shift-heading-level-by=-1'] : [])
				],
				bau
			);
			let ergebnis: Ergebnis;
			if (pandoc.code !== 0) {
				ergebnis = { schluessel, pdf: false, meldung: pandoc.ausgabe.trim().slice(0, 2000) || 'Pandoc ist fehlgeschlagen' };
			} else {
				const notizOrdner = path.resolve(this.#ablage.ordner, path.dirname(rel));
				const tex = await starte(
					'latexmk',
					['-norc', '-lualatex', '-f', '-interaction=nonstopmode', '-file-line-error', '-no-shell-escape', 'notiz.tex'],
					bau,
					{ TEXINPUTS: `.:${notizOrdner}:${path.resolve(this.#ablage.ordner)}:`, max_print_line: '1000' }
				);
				const pdf = await access(path.join(bau, 'notiz.pdf')).then(() => true, () => false);
				const log = await readFile(path.join(bau, 'notiz.log'), 'utf8').catch(() => tex.ausgabe);
				const meldung = texFehler(log) ?? (pdf ? null : tex.ausgabe.trim().slice(-1500) || 'LaTeX ist fehlgeschlagen');
				ergebnis = { schluessel, pdf, meldung };
			}
			await writeFile(path.join(bau, 'status.json'), JSON.stringify(ergebnis));
			await this.#ablegen(bau, this.#ziel(rel));
			return ergebnis;
		} finally {
			await rm(bau, { recursive: true, force: true });
		}
	}

	async #ablegen(bau: string, ziel: string) {
		const neu = `${ziel}.neu`;
		await rm(neu, { recursive: true, force: true });
		await mkdir(neu, { recursive: true });
		for (const name of ['notiz.tex', 'notiz.pdf', 'status.json']) {
			const daten = await readFile(path.join(bau, name)).catch(() => null);
			if (daten) await writeFile(path.join(neu, name), daten);
		}
		await rm(ziel, { recursive: true, force: true });
		await rename(neu, ziel);
	}
}
