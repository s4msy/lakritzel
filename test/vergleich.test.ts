import { expect, test } from 'vitest';
import { auszug, textfunde } from '#lib/vergleich.ts';

const kurz = (text: string, basis: string, vorher: string | null = null) =>
	textfunde(text, { basis, vorher }).map((f) => [f.art, f.art === 'weg' ? f.text : text.slice(f.von, f.bis)]);

test('Geändertes, Entferntes und Neues vom Besitzer', () => {
	expect(kurz('der blaue Hund', 'der rote Hund')).toEqual([['weg', 'rote'], ['neu', 'blaue']]);
	expect(kurz('a', 'a')).toEqual([]);
	expect(kurz('ein ganz neuer Satz hier', 'ein alter Satz')).toEqual([['weg', 'alter '], ['neu', 'ganz neuer '], ['neu', ' hier']]);
	expect(kurz('eins zwei drei vier', 'eins zwei drei', 'eins drei')).toEqual([['fremd', 'zwei '], ['neu', ' vier']]);
});

test('Aus den Funden lässt sich die alte Fassung wiederherstellen', () => {
	const zufall = (n: number) => Array.from({ length: n }, () => 'ab c\n'[Math.floor(Math.random() * 5)]).join('');
	for (let i = 0; i < 300; i++) {
		const [alt, neu] = [zufall(20), zufall(20)];
		let [aus, stelle] = ['', 0];
		for (const f of textfunde(neu, { basis: alt, vorher: null })) {
			aus += neu.slice(stelle, f.von) + f.text;
			stelle = f.bis;
		}
		expect(aus + neu.slice(stelle)).toBe(alt);
	}
});

test('Der Auszug lässt weg, was gleich blieb', () => {
	const lang = 'wort '.repeat(40);
	const a = auszug(`Kopf\n${lang}neu ende\nFuß`, `Kopf\n${lang}alt ende\nFuß`);
	expect(a.map((s) => s.art)).toEqual(['gleich', 'weg', 'neu', 'gleich']);
	expect(a[0].text).toHaveLength(30);
	expect(a[3].text).toBe(' ende');
	expect(auszug('x'.repeat(9000), '')[0].text).toHaveLength(3002);
});
