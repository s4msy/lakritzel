/**
 * Zeichnet Mermaid-Diagramme als Vektorgrafik. Mermaid braucht einen Browser, um Text auszumessen,
 * deshalb läuft hier ein Chromium ohne Fenster. Es wird über eine Pipe gesteuert, nicht über das Netz.
 */
import { spawn } from 'node:child_process';
import { access, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';

export type Zeichnung = { pdf: Buffer } | { fehler: string };

const MODULE = path.resolve(import.meta.dirname, '../node_modules');
const MERMAID = process.env.MERMAID_JS || path.join(MODULE, 'mermaid/dist/mermaid.min.js');
const SCHRIFTEN = process.env.SCHRIFTEN || path.join(MODULE, '@fontsource/atkinson-hyperlegible/files');
const BROWSER = ['chromium-headless-shell', 'chromium', 'google-chrome'];

/** Mermaid schreibt in 16 px. Verkleinert passt das zur Schrift des Dokuments. */
const MASSSTAB = 0.75;
/** Manche Diagramme (Gantt) füllen die Breite. So viel passt verkleinert zwischen die Ränder einer A4-Seite. */
const BREITE = 800;
/** LaTeX rechnet nur bis gut 5 m. */
const MAX_PX = 12_000;

async function findeBrowser() {
	if (process.env.CHROMIUM) return process.env.CHROMIUM;
	for (const name of BROWSER) {
		for (const ordner of (process.env.PATH ?? '').split(path.delimiter)) {
			const p = path.join(ordner, name);
			if (await access(p).then(() => true, () => false)) return p;
		}
	}
	throw new Error('Chromium fehlt');
}

async function schriftStil() {
	const regeln: string[] = [];
	for (const satz of ['latin-ext', 'latin']) {
		for (const dicke of [400, 700]) {
			for (const lage of ['normal', 'italic']) {
				const daten = await readFile(path.join(SCHRIFTEN, `atkinson-hyperlegible-${satz}-${dicke}-${lage}.woff2`)).catch(() => null);
				if (!daten) continue;
				const bereich = satz === 'latin' ? 'U+0000-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212' : 'U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2C60-2C7F,U+A720-A7FF';
				regeln.push(`@font-face{font-family:"Atkinson Hyperlegible";font-weight:${dicke};font-style:${lage};unicode-range:${bereich};src:url(data:font/woff2;base64,${daten.toString('base64')}) format("woff2")}`);
			}
		}
	}
	return regeln.join('\n');
}

/** Läuft im Browser: zeichnet ein Diagramm als einzigen Inhalt der Seite und meldet dessen Größe. */
const ZEICHNE = `async (id, quelle) => {
	document.body.replaceChildren();
	let svg;
	try {
		({ svg } = await mermaid.render(id, quelle));
	} catch (e) {
		return { fehler: String(e?.message ?? e) };
	}
	document.body.innerHTML = svg;
	const bild = document.querySelector('svg');
	const kasten = bild.viewBox.baseVal;
	const [b, h] = kasten && kasten.width ? [kasten.width, kasten.height] : [bild.getBoundingClientRect().width, bild.getBoundingClientRect().height];
	bild.style.cssText += ';display:block;max-width:none;width:' + b + 'px;height:' + h + 'px';
	return { b, h };
}`;

export async function zeichne(quellen: string[], bau: string): Promise<Zeichnung[]> {
	const heim = path.join(bau, 'browser');
	await mkdir(heim, { recursive: true });
	const [mermaid, stil, browser] = await Promise.all([readFile(MERMAID, 'utf8'), schriftStil(), findeBrowser()]);
	const p = spawn(
		browser,
		[
			'--headless', '--remote-debugging-pipe', `--user-data-dir=${heim}`,
			// Chromiums eigene Sandbox geht im Container ohne Rechte nicht. Der Container selbst ist die Abschottung.
			'--no-sandbox', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions',
			'--disable-background-networking', '--disable-component-update', '--no-first-run',
			// Auch ohne Container (Entwicklung) soll kein Diagramm etwas nachladen.
			'--host-resolver-rules=MAP * ~NOTFOUND', 'about:blank'
		],
		{
			env: { PATH: process.env.PATH, HOME: heim, LANG: 'C.UTF-8' } as unknown as NodeJS.ProcessEnv,
			stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
			detached: true
		}
	);
	let ausgabe = '';
	(p.stdio[2] as Readable).on('data', (d) => (ausgabe = (ausgabe + d).slice(-4000)));
	const beendet = new Promise<never>((_, fehler) => {
		p.on('error', fehler);
		p.on('close', () => fehler(new Error('Chromium hat sich beendet')));
	});
	beendet.catch(() => {});

	const hin = p.stdio[3] as Writable;
	const her = p.stdio[4] as Readable;
	hin.on('error', () => {});
	const offen = new Map<number, (n: { result?: any; error?: { message: string } }) => void>();
	let rest: Buffer[] = [];
	her.on('data', (d: Buffer) => {
		for (let ende; (ende = d.indexOf(0)) >= 0; d = d.subarray(ende + 1)) {
			const nachricht = JSON.parse(Buffer.concat([...rest, d.subarray(0, ende)]).toString());
			rest = [];
			offen.get(nachricht.id)?.(nachricht);
			offen.delete(nachricht.id);
		}
		if (d.length) rest.push(d);
	});
	let nummer = 0;
	let sitzung: string | undefined;
	const rufe = (method: string, params: object = {}, ms = 20_000): Promise<any> => {
		const id = ++nummer;
		let wecker: NodeJS.Timeout;
		const antwort = new Promise((ok, fehler) => {
			wecker = setTimeout(() => fehler(new Error('Zeitüberschreitung')), ms);
			offen.set(id, (n) => (n.error ? fehler(new Error(n.error.message)) : ok(n.result)));
			hin.write(`${JSON.stringify({ id, method, params, ...(sitzung && { sessionId: sitzung }) })}\0`);
		});
		return Promise.race([antwort, beendet]).finally(() => clearTimeout(wecker));
	};
	const werte = async (expression: string) => {
		const r = await rufe('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
		return r.result.value;
	};

	const neueSeite = async () => {
		sitzung = undefined;
		const { targetId } = await rufe('Target.createTarget', { url: 'about:blank' });
		sitzung = (await rufe('Target.attachToTarget', { targetId, flatten: true })).sessionId;
		await rufe('Emulation.setDeviceMetricsOverride', { width: BREITE, height: 800, deviceScaleFactor: 1, mobile: false });
		const { frameTree } = await rufe('Page.getFrameTree');
		await rufe('Page.setDocumentContent', {
			frameId: frameTree.frame.id,
			html: `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>${stil}\nhtml,body{margin:0;background:#fff}</style></head><body></body></html>`
		});
		await werte(mermaid + ';0');
		await werte(`mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', gantt: { useWidth: ${BREITE}, axisFormat: '%d.%m.' }, fontFamily: '"Atkinson Hyperlegible", "DejaVu Sans", sans-serif' });
			Promise.all(['', 'bold ', 'italic '].map((s) => document.fonts.load(s + '16px "Atkinson Hyperlegible"', 'aäőß'))).then(() => 0)`);
	};

	try {
		const fertig: Zeichnung[] = [];
		const schluss = Date.now() + 90_000;
		let frisch = false;
		for (const [i, quelle] of quellen.entries()) {
			if (Date.now() > schluss) {
				fertig.push({ fehler: 'Zeitüberschreitung' });
				continue;
			}
			// Nach einem Fehler neu anfangen, damit ein kaputtes Diagramm die folgenden nicht stört.
			if (!frisch) await neueSeite();
			frisch = false;
			try {
				const { b, h, fehler } = await werte(`(${ZEICHNE})('diagramm-${i + 1}', ${JSON.stringify(quelle)})`);
				if (fehler) throw new Error(fehler);
				if (!(b > 0 && h > 0)) throw new Error('Das Diagramm ist leer');
				const faktor = Math.max(0.1, Math.min(MASSSTAB, MAX_PX / Math.max(b, h)));
				const { data } = await rufe('Page.printToPDF', {
					paperWidth: (Math.ceil(b) * faktor + 1) / 96,
					paperHeight: (Math.ceil(h) * faktor + 1) / 96,
					scale: faktor,
					marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0,
					printBackground: true,
					pageRanges: '1'
				});
				fertig.push({ pdf: Buffer.from(data, 'base64') });
				frisch = true;
			} catch (e) {
				if (p.exitCode !== null || p.signalCode !== null) throw e;
				fertig.push({ fehler: (e as Error).message.trim().slice(0, 400) });
			}
		}
		return fertig;
	} catch (e) {
		// Der Grund steht oft nur in Chromiums eigener Ausgabe. Ins Protokoll damit, nicht in die Meldung.
		console.error(`Chromium: ${ausgabe.trim()}`);
		throw e;
	} finally {
		try {
			process.kill(-p.pid!, 'SIGKILL');
		} catch {
			/* schon beendet */
		}
		await beendet.catch(() => {});
	}
}
