import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { AUSWAHL, notizname, ordnerVon } from '#lib/verknuepfung.ts';
import { verweisZu } from './dialog.ts';
import { schema } from './schema.ts';

const { nodes, marks } = schema;

export interface Notizquelle {
	pfad: () => string;
	/** Passende Notizen. `null`, wenn es hier nichts zu verknüpfen gibt, etwa bei Gästen. */
	vorschlaege: (eingabe: string) => string[] | null;
}

interface Wahl {
	/** Stelle der ersten eckigen Klammer */
	von: number;
	bis: number;
	treffer: string[];
	aktiv: number;
}

interface Stand {
	wahl: Wahl | null;
	/** Mit Escape geschlossen. Gilt, bis dort keine Klammern mehr stehen. */
	zu: number | null;
}

const schluessel = new PluginKey<Stand>('notizwahl');
const ID = 'notizwahl';

function offen(state: EditorState): { von: number; bis: number; eingabe: string } | null {
	const { $from, empty } = state.selection;
	if (!empty || !$from.parent.isTextblock || $from.parent.type === nodes.code || marks.codestueck.isInSet($from.marks())) return null;
	const davor = $from.parent.textBetween(Math.max(0, $from.parentOffset - 90), $from.parentOffset, null, '\ufffc');
	const m = AUSWAHL.exec(davor);
	return m && { von: $from.pos - m[0].length, bis: $from.pos, eingabe: m[1] };
}

/** Ersetzt `[[…` durch einen gewöhnlichen Link zur Notiz. */
function einsetzen(view: EditorView, pfad: string, notiz: string) {
	const wahl = schluessel.getState(view.state)?.wahl;
	if (!wahl) return;
	const { state } = view;
	const $bis = state.doc.resolve(wahl.bis);
	// Wer die Klammern schon geschlossen hat, soll sie nicht übrig behalten.
	const danach = $bis.parent.textBetween($bis.parentOffset, Math.min($bis.parent.content.size, $bis.parentOffset + 2), null, '\ufffc');
	const bis = wahl.bis + (danach === ']]' ? 2 : 0);
	const marke = marks.verweis.create({ ziel: verweisZu(pfad, notiz) });
	const tr = state.tr.replaceWith(wahl.von, bis, schema.text(notizname(notiz), marke.addToSet($bis.marks())));
	view.dispatch(tr.removeStoredMark(marks.verweis).scrollIntoView());
	view.focus();
}

/** Die Liste hängt neben dem Text, nicht darin. Sie zeigt nur, was im Zustand steht. */
class Liste {
	readonly #dom = document.createElement('div');
	readonly #q: Notizquelle;
	readonly #view: EditorView;
	#gezeigt: Wahl | null = null;
	readonly #ruecken = () => this.#lege();

	constructor(view: EditorView, q: Notizquelle) {
		this.#view = view;
		this.#q = q;
		const d = this.#dom;
		d.id = ID;
		d.className = 'notizwahl';
		d.popover = 'manual';
		d.role = 'listbox';
		d.ariaLabel = 'Notiz verknüpfen';
		// Der Text behält die Schreibmarke, sonst ginge am Handy die Tastatur zu.
		d.addEventListener('mousedown', (e) => e.preventDefault());
		d.addEventListener('pointerdown', (e) => e.stopPropagation());
		d.addEventListener('click', (e) => {
			const nr = (e.target as Element).closest<HTMLElement>('[role=option]')?.dataset.nr;
			const notiz = nr && this.#gezeigt?.treffer[Number(nr)];
			if (notiz) einsetzen(view, q.pfad(), notiz);
		});
		view.dom.parentElement?.append(d);
		addEventListener('scroll', this.#ruecken, true);
		addEventListener('resize', this.#ruecken);
		window.visualViewport?.addEventListener('resize', this.#ruecken);
	}

	update() {
		const wahl = this.#view.hasFocus() ? (schluessel.getState(this.#view.state)?.wahl ?? null) : null;
		if (wahl === this.#gezeigt) return;
		const neu = wahl?.treffer.join('\n') !== this.#gezeigt?.treffer.join('\n') || !this.#gezeigt;
		this.#gezeigt = wahl;
		if (!wahl) return this.#dom.hidePopover();
		if (neu) this.#fuelle(wahl.treffer);
		this.#dom.querySelectorAll('[role=option]').forEach((o, i) => {
			o.ariaSelected = String(i === wahl.aktiv);
			if (i === wahl.aktiv) o.scrollIntoView({ block: 'nearest' });
		});
		this.#dom.showPopover();
		this.#lege();
	}

	#fuelle(treffer: string[]) {
		const zeile = (text: string, klasse: string) => {
			const s = document.createElement('span');
			s.className = klasse;
			s.textContent = text;
			return s;
		};
		this.#dom.replaceChildren(
			...treffer.map((p, i) => {
				const o = document.createElement('div');
				o.role = 'option';
				o.id = `${ID}-${i}`;
				o.dataset.nr = String(i);
				o.append(zeile(notizname(p), 'name'));
				if (ordnerVon(p)) o.append(zeile(ordnerVon(p), 'ordner'));
				return o;
			}),
			...(treffer.length ? [] : [zeile('Keine Notiz gefunden', 'ordner')])
		);
		this.#dom.scrollTop = 0;
	}

