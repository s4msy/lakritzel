import { EditorState, TextSelection } from 'prosemirror-state';
import { expect, test } from 'vitest';
import { folien } from '#lib/folien.ts';
import { befehl, lage, type Auftrag } from '#lib/kritzeln/befehle.ts';
import { lesen } from '#lib/kritzeln/lesen.ts';
import { schreiben, Vorlage } from '#lib/kritzeln/schreiben.ts';
import { textAusrichten } from '#lib/kritzeln/textausrichtung.ts';
import { rendern } from '#lib/markdown.ts';

/** Führt Aufträge an einer Auswahl aus, `[` und `]` im Text markieren sie. */
function tu(text: string, von: string, bis: string, wert: 'left' | 'center' | 'right', titelfest = false) {
	const { doc, herkunft } = lesen(text);
	const stelle = (s: string) => {
		let aus = -1;
		doc.descendants((n, pos) => void (aus < 0 && n.isText && n.text!.includes(s) && (aus = pos + n.text!.indexOf(s))));
		return aus;
	};
	let state = EditorState.create({ doc, selection: TextSelection.create(doc, stelle(von) + 1, stelle(bis) + 1) });
	const a: Auftrag = { art: 'ausrichtung', wert };
	const ging = befehl(a, titelfest)(state, (tr) => (state = state.apply(tr)));
	state.doc.check();
	return { ging, text: schreiben(state.doc, new Vorlage(herkunft, doc)).text, lage: lage(state, titelfest) };
}

test('Absätze ausrichten, ändern und zurücksetzen', () => {
	const text = 'eins\n\nzwei\n\ndrei\n\nvier\n';
	const mitte = tu(text, 'zwei', 'drei', 'center');
	expect(mitte.text).toBe('eins\n\n::: center\nzwei\n\ndrei\n:::\n\nvier\n');
	expect(mitte.lage.ausrichtung).toBe('center');
	expect(tu(mitte.text, 'zwei', 'zwei', 'center').text).toBe(mitte.text);
	expect(tu(mitte.text, 'zwei', 'drei', 'left').text).toBe(text);
	expect(tu(mitte.text, 'drei', 'drei', 'right').text).toBe('eins\n\n::: center\nzwei\n:::\n\n::: right\ndrei\n:::\n\nvier\n');
	expect(tu(mitte.text, 'eins', 'eins', 'center').text).toBe('::: center\neins\n\nzwei\n\ndrei\n:::\n\nvier\n');
	expect(tu(mitte.text, 'vier', 'vier', 'center').text).toBe('eins\n\n::: center\nzwei\n\ndrei\n\nvier\n:::\n');
	expect(tu(mitte.text, 'eins', 'vier', 'right').text).toBe('::: right\neins\n\nzwei\n\ndrei\n\nvier\n:::\n');
	const drei = '::: center\na1\n\nb1\n\nc1\n:::\n';
	expect(tu(drei, 'b1', 'b1', 'left').text).toBe('::: center\na1\n:::\n\nb1\n\n::: center\nc1\n:::\n');
});

test('Titel und Listen behalten ihren Platz, Tabellen richten die Spalte aus', () => {
	const text = '# Titel\n\n## Teil\n\n- Punkt\n\n> Zitat\n';
	expect(tu(text, 'Titel', 'Titel', 'right', true)).toMatchObject({ ging: false, text, lage: { ausrichtung: null } });
	expect(tu(text, 'Punkt', 'Punkt', 'right')).toMatchObject({ ging: false, text, lage: { ausrichtung: null } });
	expect(tu(text, 'Titel', 'Zitat', 'center', true).text).toBe('# Titel\n\n::: center\n## Teil\n:::\n\n- Punkt\n\n> ::: center\n> Zitat\n> :::\n');
	const tabelle = tu('| a | b |\n|---|---|\n| 1 | 2 |\n', '2', '2', 'right');
	expect(tabelle.text).toBe('| a | b |\n| --- | ---: |\n| 1 | 2 |\n');
	expect(tabelle.lage.ausrichtung).toBe('right');
});

test('Trennlinie steht immer außerhalb', () => {
	const { doc, herkunft } = lesen('::: center\neins\n\nzwei\n:::\n');
	let state = EditorState.create({ doc, selection: TextSelection.create(doc, 6) });
	befehl({ art: 'linie' })(state, (tr) => (state = state.apply(tr)));
	expect(schreiben(state.doc, new Vorlage(herkunft, doc)).text).toBe('::: center\neins\n:::\n\n---\n\n::: center\nzwei\n:::\n');
});

