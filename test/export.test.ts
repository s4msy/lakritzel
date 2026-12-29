import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Ablage } from '#lib/server/ablage.ts';
import { einbindungen } from '#lib/server/einbindungen.ts';
import { Vorlagen } from '#lib/server/vorlagen.ts';
import { ersteZeileIstTitel } from '#lib/kopfbereich.ts';
import { schriftDerVorlage, SCHRIFTEN } from '#lib/schriften.ts';
import { Exporter, ExportFehler } from '#lib/server/export.ts';

let ablage: Ablage;
let vorlagen: Vorlagen;
let dienst: ChildProcess;
let exporter: Exporter;
const pdfText = (p: string) => execFileSync('pdftotext', ['-layout', p, '-']).toString();

beforeAll(async () => {
	const basis = mkdtempSync(path.join(tmpdir(), 'export-'));
	ablage = new Ablage({
		ordner: path.join(basis, 'notizen'), remote: '', branch: 'main',
		benutzer: '', token: '', autorName: 't', autorEmail: 't@t'
	});
	await ablage.starten();
	vorlagen = new Vorlagen(path.resolve('vorlagen'), path.join(basis, 'vorlagen'));
	const socket = path.join(basis, 'satz.sock');
	dienst = spawn(process.execPath, ['satz/server.ts'], {
		env: { PATH: process.env.PATH, HOME: process.env.HOME, SATZ_SOCKET: socket },
		stdio: ['ignore', 'pipe', 'inherit']
	});
	await new Promise((ok) => dienst.stdout!.once('data', ok));
	exporter = new Exporter(ablage, vorlagen, path.join(basis, 'export'), socket, path.resolve('schriften'));
});
afterAll(() => void dienst?.kill());

test('Titel wird nur aus einer einzelnen H1 am Anfang abgeleitet', () => {
	expect(ersteZeileIstTitel('# Titel\n\n## A')).toBe(true);
	expect(ersteZeileIstTitel('---\nlang: en\n---\n# Titel')).toBe(true);
	expect(ersteZeileIstTitel('---\ntitle: X\n---\n# Kapitel')).toBe(false);
	expect(ersteZeileIstTitel('# A\n\n# B')).toBe(false);
	expect(ersteZeileIstTitel('# A\n\n```sh\n# Kommentar\n```\n')).toBe(true);
	expect(ersteZeileIstTitel('Text\n# A')).toBe(false);
});

test('Notiz mit Formeln, Tabelle, Fußnote und Bild wird zum PDF', async () => {
	mkdirSync(path.join(ablage.ordner, 'mein ordner/bilder'), { recursive: true });
	copyFileSync('static/icon-192.png', path.join(ablage.ordner, 'mein ordner/bilder/ein bild.png'));
	await ablage.speichern(
		'mein ordner/voll.md',
		`# Größenmaß\n\n## Übersicht\nText mit $E = mc^2$ und „Zitat“.[^1]\n- [x] erledigt\n- offen\n\n$$\n\\int_0^1 x^2\\,dx = \\frac13\n$$\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n![Bild](bilder/ein%20bild.png)\n\n\`\`\`python\nprint("hallo")\n\`\`\`\n\n[^1]: Eine Fußnote.\n`,
		null
	);
	const pdf = await exporter.holen('mein ordner/voll.md', 'pdf');
	expect(await exporter.status('mein ordner/voll.md')).toEqual({ zustand: 'fertig', meldung: null });
	const text = pdfText(pdf);
	for (const t of ['Größenmaß', 'Übersicht', 'Eine Fußnote', 'erledigt', 'Abbildung 1']) expect(text).toContain(t);
	const tex = readFileSync(await exporter.holen('mein ordner/voll.md', 'tex'), 'utf8');
	expect(tex).toContain('\\title{Größenmaß}');
	expect(tex).toContain('\\section{Übersicht}');
	copyFileSync(pdf, '/tmp/voll.pdf');
}, 120_000);

