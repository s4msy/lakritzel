/**
 * Satzdienst: macht aus Markdown erst TeX, dann PDF.
 *
 * TeX kann beliebige Dateien lesen und schreiben. Deshalb läuft es hier, in einem eigenen Container
 * ohne Netz, ohne Zugangsdaten und ohne die Notizen. Der Auftrag bringt alles mit, was er braucht.
 * Bewusst ohne Importe aus der App, damit der Container nur diesen Ordner enthält.
 */
import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { zeichne } from './diagramme.ts';

export interface Auftrag {
	markdown: string;
	/** Pandoc-Eingabeformat samt Erweiterungen */
	format: string;
	vorgaben: Record<string, unknown>;
	/** TeX, das noch vor der Dokumentklasse steht */
	vorspann?: string;
	/** Überschriften eine Ebene anheben, die H1 wird zum Titel */
	anheben: boolean;
	/** Ordner der Notiz, relativ zur Ablage. Hier läuft LaTeX, damit relative Pfade stimmen. */
	ordner: string;
	/** Eingebundene Dateien, Pfade relativ zur Ablage, Inhalt als Base64 */
	dateien: Datei[];
	/** Vorlage samt Klassen, Schriften und Bildern. `haupt` ist die Pandoc-Vorlage darin. */
	vorlage?: { haupt: string | null; dateien: Datei[] };
}

export interface Datei {
	pfad: string;
	/** Base64 */
	inhalt: string;
}

export interface Satz {
	/** Fehlt, wenn schon Pandoc gescheitert ist */
	tex: string | null;
	/** Base64 */
	pdf: string | null;
	/** Protokoll des letzten Schritts */
	log: string;
	/** Gezeichnete Diagramme, auf die `tex` verweist */
	diagramme: Datei[];
	/** Was am Export nicht geklappt hat, ohne ihn zu verhindern */
	hinweise: string[];
}

const NAME = 'lakritzel-satz';
const MAX_AUFTRAG = 150 * 1024 * 1024;

function starte(befehl: string, args: string[], cwd: string, extra: NodeJS.ProcessEnv = {}) {
	return new Promise<{ code: number; ausgabe: string }>((ok, fehler) => {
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
			fehler(new Error(`${befehl} lässt sich nicht starten: ${e.message}`));
		});
		p.on('close', (code) => {
			clearTimeout(wecker);
			ok({ code: code ?? 1, ausgabe });
		});
	});
}

/** Löst einen Pfad aus dem Auftrag auf, der im Arbeitsordner bleiben muss. */
function darin(wurzel: string, rel: string) {
	const ziel = path.resolve(wurzel, rel);
	if (ziel !== wurzel && !ziel.startsWith(wurzel + path.sep)) throw new Error(`Ungültiger Pfad: ${rel}`);
	return ziel;
}

async function auspacken(wurzel: string, dateien: Datei[]) {
	await mkdir(wurzel, { recursive: true });
	for (const d of dateien) {
		const ziel = darin(wurzel, d.pfad);
		await mkdir(path.dirname(ziel), { recursive: true });
		await writeFile(ziel, Buffer.from(d.inhalt, 'base64'));
	}
}

/** Quelltexte aller Mermaid-Blöcke im Dokument, auch in Listen und Zitaten. */
function mermaidBloecke(knoten: unknown): string[] {
	if (Array.isArray(knoten)) return knoten.flatMap(mermaidBloecke);
	if (typeof knoten !== 'object' || knoten === null) return [];
	const { t, c } = knoten as { t?: string; c?: any };
	if (t === 'CodeBlock') return c[0][1][0] === 'mermaid' ? [c[1]] : [];
	return Object.values(knoten).flatMap(mermaidBloecke);
}

/** Zeichnet die Diagramme der Notiz. Was misslingt, bleibt als Quelltext im Dokument. */
async function diagrammeAus(md: string, format: string, bau: string, cwd: string) {
	const ergebnis = { diagramme: [] as Datei[], hinweise: [] as string[], liste: null as string | null };
	if (!(await readFile(md, 'utf8')).includes('mermaid')) return ergebnis;
	const ast = path.join(bau, 'notiz.json');
	const lauf = await starte('pandoc', [md, '-f', format, '-t', 'json', '-o', ast], cwd);
	// Einen Fehler im Markdown meldet der eigentliche Pandoc-Lauf.
	if (lauf.code !== 0) return ergebnis;
	const alle = mermaidBloecke(JSON.parse(await readFile(ast, 'utf8')).blocks);
	const quellen = [...new Set(alle)];
	if (!quellen.length) return ergebnis;

	const ordner = path.join(cwd, 'diagramme');
	await mkdir(ordner, { recursive: true });
	const bilder: { quelle: string; bild: string }[] = [];
	try {
		for (const [i, z] of (await zeichne(quellen, bau)).entries()) {
			const nr = alle.indexOf(quellen[i]) + 1;
			if ('fehler' in z) {
				ergebnis.hinweise.push(`Diagramm ${nr} steht als Quelltext im PDF: ${z.fehler}`);
				continue;
			}
			const bild = `diagramme/lakritzel-diagramm-${nr}.pdf`;
			await writeFile(path.join(cwd, bild), z.pdf);
			bilder.push({ quelle: quellen[i], bild });
			ergebnis.diagramme.push({ pfad: bild, inhalt: z.pdf.toString('base64') });
		}
	} catch (e) {
		console.error('Diagramme:', e);
		ergebnis.diagramme = [];
		ergebnis.hinweise = [`Die Diagramme stehen als Quelltext im PDF: ${(e as Error).message}`];
		return ergebnis;
	}
	ergebnis.liste = path.join(bau, 'diagramme.json');
	await writeFile(ergebnis.liste, JSON.stringify(bilder));
	return ergebnis;
}

