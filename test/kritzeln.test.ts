import { EditorState } from 'prosemirror-state';
import type { Node } from 'prosemirror-model';
import { expect, test } from 'vitest';
import { lesen } from '#lib/kritzeln/lesen.ts';
import { schema } from '#lib/kritzeln/schema.ts';
import { schreiben, Vorlage } from '#lib/kritzeln/schreiben.ts';

const n = schema.nodes;
const m = schema.marks;

const DATEI = `---
title: Probe
---

Titel
=====

Ein *kursiver* und __fetter__ Text mit \`code\`,
zweite Zeile \\newpage und snake_case.
* Punkt eins
* Punkt zwei
    * tief

1) eins
2) zwei

- [x] fertig
- [ ] offen

> Zitat
weiter

| a | b |
|:--|--:|
| 1 | x \\| y |


$$
\\int_0^1 x\\,dx
$$

\`\`\`mermaid
graph TD; A-->B
\`\`\`

~~~js
const a = 1;
~~~

Text[^1] mit [Link][ziel] und https://example.org/a_b.

[ziel]: https://example.org "Titel"

\\begin{center}
Mitte
\\end{center}

[^1]: Fußnote mit **fett**.

[^2]: Zwei

    Absätze.

***
Ende ohne Umbruch`;

const laden = (text: string) => {
	const { doc, herkunft } = lesen(text);
	return { doc, vorlage: new Vorlage(herkunft, doc) };
};
/** Liest und schreibt, ohne den Wortlaut der Vorlage zu benutzen. */
const neu = (doc: Node) => {
	const leer = lesen('');
	return schreiben(doc, new Vorlage(leer.herkunft, leer.doc)).text;
};
const absatz = (...kinder: (string | Node)[]) =>
	schema.node('doc', null, [n.absatz.create(null, kinder.map((k) => (typeof k === 'string' ? schema.text(k) : k)))]);

test('Unveränderte Dateien bleiben Byte für Byte gleich', () => {
	for (const text of [DATEI, `${DATEI}\n`, '', '\n\n# A\nText\n\n\n', '- a\n\n\n- b\n', '```\noffen', '[a]: b\n', '---\ntitle: x\n---\n', 'x\n[^1]: y', 'a\n\n&nbsp;\n\n[](#hier)\nb\n']) {
		const { doc, vorlage } = laden(text);
		if (text) expect(schreiben(doc, vorlage).text).toBe(text);
	}
});

test('Eine Änderung berührt nur ihren Block', () => {
	const { doc, vorlage } = laden(DATEI);
	let stelle = 0;
	doc.descendants((k, pos) => {
		if (k.isText && k.text!.includes('snake_case')) stelle = pos + k.text!.indexOf('snake');
	});
	const zustand = EditorState.create({ doc });
	const danach = zustand.apply(zustand.tr.insertText('NEU ', stelle)).doc;
	const aus = schreiben(danach, vorlage).text;
	expect(aus).toBe(
		DATEI.replace('__fetter__', '**fetter**').replace('snake_case', 'NEU snake_case')
	);
	// Zurückgenommen steht wieder der alte Wortlaut da, auch bei neuen Knoten.
	const z2 = EditorState.create({ doc: danach });
	expect(schreiben(z2.apply(z2.tr.delete(stelle, stelle + 4)).doc, vorlage).text).toBe(DATEI);
});

test('Neu geschriebene Blöcke ergeben beim Lesen dasselbe Dokument', () => {
	const { doc } = laden(DATEI);
	const einmal = neu(doc);
	const wieder = lesen(einmal).doc;
	expect(neu(wieder)).toBe(einmal);
	// Bis auf die Schreibweise der Listenzeichen und Links
	expect(wieder.childCount).toBe(doc.childCount);
	expect(wieder.textContent).toBe(doc.textContent);
	expect(einmal).toContain('| 1 | x \\| y |');
	expect(einmal).toContain('[Link](https://example.org "Titel")');
});

