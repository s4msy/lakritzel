import { setBlockType, splitBlock, toggleMark, wrapIn } from 'prosemirror-commands';
import { redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import type { Mark, Node, NodeType, ResolvedPos } from 'prosemirror-model';
import { liftListItem, sinkListItem, wrapInList } from 'prosemirror-schema-list';
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import {
	addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, deleteColumn, deleteRow, deleteTable, isInTable, selectedRect, setCellAttr
} from 'prosemirror-tables';
import { liftTarget } from 'prosemirror-transform';
import type { Ausrichtung } from '#lib/ausrichtung.ts';
import { bildbreite } from '#lib/markdown.ts';
import { schema } from './schema.ts';

export type Stil = 'text' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'code';
export type Listenart = 'punkte' | 'zahlen' | 'aufgaben';
export type Zeichenart = 'fett' | 'kursiv' | 'durchgestrichen' | 'codestueck';
export type Tabellenbefehl =
	| 'zeileDavor' | 'zeileDanach' | 'spalteDavor' | 'spalteDanach' | 'zeileWeg' | 'spalteWeg' | 'tabelleWeg' | 'links' | 'mitte' | 'rechts';
export type Quellart = 'formel' | 'diagramm' | 'roh' | 'befehl' | 'fussnote';

/** Was die Werkzeugleiste auslösen kann. Beide Editoren verstehen dieselben Aufträge. */
export type Auftrag =
	| { art: 'zurueck' | 'vor' | 'zitat' | 'linie' | 'fussnote' | 'einruecken' | 'ausruecken' | 'verweisWeg' }
	| { art: 'zeichen'; wert: Zeichenart }
	| { art: 'stil'; wert: Stil }
	| { art: 'liste'; wert: Listenart }
	| { art: 'ausrichtung'; wert: Ausrichtung }
	| { art: 'tabellenbefehl'; wert: Tabellenbefehl }
	| { art: 'sprache'; wert: string }
	| { art: 'verweis'; ziel: string; text: string }
	| { art: 'bild'; ziel: string; text: string }
	| { art: 'breite'; wert: string }
	| { art: 'tabelle'; spalten: number; zeilen: number }
	| { art: 'quelle'; was: Quellart; quelle: string; gross: boolean };

/** Was an der Schreibmarke gilt, für die Anzeige in der Leiste. */
export interface Lage {
	zeichen: Record<Zeichenart, boolean>;
	stil: Stil | '';
	liste: Listenart | null;
	zitat: boolean;
	/** Null: Hier lässt sich nichts ausrichten. */
	ausrichtung: Ausrichtung | null;
	tabelle: boolean;
	sprache: string | null;
	verweis: { ziel: string; text: string } | null;
	bild: { ziel: string; text: string; breite: string } | null;
	quelle: { was: Quellart; quelle: string; gross: boolean } | null;
	auswahl: string;
	zurueck: boolean;
	vor: boolean;
}

const { nodes, marks } = schema;

function ahn($pos: ResolvedPos, passt: (n: Node) => boolean) {
	for (let d = $pos.depth; d > 0; d--) {
		const node = $pos.node(d);
		if (passt(node)) return { node, pos: $pos.before(d), tiefe: d };
	}
	return null;
}
const istListe = (n: Node) => !!n.type.spec.group?.includes('liste');

/** Ausdehnung des Links an der Schreibmarke. */
function linkbereich(state: EditorState): { von: number; bis: number; marke: Mark } | null {
	const { $from } = state.selection;
	const suche = (n: Node | null | undefined) => n?.marks.find((m) => m.type === marks.verweis);
	const marke = suche($from.parent.maybeChild($from.index())) ?? suche($from.nodeBefore);
	if (!marke) return null;
	let index = suche($from.parent.maybeChild($from.index())) ? $from.index() : $from.index() - 1;
	const traegt = (i: number) => !!$from.parent.maybeChild(i) && marke.isInSet($from.parent.child(i).marks);
	while (traegt(index - 1)) index--;
	let von = $from.start();
	for (let i = 0; i < index; i++) von += $from.parent.child(i).nodeSize;
	let bis = von;
	while (traegt(index)) bis += $from.parent.child(index++).nodeSize;
	return { von, bis, marke };
}

/** `titelfest`: Die erste Überschrift ist der Dokumenttitel, ihren Platz bestimmt die Vorlage. */
export function lage(state: EditorState, titelfest = false): Lage {
	const { selection: s, doc } = state;
	const { $from, from, to, empty } = s;
	const an = (name: Zeichenart) => {
		const typ = marks[name];
		return empty && s instanceof TextSelection ? !!typ.isInSet(state.storedMarks ?? $from.marks()) : doc.rangeHasMark(from, to, typ);
	};
	const block = $from.parent;
	const punkt = ahn($from, (n) => n.type === nodes.listenpunkt)?.node;
	const liste = ahn($from, istListe)?.node;
	const link = linkbereich(state);
	const knoten = s instanceof NodeSelection ? s.node : null;
	const a = knoten?.attrs;
	return {
		zeichen: { fett: an('fett'), kursiv: an('kursiv'), durchgestrichen: an('durchgestrichen'), codestueck: an('codestueck') },
		stil: block.type === nodes.ueberschrift ? (`h${block.attrs.stufe}` as Stil) : block.type === nodes.code ? 'code' : block.type === nodes.absatz ? 'text' : '',
		liste: !liste ? null : punkt && punkt.attrs.erledigt !== null ? 'aufgaben' : liste.type === nodes.zahlenliste ? 'zahlen' : 'punkte',
		zitat: !!ahn($from, (n) => n.type === nodes.zitat),
		ausrichtung: ausrichtungHier(state, titelfest),
		tabelle: isInTable(state),
		sprache: block.type === nodes.code ? block.attrs.sprache : null,
		verweis: link && { ziel: link.marke.attrs.ziel, text: doc.textBetween(link.von, link.bis) },
		bild: knoten?.type === nodes.bild ? { ziel: a!.ziel, text: a!.text, breite: bildbreite(a!.zusatz) } : null,
		quelle:
			knoten?.type === nodes.formel ? { was: 'formel', quelle: a!.tex, gross: a!.gross }
			: knoten?.type === nodes.quellblock ? { was: a!.art, quelle: a!.art === 'formel' ? a!.quelle.trim() : a!.quelle, gross: true }
			: knoten?.type === nodes.befehl || knoten?.type === nodes.fussnote ? { was: knoten.type.name as Quellart, quelle: a!.quelle, gross: false }
			: null,
		auswahl: empty || knoten ? '' : doc.textBetween(from, to, ' '),
		zurueck: undoDepth(state) > 0,
		vor: redoDepth(state) > 0
	};
}

/* ---------- Absätze und Listen ---------- */

const stil = (wert: Stil): Command => (state, dispatch, view) => {
	const [typ, attrs]: [NodeType, object?] =
		wert === 'text' ? [nodes.absatz] : wert === 'code' ? [nodes.code] : [nodes.ueberschrift, { stufe: Number(wert[1]) }];
	if (setBlockType(typ, attrs)(state, dispatch, view)) return true;
	// Listenpunkte beginnen immer mit Text. Für alles andere verlässt der Absatz die Liste.
	if (!view || !ahn(state.selection.$from, istListe)) return false;
	for (let i = 0; i < 10 && ahn(view.state.selection.$from, istListe); i++) {
		if (!liftListItem(nodes.listenpunkt)(view.state, view.dispatch)) break;
	}
	return setBlockType(typ, attrs)(view.state, view.dispatch, view);
};

const liste = (wert: Listenart): Command => (state, dispatch, view) => {
	const typ = wert === 'zahlen' ? nodes.zahlenliste : nodes.punktliste;
	const erledigt = wert === 'aufgaben' ? false : null;
	const { $from, $to } = state.selection;
	const drin = ahn($from, istListe);
	if (drin && drin.tiefe >= $from.depth - 2) {
		if (lage(state).liste === wert) return liftListItem(nodes.listenpunkt)(state, dispatch);
		if (!dispatch) return true;
		const tr = state.tr;
		if (drin.node.type !== typ) tr.setNodeMarkup(drin.pos, typ, { locker: drin.node.attrs.locker });
		drin.node.forEach((punkt, versatz) => {
			const pos = drin.pos + 1 + versatz;
			const betroffen = pos < $to.pos && pos + punkt.nodeSize > $from.pos;
			if (drin.node.type !== typ || betroffen) {
				tr.setNodeMarkup(pos, null, { erledigt: erledigt === null ? null : (punkt.attrs.erledigt ?? false) });
			}
		});
		dispatch(tr);
		return true;
	}
	return wrapInList(typ)(state, dispatch && ((tr: Transaction) => {
		if (erledigt !== null) {
			const [von, bis] = [tr.mapping.map($from.pos, 1), tr.mapping.map($to.pos, 1)];
			tr.doc.nodesBetween(von, bis, (n, pos) => {
				if (n.type === nodes.listenpunkt && n.attrs.erledigt === null) tr.setNodeMarkup(pos, null, { erledigt });
			});
		}
		dispatch(tr);
	}), view);
};

const zitat: Command = (state, dispatch, view) => {
	const { $from, $to } = state.selection;
	if (!ahn($from, (n) => n.type === nodes.zitat)) return wrapIn(nodes.zitat)(state, dispatch, view);
	const bereich = $from.blockRange($to, (n) => n.type === nodes.zitat);
	const ziel = bereich && liftTarget(bereich);
	if (!bereich || ziel == null) return false;
	dispatch?.(state.tr.lift(bereich, ziel).scrollIntoView());
	return true;
};

/* ---------- Ausrichtung ---------- */

const istHuelle = (n: Node) => n.type === nodes.ausrichtung;

/** Anfang aller gewählten Blöcke, die sich ausrichten lassen. Listen bleiben links, wie im PDF. */
function ausrichtbare(state: EditorState, titelfest: boolean): number[] {
	const { from, to } = state.selection;
	const aus: number[] = [];
	state.doc.nodesBetween(from, to, (n, pos, eltern) => {
		if (istHuelle(n)) return true;
		const frei = eltern!.type === nodes.doc || eltern!.type === nodes.zitat;
		const text = n.type === nodes.absatz || n.type === nodes.ueberschrift;
		if (istHuelle(eltern!) || (frei && text && !(titelfest && pos === 0))) {
			aus.push(pos);
			return false;
		}
		return !n.isTextblock;
	});
	return aus;
}

function ausrichtungHier(state: EditorState, titelfest: boolean): Ausrichtung | null {
	if (isInTable(state)) {
		const { map, table, left, top } = selectedRect(state);
		return table.nodeAt(map.map[top * map.width + left])!.attrs.ausrichtung ?? 'left';
	}
	const erster = ausrichtbare(state, titelfest)[0];
	if (erster === undefined) return null;
	const { parent } = state.doc.resolve(erster);
	return istHuelle(parent) ? parent.attrs.wert : 'left';
}

const umfang = (doc: Node, pos: number) => doc.resolve(pos).blockRange(doc.resolve(pos + doc.nodeAt(pos)!.nodeSize))!;

/** Holt einen Block aus seiner Hülle und nennt seine neue Stelle. Was davor und dahinter steht, bleibt ausgerichtet. */
function herausholen(tr: Transaction, pos: number): number {
	const $pos = tr.doc.resolve(pos);
	tr.lift(umfang(tr.doc, pos), $pos.depth - 1);
	return $pos.index() ? pos + 1 : pos - 1;
}

const ausrichtung = (wert: Ausrichtung, titelfest: boolean): Command => (state, dispatch) => {
	if (isInTable(state)) return ausrichten(wert)(state, dispatch);
	const stellen = ausrichtbare(state, titelfest);
	if (!stellen.length) return false;
	const schluss = stellen.at(-1)! + state.doc.nodeAt(stellen.at(-1)!)!.nodeSize;
	const tr = state.tr;
	// Von hinten nach vorn, dann stimmen die übrigen Stellen noch.
	for (let pos of stellen.reverse()) {
		const huelle = () => tr.doc.resolve(pos).parent;
		while (istHuelle(huelle()) && (wert === 'left' || huelle().attrs.wert !== wert)) pos = herausholen(tr, pos);
		if (wert !== 'left' && !istHuelle(huelle())) tr.wrap(umfang(tr.doc, pos), [{ type: nodes.ausrichtung, attrs: { wert } }]);
	}
	// Gleich ausgerichtete Nachbarn kommen in eine gemeinsame Hülle.
	const naehte: number[] = [];
	const [von, bis] = [tr.mapping.map(stellen.at(-1)!, -1) - 1, tr.mapping.map(schluss, 1) + 2];
	tr.doc.nodesBetween(Math.max(0, von), Math.min(bis, tr.doc.content.size), (n, pos, _, index) => {
		const davor = index ? tr.doc.resolve(pos).nodeBefore : null;
		if (istHuelle(n) && davor && istHuelle(davor) && davor.attrs.wert === n.attrs.wert) naehte.push(pos);
		return !n.isTextblock;
	});
	for (const pos of naehte.reverse()) tr.join(pos);
	dispatch?.(tr.scrollIntoView());
	return true;
};

/** Eine Trennlinie teilt Folien, das kann sie nur außerhalb der Hülle. */
export function linieHinaus(tr: Transaction): Transaction {
	const stellen: number[] = [];
	const { from, to } = tr.selection;
	tr.doc.nodesBetween(Math.max(0, from - 6), Math.min(tr.doc.content.size, to + 6), (n, pos, eltern) => {
		if (n.type === nodes.linie && istHuelle(eltern!)) stellen.push(pos);
	});
	for (const pos of stellen.reverse()) herausholen(tr, pos);
	return tr;
}

/** Enter in einem leeren Absatz verließe sonst die Hülle, und die Ausrichtung wäre weg. */
export const weiterAusgerichtet: Command = (state, dispatch, view) => {
	const { $from } = state.selection;
	return $from.depth > 1 && istHuelle($from.node(-1)) && !$from.parent.childCount && splitBlock(state, dispatch, view);
};

/* ---------- Einfügen ---------- */

const fuegeEin = (node: Node): Command => (state, dispatch) => {
	const tr = state.tr.replaceSelectionWith(node, node.isInline);
	if (!tr.docChanged) return false;
	dispatch?.(linieHinaus(tr).scrollIntoView());
	return true;
};

const bild = (ziel: string, text: string): Command => (state, dispatch, view) => {
	const s = state.selection;
	const alt = s instanceof NodeSelection && s.node.type === nodes.bild ? s.node.attrs : {};
	return fuegeEin(nodes.bild.create({ ...alt, ziel, text }))(state, dispatch, view);
};

/** Ändert nur die Größe, andere Angaben in der Klammer bleiben. Leer: Originalgröße. */
const breite = (wert: string): Command => (state, dispatch) => {
	const s = state.selection;
	if (!(s instanceof NodeSelection) || s.node.type !== nodes.bild) return false;
	const rest = s.node.attrs.zusatz.slice(1, -1).replace(/(^|\s)(?:width|height)=(?:"[^"]*"|'[^']*'|\S+)/g, '').trim();
	const angaben = [rest, wert && `width=${wert}`].filter(Boolean).join(' ');
	const tr = state.tr.setNodeAttribute(s.from, 'zusatz', angaben && `{${angaben}}`);
	dispatch?.(tr.setSelection(NodeSelection.create(tr.doc, s.from)));
	return true;
};

const verweis = (ziel: string, text: string): Command => (state, dispatch) => {
	const marke = marks.verweis.create({ ziel });
	const { from, to, empty } = state.selection;
	const da = linkbereich(state);
	const tr = state.tr;
	if (da && (empty || (from >= da.von && to <= da.bis))) {
		if (text && text !== state.doc.textBetween(da.von, da.bis)) {
			const rest = (state.doc.nodeAt(da.von)?.marks ?? []).filter((m) => m.type !== marks.verweis);
			tr.replaceWith(da.von, da.bis, schema.text(text, marke.addToSet(rest)));
		} else tr.removeMark(da.von, da.bis, marks.verweis).addMark(da.von, da.bis, marke);
	} else if (empty || (text && text !== state.doc.textBetween(from, to, ' '))) {
		tr.replaceSelectionWith(schema.text(text || ziel, marke.addToSet(state.selection.$from.marks())), false);
	} else tr.addMark(from, to, marke);
	dispatch?.(tr.scrollIntoView());
	return true;
};

const verweisWeg: Command = (state, dispatch) => {
	const da = linkbereich(state);
	if (!da) return false;
	dispatch?.(state.tr.removeMark(da.von, da.bis, marks.verweis));
	return true;
};

const tabelle = (spalten: number, zeilen: number): Command => (state, dispatch) => {
	const reihe = (typ: NodeType) =>
		nodes.table_row.create(null, Array.from({ length: spalten }, () => typ.create(null, nodes.absatz.create())));
	const node = nodes.table.create(null, Array.from({ length: zeilen }, (_, i) => reihe(i ? nodes.table_cell : nodes.table_header)));
	const start = state.selection.from;
	const tr = state.tr.replaceSelectionWith(node);
	let innen = -1;
	tr.doc.nodesBetween(Math.max(0, start - 1), Math.min(tr.doc.content.size, start + node.nodeSize), (n, pos) => {
		if (innen < 0 && n.type === nodes.table && pos >= start - 1) innen = pos;
		return innen < 0;
	});
	if (innen < 0) return false;
	dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(innen + 3))).scrollIntoView());
	return true;
};

