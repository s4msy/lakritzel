import { expect, test } from 'vitest';
import { textfunde } from '#lib/vergleich.ts';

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