test('Mitgelieferte Vorlagen setzen eine Notiz ohne LaTeX-Fehler', async () => {
	const inhalt = '# Betreff hier\n\nText mit **fett**, ~~alt~~, $a^2$ und `code`.\n- [x] erledigt\n\n| A | B |\n|---|---|\n| 1 | 2 |\n';
	await ablage.speichern('brief.md', `---\nvorlage: din-brief\nabsender: Erika Muster\nempfaenger: [Beispiel GmbH, 12345 Ort]\n---\n${inhalt}`, null);
	await ablage.speichern('bericht.md', `---\nvorlage: bericht\nauthor: Erika Muster\ntoc: true\n---\n${inhalt}`, null);
	await ablage.speichern('leer.md', '---\nvorlage: din-brief\n---\nText', null);
	for (const n of ['brief', 'bericht', 'leer']) {
		await exporter.holen(`${n}.md`, 'pdf');
		expect(await exporter.status(`${n}.md`)).toEqual({ zustand: 'fertig', meldung: null });
	}
	const brief = pdfText(await exporter.holen('brief.md', 'pdf'));
	for (const t of ['Beispiel GmbH', 'Betreff hier', 'Sehr geehrte Damen und Herren', 'Mit freundlichen Grüßen']) expect(brief).toContain(t);
	await ablage.speichern('fehlt.md', '---\nvorlage: gibtsnicht\n---\nText', null);
	await expect(exporter.holen('fehlt.md', 'pdf')).rejects.toThrow('nicht installiert');
	expect((await exporter.status('fehlt.md')).zustand).toBe('fehler');
}, 120_000);

test('Briefe zählen ihre Seiten rechts unten, aber nur wenn es mehrere sind', async () => {
	const absatz = 'Dieser Absatz ist lang genug, um im Brief mehrere Zeilen zu füllen, damit er irgendwann auf die nächste Seite läuft.\n\n';
	const fuss = async (name: string, absaetze: number, kopf = '') => {
		await ablage.speichern(name, `---\nvorlage: din-brief\nabsender: Erika Muster\n${kopf}---\n# Betreff\n\n${absatz.repeat(absaetze)}`, null);
		const pdf = await exporter.holen(name, 'pdf');
		expect(await exporter.status(name)).toEqual({ zustand: 'fertig', meldung: null });
		return execFileSync('pdftotext', ['-bbox', pdf, '-']).toString().split('<page ').slice(1).map((seite) => {
			const worte = [...seite.matchAll(/xMax="([\d.]+)" yMax="([\d.]+)">(.+?)<\/word>/g)].filter((w) => +w[2] > 780);
			return { text: worte.map((w) => w[3]).join(' '), rechts: +(worte.at(-1)?.[1] ?? 0), unten: +(worte.at(-1)?.[2] ?? 0) };
		});
	};
	expect((await fuss('kurz.md', 2)).map((s) => s.text)).toEqual(['']);
	for (const [name, kopf] of [['lang.md', ''], ['lang-inter.md', 'schrift: inter\n']]) {
		const seiten = await fuss(name, 40, kopf);
		expect(seiten.length).toBeGreaterThan(2);
		expect(seiten.map((s) => s.text)).toEqual(seiten.map((_, i) => `Seite ${i + 1} von ${seiten.length}`));
		for (const s of seiten) {
			expect(Math.abs(s.rechts - (595.28 - 56.7))).toBeLessThan(1.5);
			expect(s.unten).toBeCloseTo(seiten[0].unten, 0);
		}
	}
}, 120_000);