export async function setzen(a: Auftrag): Promise<Satz> {
	const bau = await mkdtemp(path.join(tmpdir(), 'satz-'));
	try {
		const ablage = path.join(bau, 'ablage');
		const cwd = darin(ablage, a.ordner);
		await mkdir(cwd, { recursive: true });
		await auspacken(ablage, a.dateien);
		const vorlage = path.join(bau, 'vorlage');
		await auspacken(vorlage, a.vorlage?.dateien ?? []);
		const haupt = a.vorlage?.haupt ? darin(vorlage, a.vorlage.haupt) : null;
		const md = path.join(bau, 'notiz.md');
		const vorgaben = path.join(bau, 'vorgaben.json');
		await writeFile(md, a.markdown);
		await writeFile(vorgaben, JSON.stringify(a.vorgaben));

		const { diagramme, hinweise, liste } = await diagrammeAus(md, a.format, bau, cwd);
		const pandoc = await starte(
			'pandoc',
			[
				`--lua-filter=${path.join(import.meta.dirname, 'ausrichtung.lua')}`,
				`--lua-filter=${path.join(import.meta.dirname, 'verweise.lua')}`,
				...(liste ? [`--lua-filter=${path.join(import.meta.dirname, 'diagramme.lua')}`] : []),
				md, '-f', a.format, '-t', 'latex', '-s', '-o', `${NAME}.tex`,
				'--pdf-engine=lualatex', `--metadata-file=${vorgaben}`,
				...(haupt ? [`--template=${haupt}`] : []),
				...(a.anheben ? ['--shift-heading-level-by=-1'] : [])
			],
			cwd,
			liste ? { LAKRITZEL_DIAGRAMME: liste } : {}
		);
		if (pandoc.code !== 0) return { tex: null, pdf: null, log: pandoc.ausgabe, diagramme: [], hinweise };

		const datei = path.join(cwd, `${NAME}.tex`);
		const tex = (a.vorspann ?? '') + (await readFile(datei, 'utf8'));
		if (a.vorspann) await writeFile(datei, tex);
		const lauf = await starte(
			'latexmk',
			['-norc', '-lualatex', '-f', '-interaction=nonstopmode', '-file-line-error', '-no-shell-escape', `${NAME}.tex`],
			cwd,
			{
				TEXINPUTS: `.:${vorlage}//:${ablage}:`,
				TTFONTS: `.:${vorlage}//:${ablage}:`,
				OPENTYPEFONTS: `.:${vorlage}//:${ablage}:`,
				BIBINPUTS: `.:${vorlage}//:${ablage}:`,
				BSTINPUTS: `.:${vorlage}//:${ablage}:`,
				// Neue Schriftdaten nur für diesen Auftrag, damit keiner den nächsten beeinflusst.
				TEXMFVAR: path.join(bau, 'texmf-var'),
				max_print_line: '1000'
			}
		);
		const pdf = await readFile(path.join(cwd, `${NAME}.pdf`)).catch(() => null);
		const log = await readFile(path.join(cwd, `${NAME}.log`), 'utf8').catch(() => lauf.ausgabe);
		return { tex, pdf: pdf?.toString('base64') ?? null, log: log.slice(-2_000_000), diagramme, hinweise };
	} finally {
		await rm(bau, { recursive: true, force: true });
	}
}

export async function lausche(socket: string): Promise<Server> {
	let reihe: Promise<unknown> = Promise.resolve();
	const server = createServer(async (anfrage, antwort) => {
		const sende = (status: number, inhalt: object) => {
			antwort.writeHead(status, { 'Content-Type': 'application/json' });
			antwort.end(JSON.stringify(inhalt));
		};
		try {
			if (anfrage.method === 'GET') return sende(200, { bereit: true });
			const teile: Buffer[] = [];
			let groesse = 0;
			for await (const t of anfrage as AsyncIterable<Buffer>) {
				if ((groesse += t.length) > MAX_AUFTRAG) {
					antwort.setHeader('Connection', 'close');
					return sende(413, { meldung: 'Die eingebundenen Dateien sind zusammen zu groß' });
				}
				teile.push(t);
			}
			const auftrag = JSON.parse(Buffer.concat(teile).toString()) as Auftrag;
			const lauf = reihe.then(() => setzen(auftrag));
			reihe = lauf.catch(() => {});
			sende(200, await lauf);
		} catch (e) {
			console.error('Satz fehlgeschlagen:', e);
			if (!antwort.headersSent) sende(500, { meldung: (e as Error).message });
		}
	});
	await mkdir(path.dirname(socket), { recursive: true });
	// Rest eines früheren Laufs. Ein lebender Dienst teilt sich den Pfad nie mit einem zweiten.
	if (await access(socket).then(() => true, () => false)) await rm(socket);
	await new Promise<void>((ok, fehler) => server.once('error', fehler).listen(socket, ok));
	return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const socket = process.env.SATZ_SOCKET || './data/satz/satz.sock';
	const server = await lausche(path.resolve(socket));
	console.log(`Satzdienst lauscht auf ${socket}`);
	for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => (server.close(), process.exit(0)));
}
