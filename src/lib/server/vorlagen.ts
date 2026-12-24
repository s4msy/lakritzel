import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import type { Vorlage, VorlagenFeld } from '#lib/typen.ts';
import { schloss } from './schloss.ts';

export class VorlagenFehler extends Error {}

const ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MAX_DATEIEN = 400;
const MAX_BYTES = 40 * 1024 * 1024;
/** Beiwerk, das Vorlagen oft mitbringen, der Satz aber nicht braucht */
const BEIWERK = new Set(['examples', 'example', 'docs', 'doc', 'test', 'tests', 'node_modules', '__macosx']);
const ERLAUBT = new Set([
	'.json', '.latex', '.tex', '.cls', '.sty', '.def', '.ldf', '.cfg', '.clo', '.fd', '.lco', '.bst', '.bib', '.lua',
	'.otf', '.ttf', '.png', '.jpg', '.jpeg', '.pdf', '.txt', '.md', ''
]);

interface Beschreibung {
	name: string;
	beschreibung: string;
	quelle: string;
	lizenz: string;
	felder: VorlagenFeld[];
	vorgaben: Record<string, unknown>;
	/** Pandoc-Vorlage. Null: Pandocs eigene mit den Vorgaben. */
	haupt: string | null;
}

export interface SatzVorlage {
	stand: string;
	vorgaben: Record<string, unknown>;
	haupt: string | null;
	dateien: { pfad: string; quelle: string }[];
}

const objekt = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function kennung(name: string) {
	const id = name
		.toLowerCase()
		.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
		.normalize('NFKD')
		.replace(/[^a-z0-9]+/g, '-')
		.slice(0, 60)
		.replace(/^-+|-+$/g, '');
	if (!ID.test(id)) throw new VorlagenFehler('Der Name der Vorlage braucht Buchstaben oder Ziffern');
	return id;
}

/** Prüft vorlage.json streng, denn sie kommt oft von Fremden. */
export function pruefe(roh: string): Beschreibung {
	let j: unknown;
	try {
		j = JSON.parse(roh.replace(/^\uFEFF/, ''));
	} catch (e) {
		throw new VorlagenFehler(`vorlage.json ist kein gültiges JSON: ${(e as Error).message}`);
	}
	if (!objekt(j) || !text(j.name)) throw new VorlagenFehler('In vorlage.json fehlt „name“');
	const felder = (Array.isArray(j.felder) ? j.felder : []).map((f): VorlagenFeld => {
		if (!objekt(f) || typeof f.name !== 'string' || !/^[A-Za-z][\w-]{0,59}$/.test(f.name) || f.name === 'vorlage') {
			throw new VorlagenFehler('In vorlage.json hat ein Feld keinen brauchbaren „name“');
		}
		const art = f.art === 'zeilen' || f.art === 'ja' || f.art === 'auswahl' ? f.art : 'text';
		const auswahl = Array.isArray(f.auswahl) ? f.auswahl.filter((a) => typeof a === 'string') : [];
		if (art === 'auswahl' && !auswahl.length) throw new VorlagenFehler(`Feld „${f.name}“ hat keine Auswahl`);
		return {
			name: f.name,
			titel: text(f.titel, 80) || f.name,
			art,
			...(text(f.hinweis) && { hinweis: text(f.hinweis) }),
			...(art === 'auswahl' && { auswahl }),
			...(typeof f.vorgabe === (art === 'ja' ? 'boolean' : 'string') && { vorgabe: f.vorgabe as string | boolean })
		};
	});
	return {
		name: text(j.name, 80),
		beschreibung: text(j.beschreibung),
		quelle: text(j.quelle),
		lizenz: text(j.lizenz),
		felder,
		vorgaben: objekt(j.vorgaben) ? j.vorgaben : {},
		haupt: typeof j.haupt === 'string' ? j.haupt : null
	};
}