/** Verweis im Text, Text dazu am Ende. Die Schreibmarke springt dorthin. */
const fussnote: Command = (state, dispatch) => {
	const vergeben = new Set<string>();
	state.doc.descendants((n) => {
		if (n.type === nodes.fussnotentext) vergeben.add(String(n.attrs.marke));
		if (n.type === nodes.fussnote) vergeben.add(n.attrs.quelle.slice(2, -1));
		if (n.type === nodes.quellblock) for (const t of n.attrs.quelle.matchAll(/^\[\^([^\]\s]+)\]:/gm)) vergeben.add(t[1]);
	});
	let nummer = 1;
	while (vergeben.has(String(nummer))) nummer++;
	const { $to } = state.selection;
	if (!$to.parent.inlineContent || $to.parent.type === nodes.code || $to.parent.type === nodes.fussnotentext) return false;
	const tr = state.tr.insert($to.pos, nodes.fussnote.create({ quelle: `[^${nummer}]` }));
	let ende = tr.doc.content.size;
	const letzter = tr.doc.lastChild!;
	if (letzter.type === nodes.absatz && !letzter.childCount && tr.doc.childCount > 1) ende -= letzter.nodeSize;
	tr.insert(ende, nodes.fussnotentext.create({ marke: String(nummer) }));
	dispatch?.(tr.setSelection(TextSelection.create(tr.doc, ende + 1)).scrollIntoView());
	return true;
};