	/** Unter die Zeile, oder darüber, wenn unten die Tastatur oder der Rand im Weg ist. */
	#lege() {
		const w = this.#gezeigt;
		if (!w) return;
		const ort = this.#view.coordsAtPos(w.von);
		const sicht = window.visualViewport;
		const [oben, unten] = [sicht?.offsetTop ?? 0, (sicht?.offsetTop ?? 0) + (sicht?.height ?? innerHeight)];
		const { style } = this.#dom;
		const [druber, drunter] = [ort.top - oben - 12, unten - ort.bottom - 12];
		style.maxHeight = '';
		const hoehe = this.#dom.offsetHeight;
		const hinauf = drunter < hoehe && druber > drunter;
		style.maxHeight = `${Math.max(60, Math.min(hoehe, hinauf ? druber : drunter))}px`;
		style.left = `${Math.max(8, Math.min(ort.left, innerWidth - this.#dom.offsetWidth - 8))}px`;
		style.top = `${hinauf ? ort.top - this.#dom.offsetHeight - 6 : ort.bottom + 6}px`;
	}

	destroy() {
		removeEventListener('scroll', this.#ruecken, true);
		removeEventListener('resize', this.#ruecken);
		window.visualViewport?.removeEventListener('resize', this.#ruecken);
		this.#dom.remove();
	}
}

/** Wer `[[` tippt, wählt eine Notiz aus und bekommt einen Link zu ihr. */
export function notizwahl(q: Notizquelle): Plugin<Stand> {
	return new Plugin<Stand>({
		key: schluessel,
		state: {
			init: () => ({ wahl: null, zu: null }),
			apply(tr, alt, _, state) {
				const befehl = tr.getMeta(schluessel) as { zu: true } | { aktiv: number } | undefined;
				if (befehl && alt.wahl) {
					return 'zu' in befehl ? { wahl: null, zu: alt.wahl.von } : { ...alt, wahl: { ...alt.wahl, aktiv: befehl.aktiv } };
				}
				if (!tr.docChanged && !tr.selectionSet) return alt;
				const hier = offen(state);
				if (!hier) return { wahl: null, zu: null };
				if (alt.zu !== null && tr.mapping.map(alt.zu, -1) === hier.von) return { wahl: null, zu: hier.von };
				// Erst beim Tippen, nicht schon beim Klick auf alte Klammern.
				if (!tr.docChanged && !alt.wahl) return alt;
				const treffer = q.vorschlaege(hier.eingabe);
				return { wahl: treffer && { von: hier.von, bis: hier.bis, treffer, aktiv: 0 }, zu: null };
			}
		},
		props: {
			handleKeyDown(view, e) {
				const wahl = schluessel.getState(view.state)?.wahl;
				if (!wahl || e.ctrlKey || e.metaKey || e.altKey) return false;
				if (e.key === 'Escape') {
					view.dispatch(view.state.tr.setMeta(schluessel, { zu: true }));
					return true;
				}
				const n = wahl.treffer.length;
				if (!n) return false;
				if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
					view.dispatch(view.state.tr.setMeta(schluessel, { aktiv: (wahl.aktiv + (e.key === 'ArrowDown' ? 1 : n - 1)) % n }));
					return true;
				}
				if ((e.key !== 'Enter' && e.key !== 'Tab') || e.shiftKey) return false;
				einsetzen(view, q.pfad(), wahl.treffer[wahl.aktiv]);
				return true;
			},
			handleDOMEvents: {
				blur: (view) => {
					if (schluessel.getState(view.state)?.wahl) view.dispatch(view.state.tr.setMeta(schluessel, { zu: true }));
					return false;
				}
			},
			attributes: (state): Record<string, string> => {
				const wahl = schluessel.getState(state)?.wahl;
				return wahl?.treffer.length ? { 'aria-controls': ID, 'aria-activedescendant': `${ID}-${wahl.aktiv}` } : {};
			}
		},
		view: (view) => new Liste(view, q)
	});
}
