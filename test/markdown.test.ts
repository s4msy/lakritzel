import { expect, test } from 'vitest';
import { relativ, rendern } from '#lib/markdown.ts';

test('Formeln folgen den Pandoc-Regeln', () => {
	expect(rendern('Es gilt $a^2$.', 'n.md')).toContain('class="katex"');
	expect(rendern('Das kostet 5$ oder 10$ mehr.', 'n.md')).not.toContain('katex');
	expect(rendern('Von $20,000 bis $30,000', 'n.md')).not.toContain('katex');
	expect(rendern('\\$x\\$ und `$y$`', 'n.md')).not.toContain('katex');
	expect(rendern('Text\n$$\n\\int x\n$$\nmehr', 'n.md')).toContain('katex-display');
	expect(rendern('$$ offen\n\nText', 'n.md')).toContain('Text');
});

test('HTML und gefährliche Links bleiben harmlos', () => {
	const html = rendern('<script>x</script> [a](javascript:alert(1)) $\\href{javascript:x}{y}$', 'n.md');
	expect(html).not.toMatch(/<script|href="javascript/);
});

test('Bilder und Notizlinks werden relativ zur Notiz aufgelöst', () => {
	expect(rendern('![b](bilder/a%20b.png)', 'mein ordner/n.md')).toContain('src="/files/mein%20ordner/bilder/a%20b.png"');
	expect(rendern('[x](../Übung.md)', 'a/n.md')).toContain(`href="/?notiz=${encodeURIComponent('Übung.md')}"`);
	expect(relativ('n.md', 'https://a.de/b.png')).toBeNull();
});

test('Bildbreite in der Schreibweise von Pandoc', () => {
	const html = rendern('![a](b.png){.x width="50%"} Text {bleibt} ![c](d.png){width=1;color:red}', 'n.md');
	expect(html).toContain('style="width: 50%"');
	expect(html.match(/style=/g)).toHaveLength(1);
	expect(html).toContain('Text {bleibt}');
});

test('Kopfbereich, Aufgaben, Fußnoten und Zeilennummern', () => {
	const html = rendern('---\ntitle: "Mein Titel"\n---\n# H\n\n- [x] fertig\n- [ ] offen\n\nText[^1]\n\n[^1]: Fuß', 'n.md');
	expect(html).toContain('Mein Titel</p>');
	expect(html).toContain('<h1 data-zeile="3">');
	expect(html.match(/type="checkbox"/g)).toHaveLength(2);
	expect(html).toContain('footnotes');
});