const quelle = (was: Quellart, text: string, gross: boolean): Command => (state, dispatch, view) => {
	// Leerzeilen beenden in Markdown jede Formel.
	const tex = text.trim().replace(/\n\s*\n+/g, '\n');
	const s = state.selection;
	const da = s instanceof NodeSelection ? s.node : null;
	if (!text.trim()) return false;
	let neu: Node;
	if (was === 'formel') {
		if (gross && !da?.isInline) neu = nodes.quellblock.create({ art: 'formel', quelle: `\n${tex}\n` });
		else neu = nodes.formel.create({ tex: tex.replace(/\n/g, ' '), gross });
	} else if (was === 'befehl' || was === 'fussnote') neu = nodes[was].create({ quelle: text.trim().replace(/\n/g, ' ') });
	else neu = nodes.quellblock.create({ art: was, quelle: text.replace(/^\n+|\s+$/g, '') });
	if (da && da.isInline === neu.isInline && s instanceof NodeSelection) {
		const tr = state.tr.replaceWith(s.from, s.to, neu);
		dispatch?.(tr.setSelection(NodeSelection.create(tr.doc, s.from)));
		return true;
	}
	return fuegeEin(neu)(state, dispatch, view);
};

const ausrichten = (wert: string): Command => (state, dispatch) => {
	if (!isInTable(state)) return false;
	const { map, tableStart, table, left, right } = selectedRect(state);
	const tr = state.tr;
	// Markdown kennt die Ausrichtung nur für ganze Spalten.
	for (const pos of map.cellsInRect({ left, right, top: 0, bottom: map.height })) {
		tr.setNodeMarkup(tableStart + pos, null, { ...table.nodeAt(pos)!.attrs, ausrichtung: wert });
	}
	dispatch?.(tr);
	return true;
};

