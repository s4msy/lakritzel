import { expect, test } from 'vitest';
import { feldwerte } from '#lib/kopfbereich.ts';
import { BRIEF, papierVon } from '#lib/papier.ts';
import { fuellen, istBrief, textvorlagen } from '#lib/textvorlagen.ts';

const ICH = { name: 'Erika "E" Muster', anschrift: 'Gasse 2\n54321 Dorf', telefon: '0123', email: 'e@example.com', ort: 'Dorf', gruss: '' };
const jetzt = new Date(2026, 11, 26, 9, 5);
const [LEER, BRIEFVORLAGE, PROTOKOLL] = textvorlagen([]);

test('Leere Notiz wie bisher', () => {
	expect(fuellen(LEER, { pfad: 'Ordner/Mein $& Text.md', absender: ICH })).toBe('# Mein $& Text\n\n');
});

test('Ein Brief beginnt mit Absender, Empfänger, Datum und Betreff', () => {
	const text = fuellen(BRIEFVORLAGE, { pfad: 'Briefe/Kündigung.md', absender: ICH, empfaenger: 'Firma\nWeg 1\n12345 Ort', anrede: 'Hallo Anna,', jetzt });
	const { brief, titelzeile } = papierVon(text);
	expect(titelzeile).toBe(true);
	expect(text).toMatch(/\n# Kündigung\n\n$/);
	expect(brief).toMatchObject({
		name: ICH.name,
		empfaenger: ['Firma', 'Weg 1', '12345 Ort'],
		datum: 'Dorf, 26. Dezember 2026',
		anrede: 'Hallo Anna,',
		gruss: 'Mit freundlichen Grüßen'
	});
	expect(brief!.absender).toEqual([ICH.name, 'Gasse 2', '54321 Dorf', 'Telefon: 0123', 'E-Mail: e@example.com']);
	const ohne = fuellen(BRIEFVORLAGE, { pfad: 'B.md', absender: null, empfaenger: '', jetzt });
	expect(papierVon(ohne).brief).toMatchObject({ name: '', empfaenger: [], datum: '26. Dezember 2026' });
	expect(ohne).not.toContain('absender');
});

test('Ein Protokoll kennt Datum, Uhrzeit und Namen', () => {
	const text = fuellen(PROTOKOLL, { pfad: 'Sitzung.md', absender: ICH, jetzt });
	expect(text).toContain('# Sitzung\n');
	expect(text).toContain('09:05 Uhr');
	expect(papierVon(text).zeilen).toEqual([ICH.name, '26. Dezember 2026']);
	expect(text).not.toContain('{{');
	expect(fuellen(PROTOKOLL, { pfad: 'S.md', absender: null, jetzt })).not.toContain('{{');
});

test('Eigene Vorlagen stehen dabei und ersetzen gleichnamige', () => {
	const alle = textvorlagen([
		{ pfad: 'Textvorlagen/Rezept.md', text: 'A' },
		{ pfad: 'Textvorlagen/protokoll.md', text: 'B' },
		{ pfad: 'Andere/Textvorlagen/X.md', text: 'C' }
	]);
	expect(alle.map((v) => v.name)).toEqual(['Leer', 'Brief', 'protokoll', 'Rezept']);
	expect(alle[2].text).toBe('B');
});

test('Eigene Vorlagen: Platzhalter, Bildwege und Angaben im Kopfbereich', () => {
	const text = '---\n# Merker\ndate: {{datum}}\nort: "{{ Ort }}"\ntitle: Rest\n---\n![x](../images/a.png) {{TITEL}} {{fremd}} [R](../Regeln.md)\n';
	const aus = fuellen({ name: 'E', text, pfad: 'Textvorlagen/E.md' }, { pfad: 'a/b/Neu.md', absender: ICH, jetzt });
	expect(feldwerte(aus, BRIEF)).toMatchObject({ date: '26. Dezember 2026', ort: 'Dorf', title: 'Rest' });
	expect(aus).toContain('# Merker');
	expect(aus).toContain('![x](../../images/a.png) Neu {{fremd}} [R](../../Regeln.md)\n');

	const verein = { name: 'V', text: '---\nvorlage: din-brief\nabsender: Verein\ndate: 1\\. Mai\nempfaenger: Alt\n---\n# Betreff\n', pfad: 'Textvorlagen/V.md' };
	expect(istBrief(verein)).toBe(true);
	const { brief } = papierVon(fuellen(verein, { pfad: 'x.md', absender: ICH, empfaenger: 'Neu\nWeg', jetzt }));
	expect(brief).toMatchObject({ absender: ['Verein'], datum: 'Dorf, 1. Mai', empfaenger: ['Neu', 'Weg'] });
});

test('Wer eine Vorlage anlegt, behält die Platzhalter', () => {
	expect(fuellen(PROTOKOLL, { pfad: 'Textvorlagen/Verein.md', absender: ICH })).toBe(PROTOKOLL.text);
	expect(fuellen(LEER, { pfad: 'Textvorlagen/Rezept.md', absender: ICH })).toBe('# Rezept\n\n');
});

test('Die gemerkte Schrift steht in neuen Notizen, außer wo die Vorlage sie schon hat oder eine andere nennt', () => {
	const mit = (text: string, schrift: string | null, pfad = 'A.md') => fuellen({ name: 'x', text }, { pfad, absender: null, schrift });
	expect(mit('# {{titel}}\n', 'inter')).toBe('---\nschrift: inter\n---\n\n# A\n');
	expect(mit('Text\n', 'latin-modern')).toBe('Text\n');
	expect(mit('Text\n', null)).toBe('Text\n');
	expect(mit('---\nschrift: figtree\n---\nText\n', 'inter')).toBe('---\nschrift: figtree\n---\nText\n');
	expect(mit('---\nvorlage: din-brief\n---\nText\n', 'inter')).toContain('schrift: inter');
	expect(mit('Text\n', 'inter', 'Textvorlagen/A.md')).toBe('Text\n');
});
