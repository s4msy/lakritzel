import { expect, test } from 'vitest';
import { folien } from '#lib/folien.ts';
import { rendern } from '#lib/markdown.ts';

const texte = (md: string) => folien(md, 'n.md').map((f) => f.html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());

test('Trennlinien teilen in Folien, auch die von HedgeDoc für senkrechte Folien', () => {
	expect(texte('---\ntype: slide\n---\n# A\n\n---\n\n## B\n\n----\n\nC\n\n***\n\nD\n\n---\n')).toEqual(['A', 'B', 'C D']);
	expect(texte('# A\r\n\r\n---\r\n\r\nB')).toEqual(['A', 'B']);
});

test('Linien in Code, Zitat und Liste teilen nicht', () => {
	expect(texte('```\n---\n```\n\n> a\n>\n> ---\n\n---\n\nEnde')).toHaveLength(2);
});

test('Ohne Trennlinien teilen Überschriften', () => {
	expect(texte('# T\n\nvorn\n\n## A\n\na\n\n### tief\n\n## B')).toEqual(['T vorn', 'A a tief', 'B']);
	expect(texte('---\ntitle: "Mein Titel"\nauthor: Ich\n---\n## A')).toEqual(['Mein TitelIch', 'A']);
	expect(texte('')).toEqual([]);
});

test('Sprechernotizen stehen nicht auf der Folie', () => {
	const [a, b] = folien('# A\nText\nNote: *eins*\n\n- zwei\n\n---\n\n```\nNote: Code\n```', 'n.md');
	expect(a.html).not.toContain('eins');
	expect(a.html).toContain('Text');
	expect(a.notizen).toContain('<em');
	expect(a.notizen).toContain('zwei');
	expect(a.notizen).not.toContain('Note:');
	expect(b.html).toContain('Note: Code');
	expect(b.notizen).toBe('');
});

test('Elemente erscheinen schrittweise', () => {
	const f = '<!-- .element: class="fragment" -->';
	const [a] = folien(`- x ${f}\n- y ${f}\n- z\n\nAbsatz ${f}\n\n\`\`\`\ncode\n\`\`\`\n${f}`, 'n.md');
	expect(a.schritte).toBe(4);
	expect(a.html.match(/class="fragment"/g)).toHaveLength(4);
	expect(a.html).not.toContain('.element');
	expect(folien('---\nschrittweise: true\n---\n# A\n\n- x\n- y', 'n.md')[0].schritte).toBe(2);
});

test('Hintergrund aus Farbe oder Bild', () => {
	const grund = (w: string) => folien(`<!-- .slide: data-background="${w}" -->\n# A`, 'v/n.md')[0];
	expect(grund('#b5533c')).toMatchObject({ farbe: '#b5533c', bild: null, titel: true });
	expect(grund('bild a.png')).toMatchObject({ farbe: null, bild: '/files/v/bild%20a.png' });
	expect(grund('https://a.de/b.png').bild).toBe('https://a.de/b.png');
	expect(grund('https://%zz')).toMatchObject({ bild: null });
	expect(grund('javascript:x')).toMatchObject({ bild: null });
});

test('Fußnoten und Linkziele gelten über Folien hinweg', () => {
	const [a, b] = folien('Eins[^1] und [Ziel][z]\n\n---\n\nZwei\n\n[^1]: Fuß\n\n[z]: https://a.de', 'n.md');
	expect(a.html).toContain('Fuß');
	expect(a.html).toContain('href="https://a.de"');
	expect(b.html).not.toContain('Fuß');
});

test('Kommentare sind auch in der Vorschau unsichtbar', () => {
	expect(rendern('a <!-- b --> c\n\n<!--\nd\n\ne\n-->\n\nf `<!-- g -->`', 'n.md')).not.toMatch(/ b |\bd\b|\be\b/);
	expect(rendern('<!-- offen\n\ntext', 'n.md')).toContain('text');
});
