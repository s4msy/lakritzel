import { Schema, type MarkSpec, type NodeSpec } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

/** Was als Verweisziel nie erlaubt ist, auch nicht aus der Zwischenablage. */
export const zielErlaubt = (ziel: string) => !/^\s*(?:javascript|vbscript|file|data):/i.test(ziel);

const kaestchen = (el: HTMLElement) =>
	el.querySelector<HTMLInputElement>(':scope > input[type=checkbox], :scope > p > input[type=checkbox]');

const nodes: Record<string, NodeSpec> = {
	doc: { content: 'block+' },
	// „pre“ hält weiche Umbrüche aus der Quelldatei fest, sonst verschwänden sie beim Tippen.
	absatz: {
		content: 'inline*',
		group: 'block',
		whitespace: 'pre',
		parseDOM: [{ tag: 'p', preserveWhitespace: false }],
		toDOM: () => ['p', 0]
	},
	ueberschrift: {
		attrs: { stufe: { default: 1 } },
		content: 'inline*',
		group: 'block',
		defining: true,
		parseDOM: [1, 2, 3, 4, 5, 6].map((stufe) => ({ tag: `h${stufe}`, attrs: { stufe } })),
		toDOM: (n) => [`h${n.attrs.stufe}`, 0]
	},
	zitat: { content: 'block+', group: 'block', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
	// Mittig oder rechts, in der Datei `::: center` bis `:::`. Links ist der Normalfall und braucht keine Hülle.
	ausrichtung: {
		attrs: { wert: {} },
		content: 'block+',
		group: 'block',
		parseDOM: [{ tag: 'div.ausrichtung', getAttrs: (el) => ({ wert: ['left', 'right'].includes(el.style.textAlign) ? el.style.textAlign : 'center' }) }],
		toDOM: (n) => ['div', { class: 'ausrichtung', style: `text-align: ${n.attrs.wert}` }, 0]
	},
	punktliste: {
		attrs: { marke: { default: '-' }, locker: { default: false } },
		content: 'listenpunkt+',
		group: 'block liste',
		parseDOM: [{ tag: 'ul' }],
		toDOM: () => ['ul', 0]
	},
	zahlenliste: {
		attrs: { start: { default: 1 }, marke: { default: '.' }, locker: { default: false } },
		content: 'listenpunkt+',
		group: 'block liste',
		parseDOM: [{ tag: 'ol', getAttrs: (el) => ({ start: Math.max(0, Number(el.getAttribute('start') ?? 1) || 0) }) }],
		toDOM: (n) => ['ol', n.attrs.start === 1 ? {} : { start: n.attrs.start }, 0]
	},
	listenpunkt: {
		// null: gewöhnlicher Punkt, sonst Aufgabe
		attrs: { erledigt: { default: null } },
		content: 'absatz block*',
		defining: true,
		parseDOM: [
			{
				tag: 'li',
				getAttrs: (el) => ({
					erledigt: el.dataset.erledigt !== undefined ? el.dataset.erledigt === 'true' : (kaestchen(el)?.checked ?? null)
				})
			}
		],
		toDOM: (n) => ['li', n.attrs.erledigt === null ? {} : { class: 'aufgabe', 'data-erledigt': String(n.attrs.erledigt) }, 0]
	},
	code: {
		attrs: { sprache: { default: '' } },
		content: 'text*',
		marks: '',
		group: 'block',
		code: true,
		defining: true,
		parseDOM: [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: (el) => ({ sprache: el.dataset.sprache ?? '' }) }],
		toDOM: (n) => ['pre', { 'data-sprache': n.attrs.sprache }, ['code', 0]]
	},
	linie: { attrs: { marke: { default: '---' } }, group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
	fussnotentext: {
		attrs: { marke: {} },
		content: 'inline*',
		group: 'block',
		defining: true,
		whitespace: 'pre',
		parseDOM: [{ tag: 'p[data-fussnotentext]', priority: 60, getAttrs: (el) => ({ marke: el.dataset.fussnotentext }) }],
		toDOM: (n) => ['p', { 'data-fussnotentext': n.attrs.marke, class: 'fussnotentext' }, 0]
	},
	// Alles, was sich nicht direkt schreiben lässt: Formel, Diagramm oder unverändertes Markdown
	quellblock: {
		attrs: { art: { default: 'roh' }, quelle: { default: '' } },
		group: 'block',
		atom: true,
		parseDOM: [{ tag: 'div[data-quellblock]', getAttrs: (el) => ({ art: el.dataset.quellblock, quelle: el.dataset.quelle ?? '' }) }],
		toDOM: (n) => ['div', { 'data-quellblock': n.attrs.art, 'data-quelle': n.attrs.quelle }]
	},
	...tableNodes({
		tableGroup: 'block',
		cellContent: 'absatz',
		cellAttributes: {
			ausrichtung: {
				default: null,
				getFromDOM: (el) => (['left', 'center', 'right'].includes(el.style.textAlign) ? el.style.textAlign : null),
				setDOMAttr: (wert, attrs) => {
					if (wert) attrs.style = `text-align: ${wert}`;
				}
			}
		}
	}),
	text: { group: 'inline' },
	umbruch: { inline: true, group: 'inline', selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
	bild: {
		inline: true,
		group: 'inline',
		draggable: true,
		attrs: { ziel: {}, text: { default: '' }, titel: { default: '' }, zusatz: { default: '' } },
		parseDOM: [
			{
				tag: 'img[src]',
				getAttrs: (el) => {
					const ziel = el.dataset.ziel ?? el.getAttribute('src') ?? '';
					if (!zielErlaubt(ziel)) return false;
					return { ziel, text: el.getAttribute('alt') ?? '', titel: el.title, zusatz: el.dataset.zusatz ?? '' };
				}
			}
		],
		toDOM: (n) => ['img', { src: n.attrs.ziel, 'data-ziel': n.attrs.ziel, 'data-zusatz': n.attrs.zusatz, alt: n.attrs.text, title: n.attrs.titel }]
	},
	formel: {
		inline: true,
		group: 'inline',
		atom: true,
		attrs: { tex: {}, gross: { default: false } },
		parseDOM: [{ tag: 'span[data-tex]', getAttrs: (el) => ({ tex: el.dataset.tex, gross: el.dataset.gross === 'true' }) }],
		toDOM: (n) => ['span', { 'data-tex': n.attrs.tex, 'data-gross': String(n.attrs.gross) }, `$${n.attrs.tex}$`]
	},
	fussnote: {
		inline: true,
		group: 'inline',
		atom: true,
		attrs: { quelle: {} },
		parseDOM: [{ tag: 'sup[data-fussnote]', getAttrs: (el) => ({ quelle: el.dataset.fussnote }) }],
		toDOM: (n) => [
			'sup',
			{ 'data-fussnote': n.attrs.quelle, title: n.attrs.quelle },
			n.attrs.quelle.startsWith('[^') ? n.attrs.quelle.slice(2, -1) : '*'
		]
	},
	befehl: {
		inline: true,
		group: 'inline',
		atom: true,
		attrs: { quelle: {} },
		parseDOM: [{ tag: 'span[data-befehl]', getAttrs: (el) => ({ quelle: el.dataset.befehl }) }],
		toDOM: (n) => {
			const { quelle } = n.attrs;
			const kommentar = quelle.startsWith('<!--');
			const titel = kommentar ? quelle : 'LaTeX-Befehl, wirkt im PDF';
			const name = !kommentar ? quelle : /^<!--\s*\./.test(quelle) ? 'Folie' : 'Kommentar';
			if (quelle.startsWith('[](')) return ['span', { 'data-befehl': quelle, class: 'befehl', title: quelle }, 'Sprungmarke'];
			return ['span', { 'data-befehl': quelle, class: 'befehl', title: titel }, name];
		}
	}
};

const marks: Record<string, MarkSpec> = {
	verweis: {
		// auto: Wortlaut einer Adresse, die ohne eigene Auszeichnung zum Link wurde
		attrs: { ziel: {}, titel: { default: '' }, auto: { default: null } },
		inclusive: false,
		parseDOM: [
			{
				tag: 'a[href]',
				getAttrs: (el) => {
					const ziel = el.getAttribute('href') ?? '';
					return zielErlaubt(ziel) && { ziel, titel: el.title === ziel ? '' : el.title };
				}
			}
		],
		toDOM: (m) => ['a', { href: m.attrs.ziel, title: m.attrs.titel || m.attrs.ziel }, 0]
	},
	fett: {
		parseDOM: [
			{ tag: 'strong' },
			// Google Docs verpackt alles in ein <b> mit normaler Schriftstärke
			{ tag: 'b', getAttrs: (el) => el.style.fontWeight !== 'normal' && null },
			{ style: 'font-weight', getAttrs: (v) => /^(bold(er)?|[6-9]\d{2})$/.test(v) && null }
		],
		toDOM: () => ['strong', 0]
	},
	kursiv: { parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
	durchgestrichen: {
		parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }, { style: 'text-decoration=line-through' }],
		toDOM: () => ['s', 0]
	},
	codestueck: { parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] }
};

export const schema = new Schema({ nodes, marks });