/** Alle normalen Dateien eines Ordners, relativ mit `/`. Symlinks bleiben außen vor. */
async function dateienIn(ordner: string): Promise<string[]> {
	const alle = await readdir(ordner, { recursive: true, withFileTypes: true });
	return alle
		.filter((e) => e.isFile())
		.map((e) => path.relative(ordner, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
		.sort();
}

/** Sucht in einem Paket die Vorlage und lässt weg, was der Satz nicht braucht. */
export function auswaehlen(paket: Map<string, Buffer>, ersatzname: string): { id: string; dateien: Map<string, Buffer> } {
	const sauber = [...paket].filter(([p]) => {
		const teile = p.split('/');
		return (
			!/[\\\0-\x1f\x7f]/.test(p) &&
			teile.every((t) => t && !t.startsWith('.') && Buffer.byteLength(t) <= 200) &&
			!teile.slice(0, -1).some((t) => BEIWERK.has(t.toLowerCase())) &&
			ERLAUBT.has(path.posix.extname(p).toLowerCase())
		);
	});
	const tiefe = (p: string) => p.split('/').length;
	const flach = (muster: RegExp) => {
		const treffer = sauber.map(([p]) => p).filter((p) => muster.test(path.posix.basename(p)));
		const oben = Math.min(...treffer.map(tiefe));
		return treffer.filter((p) => tiefe(p) === oben);
	};
	const im = (wurzel: string) =>
		new Map(sauber.filter(([p]) => wurzel === '.' || p.startsWith(`${wurzel}/`)).map(([p, d]) => [wurzel === '.' ? p : p.slice(wurzel.length + 1), d]));

	const eigene = flach(/^vorlage\.json$/);
	if (eigene.length > 1) throw new VorlagenFehler('Das Paket enthält mehrere Vorlagen. Bitte einzeln installieren.');
	let dateien: Map<string, Buffer>;
	let b: Beschreibung;
	if (eigene.length) {
		dateien = im(path.posix.dirname(eigene[0]));
		b = pruefe(dateien.get('vorlage.json')!.toString('utf8'));
		b.haupt ??= dateien.has('vorlage.latex') ? 'vorlage.latex' : null;
		if (b.haupt && !dateien.has(b.haupt)) throw new VorlagenFehler(`Die Datei „${b.haupt}“ fehlt im Paket`);
	} else {
		// Gewöhnliche Pandoc-Vorlage ohne unsere Beschreibung
		const alle = flach(/\.latex$/i);
		// Mehrteilige Vorlagen bestehen aus einer Hauptdatei mit dem Text und Bausteinen.
		const mitText = alle.filter((p) => paket.get(p)!.includes('$body$'));
		const kandidaten = mitText.length ? mitText : alle;
		if (!kandidaten.length) throw new VorlagenFehler('Keine Vorlage gefunden: Es fehlt eine vorlage.json oder eine .latex-Datei.');
		if (kandidaten.length > 1) {
			throw new VorlagenFehler(`Mehrere Pandoc-Vorlagen gefunden (${kandidaten.map((k) => path.posix.basename(k)).join(', ')}). Bitte nur eine einpacken.`);
		}
		dateien = im(path.posix.dirname(kandidaten[0]));
		const haupt = path.posix.basename(kandidaten[0]);
		const name = /^(template|default|vorlage)\.latex$/i.test(haupt) ? ersatzname : haupt.replace(/\.latex$/i, '');
		b = { name, beschreibung: 'Pandoc-Vorlage ohne Formular. Felder stehen im Kopfbereich der Notiz.', quelle: '', lizenz: '', felder: [], vorgaben: {}, haupt };
	}
	dateien.set('vorlage.json', Buffer.from(JSON.stringify(b, null, '\t')));
	const bytes = [...dateien.values()].reduce((s, d) => s + d.length, 0);
	if (dateien.size > MAX_DATEIEN || bytes > MAX_BYTES) throw new VorlagenFehler('Die Vorlage ist zu groß (höchstens 400 Dateien und 40 MB)');
	return { id: kennung(b.name), dateien };
}

export class Vorlagen {
	readonly #eingebaut: string;
	readonly #ordner: string;
	readonly #reihe = schloss();

	constructor(eingebaut: string, ordner: string) {
		this.#eingebaut = eingebaut;
		this.#ordner = ordner;
	}

	async #ort(id: string): Promise<{ ordner: string; eingebaut: boolean } | null> {
		if (!ID.test(id)) return null;
		for (const [basis, eingebaut] of [[this.#eingebaut, true], [this.#ordner, false]] as const) {
			const ordner = path.join(basis, id);
			if (await stat(path.join(ordner, 'vorlage.json')).catch(() => null)) return { ordner, eingebaut };
		}
		return null;
	}

	async #beschreibung(ordner: string): Promise<Beschreibung> {
		const b = pruefe(await readFile(path.join(ordner, 'vorlage.json'), 'utf8'));
		if (!b.haupt && (await stat(path.join(ordner, 'vorlage.latex')).catch(() => null))) b.haupt = 'vorlage.latex';
		return b;
	}

	async liste(): Promise<Vorlage[]> {
		const namen = async (basis: string) => (await readdir(basis).catch(() => [] as string[])).filter((n) => ID.test(n)).sort();
		const eigene = ['standard', ...(await namen(this.#eingebaut)).filter((n) => n !== 'standard')];
		const liste: Vorlage[] = [];
		for (const id of new Set([...eigene, ...(await namen(this.#ordner))])) {
			const ort = await this.#ort(id);
			if (!ort) continue;
			try {
				const { name, beschreibung, quelle, lizenz, felder } = await this.#beschreibung(ort.ordner);
				liste.push({
					id, name, beschreibung, quelle, lizenz, felder,
					eingebaut: ort.eingebaut,
					bild: !!(await stat(path.join(ort.ordner, 'vorschau.png')).catch(() => null)),
					git: ort.eingebaut ? null : await this.#herkunft(id)
				});
			} catch (e) {
				console.error(`Vorlage ${id} ist defekt:`, (e as Error).message);
			}
		}
		return liste;
	}

	/** Liegt neben den Vorlagen, damit ein Paket sie nicht selbst setzen kann. */
	async #herkunft(id: string): Promise<Vorlage['git']> {
		return JSON.parse(await readFile(path.join(this.#ordner, `${id}.git.json`), 'utf8').catch(() => 'null'));
	}

	async bild(id: string): Promise<Buffer | null> {
		const ort = await this.#ort(id);
		return ort && readFile(path.join(ort.ordner, 'vorschau.png')).catch(() => null);
	}

	/** Alles, was der Satzdienst für diese Vorlage braucht. */
	async fuerSatz(id: string): Promise<SatzVorlage | null> {
		const ort = await this.#ort(id);
		if (!ort) return null;
		const b = await this.#beschreibung(ort.ordner);
		const dateien = (await dateienIn(ort.ordner)).filter((p) => p !== 'vorlage.json' && p !== 'vorschau.png');
		const staende = await Promise.all(
			['vorlage.json', ...dateien].map(async (p) => {
				const i = await stat(path.join(ort.ordner, p));
				return `${p}:${i.mtimeMs}:${i.size}`;
			})
		);
		const felder = b.felder.filter((f) => f.vorgabe !== undefined).map((f) => [f.name, f.vorgabe]);
		return {
			stand: `${id}|${staende.join('|')}`,
			vorgaben: { ...Object.fromEntries(felder), ...b.vorgaben },
			haupt: b.haupt,
			dateien: dateien.map((p) => ({ pfad: p, quelle: path.join(ort.ordner, p) }))
		};
	}

	async ausZip(zip: Uint8Array, dateiname: string): Promise<string> {
		let anzahl = 0;
		let bytes = 0;
		const paket = new Map<string, Buffer>();
		try {
			const inhalt = unzipSync(zip, {
				filter: (f) => {
					if (f.name.endsWith('/')) return false;
					const noetig = !f.name.split('/').slice(0, -1).some((t) => BEIWERK.has(t.toLowerCase()));
					if (!noetig || !ERLAUBT.has(path.posix.extname(f.name).toLowerCase())) return false;
					if (++anzahl > MAX_DATEIEN || (bytes += f.originalSize) > MAX_BYTES) {
						throw new VorlagenFehler('Das ZIP ist entpackt zu groß (höchstens 400 Dateien und 40 MB)');
					}
					return true;
				}
			});
			for (const [p, d] of Object.entries(inhalt)) paket.set(p, Buffer.from(d));
		} catch (e) {
			if (e instanceof VorlagenFehler) throw e;
			throw new VorlagenFehler('Das ist kein lesbares ZIP');
		}
		return this.#ablegen(paket, dateiname.replace(/\.zip$/i, ''), null);
	}

	/** Holt eine Vorlage per Git. Hinter `#` kann ein Tag oder Branch stehen. */
	async ausGit(eingabe: string): Promise<string> {
		const [url, zweig] = eingabe.trim().split('#', 2);
		let adresse: URL;
		try {
			adresse = new URL(url);
		} catch {
			throw new VorlagenFehler('Das ist keine gültige Adresse');
		}
		if (adresse.protocol !== 'https:') throw new VorlagenFehler('Die Adresse muss mit https:// beginnen');
		if (adresse.username || adresse.password) throw new VorlagenFehler('Bitte keine Zugangsdaten in die Adresse schreiben');
		if (zweig !== undefined && !/^[\w][\w./-]{0,100}$/.test(zweig)) throw new VorlagenFehler('Der Name hinter # ist ungültig');

		const temp = await mkdtemp(path.join(tmpdir(), 'vorlage-'));
		try {
			const ziel = path.join(temp, 'repo');
			// Bewusst ohne process.env: Fremde Server sollen das Token der Notizen nie bekommen.
			const env: Record<string, string | undefined> = {
				PATH: process.env.PATH, HOME: temp, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1',
				GIT_ALLOW_PROTOCOL: 'https', HTTPS_PROXY: process.env.HTTPS_PROXY, GIT_SSL_CAINFO: process.env.GIT_SSL_CAINFO
			};
			const git = (...args: string[]) =>
				new Promise<string>((ok, fehler) =>
					execFile('git', args, { cwd: temp, env: env as NodeJS.ProcessEnv, timeout: 90_000, maxBuffer: 1024 * 1024 }, (e, aus, err) =>
						!e ? ok(aus.trim())
						: /could not read Username|not found/i.test(err) ? fehler(new VorlagenFehler('Dieses Repo gibt es nicht, oder es ist nicht öffentlich'))
						: fehler(new VorlagenFehler(`Git kommt nicht an die Vorlage: ${(e.killed ? 'Zeitüberschreitung' : err.trim().split('\n').at(-1)) || e.message}`))
					)
				);
			await git('clone', '-q', '--depth', '1', '--no-tags', '--single-branch', ...(zweig ? ['--branch', zweig] : []), '--', adresse.href, ziel);
			const commit = await git('-C', ziel, 'rev-parse', 'HEAD');
			const paket = new Map<string, Buffer>();
			let bytes = 0;
			for (const p of await dateienIn(ziel)) {
				const teile = p.split('/');
				if (teile[0] === '.git' || teile.slice(0, -1).some((t) => BEIWERK.has(t.toLowerCase()))) continue;
				if (!ERLAUBT.has(path.posix.extname(p).toLowerCase())) continue;
				const quelle = path.join(ziel, p);
				if (paket.size >= MAX_DATEIEN || (bytes += (await stat(quelle)).size) > MAX_BYTES) {
					throw new VorlagenFehler('Das Repo ist zu groß (höchstens 400 Dateien und 40 MB)');
				}
				paket.set(p, await readFile(quelle));
			}
			const name = path.posix.basename(adresse.pathname).replace(/\.git$/i, '');
			return await this.#ablegen(paket, name, { url: adresse.href + (zweig ? `#${zweig}` : ''), commit });
		} finally {
			await rm(temp, { recursive: true, force: true });
		}
	}

	#ablegen(paket: Map<string, Buffer>, ersatzname: string, git: Vorlage['git']): Promise<string> {
		return this.#reihe(async () => {
			const { id, dateien } = auswaehlen(paket, ersatzname);
			if ((await this.#ort(id))?.eingebaut) throw new VorlagenFehler(`„${id}“ gehört schon zu Lakritzel. Bitte in vorlage.json einen anderen Namen wählen.`);
			const ziel = path.join(this.#ordner, id);
			await mkdir(this.#ordner, { recursive: true });
			const neu = await mkdtemp(path.join(this.#ordner, '.neu-'));
			try {
				for (const [p, d] of dateien) {
					await mkdir(path.dirname(path.join(neu, p)), { recursive: true });
					await writeFile(path.join(neu, p), d);
				}
				await rm(ziel, { recursive: true, force: true });
				await rename(neu, ziel);
				await writeFile(path.join(this.#ordner, `${id}.git.json`), JSON.stringify(git));
			} finally {
				await rm(neu, { recursive: true, force: true });
			}
			return id;
		});
	}

	entfernen(id: string): Promise<void> {
		return this.#reihe(async () => {
			const ort = await this.#ort(id);
			if (!ort) throw new VorlagenFehler('Diese Vorlage gibt es nicht');
			if (ort.eingebaut) throw new VorlagenFehler('Diese Vorlage gehört zu Lakritzel und bleibt');
			await rm(ort.ordner, { recursive: true, force: true });
			await rm(path.join(this.#ordner, `${id}.git.json`), { force: true });
		});
	}
}