test('Der Brief hält die Maße der DIN 5008 ein', async () => {
	const zeilen = async (name: string, empfaenger: string[], text: string) => {
		const kopf = `vorlage: din-brief\nabsender: Erika Muster\nabsenderadresse: [Weg 1, 12345 Ort]\nempfaenger: [${empfaenger.join(', ')}]\ndate: Datumszeile\nanlagen: [Rechnung]`;
		await ablage.speichern(name, `---\n${kopf}\n---\n# Betreffzeile\n\n${text}`, null);
		const pdf = await exporter.holen(name, 'pdf');
		expect(await exporter.status(name)).toEqual({ zustand: 'fertig', meldung: null });
		const worte = [...execFileSync('pdftotext', ['-bbox', '-l', '1', pdf, '-']).toString().matchAll(/xMin="([\d.]+)" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">(.+?)<\/word>/g)];
		const mm = 25.4 / 72;
		return (wort: string, letztes = false) => {
			const w = worte.filter((x) => x[4] === wort).at(letztes ? -1 : 0)!;
			return { links: +w[1] * mm, oben: +w[2] * mm, unten: +w[3] * mm };
		};
	};
	const zeile = 13.6 * (25.4 / 72.27);
	// Mit Unterlängen am Ende, denn sie dürfen die Leerzeile vor dem Gruß nicht verändern
	const ort = await zeilen('masse.md', ['Firma', 'Straße', 'Stadt'], 'Eins\n\nZwei\n\nJung');
	for (const w of ['Firma', 'Betreffzeile', 'Sehr', 'Eins', 'Mit']) expect(ort(w).links, w).toBeCloseTo(25, 0);
	// Anschriftzone: 27,3 mm bis zum Ende des Anschriftfelds bei 90 mm
	expect(Math.abs(ort('Firma').oben - 62.7)).toBeLessThan(1);
	const abstand = (a: string, b: string, leer: number, letztes = false) =>
		expect(Math.abs(ort(b, letztes).unten - ort(a).unten - (leer + 1) * zeile), `${a} bis ${b}`).toBeLessThan(0.6);
	abstand('Datumszeile', 'Betreffzeile', 2);
	abstand('Betreffzeile', 'Sehr', 2);
	abstand('Sehr', 'Eins', 1);
	abstand('Eins', 'Zwei', 1);
	abstand('Jung', 'Mit', 1);
	abstand('Mit', 'Erika', 3, true);
	expect(Math.abs(ort('Anlagen:').unten - ort('Erika', true).unten - 2 * zeile)).toBeLessThan(0.6);
	// Eine lange Anschrift wächst nach oben und bleibt im Fenster
	const lang = await zeilen('lang8.md', ['Aa', 'Bb', 'Cc', 'Dd', 'Ee', 'Ff', 'Gg', 'Letzte'], 'Text');
	expect(lang('Letzte').unten).toBeLessThan(92);
	expect(lang('Aa').oben).toBeGreaterThan(45);
	// Die erste Seite nutzt denselben Satzspiegel wie die folgenden
	const voll = await zeilen('voll-seite.md', ['Firma'], `${Array.from({ length: 40 }, (_, i) => `Zeile${i}`).join('\n\n')}\n`);
	const letzte = Array.from({ length: 40 }, (_, i) => { try { return voll(`Zeile${i}`).unten; } catch { return 0; } });
	expect(Math.max(...letzte)).toBeGreaterThan(257);
	expect(Math.max(...letzte)).toBeLessThan(269);
}, 120_000);

test('Ausgerichtete Blöcke stehen im PDF mittig oder rechts, auch Überschriften', async () => {
	const inhalt = 'Anfang\n\n::: center\nMittig\n:::\n\n::: right\n## Kapitel\n\nRechts\n\n![Logo](logo.png)\n:::\n\nEnde\n';
	copyFileSync('static/icon-192.png', path.join(ablage.ordner, 'logo.png'));
	for (const v of ['standard', 'bericht', 'din-brief']) {
		const kopf = `---\nvorlage: ${v}\ntitlepage: false\n---\n`;
		await ablage.speichern(`a-${v}.md`, kopf + inhalt, null);
		const pdf = await exporter.holen(`a-${v}.md`, 'pdf');
		expect(await exporter.status(`a-${v}.md`)).toEqual({ zustand: 'fertig', meldung: null });
		const orte = new Map(
			[...execFileSync('pdftotext', ['-bbox', pdf, '-']).toString().matchAll(/xMin="([\d.]+)" yMin="[\d.]+" xMax="([\d.]+)".*?>(\S+)<\/word>/g)]
				.map((t) => [t[3], { links: +t[1], rechts: +t[2] }])
		);
		const { links } = orte.get('Anfang')!;
		const rand = v === 'din-brief' ? 595.28 - 56.7 : 595.28 - links;
		expect(orte.get('Ende')!.links).toBeCloseTo(links, 0);
		const mitte = orte.get('Mittig')!;
		expect(Math.abs((mitte.links + mitte.rechts) / 2 - (links + rand) / 2)).toBeLessThan(1.5);
		for (const wort of ['Rechts', 'Kapitel']) expect(Math.abs(orte.get(wort)!.rechts - rand), `${v} ${wort}`).toBeLessThan(1.5);
	}
}, 120_000);

test('Mermaid-Diagramme kommen in jeder Vorlage als Grafik ins PDF', async () => {
	const inhalt = '# Titel\n\n```mermaid\nflowchart LR\n  A[Müßiggang] --> B[Größe]\n```\n\n- Liste\n\n  ```mermaid\n  pie title Äpfel\n    "x" : 1\n  ```\n';
	for (const v of ['standard', 'bericht', 'din-brief']) {
		await ablage.speichern(`d-${v}.md`, `---\nvorlage: ${v}\n---\n${inhalt}`, null);
		const text = pdfText(await exporter.holen(`d-${v}.md`, 'pdf'));
		expect(await exporter.status(`d-${v}.md`)).toEqual({ zustand: 'fertig', meldung: null });
		for (const t of ['Müßiggang', 'Größe', 'Äpfel']) expect(text).toContain(t);
		expect(text).not.toContain('flowchart');
	}
	const zip = await exporter.holen('d-standard.md', 'tex');
	const dateien = unzipSync(readFileSync(zip));
	expect(Object.keys(dateien)).toEqual(['notiz.tex', 'diagramme/lakritzel-diagramm-1.pdf', 'diagramme/lakritzel-diagramm-2.pdf']);
	expect(strFromU8(dateien['notiz.tex'])).toContain('{diagramme/lakritzel-diagramm-1.pdf}');
}, 120_000);

test('Ein kaputtes Diagramm bleibt als Quelltext stehen und stört die anderen nicht', async () => {
	await ablage.speichern('dk.md', '```mermaid\nflowchart LR\n  A --> [[\n```\n\n```mermaid\nflowchart LR\n  Heil --> Ganz\n```\n', null);
	const text = pdfText(await exporter.holen('dk.md', 'pdf'));
	expect(text).toContain('A --> [[');
	expect(text).toContain('Ganz');
	expect(text).not.toContain('Heil -->');
	const s = await exporter.status('dk.md');
	expect(s.zustand).toBe('fertig');
	expect(s.meldung).toMatch(/^Diagramm 1 steht als Quelltext im PDF: /);
	expect(s.meldung).not.toContain('anonymous');
}, 120_000);

test('LaTeX-Fehler liefern eine verständliche Meldung', async () => {
	await ablage.speichern('kaputt.md', 'Vorher $\\gibtsnicht$ nachher', null);
	await exporter.bauen('kaputt.md');
	const s = await exporter.status('kaputt.md');
	expect(s.meldung).toContain('Undefined control sequence');
	await ablage.speichern('yaml.md', '---\ntitle: "offen\n---\nText', null);
	await expect(exporter.holen('yaml.md', 'pdf')).rejects.toThrow(ExportFehler);
}, 120_000);

test('TeX in Notizen sieht keine Zugangsdaten und startet keine Programme', async () => {
	process.env.GIT_TOKEN = 'streng-geheim';
	await ablage.speichern(
		'lua.md',
		'Anfang \\directlua{tex.sprint(os.getenv("GIT_TOKEN") or "nichts")} \\directlua{os.execute("touch /tmp/notiz-ausbruch")} Ende',
		null
	);
	const text = pdfText(await exporter.holen('lua.md', 'pdf'));
	expect(text).toContain('nichts');
	expect(text).not.toContain('geheim');
	expect(() => readFileSync('/tmp/notiz-ausbruch')).toThrow();
}, 120_000);

test('Nur genannte Dateien erlaubter Art gehen an den Satzdienst', async () => {
	mkdirSync(path.join(ablage.ordner, 'e/teile'), { recursive: true });
	const schreibe = (p: string, t: string) => writeFileSync(path.join(ablage.ordner, p), t);
	schreibe('e/teile/a.tex', '\\input{teile/b}');
	schreibe('e/teile/b.tex', 'b');
	schreibe('oben.png', 'x');
	schreibe('e/privat.md', 'geheim');
	schreibe('e/ungenannt.png', 'x');
	symlinkSync('/etc/hostname', path.join(ablage.ordner, 'e/raus.tex'));
	symlinkSync('privat.md', path.join(ablage.ordner, 'e/tarnung.tex'));
	const text = '![a](../oben.png) \\input{teile/a} \\input{privat.md} \\input{raus} \\input{tarnung} ![x](../../../etc/passwd) \\input{../.git/config}';
	expect((await einbindungen(ablage.ordner, 'e/n.md', text)).map((d) => d.pfad)).toEqual(['e/teile/a.tex', 'e/teile/b.tex', 'oben.png']);
});

test('Ohne Satzdienst kommt eine klare Meldung und später klappt es wieder', async () => {
	await ablage.speichern('aus.md', 'Text', null);
	const ohne = new Exporter(ablage, vorlagen, mkdtempSync(path.join(tmpdir(), 'ohne-')), '/gibt/es/nicht.sock', 'schriften');
	await expect(ohne.holen('aus.md', 'pdf')).rejects.toThrow('LaTeX-Dienst läuft nicht');
	expect((await ohne.status('aus.md')).zustand).toBe('fehlt');
});

test('Links zu anderen Notizen stehen im PDF als Text, andere bleiben Links', async () => {
	await ablage.speichern('verweise.md', 'Siehe [Angebot Müller](<Büro/Angebot Müller.md>), [Teil](b.md#x) und [Web](https://example.org/readme.md).\n', null);
	const tex = readFileSync(await exporter.holen('verweise.md', 'tex'), 'utf8');
	expect(tex).toMatch(/Siehe Angebot Müller, Teil und\s+\\href\{https:\/\/example\.org\/readme\.md\}\{Web\}/);
});

test.each(['standard', 'bericht', 'din-brief'])('Jede Schrift kommt ins PDF, fehlende Zeichen aus dem Ersatz: %s', async (v) => {
	const inhalt = '# Größe\n\n## Übersicht\n\nText **fett** *kursiv* ***beides*** „Zitat“ – 5 € → ✓ π ≈ 3 und $a^2$, `code`.\n';
	for (const s of SCHRIFTEN.filter((s) => s !== schriftDerVorlage(v))) {
		const n = `s-${v}-${s.id}.md`;
		await ablage.speichern(n, `---\nvorlage: ${v}\nschrift: ${s.id}\n---\n${inhalt}`, null);
		const pdf = await exporter.holen(n, 'pdf');
		if (s.datei) expect(await exporter.status(n), n).toEqual({ zustand: 'fertig', meldung: null });
		const drin = execFileSync('pdffonts', [pdf]).toString();
		const name = s.datei ? s.datei.replace('4', '') : 'LMRoman';
		for (const art of s.datei ? ['Regular', 'Bold', 'Italic', 'BoldItalic'] : ['']) expect(drin.replace(/[- ]/g, ''), `${n} ${art}`).toMatch(new RegExp(`${name}[^\\n]*${art === 'Regular' ? '' : art}`));
		if (s.datei) for (const t of ['Größe', 'Übersicht', '→', '✓', 'π']) expect(pdfText(pdf), n).toContain(t);
	}
	const dateien = unzipSync(readFileSync(await exporter.holen(`s-${v}-inter.md`, 'tex')));
	expect(Object.keys(dateien)).toContain('Inter-BoldItalic.ttf');
}, 600_000);

test('Unbekannte Schrift stört das PDF nicht, eigener mainfont geht vor', async () => {
	await ablage.speichern('u.md', '---\nschrift: Comic Sans\n---\nText', null);
	await exporter.holen('u.md', 'pdf');
	expect((await exporter.status('u.md')).meldung).toContain('„comic sans“ gibt es hier nicht');
	await ablage.speichern('m.md', '---\nschrift: inter\nmainfont: DejaVu Sans\n---\nText', null);
	const drin = execFileSync('pdffonts', [await exporter.holen('m.md', 'pdf')]).toString();
	expect(drin).toContain('DejaVuSans');
	expect(drin).not.toContain('Inter');
}, 120_000);
