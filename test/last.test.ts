import { expect, test } from 'vitest';
import { genannt } from '#lib/server/einbindungen.ts';
import { lies, ZuGross } from '#lib/server/koerper.ts';
import { auszug } from '#lib/vergleich.ts';

const dauer = (f: () => unknown) => {
	const t = performance.now();
	f();
	return performance.now() - t;
};
const namen = (t: string) => [...genannt(t)].map(([n]) => n);

test('Präparierte Texte in voller Länge halten den Server nicht auf', () => {
	const n = 300_000;
	const voll = (s: string) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
	const boese = [
		'![', '![](<', '![](<)', '![]( ', '\\![', '[a\n', '[a]:\n', '\\input[', '\\input{', '\\usepackage{', '\\usepackage[]{a', '\\includegraphics*[', '\\documentclass{', 'documentclass:\n'
	].map(voll);
	boese.push(...['\\usepackage', '\\includegraphics', '[a]:', '![](', '\\input[]'].map((s) => s + ' '.repeat(n)));
	for (const t of boese) expect(dauer(() => [...genannt(t)]), JSON.stringify(t.slice(0, 20))).toBeLessThan(1500);
	const lang = `${'a '.repeat(n / 2)}\n`;
	expect(dauer(() => auszug(`${lang}neu`, `${lang}alt`))).toBeLessThan(2500);
});

test('Eingebundene Dateien werden weiter erkannt', () => {
	expect(namen('![a](b.png) ![x \\] y](<mit leer.png> "Titel") ![a][r] ![kein] ![außen ![innen](c.png)](d.png) ![](e%20f.png){width=50%}\n\n[r]: g.png')).toEqual([
		'b.png', 'mit leer.png', 'c.png', 'e f.png', 'g.png'
	]);
	expect(namen('[Verweis](privat.pdf) \\![kein](h.png)')).toEqual(['h.png']);
	expect(namen('\\includegraphics*[width=3cm]{a} \\input {b} \\usepackage[x]{c, d} \\documentclass[a4paper]{e} \\LoadClass{f}')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
	expect(namen('---\ndocumentclass: "meine"\n---')).toEqual(['meine']);
});

test('Anfragen werden nur bis zur Grenze gelesen, auch ohne Längenangabe', async () => {
	const anfrage = (body: BodyInit) => new Request('http://x/', { method: 'POST', body, duplex: 'half' } as RequestInit);
	expect(await lies(anfrage('grüße'), 10)).toBe('grüße');
	await expect(lies(anfrage('x'.repeat(11)), 10)).rejects.toThrow(ZuGross);
	let geliefert = 0;
	const endlos = new ReadableStream({ pull: (c) => (geliefert++, c.enqueue(new Uint8Array(1000))) });
	await expect(lies(anfrage(endlos), 5000)).rejects.toThrow(ZuGross);
	expect(geliefert).toBeLessThan(20);
});