test('Gelesen wird wie bei Pandoc', () => {
	const mittig = (s: string) => rendern(s, 'n.md').includes('text-align: center');
	for (const s of [':::center\nA\n:::', '::: {.center}\nA\n:::', '::: center :::\nA\n::::::', '::: center\n```\n:::\n```\nB\n:::', '> ::: center\n> A\n> :::', '::: center\nA\n\n:::info\nB\n:::\n\nC\n:::']) {
		expect(mittig(s), s).toBe(true);
	}
	for (const s of ['Text\n::: center\nA\n:::', '::: center\nA', '::: Center\nA\n:::', '   ::: center\n   A\n   :::', '::: center\nA\n   :::', '::: center extra\nA\n:::']) {
		expect(mittig(s), s).toBe(false);
	}
	expect(rendern('::: center\nA\n\n:::info\nB\n:::\n\nC\n:::\n\nD', 'n.md')).toMatch(/C<\/p>\s*<\/div>\s*<p[^>]*>D/);
});

test('Unberührtes bleibt wortgleich, Getipptes wird nicht zum Block', () => {
	const text = '::::  {.center}\nA *b*\n\n[z]: x.md\n\n:::\n\n:::info\nHedgeDoc\n:::\n\n:::right\nC __d__\n:::\nE\n';
	const { doc, herkunft } = lesen(text);
	expect(schreiben(doc, new Vorlage(herkunft, doc)).text).toBe(text);
	expect(doc.firstChild!.type.name).toBe('quellblock');
	const getippt = lesen('\\::: center\n\nA\n\n\\:::\n').doc;
	const leer = lesen('');
	const neu = schreiben(getippt, new Vorlage(leer.herkunft, leer.doc)).text;
	expect(lesen(neu).doc.eq(getippt)).toBe(true);
	const info = lesen(':::info\nHedgeDoc\n:::\n').doc;
	expect(schreiben(info, new Vorlage(leer.herkunft, leer.doc)).text).toBe(':::info\nHedgeDoc\n:::\n');
});

test('Ausrichten im Markdown-Text', () => {
	const t = (text: string, von: string, bis: string, wert: 'left' | 'center' | 'right') => {
		let aus = text;
		const { changes } = textAusrichten(text, text.indexOf(von), text.indexOf(bis), wert);
		for (const c of changes.toSorted((x, y) => y.from - x.from)) aus = aus.slice(0, c.from) + c.insert + aus.slice(c.to);
		return aus;
	};
	const text = '---\nlang: de\n---\n# Titel\n\neins\n\nzwei\n\n- Punkt\n\ndrei';
	expect(t(text, 'eins', 'zwei', 'center')).toBe('---\nlang: de\n---\n# Titel\n\n::: center\neins\n\nzwei\n:::\n\n- Punkt\n\ndrei');
	expect(t(text, '# T', 'drei', 'right')).toBe('---\nlang: de\n---\n# Titel\n\n::: right\neins\n\nzwei\n:::\n\n- Punkt\n\n::: right\ndrei\n:::');
	expect(t(text, '# T', '# T', 'right')).toBe(text);
	const mitte = 'a\n\n::: center\neins\n:::\n\nb';
	expect(t(mitte, 'eins', 'eins', 'right')).toBe('a\n\n::: right\neins\n:::\n\nb');
	expect(t(mitte, 'eins', 'eins', 'left')).toBe('a\n\neins\n\nb');
	expect(t('Text\n# H\nmehr', '# H', '# H', 'center')).toBe('Text\n\n::: center\n# H\n:::\n\nmehr');
	expect(textAusrichten('a\n\n', 3, 3, 'center')).toEqual({ changes: [{ from: 3, to: 3, insert: '::: center\n\n:::' }], marke: 14 });
});

test('Folien teilen sich auch in ausgerichteten Abschnitten', () => {
	const a = folien('::: center\n# Eins\n\nText\n\n## Zwei\n\nmehr\n:::\n\n## Drei\n', 'n.md');
	expect(a.map((f) => f.html.match(/text-align: center/g)?.length ?? 0)).toEqual([1, 1, 0]);
	expect(a[0].titel).toBe(true);
	const b = folien('::: right\neins\n\n---\n\nzwei\n\nNote: geheim\n:::\n', 'n.md');
	expect(b).toHaveLength(2);
	expect(b[1].html).not.toContain('geheim');
	expect(b[1].notizen).toContain('geheim');
	expect(b.map((f) => f.html).join()).not.toContain(':::');
});
