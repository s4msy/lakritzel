import { expect, test } from 'vitest';
import type { Eintrag } from '#lib/lager.ts';
import { imNamen, klartext, Suche, suchwoerter } from '#lib/suche.ts';

const notiz = (pfad: string, inhalt: string, lokal: string | null = null): Eintrag => ({ pfad, server: { inhalt, hash: inhalt }, lokal, gesendet: null });

function finde(eingabe: string, ...notizen: Eintrag[]) {
	const s = new Suche();
	s.setze(notizen);
	return s.finde(suchwoerter(eingabe));
}
const lies = (s: { teile: { text: string; treffer: boolean }[] }) => s.teile.map((t) => (t.treffer ? `[${t.text}]` : t.text)).join('');

test('Wörter und Wendungen in der Eingabe', () => {
	expect(suchwoerter('  Neue  Heizung neue ')).toEqual(['neue', 'heizung']);
	expect(suchwoerter('„neue Heizung“ Bad')).toEqual(['neue heizung', 'bad']);
	expect(suchwoerter('"noch offen')).toEqual(['noch offen']);
	expect(suchwoerter('""')).toEqual([]);
});

test('Der Name zählt mit Ordner, aber ohne Endung', () => {
	expect(imNamen('Haus/Heizung.md', ['haus', 'heiz'])).toBe(true);
	expect(imNamen('Haus/Heizung.md', ['md'])).toBe(false);
	// Dateien vom Mac tragen zerlegte Umlaute im Namen.
	expect(imNamen('Bu\u0308cher.md', suchwoerter('bücher'))).toBe(true);
});

test('Klartext lässt Zeichen weg und behält die Zeilen', () => {
	const text = '---\ntitle: Titel\nto:\n  - Frau Muster\n---\n# Kopf\n- [x] **fett** und *kursiv*\n> [Link](https://a.de)\n| a | b |\n|---|---|\n```js\nsnake_case * 2 * 3\n```\n5*3 und 4*2, foo_bar_baz, 3\\. Mai\n::: center\n![Bild](images/x.png){width=50%}';
	expect(klartext(text).split('\n')).toEqual([
		'', 'Titel', '', 'Frau Muster', '', 'Kopf', 'fett und kursiv', 'Link (https://a.de)', 'a · b', '', '', 'snake_case * 2 * 3', '',
		'5*3 und 4*2, foo_bar_baz, 3. Mai', '', 'Bild (images/x.png)'
	]);
});

test('Findet im Text über Auszeichnungen hinweg und nennt die Zeile', () => {
	const [f] = finde('"neue heizung"', notiz('Haus.md', '# Haus\n\nWir brauchen eine **neue** Heizung.\n'), notiz('b.md', 'neue Fenster, alte Heizung'));
	expect(f.pfad).toBe('Haus.md');
	expect(f.stellen.map((s) => [s.zeile, lies(s)])).toEqual([[2, 'Wir brauchen eine [neue Heizung].']]);
});

test('Alle Wörter müssen vorkommen, eines darf im Namen stehen. Dicht beieinander kommt zuerst.', () => {
	const alle = [notiz('a.md', 'Heizung\n\nMüller'), notiz('b.md', 'Müller baut die Heizung'), notiz('Heizung.md', 'Herr Müller'), notiz('c.md', 'Müller')];
	expect(finde('heizung müller', ...alle).map((f) => f.pfad)).toEqual(['b.md', 'a.md', 'Heizung.md']);
});

test('Die Überschrift mit dem Namen ist kein Fund im Text', () => {
	expect(finde('urlaub', notiz('x/Urlaub.md', '# Urlaub\n\nKoffer'))).toEqual([]);
	expect(finde('urlaub', notiz('x/Urlaub.md', '# Urlaub\n\nUrlaub ab Mai'))[0].stellen[0].zeile).toBe(2);
});

test('Ungesendetes wird gefunden, der alte Text nicht mehr', () => {
	expect(finde('neu', notiz('a.md', 'alt', 'neu'))).toHaveLength(1);
	expect(finde('alt', notiz('a.md', 'alt', 'neu'))).toEqual([]);
});

test('Geändertes und Gelöschtes kommt beim nächsten Mal an', () => {
	const s = new Suche();
	s.setze([notiz('a.md', 'rot'), notiz('b.md', 'rot')]);
	s.setze([notiz('a.md', 'blau')]);
	expect(s.finde(['rot'])).toEqual([]);
	expect(s.finde(['blau'])).toHaveLength(1);
});

test('Lange Absätze werden zum Auszug, viele Stellen gezählt', () => {
	const [f] = finde('ziel', notiz('a.md', `${'Wort '.repeat(40)}Ziel ${'Wort '.repeat(40)}\n${'Ziel\n'.repeat(6)}`));
	expect(f.stellen).toHaveLength(3);
	expect(f.weitere).toBe(4);
	expect(lies(f.stellen[0])).toMatch(/^… Wort .*\[Ziel\] Wort .* …$/);
	expect(lies(f.stellen[0]).length).toBeLessThan(140);
});

test('Sonderzeichen in der Eingabe sind nur Zeichen', () => {
	for (const z of ['c++', '(a', '[x', 'a.b', '\\', '$x^2$', '50%', 'a-b', 'a/b']) expect(finde(z, notiz('n.md', `da ${z.replace('\\', '\\\\')} hier`))).toHaveLength(1);
	expect(finde('a.b', notiz('n.md', 'axb'))).toEqual([]);
});

test('Viele und seltsame Notizen halten die Suche nicht auf', () => {
	const s = new Suche();
	const viele = Array.from({ length: 2000 }, (_, i) => notiz(`${i}.md`, `# ${i}\n\n${'Ein **ganz** gewöhnlicher Satz mit [Link](https://a.de). '.repeat(80)}\nNadel ${i}`));
	s.setze([...viele, ...['[', '*a', '_a ', '`', '**', '![](', '|', '> '].map((z, i) => notiz(`s${i}.md`, z.repeat(30_000)))]);
	const start = performance.now();
	expect(s.finde(['nadel'])).toHaveLength(2000);
	expect(s.finde(['satz', 'nadel'])).toHaveLength(2000);
	expect(performance.now() - start).toBeLessThan(3000);
});
