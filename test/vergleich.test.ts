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

test('Ersetzte Zeilen erscheinen als Ganzes, ähnliche Wort für Wort', () => {
	expect(kurz('1. a\n2. Hugo startklar machen\n', '1. a\n2. uptime kuma wieder für bs\n')).toEqual([
		['weg', '2. uptime kuma wieder für bs\n'], ['neu', '2. Hugo startklar machen\n']
	]);
	// Zeile gelöscht, die nächste rückt nach: Nur die eine ist weg.
	expect(kurz('- a\n- Hugo startklar machen\n- c', '- a\n- uptime kuma wieder für bs\n- Hugo startklar machen\n- c')).toEqual([['weg', '- uptime kuma wieder für bs\n']]);
	expect(kurz('Hugo für Anna machen', 'uptime kuma wieder für bs')).toEqual([['weg', 'uptime kuma wieder für bs'], ['neu', 'Hugo für Anna machen']]);
	// Absatz geteilt oder verlängert
	expect(kurz('eins zwei drei.\n\nvier fünf sechs.', 'eins zwei drei. vier fünf sechs.').every(([, t]) => !/\S/.test(t))).toBe(true);
	expect(kurz('Hugo\n', 'Hugo startklar machen\n')).toEqual([['weg', ' startklar machen']]);
});

test('Der Auszug lässt weg, was gleich blieb', () => {
	const lang = 'wort '.repeat(40);
	const a = auszug(`Kopf\n${lang}neu ende\nFuß`, `Kopf\n${lang}alt ende\nFuß`);
	expect(a.map((s) => s.art)).toEqual(['gleich', 'weg', 'neu', 'gleich']);
	expect(a[0].text).toHaveLength(30);
	expect(a[3].text).toBe(' ende');
	expect(auszug('x'.repeat(9000), '')[0].text).toHaveLength(3002);
});