test('Getippte Sonderzeichen bleiben Text', () => {
	for (const s of [
		'# keine Überschrift', '- kein Punkt', '1. Januar', '2 * 3 * 4', '*Sternchen*', '__init__', 'a_b_c', '[x](y)', '[^1]: x', '`tick`',
		'C:\\temp\\neu', 'kostet $5 und $x$', '~~weg~~', '| a |', '<https://a.de>', '&amp; &copy;', '> größer', '---', '***', '+ plus', '![a](b)', '\\', '===', '$$x$$', 'a^[b]'
	]) {
		const wieder = lesen(neu(absatz(s))).doc;
		expect(wieder.childCount, s).toBe(1);
		expect(wieder.firstChild!.type.name, s).toBe('absatz');
		expect(wieder.textContent, s).toBe(s);
	}
	expect(neu(absatz('snake_case, 5 * 3 & 20 $ #1'))).toBe('snake_case, 5 * 3 & 20 $ #1\n');
});

test('Auszeichnungen an ungünstigen Stellen', () => {
	const t = (s: string, ...namen: string[]) => schema.text(s, namen.map((x) => m[x].create()));
	expect(neu(absatz(t('fett ', 'fett'), 'normal'))).toBe('**fett** normal\n');
	expect(neu(absatz(t('Achtung!', 'fett'), 'los'))).toBe('**Achtung**!los\n');
	for (const kinder of [
		[t('a', 'kursiv'), t('b', 'fett')],
		[t('a', 'fett', 'kursiv'), t('b', 'fett'), t('c', 'kursiv')],
		[t('x`y', 'codestueck'), t(' z', 'fett', 'codestueck')]
	]) {
		const text = neu(absatz(...kinder));
		expect(neu(lesen(text).doc)).toBe(text);
		expect(lesen(text).doc.textContent).toBe(kinder.map((k) => k.text).join(''));
	}
	const link = m.verweis.create({ ziel: 'mein ordner/a.md' });
	expect(neu(absatz(schema.text('da', [link]), schema.text('fett', [link, m.fett.create()])))).toBe('[da**fett**](<mein ordner/a.md>)\n');
});

test('Listen, Aufgaben und Trennung gleicher Listen', () => {
	const punkt = (s: string, erledigt: boolean | null = null, ...mehr: Node[]) =>
		n.listenpunkt.create({ erledigt }, [n.absatz.create(null, s ? schema.text(s) : null), ...mehr]);
	const l = (...p: Node[]) => n.punktliste.create(null, p);
	expect(neu(schema.node('doc', null, [l(punkt('a', true), punkt('b', false, l(punkt('c'))))]))).toBe('- [x] a\n- [ ] b\n  - c\n');
	const zwei = neu(schema.node('doc', null, [l(punkt('a')), l(punkt('b'))]));
	expect(zwei).toBe('- a\n\n* b\n');
	expect(lesen(zwei).doc.childCount).toBe(2);
});

test('Gelöschter Trenner verbindet zwei Listen nicht', () => {
	const { doc, vorlage } = laden('- a\n\nText\n\n- b\n');
	const ohne = doc.copy(doc.content.cut(0, doc.child(0).nodeSize).append(doc.content.cut(doc.child(0).nodeSize + doc.child(1).nodeSize)));
	expect(schreiben(ohne, vorlage).text).toBe('- a\n\n* b\n');
});

test('Bilder, Fußnoten und LaTeX-Befehle überstehen eine Bearbeitung', () => {
	const text = '![Bild](a.png "T"){width=50%} \\textbf{x {y}} H~2~O[^a] $a|b$ ^[inline]\n';
	expect(neu(lesen(text).doc)).toBe(text);
	const breit = '![](a.png){#id_1 .x width="50%"} {kein Zusatz}\n';
	expect(neu(lesen(breit).doc)).toBe(breit);
	const zelle = '| $a\\|b$ | `x\\|y` |\n| --- | --- |\n|  | ü |\n';
	expect(neu(lesen(zelle).doc)).toBe(zelle);
});

test('Adresse vor einem festen Umbruch bleibt heil', () => {
	const text = 'https://a.se/b  \nhttps://c.de\n';
	expect(neu(lesen(text).doc)).toBe(text);
});

test('Angaben für Folien bleiben erhalten', () => {
	const text = '# Eins\n\n- a <!-- .element: class="fragment" -->\n- b\n\n<!-- .slide: data-background="#7a2f14" -->\n\n---\n\nNote: nur für mich\n\n----\n\nEnde\n';
	expect(neu(lesen(text).doc)).toBe(text);
	const { doc, vorlage } = laden(text);
	expect(schreiben(doc, vorlage).text).toBe(text);
	expect(neu(schema.node('doc', null, [n.linie.create(), n.absatz.create(null, schema.text('x'))]))).toBe('***\n\nx\n');
});