/** Bleibt nur die Kopfzeile oder eine Spalte, geht mit ihr die ganze Tabelle. */
const loesche = (was: 'zeile' | 'spalte'): Command => (state, dispatch) => {
	if (!isInTable(state)) return false;
	const r = selectedRect(state);
	const alles = was === 'zeile' ? r.bottom - r.top >= r.map.height : r.right - r.left >= r.map.width;
	return (alles ? deleteTable : was === 'zeile' ? deleteRow : deleteColumn)(state, dispatch);
};

/** Die erste Zeile ist in Markdown immer der Kopf, also darüber nichts einfügen, was keiner ist. */
const zeileDavor: Command = (state, dispatch) => {
	if (!isInTable(state)) return false;
	return (selectedRect(state).top === 0 ? addRowAfter : addRowBefore)(state, dispatch);
};

const TABELLE: Record<Tabellenbefehl, Command> = {
	zeileDavor, zeileDanach: addRowAfter, spalteDavor: addColumnBefore, spalteDanach: addColumnAfter,
	zeileWeg: loesche('zeile'), spalteWeg: loesche('spalte'), tabelleWeg: deleteTable,
	links: ausrichten('left'), mitte: ausrichten('center'), rechts: ausrichten('right')
};

export const sprache = (wert: string): Command => (state, dispatch) => {
	const da = ahn(state.selection.$from, (n) => n.type === nodes.code);
	if (!da) return false;
	dispatch?.(state.tr.setNodeMarkup(da.pos, null, { sprache: wert.replace(/[`\s]/g, '') }));
	return true;
};

/** Enter in einer Tabelle: eine Zeile tiefer, am Ende kommt eine neue dazu. */
export const zelleDarunter: Command = (state, dispatch, view) => {
	if (!isInTable(state) || !view) return false;
	const vorher = selectedRect(state);
	if (vorher.bottom === vorher.map.height) addRowAfter(view.state, view.dispatch);
	const { map, tableStart } = selectedRect(view.state);
	const ziel = tableStart + map.map[vorher.bottom * map.width + vorher.left] + 1;
	view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(ziel))).scrollIntoView());
	return true;
};

export function befehl(a: Auftrag, titelfest = false): Command {
	switch (a.art) {
		case 'zurueck': return undo;
		case 'vor': return redo;
		case 'zitat': return zitat;
		case 'linie': return fuegeEin(nodes.linie.create());
		case 'fussnote': return fussnote;
		case 'einruecken': return sinkListItem(nodes.listenpunkt);
		case 'ausruecken': return liftListItem(nodes.listenpunkt);
		case 'verweisWeg': return verweisWeg;
		case 'zeichen': return toggleMark(marks[a.wert]);
		case 'stil': return stil(a.wert);
		case 'liste': return liste(a.wert);
		case 'ausrichtung': return ausrichtung(a.wert, titelfest);
		case 'tabellenbefehl': return TABELLE[a.wert];
		case 'sprache': return sprache(a.wert);
		case 'verweis': return verweis(a.ziel, a.text);
		case 'bild': return bild(a.ziel, a.text);
		case 'breite': return breite(a.wert);
		case 'tabelle': return tabelle(a.spalten, a.zeilen);
		case 'quelle': return quelle(a.was, a.quelle, a.gross);
	}
}
