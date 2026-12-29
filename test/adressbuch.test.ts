import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { absenderMerken, empfaengerMerken, kurz } from '#lib/adressen.ts';
import { Adressbuchablage, AdressbuchFehler } from '#lib/server/adressbuch.ts';

let ordner: string;
let ablage: Adressbuchablage;
const MUELLER = 'Firma Müller\nWeg 1\n12345 Ort';
const ICH = { name: 'Erika', anschrift: 'Gasse 2\n54321 Dorf', telefon: '', email: '', ort: 'Dorf', gruss: 'Viele Grüße' };

beforeEach(async () => {
	ordner = path.join(await mkdtemp(path.join(tmpdir(), 'adressen-')), 'adressbuch');
	ablage = new Adressbuchablage(ordner);
});

test('Anlegen, ändern und löschen, sortiert nach Namen und nur für den Besitzer lesbar', async () => {
	expect(await ablage.lesen()).toEqual({ absender: null, adressen: [], schrift: null });
	await ablage.dazu({ anschrift: ' Zoo \n\n Weg 9 ', anrede: '' });
	const { adressen } = await ablage.dazu({ anschrift: MUELLER, anrede: 'Hallo,' });
	expect(adressen.map((a) => a.anschrift)).toEqual([MUELLER, 'Zoo\nWeg 9']);
	expect((await stat(path.join(ordner, 'adressbuch.json'))).mode & 0o777).toBe(0o600);
	await ablage.aendern(adressen[0].id, { anschrift: 'Neu\nWeg 1', anrede: '' });
	await ablage.loeschen(adressen[1].id);
	expect((await new Adressbuchablage(ordner).lesen()).adressen).toEqual([{ id: adressen[0].id, anschrift: 'Neu\nWeg 1', anrede: '' }]);
	expect(await readFile(path.join(ordner, 'adressbuch.json'), 'utf8')).not.toContain('Zoo');
});

test('Dieselbe Anschrift gibt es nur einmal, auch bei gleichzeitigen Anfragen', async () => {
	await Promise.all([1, 2, 3].map(() => ablage.dazu({ anschrift: MUELLER })));
	const d = await ablage.dazu({ anschrift: MUELLER.toUpperCase(), anrede: 'Hallo,' });
	expect(d.adressen).toMatchObject([{ anschrift: MUELLER, anrede: 'Hallo,' }]);
});

test('Unbrauchbares wird abgelehnt, eine kaputte Datei nie überschrieben', async () => {
	for (const anschrift of [undefined, '', ' \n ', 'x'.repeat(201), Array(11).fill('z').join('\n'), 5]) {
		await expect(ablage.dazu({ anschrift })).rejects.toThrow(AdressbuchFehler);
	}
	await expect(ablage.aendern('gibtsnicht', { anschrift: 'A' })).rejects.toThrow(AdressbuchFehler);
	await ablage.absenderSetzen(ICH);
	await writeFile(path.join(ordner, 'adressbuch.json'), '{kaputt');
	await expect(ablage.dazu({ anschrift: MUELLER })).rejects.toThrow(/beschädigt/);
	expect(await readFile(path.join(ordner, 'adressbuch.json'), 'utf8')).toBe('{kaputt');
});

test('Gefragt wird nur bei Angaben, die das Adressbuch noch nicht kennt', () => {
	const da = { id: 'm', anschrift: MUELLER, anrede: 'Hallo,' };
	const buch = { absender: ICH, adressen: [da], schrift: null };
	expect(kurz(da)).toBe('Firma Müller, 12345 Ort');
	expect(empfaengerMerken(buch, '', '', null)).toEqual([]);
	expect(empfaengerMerken(buch, ` ${MUELLER}\n`, 'Anders,', null)).toEqual([]);
	expect(empfaengerMerken(buch, 'Neu\nWeg 3', 'Sehr geehrte Damen und Herren,', null)).toEqual([{ art: 'neu', adresse: { anschrift: 'Neu\nWeg 3', anrede: '' } }]);
	expect(empfaengerMerken(buch, 'Firma Müller\nWeg 7', '', 'm')).toEqual([{ art: 'geaendert', adresse: { id: 'm', anschrift: 'Firma Müller\nWeg 7', anrede: 'Hallo,' } }]);
	expect(empfaengerMerken(buch, 'Firma Müller\nWeg 7', '', null)[0].art).toBe('neu');
	expect(empfaengerMerken(buch, 'Firma Maier\nWeg 1', '', 'm')[0].art).toBe('neu');

	expect(absenderMerken(buch, ICH)).toEqual([]);
	expect(absenderMerken(buch, { ...ICH, anschrift: '' })).toEqual([]);
	expect(absenderMerken(buch, { ...ICH, telefon: '123', ort: '' })).toEqual([{ art: 'absender', absender: { ...ICH, telefon: '123' } }]);
});

test('Die Schrift für neue Notizen bleibt gemerkt, unbekannte werden abgelehnt', async () => {
	await ablage.absenderSetzen(ICH);
	expect((await ablage.schriftMerken('inter')).schrift).toBe('inter');
	await ablage.dazu({ anschrift: MUELLER });
	expect(await ablage.lesen()).toMatchObject({ schrift: 'inter', absender: ICH });
	await expect(ablage.schriftMerken('../etc')).rejects.toThrow(AdressbuchFehler);
	expect((await ablage.schriftMerken(null)).schrift).toBeNull();
});
