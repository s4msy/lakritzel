import { expect, test } from 'vitest';
import { gitAbgleich, type Konflikt, loese } from '../src/lib/abgleich.ts';
import type { ruf } from '../src/lib/bruecke.ts';

const k = (basis: string | null, eigen: string | null, fremd: string | null): Konflikt => ({ pfad: 'n.md', text: true, basis, eigen, fremd });

test('Haken auf zwei Geräten kommen beide an', () => {
	expect(loese(k('- [ ] a\n- [ ] b\n', '- [x] a\n- [ ] b\n', '- [ ] a\n- [x] b\n'))).toEqual({ pfad: 'n.md', inhalt: '- [x] a\n- [x] b\n' });
});

test('Steckt eine Fassung in der anderen, gibt es keine Kopie', () => {
	expect(loese(k('a', 'a b c', 'a b'))).toEqual({ pfad: 'n.md', eigen: true });
	expect(loese(k('a', 'a b', 'a b c'))).toEqual({ pfad: 'n.md', kopie: false });
});

test('Echter Widerspruch: fremde Fassung unter dem Namen, eigene als Kopie', () => {
	expect(loese(k('a', 'rot', 'blau'))).toEqual({ pfad: 'n.md', kopie: true });
});

test('Gelöscht gegen geändert und Bilder entscheidet der Kern', () => {
	expect(loese(k('a', null, 'b'))).toEqual({ pfad: 'n.md', kopie: true });
	expect(loese({ ...k(null, null, null), text: false })).toEqual({ pfad: 'n.md', kopie: true });
});

test('Neue Fragen und ein schnelleres Gerät führen zu weiteren Anläufen', async () => {
	const stand = (konflikte: Konflikt[], kopien: string[] = []) => ({ kopf: 'h', fremd: 'f', konflikte, kopien });
	const antworten = [stand([k('a', 'b', 'c')]), stand([k('a', 'd', 'c')]), stand([], ['kopie.md']), { angenommen: false }, stand([]), { angenommen: true }];
	const rufe: string[] = [];
	const kern = (async (m: string) => (rufe.push(m), antworten.shift())) as typeof ruf;
	expect(await gitAbgleich(kern)).toEqual({ kopf: 'h', kopien: ['kopie.md'] });
	expect(rufe).toEqual(['holen', 'zusammenfuehren', 'zusammenfuehren', 'senden', 'holen', 'senden']);
});
