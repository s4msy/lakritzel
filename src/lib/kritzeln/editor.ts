import { baseKeymap, chainCommands, exitCode } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { history, redo, undo } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice, type MarkType, type Node } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem } from 'prosemirror-schema-list';
import { EditorState, Plugin, Selection, TextSelection, type Command } from 'prosemirror-state';
import { goToNextCell, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { bilderAus } from '#lib/bild.ts';
import { adresse, ansichten, type Umstand } from './ansichten.ts';
import { befehl, linieHinaus, weiterAusgerichtet, zelleDarunter } from './befehle.ts';
import { fundstellen } from './fundstellen.ts';
import { lesen } from './lesen.ts';
import { notizwahl } from './notizwahl.ts';
import { schema } from './schema.ts';
import { schreiben, Vorlage } from './schreiben.ts';
import { vergleicher } from './vergleich.ts';
import type { Vergleich } from '#lib/vergleich.ts';

const { nodes, marks } = schema;

/* ---------- Tasten und Kürzel beim Tippen ---------- */

const umbruch: Command = (state, dispatch) => {
	const { $from } = state.selection;
	if ($from.parent.type !== nodes.absatz || $from.node(-1).type.spec.tableRole) return false;
	dispatch?.(state.tr.replaceSelectionWith(nodes.umbruch.create()).scrollIntoView());
	return true;
};

const teilen: Command = (state, dispatch, view) => {
	const aufgabe = state.selection.$from.node(-1)?.attrs.erledigt;
	return splitListItem(nodes.listenpunkt, { erledigt: aufgabe == null ? null : false })(state, dispatch, view);
};

const tasten = (speichern: () => void, verweis: () => void) =>
	keymap({
		'Mod-s': () => (speichern(), true),
		'Mod-k': () => (verweis(), true),
		'Mod-z': undo,
		'Mod-y': redo,
		'Mod-Shift-z': redo,
		'Mod-b': befehl({ art: 'zeichen', wert: 'fett' }),
		'Mod-i': befehl({ art: 'zeichen', wert: 'kursiv' }),
		'Mod-e': befehl({ art: 'zeichen', wert: 'codestueck' }),
		Enter: chainCommands(zelleDarunter, teilen, weiterAusgerichtet),
		'Shift-Enter': chainCommands(exitCode, umbruch),
		'Mod-Enter': chainCommands(exitCode, umbruch),
		Backspace: undoInputRule,
		Tab: chainCommands(goToNextCell(1), sinkListItem(nodes.listenpunkt)),
		'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(nodes.listenpunkt))
	});

function auszeichnung(muster: RegExp, typ: MarkType): InputRule {
	return new InputRule(muster, (state, treffer, von, bis) => {
		const [ganz, davor, innen] = treffer;
		const start = von + davor.length;
		if (state.doc.rangeHasMark(start, bis, marks.codestueck)) return null;
		const tr = state.tr;
		const zeichen = (ganz.length - davor.length - innen.length) / 2;
		// Das letzte Zeichen des Musters steht noch nicht im Dokument.
		tr.delete(start + zeichen + innen.length, bis).delete(start, start + zeichen);
		return tr.addMark(start, start + innen.length, typ.create()).removeStoredMark(typ);
	});
}

const kuerzel = inputRules({
	rules: [
		textblockTypeInputRule(/^(#{1,6})\s$/, nodes.ueberschrift, (t) => ({ stufe: t[1].length })),
		textblockTypeInputRule(/^```(\w*)\s$/, nodes.code, (t) => ({ sprache: t[1] })),
		wrappingInputRule(/^\s*>\s$/, nodes.zitat),
		wrappingInputRule(/^\s*([-+*])\s$/, nodes.punktliste, (t) => ({ marke: t[1] })),
		wrappingInputRule(
			/^(\d{1,9})([.)])\s$/,
			nodes.zahlenliste,
			(t) => ({ start: Number(t[1]), marke: t[2] }),
			(t, n) => n.childCount + n.attrs.start === Number(t[1])
		),
		new InputRule(/^\[([ xX]?)\]\s$/, (state, t, von, bis) => {
			const $von = state.doc.resolve(von);
			if ($von.node(-1).type !== nodes.listenpunkt) return null;
			return state.tr.delete(von, bis).setNodeAttribute($von.before(-1), 'erledigt', /x/i.test(t[1]));
		}),
		new InputRule(/^(?:---|\*\*\*)$/, (state, _, von) => {
			const $von = state.doc.resolve(von);
			if ($von.parent.type !== nodes.absatz || ($von.depth !== 1 && $von.node(-1).type !== nodes.ausrichtung)) return null;
			const tr = state.tr.replaceWith($von.before(), $von.after(), [nodes.linie.create(), nodes.absatz.create()]);
			return linieHinaus(tr.setSelection(TextSelection.create(tr.doc, $von.before() + 2)));
		}),
		auszeichnung(/(^|[^*])\*\*([^\s*](?:[^*]*[^\s*])?)\*\*$/, marks.fett),
		auszeichnung(/(^|[^*\w])\*([^\s*](?:[^*]*[^\s*])?)\*$/, marks.kursiv),
		auszeichnung(/(^|[^~])~~([^\s~](?:[^~]*[^\s~])?)~~$/, marks.durchgestrichen),
		auszeichnung(/(^|[^`])`([^`]+)`$/, marks.codestueck),
		new InputRule(/(^|[^\\$\d])\$([^\s$](?:[^$]*[^\s$])?)\$$/, (state, t, von, bis) =>
			state.tr.replaceWith(von + t[1].length, bis, nodes.formel.create({ tex: t[2] }))
		)
	]
});

/* ---------- Anzeige ---------- */

/** Weiche Umbrüche der Datei erscheinen wie im PDF als Leerzeichen. */
function verzieren(doc: Node): DecorationSet {
	const alle: Decoration[] = [];
	doc.descendants((n, pos, eltern) => {
		if (n.type === nodes.code) return false;
		if (n.isText && eltern?.type !== nodes.code) {
			for (let i = n.text!.indexOf('\n'); i >= 0; i = n.text!.indexOf('\n', i + 1)) {
				alle.push(Decoration.inline(pos + i, pos + i + 1, { class: 'weich' }));
			}
		}
	});
	const leer = doc.childCount === 1 && doc.firstChild!.type === nodes.absatz && !doc.firstChild!.childCount;
	if (leer) alle.push(Decoration.node(0, 2, { class: 'leer', 'data-hinweis': 'Schreib einfach los …' }));
	return DecorationSet.create(doc, alle);
}

const verzierung: Plugin<DecorationSet> = new Plugin<DecorationSet>({
	state: { init: (_, s) => verzieren(s.doc), apply: (tr, alt) => (tr.docChanged ? verzieren(tr.doc) : alt) },
	props: { decorations: (s) => verzierung.getState(s) }
});

/** Hinter Tabellen, Code und Listen bleibt immer Platz zum Weiterschreiben. Leere Absätze landen nicht in der Datei. */
const mitSchluss = (doc: Node) =>
	doc.lastChild?.type === nodes.absatz ? doc : doc.copy(doc.content.addToEnd(nodes.absatz.create()));

const schluss = new Plugin({
	appendTransaction: (_, __, s) =>
		s.doc.lastChild?.type === nodes.absatz
			? null
			: s.tr.insert(s.doc.content.size, nodes.absatz.create()).setMeta('addToHistory', false)
});

/* ---------- Zwischenablage ---------- */

function ohneUmbrueche(inhalt: Fragment): Fragment {
	const kinder: Node[] = [];
	inhalt.forEach((n) => {
		if (n.type === nodes.code) kinder.push(n);
		else if (n.isText) kinder.push(schema.text(n.text!.replace(/\s*\n\s*/g, ' '), n.marks));
		else kinder.push(n.copy(ohneUmbrueche(n.content)));
	});
	return Fragment.from(kinder);
}

/** Zellen aus Word und Webseiten enthalten oft Absätze, Markdown-Zellen nur eine Zeile. */
function zellenGlaetten(html: string): string {
	if (!/<t[dh]\b/i.test(html) || html.includes('data-pm-slice')) return html;
	const doc = new DOMParser().parseFromString(html, 'text/html');
	for (const e of doc.querySelectorAll(':is(td, th) :is(p, div, li, ul, ol, h1, h2, h3, h4, h5, h6, blockquote, pre)')) {
		e.replaceWith(...e.childNodes, ' ');
	}
	return doc.body.innerHTML;
}

/* ---------- Editor ---------- */

export interface Rueckrufe {
	beiAenderung: (text: string) => void;
	beiLage: (state: EditorState) => void;
	beiSpeichern: () => void;
	beiVerweis: () => void;
	/** Doppelklick auf Formel, Bild, Diagramm oder unverändertes Markdown */
	beiBearbeiten: () => void;
	beiOeffnen: (ziel: { url: string; notiz: boolean }) => void;
	beiFokus: () => void;
	beiBildern: (bilder: File[]) => void;
	/** Notizen zur Auswahl hinter `[[`, `null`: keine Auswahl */
	vorschlaege: (eingabe: string) => string[] | null;
}

export class Kritzelblatt {
	readonly view: EditorView;
	#vorlage: Vorlage;
	#zeilen: number[] = [];
	#anzahl = 1;
	#still = false;
	#umstand: Umstand;
	#plugins: Plugin[];
	#vergleicher = vergleicher();
	#fundstellen = fundstellen();

	constructor(halter: HTMLElement, u: Omit<Umstand, 'neuZeichnen'>, r: Rueckrufe, nurLesen = false) {
		this.#umstand = { ...u, neuZeichnen: new Set() };
		this.#plugins = [
			notizwahl({ pfad: u.pfad, vorschlaege: r.vorschlaege }), kuerzel, tasten(r.beiSpeichern, r.beiVerweis), keymap(baseKeymap), tableEditing(), history(), dropCursor({ class: 'einfuegemarke' }), gapCursor(), verzierung, schluss, this.#vergleicher.plugin, this.#fundstellen.plugin
		];
		const { doc, herkunft } = lesen('');
		this.#vorlage = new Vorlage(herkunft, doc);
		this.view = new EditorView(halter, {
			state: EditorState.create({ doc, plugins: this.#plugins }),
			nodeViews: ansichten(this.#umstand),
			editable: () => !nurLesen,
			attributes: { ...(nurLesen ? { role: 'document' } : { role: 'textbox', 'aria-multiline': 'true' }), 'aria-label': 'Notiz', lang: 'de', spellcheck: 'true', class: 'blatt' },
			dispatchTransaction: (tr) => {
				this.view.updateState(this.view.state.apply(tr));
				if (tr.docChanged && !this.#still) {
					const { text, zeilen } = schreiben(this.view.state.doc, this.#vorlage);
					this.#zeilen = zeilen;
					this.#anzahl = text.split('\n').length;
					r.beiAenderung(text);
				}
				r.beiLage(this.view.state);
			},
			handleDOMEvents: {
				focus: () => (r.beiFokus(), false),
				// Sonst folgt SvelteKit dem Weg aus der Datei, den es als Seite nicht gibt. Links öffnet handleClick.
				click: (_, e) => {
					if (e.target instanceof Element && e.target.closest('a')) e.preventDefault();
					return false;
				}
			},
			handleClick: (_, __, e) => {
				const ziel = e.target instanceof Element && e.button === 0 && !e.shiftKey ? e.target.closest('a')?.getAttribute('href') : null;
				if (!ziel) return false;
				const wohin = adresse(u.pfad(), ziel, u.dateien());
				// Zwischen Notizen genügt ein Klick. Andere Links öffnen sich beim Schreiben nur mit Strg.
				if (!wohin.notiz && !nurLesen && !e.ctrlKey && !e.metaKey) return false;
				r.beiOeffnen(wohin);
				return true;
			},
			handleDoubleClickOn: (_, __, node, ___, ____, direkt) => {
				if (nurLesen || !direkt || !['formel', 'quellblock', 'bild', 'befehl', 'fussnote'].includes(node.type.name)) return false;
				r.beiBearbeiten();
				return true;
			},
			handlePaste: (_, e) => {
				const bilder = bilderAus(e.clipboardData);
				if (bilder.length) r.beiBildern(bilder);
				return bilder.length > 0;
			},
			handleDrop: (view, e, _, eigenes) => {
				// Auch andere Dateien abfangen, sonst verlässt der Browser die Seite und öffnet sie.
				if (eigenes || !e.dataTransfer?.files.length) return false;
				e.preventDefault();
				const pos = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos;
				if (pos !== undefined) view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(pos))));
				r.beiBildern([...e.dataTransfer.files]);
				return true;
			},
			transformPastedHTML: zellenGlaetten,
			transformPasted: (s) => new Slice(ohneUmbrueche(s.content), s.openStart, s.openEnd),
			// Eingefügter Text darf Markdown sein.
			clipboardTextParser: (text, $ort, plain) => {
				if (plain || $ort.parent.type === nodes.code) return null as unknown as Slice;
				const { content } = lesen(text.replace(/\r\n?/g, '\n')).doc;
				const offen = content.childCount === 1 && content.firstChild!.type === nodes.absatz ? 1 : 0;
				return new Slice(content, offen, offen);
			}
		});
	}

	/** Lädt eine andere Notiz, mit frischer Rückgängig-Liste. */
	laden(text: string) {
		const { doc, herkunft } = lesen(text);
		const state = EditorState.create({ doc: mitSchluss(doc), plugins: this.#plugins });
		this.view.updateState(state);
		this.#merke(herkunft, text);
		this.#vergleicher.rechne(this.view);
	}

	/** Übernimmt eine neuere Fassung derselben Notiz und hält die Schreibmarke. */
	aktualisieren(text: string) {
		const { doc: roh, herkunft } = lesen(text);
		const doc = mitSchluss(roh);
		const alt = this.view.state.doc;
		const von = alt.content.findDiffStart(doc.content);
		if (von !== null) {
			let { a, b } = alt.content.findDiffEnd(doc.content)!;
			const zuviel = von - Math.min(a, b);
			if (zuviel > 0) {
				a += zuviel;
				b += zuviel;
			}
			let tr = this.view.state.tr.replace(von, a, doc.slice(von, b));
			if (!tr.doc.eq(doc)) tr = this.view.state.tr.replaceWith(0, alt.content.size, doc.content);
			this.#still = true;
			this.view.dispatch(tr.setMeta('addToHistory', false));
			this.#still = false;
		}
		this.#merke(herkunft, text);
	}

	/** Hebt Änderungen gegenüber einer anderen Fassung hervor. Null schaltet das ab. */
	vergleichen(v: Vergleich | null) {
		this.#vergleicher.setze(this.view, v);
	}

	/** Hebt Suchtreffer hervor und liefert die Höhe des Treffers, der einer Quellzeile am nächsten ist. */
	finden(muster: RegExp, zeile: number): number | null {
		return this.#fundstellen.zeige(this.view, muster, this.hoehe(zeile));
	}

	fundeWeg() {
		this.#fundstellen.weg(this.view);
	}

	#merke(herkunft: ReturnType<typeof lesen>['herkunft'], text: string) {
		this.#anzahl = text.split('\n').length;
		this.#vorlage = new Vorlage(herkunft, this.view.state.doc);
		this.#zeilen = herkunft.bloecke.map((b) => b.zeile);
	}

	/** Paare aus Quellzeile und Höhe im Fenster, von oben nach unten. Dazwischen wird gemittelt. */
	#marken(): [zeile: number, y: number][] {
		const { doc } = this.view.state;
		const marken: [number, number][] = [];
		let pos = 0;
		for (let i = 0; i < doc.childCount; i++) {
			const dom = this.view.nodeDOM(pos);
			pos += doc.child(i).nodeSize;
			const zeile = this.#zeilen[i];
			if (zeile === undefined || !(dom instanceof HTMLElement)) continue;
			if (!marken.length || zeile > marken.at(-1)![0]) marken.push([zeile, dom.getBoundingClientRect().top]);
		}
		const letztes = this.view.dom.lastElementChild;
		if (letztes) marken.push([Math.max(this.#anzahl, (marken.at(-1)?.[0] ?? 0) + 1), letztes.getBoundingClientRect().bottom]);
		return marken;
	}

	#mitteln(von: 0 | 1, wert: number): number {
		const marken = this.#marken();
		const nach = von ? 0 : 1;
		let i = marken.findIndex((m) => m[von] > wert);
		if (i < 0) i = marken.length - 1;
		const a = marken[Math.max(0, i - 1)];
		const b = marken[i];
		if (!b || a === b || b[von] === a[von]) return b?.[nach] ?? 0;
		return a[nach] + Math.min(1, (wert - a[von]) / (b[von] - a[von])) * (b[nach] - a[nach]);
	}

	/** Höhe im Fenster, auf der eine Quellzeile steht. */
	hoehe = (zeile: number) => this.#mitteln(0, zeile);
	/** Quellzeile, die auf einer Höhe im Fenster steht. */
	zeile = (y: number) => this.#mitteln(1, y);

	/** Schreibmarke ans Ende, etwa nach einem Klick unter den Text. */
	ansEnde() {
		const { state } = this.view;
		this.view.dispatch(state.tr.setSelection(Selection.atEnd(state.doc)));
		this.view.focus();
	}

	neuZeichnen() {
		for (const f of this.#umstand.neuZeichnen) f();
	}
}
