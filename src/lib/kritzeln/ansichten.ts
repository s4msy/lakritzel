import type { Node } from 'prosemirror-model';
import type { EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view';
import { zeichneDiagramme } from '#lib/diagramme.ts';
import { alsUrl, formel, relativ } from '#lib/markdown.ts';

export interface Umstand {
	pfad: () => string;
	dunkel: () => boolean;
	/** Zeichnungen, die vom Farbschema abhängen */
	neuZeichnen: Set<() => void>;
}

const el = <K extends keyof HTMLElementTagNameMap>(name: K, klasse = '', text = '') => {
	const e = document.createElement(name);
	if (klasse) e.className = klasse;
	if (text) e.textContent = text;
	return e;
};

/** Adresse eines Links oder Bildes, wie der Browser sie braucht. */
export function adresse(pfad: string, ziel: string): { url: string; notiz: boolean } {
	const lokal = relativ(pfad, ziel);
	if (lokal === null) return { url: ziel, notiz: false };
	if (lokal.toLowerCase().endsWith('.md')) return { url: `/?notiz=${encodeURIComponent(lokal)}`, notiz: true };
	return { url: `/files/${alsUrl(lokal)}`, notiz: false };
}

/* ---------- Ansichten ---------- */

/** Ansicht ohne eigenen Schreibbereich, die sich aus den Attributen zeichnet. */
function gezeichnet(dom: HTMLElement, node: Node, zeichne: (n: Node) => void): NodeView {
	zeichne(node);
	return {
		dom,
		update(neu) {
			if (neu.type !== node.type) return false;
			if (!neu.sameMarkup(node)) zeichne(neu);
			node = neu;
			return true;
		},
		ignoreMutation: () => true
	};
}

export function ansichten(u: Umstand): Record<string, NodeViewConstructor> {
	return {
		bild(node) {
			const img = el('img');
			img.loading = 'lazy';
			return gezeichnet(img, node, (n) => {
				img.src = adresse(u.pfad(), n.attrs.ziel).url;
				img.alt = n.attrs.text;
				img.title = n.attrs.titel;
				img.style.width = /\bwidth=["']?(\d+(?:\.\d+)?(?:%|px|cm|mm|in|pt|em))/.exec(n.attrs.zusatz)?.[1] ?? '';
			});
		},
		formel(node) {
			const span = el('span', 'formel');
			return gezeichnet(span, node, (n) => (span.innerHTML = formel(n.attrs.tex, n.attrs.gross)));
		},
		quellblock(node) {
			const div = el('div');
			let aktuell = node;
			const zeichne = (n: Node) => {
				aktuell = n;
				const { art, quelle } = n.attrs;
				div.className = `quellblock ${art}`;
				div.removeAttribute('title');
				if (art === 'formel') return void (div.innerHTML = formel(quelle, true));
				div.replaceChildren(el('pre', art === 'diagramm' ? 'mermaid-quelle' : '', quelle));
				if (art === 'roh') div.title = 'Bleibt als Markdown oder LaTeX erhalten. Doppelklick zum Bearbeiten.';
				// Beim ersten Mal hängt das Element noch nicht im Dokument.
				else requestAnimationFrame(() => void zeichneDiagramme(div, u.dunkel()));
			};
			const nochmal = () => void (aktuell.attrs.art === 'diagramm' && zeichne(aktuell));
			u.neuZeichnen.add(nochmal);
			return { ...gezeichnet(div, node, zeichne), destroy: () => void u.neuZeichnen.delete(nochmal) };
		},
		listenpunkt(node, view: EditorView, getPos) {
			const li = el('li');
			if (node.attrs.erledigt === null) {
				return { dom: li, contentDOM: li, update: (n) => n.type === node.type && n.attrs.erledigt === null };
			}
			li.className = 'aufgabe';
			const box = el('input');
			box.type = 'checkbox';
			box.contentEditable = 'false';
			box.checked = node.attrs.erledigt;
			box.ariaLabel = 'Erledigt';
			box.addEventListener('change', () => {
				const pos = getPos();
				if (pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, 'erledigt', box.checked));
			});
			const inhalt = el('div');
			li.append(box, inhalt);
			return {
				dom: li,
				contentDOM: inhalt,
				update(n) {
					if (n.type !== node.type || n.attrs.erledigt === null) return false;
					box.checked = n.attrs.erledigt;
					return true;
				},
				stopEvent: (e) => e.target === box,
				ignoreMutation: (m) => m.type !== 'selection' && !inhalt.contains(m.target)
			};
		}
	};
}
