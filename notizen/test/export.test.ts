import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { Ablage } from '#lib/server/ablage.ts';
import { ersteZeileIstTitel, Exporter, ExportFehler } from '#lib/server/export.ts';

let ablage: Ablage;
let exporter: Exporter;
const pdfText = (p: string) => execFileSync('pdftotext', ['-layout', p, '-']).toString();

beforeAll(async () => {
	const basis = mkdtempSync(path.join(tmpdir(), 'export-'));
	ablage = new Ablage({
		ordner: path.join(basis, 'notizen'), remote: '', branch: 'main',
		benutzer: '', token: '', autorName: 't', autorEmail: 't@t'
	});
	await ablage.starten();
	exporter = new Exporter(ablage, path.join(basis, 'export'));
});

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
