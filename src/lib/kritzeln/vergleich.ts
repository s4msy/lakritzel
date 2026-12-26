import type { Mark, Node } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { type Glied, gliedart, neuesDerBasis, vergleiche, woerter, type Vergleich } from '#lib/vergleich.ts';
import { lesen } from './lesen.ts';

/** Ein Wort, ein Knoten ohne eigenen Text oder der Anfang eines Blocks */
interface Teil {
	schluessel: string;
	art: 'wort' | 'knoten' | 'block';
	typ: string;
	/** Steht der Teil mitten in einer Zeile? */
	inline: boolean;
	von: number;
	bis: number;
	text: string;
	verweis: string;
}

const marken = (m: readonly Mark[]) => m.map((x) => (x.type.name === 'verweis' ? `verweis ${x.attrs.ziel}` : x.type.name)).join();

/** So steht Gelöschtes da, das selbst kein Text ist. */
function ersatztext(n: Node): string {
	const { attrs } = n;
	if (n.type.name === 'bild') return `[Bild: ${attrs.text || attrs.ziel}]`;
	if (n.type.name === 'formel') return `$${attrs.tex}$`;
	if (n.type.name === 'linie') return '―――';
	return n.type.name === 'umbruch' ? '↵' : String(attrs.quelle ?? '');
}

function zerlegen(doc: Node): Teil[] {
	const aus: Teil[] = [];
	doc.descendants((n, pos) => {
		const typ = n.type.name;
		if (n.isText) {
			const sig = marken(n.marks);
			const verweis = String(n.marks.find((m) => m.type.name === 'verweis')?.attrs.ziel ?? '');
			let von = pos;
			for (const w of woerter(n.text!)) {
				// Ein Zeilenumbruch in der Datei ist beim Kritzeln nur ein Leerzeichen.
				aus.push({ schluessel: `${/^\s+$/.test(w) ? ' ' : w}\0${sig}`, art: 'wort', typ, inline: true, von, bis: von + w.length, text: w, verweis });
				von += w.length;
			}
			return false;
		}
		const { locker: _, marke, ...attrs } = n.attrs;
		const schluessel = `\0${typ} ${JSON.stringify(typ === 'fussnotentext' ? { ...attrs, marke } : attrs)}`;
		if (n.isLeaf) {
			aus.push({ schluessel, art: 'knoten', typ, inline: n.isInline, von: pos, bis: pos + n.nodeSize, text: ersatztext(n), verweis: '' });
			return false;
		}
		aus.push({ schluessel, art: 'block', typ, inline: false, von: pos, bis: pos + n.nodeSize, text: '', verweis: '' });
		return true;
	});
	return aus;
}

/** Jeder Block ist eine Zeile, ein Listenpunkt samt seinem ersten Absatz. */
function alsGlieder(teile: Teil[]): Glied[] {
	let zeile = 0;
	return teile.map((t, i) => {
		const imPunkt = t.typ === 'absatz' && teile[i - 1]?.typ === 'listenpunkt';
		if (!t.inline && !imPunkt) zeile++;
		return { schluessel: t.schluessel, zeile, art: t.art === 'wort' ? gliedart(t.text) : t.art === 'knoten' ? 'wort' : 'zeichen' };
	});
}

function geloescht(teile: Teil[]): { dom: () => HTMLElement; block: boolean } | null {
	const zeilen = [''];
	for (const t of teile) {
		if (t.inline) zeilen[zeilen.length - 1] += t.text;
		else if (zeilen.at(-1)) zeilen.push(t.text);
		else zeilen[zeilen.length - 1] = t.text;
	}
	const voll = zeilen.filter((z) => z.trim());
	if (!voll.length) return null;
	const block = !teile[0].inline;
	return {
		block,
		dom: () => {
			const el = document.createElement(block ? 'div' : 'span');
			el.className = 'vgl-weg';
			el.contentEditable = 'false';
			el.append(...voll.flatMap((z, i) => (i ? [document.createElement('br'), z] : [z])));
			return el;
		}
	};
}

