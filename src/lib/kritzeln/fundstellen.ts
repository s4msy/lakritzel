import type { Node } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

type Ort = [von: number, bis: number];

/** Mehr hebt niemand mit den Augen ab, es hielte nur den Browser auf. */
const HOECHSTENS = 500;

function suchen(doc: Node, muster: RegExp): Ort[] {
	const orte: Ort[] = [];
	doc.descendants((n, pos) => {
		if (orte.length >= HOECHSTENS) return false;
		if (!n.isTextblock) return true;
		// Knoten ohne Text zählen eine Stelle, mit dem Platzhalter stimmen die Positionen.
		for (const t of n.textBetween(0, n.content.size, '', '\ufffc').matchAll(muster)) orte.push([pos + 1 + t.index, pos + 1 + t.index + t[0].length]);
		return false;
	});
	return orte;
}

/** Hebt Suchtreffer hervor. */
export function fundstellen() {
	const plugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
		state: {
			init: () => DecorationSet.empty,
			apply: (tr, da) => tr.getMeta(plugin) ?? (tr.docChanged ? da.map(tr.mapping, tr.doc) : da)
		},
		props: { decorations: (s) => plugin.getState(s) }
	});
	const zeichne = (view: EditorView, orte: Ort[], hier?: Ort) => {
		const marken = orte.map((o) => Decoration.inline(...o, { class: o === hier ? 'fund hier' : 'fund' }));
		view.dispatch(view.state.tr.setMeta(plugin, DecorationSet.create(view.state.doc, marken)));
	};
	return {
		plugin,
		weg: (view: EditorView) => zeichne(view, []),
		/** Markiert alle Treffer. Liefert die Höhe im Fenster von dem, der `y` am nächsten ist. */
		zeige(view: EditorView, muster: RegExp, y: number): number | null {
			const orte = suchen(view.state.doc, muster);
			let [hier, hoehe]: [Ort | undefined, number | null] = [undefined, null];
			for (const o of orte) {
				const { top } = view.coordsAtPos(o[0]);
				if (hoehe !== null && Math.abs(top - y) >= Math.abs(hoehe - y)) continue;
				[hier, hoehe] = [o, top];
			}
			zeichne(view, orte, hier);
			return hoehe;
		}
	};
}
