import { expect, test } from 'vitest';
import { aufgabenIn, Aufgabensammlung } from '#lib/aufgaben.ts';
import { abhaken, hakenVereinen } from '#lib/haken.ts';
import { Fluechtig, Lager, textVon } from '#lib/lager.ts';

const NOTIZ = `---
title: Haus
liste:
  - [ ] kein Kästchen
---
# Haus

- [ ] **Müller** anrufen, [Angebot](https://a.de) & \`x_y\` <!-- intern -->
  - [x] Nummer
    suchen
  - [ ] Termin "bald"
- Material
  1. [ ] Rohre
> - [X] im Zitat

\`\`\`
- [ ] im Code
\`\`\`
- [ ]
- [ ] $x^2$ rechnen
Text [ ] ohne Liste
`;

test('Findet Aufgaben mit Zeile, Text und Tiefe, aber nicht in Code und Kopfbereich', () => {
	const alle = aufgabenIn(NOTIZ);
	expect(alle.map((a) => [a.zeile, a.text, a.erledigt, a.tiefe])).toEqual([
		[7, 'Müller anrufen, Angebot & x_y', false, 0],
		[8, 'Nummer suchen', true, 1],
		[10, 'Termin "bald"', false, 1],
		[12, 'Rohre', false, 0],
		[13, 'im Zitat', true, 0],
		[19, 'x^2 rechnen Text [ ] ohne Liste', false, 0]
	]);
	for (const a of alle) expect(NOTIZ.split('\n')[a.zeile]).toBe(a.quelle);
	expect(aufgabenIn('---\r\na: b\r\n---\r\n- [ ] eins\r\n').map((a) => [a.zeile, a.text])).toEqual([[3, 'eins']]);
	expect(aufgabenIn('Nur Text')).toEqual([]);
});

test('Abhaken ändert genau ein Zeichen und lässt sich zurücknehmen', () => {
	for (const a of aufgabenIn(NOTIZ)) {
		const neu = abhaken(NOTIZ, a, !a.erledigt)!;
		const anders = [...neu].flatMap((z, i) => (z === NOTIZ[i] ? [] : [i]));
		expect([neu.length, anders.length]).toEqual([NOTIZ.length, 1]);
		expect(aufgabenIn(neu).find((b) => b.zeile === a.zeile)?.erledigt).toBe(!a.erledigt);
		expect(abhaken(neu, a, a.erledigt)).toBe(NOTIZ.replace('[X]', a.zeile === 13 ? '[x]' : '[X]'));
	}
});

test('Verschobene Aufgaben werden wiedergefunden, geänderte nicht', () => {
	const [, a] = aufgabenIn('- [ ] Milch\n- [ ] Milch\n');
	expect(abhaken('neu\n\n- [ ] Milch\n- [ ] Milch\n', { ...a, zeile: 3 }, true)).toBe('neu\n\n- [ ] Milch\n- [x] Milch\n');
	expect(abhaken('oben\n- [ ] Milch\n', a, true)).toBe('oben\n- [x] Milch\n');
	expect(abhaken('- [ ] Hafermilch\n', a, true)).toBeNull();
});

test('Haken von zwei Geräten vertragen sich, auch in benachbarten Zeilen', () => {
	const basis = '- [ ] a\n- [ ] b\n- [x] c\n';
	expect(hakenVereinen('- [x] a\n- [ ] b\n- [x] c\n', basis, '- [ ] a\n- [x] b\n- [ ] c\n')).toBe('- [x] a\n- [x] b\n- [ ] c\n');
	// Eine Seite hat zugleich umgebaut, egal welche
	expect(hakenVereinen('# Neu\n- [ ] a!\n- [ ] b\n- [x] c\n', basis, '- [ ] a\n- [x] b\n- [x] c\n')).toBe('# Neu\n- [ ] a!\n- [x] b\n- [x] c\n');
	expect(hakenVereinen('- [x] a\n- [ ] b\n- [x] c\n', basis, '- [ ] a\n- [ ] b?\n- [x] c\n')).toBe('- [x] a\n- [ ] b?\n- [x] c\n');
	// Hier hilft nur eine Kopie
	expect(hakenVereinen('- [ ] anders\n', basis, '- [x] a\n- [ ] b\n- [x] c\n')).toBeNull();
	expect(hakenVereinen('- [ ] a1\n- [ ] b\n- [x] c\n', basis, '- [ ] a2\n- [ ] b\n- [x] c\n')).toBeNull();
});

test('Umschreiben im Lager: vormerken zum Senden, zurücknehmen, fehlende Notiz', async () => {
	const l = new Lager(new Fluechtig());
	await l.vomServer([{ pfad: 'a.md', fassung: { inhalt: '- [ ] x\n', hash: 'h' }, erwartet: undefined }]);
	const a = { zeile: 0, quelle: '- [ ] x' };
	expect(await l.umschreiben('a.md', (t) => abhaken(t, a, true))).toBe(true);
	expect([textVon((await l.lesen('a.md'))!), await l.offene()]).toEqual(['- [x] x\n', ['a.md']]);
	expect(await l.umschreiben('a.md', (t) => abhaken(t, a, false))).toBe(true);
	expect(await l.offene()).toEqual([]);
	expect(await l.umschreiben('a.md', () => null)).toBe(false);
	expect(await l.umschreiben('weg.md', (t) => t)).toBe(false);
	expect(await l.liste()).toEqual(['a.md']);
});

test('Sammlung folgt Änderungen und Löschungen', async () => {
	const l = new Lager(new Fluechtig());
	await l.anlegen('b 10.md', '- [ ] zehn\n');
	await l.anlegen('b 2.md', '- [ ] zwei\n');
	await l.anlegen('leer.md', 'nichts\n');
	const s = new Aufgabensammlung();
	for (const x of await l.alle()) s.aendere(x.pfad, x);
	expect(s.liste().map((n) => n.pfad)).toEqual(['b 2.md', 'b 10.md']);
	s.aendere('b 2.md', undefined);
	await l.umschreiben('leer.md', () => '- [ ] doch\n');
	s.aendere('leer.md', await l.lesen('leer.md'));
	expect(s.liste().map((n) => n.pfad)).toEqual(['b 10.md', 'leer.md']);
	await l.umschreiben('leer.md', (t) => `---\naufgaben: nein\n---\n${t}`);
	s.aendere('leer.md', await l.lesen('leer.md'));
	expect(s.liste().map((n) => n.ausgeblendet)).toEqual([false, true]);
});

test('Textvorlagen und ihre freien Stellen sind keine Aufgaben', () => {
	const s = new Aufgabensammlung();
	const e = (pfad: string, lokal: string) => ({ pfad, server: null, lokal, gesendet: null });
	for (const x of [e('Textvorlagen/A.md', '- [ ] Raum buchen\n'), e('B.md', '- [ ] …\n'), e('C.md', '- [ ] …\n- [ ] Echt\n')]) s.aendere(x.pfad, x);
	expect(s.liste().map((n) => [n.pfad, n.aufgaben.map((a) => a.text)])).toEqual([['C.md', ['Echt']]]);
});