function verzieren(doc: Node, basis: Teil[], vorher: Teil[] | null): Decoration[] {
	const jetzt = zerlegen(doc);
	const [alt, neu] = [alsGlieder(basis), alsGlieder(jetzt)];
	const eigene = vergleiche(alt, neu);
	const aus: Decoration[] = [];

	const zeichne = (nummern: number[], klasse: string, mitZiel: boolean) => {
		for (let i = 0; i < nummern.length; i++) {
			const t = jetzt[nummern[i]];
			if (t.art === 'knoten') aus.push(Decoration.node(t.von, t.bis, { class: klasse }));
			if (t.art !== 'wort') continue;
			let bis = t.bis;
			while (jetzt[nummern[i + 1]]?.art === 'wort' && jetzt[nummern[i + 1]].von === bis && jetzt[nummern[i + 1]].verweis === t.verweis) {
				bis = jetzt[nummern[++i]].bis;
			}
			aus.push(Decoration.inline(t.von, bis, { class: klasse }));
			// Wohin ein Link zeigt, sieht man ihm sonst nicht an.
			if (mitZiel && t.verweis) {
				const ziel = () => {
					const el = document.createElement('span');
					el.className = 'vgl-ziel';
					el.textContent = ` (${t.verweis})`;
					return el;
				};
				aus.push(Decoration.widget(bis, ziel, { side: -1, key: `ziel ${t.verweis}` }));
			}
		}
	};
	const reihe = ([von, bis]: [number, number]) => Array.from({ length: bis - von }, (_, i) => von + i);

	for (const e of eigene) {
		const weg = basis.slice(...e.alt);
		zeichne(reihe(e.neu), 'vgl-neu', true);
		// Aus Text wurde eine Überschrift, ein Punkt ist abgehakt: Das zeigt nur ein Strich am Rand.
		for (const t of jetzt.slice(...e.neu)) {
			if (t.art === 'block' && (t.typ !== 'absatz' || weg.some((w) => w.art === 'block' && w.typ !== 'absatz'))) {
				aus.push(Decoration.node(t.von, t.bis, { class: 'vgl-block' }));
			}
		}
		const g = weg.length ? geloescht(weg) : null;
		if (!g) continue;
		const davor = jetzt[e.neu[0] - 1];
		const danach = jetzt[e.neu[0]];
		let pos = danach?.von ?? doc.content.size;
		if (!g.block && davor?.inline) pos = davor.bis;
		else if (!g.block && davor?.art === 'block') pos = davor.von + 1;
		aus.push(Decoration.widget(pos, g.dom, { side: -1, ignoreSelection: true }));
	}
	if (vorher) zeichne([...neuesDerBasis(alsGlieder(vorher), alt, neu, eigene)], 'vgl-fremd', false);
	return aus;
}

/** Hebt hervor, was sich gegenüber einer anderen Fassung geändert hat. */
export function vergleicher() {
	let basis: Teil[] | null = null;
	let vorher: Teil[] | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const plugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
		state: {
			init: () => DecorationSet.empty,
			apply: (tr, da) => tr.getMeta(plugin) ?? (tr.docChanged ? da.map(tr.mapping, tr.doc) : da)
		},
		props: { decorations: (s) => plugin.getState(s) },
		view: () => ({
			update: (view, davor) => {
				if (basis && !view.state.doc.eq(davor.doc)) {
					clearTimeout(timer);
					timer = setTimeout(() => rechne(view), 200);
				}
			},
			destroy: () => clearTimeout(timer)
		})
	});

	function rechne(view: EditorView) {
		clearTimeout(timer);
		const { doc, tr } = view.state;
		view.dispatch(tr.setMeta(plugin, basis ? DecorationSet.create(doc, verzieren(doc, basis, vorher)) : DecorationSet.empty));
	}

	const teile = (text: string) => zerlegen(lesen(text).doc);
	return {
		plugin,
		setze(view: EditorView, v: Vergleich | null) {
			basis = v && teile(v.basis);
			vorher = v && v.vorher !== null && v.vorher !== v.basis ? teile(v.vorher) : null;
			rechne(view);
		},
		rechne
	};
}
