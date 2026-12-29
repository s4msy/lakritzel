import { expect, test } from 'vitest';
import { papierVon, seiten } from '#lib/papier.ts';

const KOPF = '---\nvorlage: din-brief\nabsender: Erika\nabsenderadresse:\n  - Weg 1\n  - 12345 Ort\nempfaenger: |-\n  Firma\n  Stadt\ndate: 1\\. Januar 2027\n---\n';

test('Ein Brief zeigt die Angaben aus dem Kopfbereich', () => {
	const { brief, titelzeile, mass } = papierVon(`${KOPF}# Rechnung\n\nText`);
	expect(titelzeile).toBe(true);
	expect(mass.rechts).toBe(20);
	expect(brief).toMatchObject({
		absender: ['Erika', 'Weg 1', '12345 Ort'],
		ruecksendung: 'Erika, Weg 1, 12345 Ort',
		empfaenger: ['Firma', 'Stadt'],
		datum: '1. Januar 2027',
		anrede: 'Sehr geehrte Damen und Herren,',
		gruss: 'Mit freundlichen Grüßen',
		betreff: ''
	});
});

test('Andere Notizen haben keinen Briefkopf, auch nicht bei kaputtem Kopfbereich', () => {
	expect(papierVon('# A\n\nText')).toMatchObject({ brief: null, titelzeile: true, titel: '', zeilen: [] });
	expect(papierVon('---\ntitle: X\nauthor: [A, B]\n---\nText')).toMatchObject({ titel: 'X', zeilen: ['A, B'], titelzeile: false });
	expect(papierVon('---\nvorlage: "din-brief\n---\nText').brief).toBe(null);
});

test('Der Bogen wächst um ganze Seiten', () => {
	const { mass } = papierVon('');
	expect(seiten(mass, 0)).toEqual({ hoehe: 297, enden: [] });
	expect(seiten(mass, 247)).toEqual({ hoehe: 297, enden: [] });
	expect(seiten(mass, 250)).toEqual({ hoehe: 297 + 247, enden: [272] });
	expect(seiten(mass, 500).enden).toEqual([272, 519]);
	const brief = papierVon(KOPF).mass;
	expect(seiten(brief, 240)).toEqual({ hoehe: 297, enden: [] });
	expect(seiten(brief, 245).enden).toEqual([266]);
});

test('Das Blatt zeigt die Schrift der Notiz, sonst die der Vorlage', () => {
	const f = (kopf: string) => papierVon(`---\n${kopf}\n---\nText`).schrift;
	expect(papierVon('Text').schrift).toContain('Latin Modern');
	expect(f('vorlage: bericht')).toContain('Atkinson');
	expect(f('vorlage: bericht\nschrift: "Liberation Sans"')).toContain('Liberation Sans');
	expect(f('schrift: gibtsnicht')).toContain('Latin Modern');
	expect(f('vorlage: fremd')).toBeNull();
});
