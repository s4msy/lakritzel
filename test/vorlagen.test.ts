import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, expect, test } from 'vitest';
import { feldwerte, kopfSetzen, vorlageVon } from '#lib/kopfbereich.ts';
import { pruefe, Vorlagen } from '#lib/server/vorlagen.ts';
import type { VorlagenFeld } from '#lib/typen.ts';

let ordner: string;
let vorlagen: Vorlagen;
beforeEach(() => {
	ordner = path.join(mkdtempSync(path.join(tmpdir(), 'vl-')), 'vorlagen');
	vorlagen = new Vorlagen(path.resolve('vorlagen'), ordner);
});
const zip = (d: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(d).map(([p, t]) => [p, strToU8(t)])));

test('Mitgelieferte Vorlagen sind vollständig, Standard steht vorn', async () => {
	const l = await vorlagen.liste();
	expect(l.map((v) => v.id)).toEqual(['standard', 'bericht', 'din-brief']);
	for (const v of l) expect(v).toMatchObject({ eingebaut: true, bild: true, git: null });
});

test('ZIP mit Oberordner wird installiert, Beiwerk und gefährliche Pfade bleiben draußen', async () => {
	const id = await vorlagen.ausZip(zip({
		'paket-1.0/vorlage.json': JSON.stringify({ name: 'Mein Übungsblatt', felder: [{ name: 'kurs' }], vorgaben: { fontsize: '12pt' } }),
		'paket-1.0/vorlage.latex': '$body$',
		'paket-1.0/stil/a.cls': 'x',
		'paket-1.0/examples/b.tex': 'x',
		'paket-1.0/.git/config': 'x',
		'paket-1.0/lauf.sh': 'x',
		'paket-1.0/../../raus.tex': 'x'
	}), 'paket.zip');
	expect(id).toBe('mein-uebungsblatt');
	expect((readdirSync(path.join(ordner, id), { recursive: true }) as string[]).sort()).toEqual(['stil', 'stil/a.cls', 'vorlage.json', 'vorlage.latex']);
	expect(await vorlagen.fuerSatz(id)).toMatchObject({ haupt: 'vorlage.latex', vorgaben: { fontsize: '12pt' } });
	await vorlagen.entfernen(id);
	expect(await vorlagen.fuerSatz(id)).toBeNull();
	expect(readdirSync(ordner)).toEqual([]);
});

test('Gewöhnliche Pandoc-Vorlage geht ohne vorlage.json', async () => {
	expect(await vorlagen.ausZip(zip({ 'E-3/eisvogel.latex': '$body$', 'E-3/eisvogel.beamer': 'x' }), 'E-3.zip')).toBe('eisvogel');
	expect(await vorlagen.ausZip(zip({ 'template.latex': '$body$' }), 'Kurs Skript.zip')).toBe('kurs-skript');
});

test('Unbrauchbare Pakete werden abgelehnt', async () => {
	await expect(vorlagen.ausZip(strToU8('kein zip'), 'x.zip')).rejects.toThrow('kein lesbares ZIP');
	await expect(vorlagen.ausZip(zip({ 'a.txt': 'x' }), 'x.zip')).rejects.toThrow('Keine Vorlage gefunden');
	await expect(vorlagen.ausZip(zip({ 'a.latex': 'x', 'b.latex': 'x' }), 'x.zip')).rejects.toThrow('Mehrere');
	await expect(vorlagen.ausZip(zip({ 'vorlage.json': '{"name":"Bericht"}' }), 'x.zip')).rejects.toThrow('gehört schon zu Lakritzel');
	await expect(vorlagen.ausZip(zip({ 'vorlage.json': '{"name":"X","haupt":"../../etc/passwd"}' }), 'x.zip')).rejects.toThrow('fehlt im Paket');
	await expect(vorlagen.entfernen('bericht')).rejects.toThrow('bleibt');
	await expect(vorlagen.entfernen('../notizen')).rejects.toThrow('gibt es nicht');
	for (const url of ['http://example.org/x', 'file:///etc', 'ext::sh -c x', 'https://a:b@example.org/x', 'https://example.org/x#--upload-pack=x']) {
		await expect(vorlagen.ausGit(url)).rejects.toThrow();
	}
	expect(() => pruefe('{"name":"X","felder":[{"name":"a b"}]}')).toThrow('Feld');
});

const felder = pruefe(readFileSync('vorlagen/din-brief/vorlage.json', 'utf8')).felder;

test('Formular schreibt in den Kopfbereich und lässt den Rest stehen', () => {
	const alt = '---\n# eigener Kommentar\nfontsize: 12pt\nort: Köln\n---\n# Titel\n\nText';
	const werte = { ...feldwerte(alt, felder)!, empfaenger: 'Firma\n1. Etage\n12345 Ort', date: '1. Januar 2027' };
	expect(werte).toMatchObject({ ort: 'Köln', anrede: 'Sehr geehrte Damen und Herren,' });
	const neu = kopfSetzen(alt, 'din-brief', felder, werte);
	for (const t of ['# eigener Kommentar', 'fontsize: 12pt', 'ort: Köln', 'vorlage: din-brief', '\n---\n# Titel\n\nText']) expect(neu).toContain(t);
	expect(neu).not.toContain('anrede');
	expect(vorlageVon(neu)).toBe('din-brief');
	expect(feldwerte(neu, felder)).toEqual(werte);
	expect(kopfSetzen(neu, 'din-brief', felder, werte)).toBe(neu);
	expect(vorlageVon(kopfSetzen(neu, 'standard', [], {}))).toBe('standard');
});

test('Notiz ohne Kopfbereich, Rückweg und kaputtes YAML', () => {
	const f: VorlagenFeld[] = [{ name: 'titlepage', titel: 'T', art: 'ja', vorgabe: true }];
	const mit = kopfSetzen('# A\n', 'bericht', f, { titlepage: false });
	expect(mit).toBe('---\nvorlage: bericht\ntitlepage: false\n---\n\n# A\n');
	expect(kopfSetzen(mit, 'standard', f, { titlepage: true })).toBe('# A\n');
	expect(kopfSetzen('# A\n', 'standard', f, { titlepage: true })).toBe('# A\n');
	expect(feldwerte('---\na: "offen\n---\nx', f)).toBeNull();
	expect(() => kopfSetzen('---\na: "offen\n---\nx', 'bericht', f, {})).toThrow('YAML');
});

test('Eigene Pandoc-Vorlagen halten Bilder auf der Seite und unverzerrt', () => {
	for (const id of ['bericht', 'din-brief']) {
		expect(readFileSync(`vorlagen/${id}/vorlage.latex`, 'utf8')).toMatch(/\\setkeys\{Gin\}\{.*keepaspectratio/);
	}
});
