import { expect, test } from 'vitest';
import { alsMarkdown, anhaengen, namensvorschlag, zerlegen } from '#lib/geteilt.ts';
import { md } from '#lib/markdown.ts';
import { bildname } from '#lib/server/pfade.ts';

const g = (text: string, titel = '', url = '') => zerlegen({ text, titel, url });
const mdVon = (...a: Parameters<typeof g>) => alsMarkdown(g(...a));

test('Artikel aus dem Browser: Android legt den Link in den Text', () => {
	expect(mdVon('https://example.com/a', 'Wärmepumpe [Test]')).toBe('[Wärmepumpe \\[Test\\]](https://example.com/a)');
	expect(mdVon('Wärmepumpe im Test https://example.com/a')).toBe('[Wärmepumpe im Test](https://example.com/a)');
	expect(mdVon('https://example.com/a?b=1')).toBe('<https://example.com/a?b=1>');
	expect(mdVon('', 'Seite', 'https://example.com/a_(b)')).toBe('[Seite](https://example.com/a_%28b%29)');
	expect(mdVon('', 'https://example.com')).toBe('<https://example.com>');
	expect(mdVon('Seite', 'Seite', 'https://example.com')).toBe('[Seite](https://example.com)');
});

test('Markierte Stelle samt Link wird zum Zitat', () => {
	expect(mdVon('"Erste Zeile\n\nzweite"\n https://example.com/#:~:text=x', 'Titel')).toBe('[Titel](https://example.com/#:~:text=x)\n\n> Erste Zeile\n>\n> zweite');
});

test('Nur http und https werden zu Links', () => {
	expect(g('', '', 'javascript:alert(1)').url).toBeNull();
	expect(mdVon('javascript:alert(1)')).toBe('javascript:alert(1)');
});

test('Links mitten im Text bleiben dort', () => {
	const t = 'Schau https://a.de und https://b.de an';
	expect(mdVon(t)).toBe(t);
});

test('Zeilen einer Nachricht bleiben Zeilen, Listen und Code bleiben unberührt', () => {
	expect(mdVon('Müller GmbH\nHauptstr. 1\n\nBis dann')).toBe('Müller GmbH\\\nHauptstr. 1\n\nBis dann');
	expect(md.render(mdVon('Müller GmbH\nHauptstr. 1'), {})).toContain('<br');
	expect(mdVon('siehe https://a.de\nund https://b.de\nsoweit')).toBe('siehe https://a.de  \nund https://b.de  \nsoweit');
	expect(mdVon('- Milch\n- Brot')).toBe('- Milch\n- Brot');
	expect(mdVon('```\na\nb\n```\nc\nd')).toBe('```\na\nb\n```\nc\\\nd');
	expect(md.render(mdVon('Text\n---'), {})).not.toContain('<h2');
});

test('Anhängen beginnt einen eigenen Absatz', () => {
	expect(anhaengen('# A\n\nText\n\n\n', 'neu')).toBe('# A\n\nText\n\nneu\n');
	expect(anhaengen('', 'neu')).toBe('neu\n');
});

test('Namensvorschlag', () => {
	const v = (f: ReturnType<typeof g> | undefined, da: string[] = []) => namensvorschlag(f, da, '2026-12-26');
	expect(v(g('https://www.example.com/a'))).toBe('example.com');
	expect(v(g('https://example.com', 'Kosten 1/2: ja'))).toBe('Kosten 1 2 - ja');
	expect(v(g('x', 'Heizung'), ['heizung.md', 'Heizung 2.md'])).toBe('Heizung 3');
	expect(v(g('x', 'Was kostet „das“? "Viel" ...'))).toBe('Was kostet „das“ Viel');
	expect(v(undefined)).toBe('Foto 2026-12-26');
	expect(v(g('.versteckt'))).toBe('versteckt');
	expect(v(g('Wort '.repeat(40))).length).toBeLessThanOrEqual(60);
	expect(v(g('🙂'.repeat(40)))).toBe('🙂'.repeat(40));
	expect(v(g('🙂'.repeat(100)))).toBe('Geteilt 2026-12-26');
});

test('Der Server lässt den Namen vorgemerkter Fotos, wie er ist', () => {
	expect(bildname('foto-2026-12-26-0a1b2c3d4e.jpg')).toBe('foto-2026-12-26-0a1b2c3d4e');
});
