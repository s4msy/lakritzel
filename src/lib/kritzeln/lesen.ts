import MarkdownItKlasse, { type MarkdownIt } from 'markdown-it';
import { Mark, type Attrs, type Node } from 'prosemirror-model';
import { ausrichtungen } from '#lib/ausrichtung.ts';
import { kommentare } from '#lib/kommentare.ts';
import { aufgaben, bildzusatz, KOPF, mathe } from '#lib/markdown.ts';
import { schema } from './schema.ts';

type Token = ReturnType<MarkdownIt['parse']>[number];

/** Ein Block der obersten Ebene mit seinem Wortlaut in der Datei. */
export interface Block {
	node: Node;
	quelle: string;
	/** Text bis zum nächsten Block, meist eine Leerzeile. */
	luecke: string;
	zeile: number;
}

/** Woher ein Dokument stammt. Unveränderte Blöcke werden damit wortgleich zurückgeschrieben. */
export interface Herkunft {
	/** Kopfbereich und Leerzeilen davor */
	kopf: string;
	bloecke: Block[];
	umgebung: object;
}

/* ---------- Zusätze zu markdown-it ---------- */

const BLOCKANFANG = /^\s*(?:[-+*]\s|[#>|]|\d+[.)]\s|```|~~~|\$\$)/;

/** `[^1]: Text`. Mehrere Absätze bleiben unverändertes Markdown. */
function fussnotentexte(md: MarkdownIt) {
	md.block.ruler.before(
		'reference',
		'fussnotentext',
		(state, zeile, letzte, silent) => {
			if (state.sCount[zeile] - state.blkIndent >= 4) return false;
			const text = (z: number) => state.src.slice(state.bMarks[z] + state.tShift[z], state.eMarks[z]);
			const kopf = /^\[\^([^\]\s]+)\]:[ \t]*(.*)$/.exec(text(zeile));
			if (!kopf) return false;
			if (silent) return true;
			const zeilen = [kopf[2]];
			let z = zeile + 1;
			while (z < letzte && !state.isEmpty(z) && !/^\[\^[^\]\s]+\]:/.test(text(z))) zeilen.push(text(z++));
			let einfach = !zeilen.some((s) => BLOCKANFANG.test(s));
			for (let n = z; n < letzte; n++) {
				if (state.isEmpty(n)) continue;
				if (state.sCount[n] - state.blkIndent < 4) break;
				einfach = false;
				z = n + 1;
			}
			state.line = z;
			if (!einfach) {
				state.push('roh', '', 0).map = [zeile, z];
				return true;
			}
			const auf = state.push('fussnotentext_open', 'p', 1);
			auf.map = [zeile, z];
			auf.meta = { marke: kopf[1] };
			const innen = state.push('inline', '', 0);
			innen.content = zeilen.join('\n').trim();
			innen.map = [zeile, z];
			innen.children = [];
			state.push('fussnotentext_close', 'p', -1);
			return true;
		},
		{ alt: ['paragraph'] }
	);
}

/** `\begin{…}` bis `\end{…}` geht unverändert an LaTeX. */
function texbloecke(md: MarkdownIt) {
	md.block.ruler.before(
		'fence',
		'texblock',
		(state, zeile, letzte, silent) => {
			if (state.sCount[zeile] - state.blkIndent >= 4) return false;
			const text = (z: number) => state.src.slice(state.bMarks[z] + state.tShift[z], state.eMarks[z]);
			const name = /^\\begin\{([^}]+)\}/.exec(text(zeile))?.[1];
			if (!name) return false;
			for (let z = zeile; z < letzte; z++) {
				if (!text(z).includes(`\\end{${name}}`)) continue;
				if (silent) return true;
				state.push('roh', '', 0).map = [zeile, z + 1];
				state.line = z + 1;
				return true;
			}
			return false;
		},
		{ alt: ['paragraph'] }
	);
}

function kleinteile(md: MarkdownIt) {
	const regel = (name: string, zeichen: string, muster: RegExp) =>
		md.inline.ruler.before('escape', name, (state, silent) => {
			if (state.src[state.pos] !== zeichen) return false;
			muster.lastIndex = state.pos;
			const treffer = muster.exec(state.src)?.[0];
			if (!treffer || state.pos + treffer.length > state.posMax) return false;
			if (!silent) state.push(name, '', 0).content = treffer;
			state.pos += treffer.length;
			return true;
		});
	regel('befehl', '\\', /\\[a-zA-Z]+\*?(?:\[[^\]\n]*\]|\{(?:[^{}\n]|\{[^{}\n]*\})*\})*/y);
	regel('fussnote', '[', /\[\^[^\]\s]+\]/y);
	regel('fussnote', '^', /\^\[[^\]\n]+\]/y);
}

// Ohne typographer: Ersetzte Anführungszeichen landeten sonst in der Datei.
export const md = new MarkdownItKlasse({ html: false, linkify: true })
	.use(mathe)
	.use(aufgaben)
	.use(bildzusatz)
	.use(kommentare)
	.use(ausrichtungen)
	.use(fussnotentexte)
	.use(texbloecke)
	.use(kleinteile);
// Formt Tokens für die Folien um, hier zählt nur der Kommentar selbst.
md.core.ruler.disable('fragmente');
md.normalizeLink = (s) => s;
md.normalizeLinkText = (s) => s;

/* ---------- Tokens zu Dokumentknoten ---------- */

class Unbekannt extends Error {}

export function inline(tokens: Token[]): Node[] {
	const aus: Node[] = [];
	let marken: readonly Mark[] = Mark.none;
	const text = (s: string, m = marken) => {
		if (s) aus.push(schema.text(s, m));
	};
	const auf = (name: string, attrs?: Attrs) => (marken = schema.marks[name].create(attrs).addToSet(marken));
	const zu = (name: string) => (marken = schema.marks[name].removeFromSet(marken));
	const knoten = (name: string, attrs?: Attrs) => aus.push(schema.nodes[name].create(attrs, null, marken));

	tokens.forEach((t, i) => {
		switch (t.type) {
			case 'text': return text(t.content);
			case 'softbreak': return text('\n');
			case 'hardbreak': return knoten('umbruch');
			case 'code_inline': return text(t.content, schema.marks.codestueck.create().addToSet(marken));
			case 'strong_open': return auf('fett');
			case 'strong_close': return zu('fett');
			case 'em_open': return auf('kursiv');
			case 'em_close': return zu('kursiv');
			case 's_open': return auf('durchgestrichen');
			case 's_close': return zu('durchgestrichen');
			case 'link_open': {
				// Sprungmarken wie `[](#hier)` haben keinen Text, an dem der Link hängen könnte.
				if (tokens[i + 1]?.type === 'link_close') return knoten('befehl', { quelle: `[](${t.attrGet('href') ?? ''})` });
				const wortlaut = tokens[i + 1]?.content ?? '';
				const auto = t.markup === 'linkify' ? wortlaut : t.markup === 'autolink' ? `<${wortlaut}>` : null;
				return auf('verweis', { ziel: String(t.attrGet('href') ?? ''), titel: String(t.attrGet('title') ?? ''), auto });
			}
			case 'link_close': return zu('verweis');
			case 'image':
				return knoten('bild', {
					ziel: String(t.attrGet('src') ?? ''),
					text: md.renderer.renderInlineAsText(t.children ?? [], md.options, {}),
					titel: String(t.attrGet('title') ?? ''),
					zusatz: String(t.meta?.zusatz ?? '')
				});
			case 'formel': return knoten('formel', { tex: t.content, gross: !!t.meta?.gross });
			case 'fussnote':
			case 'befehl': return knoten(t.type, { quelle: t.content });
			case 'kommentar': return knoten('befehl', { quelle: `<!-- ${t.content} -->` });
			case 'kaestchen': return;
			default: throw new Unbekannt(t.type);
		}
	});
	return aus;
}

const ausrichtung = (t: Token) => ({ ausrichtung: /text-align:(left|center|right)/.exec(String(t.attrGet('style') ?? ''))?.[1] ?? null });

/** Baut die Knoten eines zusammenhängenden Token-Bereichs. Wirft, wenn der Editor etwas nicht darstellen kann. */
export function bloecke(tokens: Token[]): Node[] {
	const wurzel: Node[] = [];
	const stapel: { name: string; attrs?: Attrs; kinder: Node[]; locker?: boolean }[] = [];
	const lege = (n: Node) => (stapel.at(-1)?.kinder ?? wurzel).push(n);
	const auf = (name: string, attrs?: Attrs) => stapel.push({ name, attrs, kinder: [] });

	tokens.forEach((t, i) => {
		if (t.nesting < 0) {
			if (['thead_close', 'tbody_close'].includes(t.type)) return;
			const { name, attrs, kinder, locker } = stapel.pop()!;
			if (name === 'listenpunkt' && !kinder.length) kinder.push(schema.node('absatz'));
			lege(schema.nodes[name].createChecked(locker === undefined ? attrs : { ...attrs, locker }, kinder));
			return;
		}
		switch (t.type) {
			case 'paragraph_open': {
				const liste = stapel.at(-2);
				if (stapel.at(-1)?.name === 'listenpunkt' && !t.hidden) liste!.locker = true;
				return auf('absatz');
			}
			case 'heading_open': return auf('ueberschrift', { stufe: Number(t.tag[1]) });
			case 'fussnotentext_open': return auf('fussnotentext', t.meta as Attrs);
			case 'blockquote_open': return auf('zitat');
			case 'ausrichtung_open': return auf('ausrichtung', t.meta as Attrs);
			case 'bullet_list_open': return auf('punktliste', { marke: t.markup });
			case 'ordered_list_open': return auf('zahlenliste', { marke: t.markup, start: Number(t.attrGet('start') ?? 1) });
			case 'list_item_open': {
				const box = tokens[i + 2]?.children?.[0];
				return auf('listenpunkt', { erledigt: box?.type === 'kaestchen' ? !!box.meta?.an : null });
			}
			case 'table_open': return auf('table');
			case 'thead_open':
			case 'tbody_open': return;
			case 'tr_open': return auf('table_row');
			case 'th_open': return auf('table_header', ausrichtung(t));
			case 'td_open': return auf('table_cell', ausrichtung(t));
			case 'inline': {
				const inhalt = inline(t.children ?? []);
				const ziel = stapel.at(-1)!;
				if (ziel.name.startsWith('table_')) return lege(schema.node('absatz', null, inhalt));
				ziel.kinder.push(...inhalt);
				return;
			}
			case 'fence':
			case 'code_block': {
				const sprache = t.info.trim();
				const inhalt = t.content.replace(/\n$/, '');
				if (sprache === 'mermaid') return lege(schema.node('quellblock', { art: 'diagramm', quelle: inhalt }));
				return lege(schema.node('code', { sprache }, inhalt ? schema.text(inhalt) : undefined));
			}
			case 'hr': return lege(schema.node('linie', { marke: t.markup }));
			case 'formel': return lege(schema.node('quellblock', { art: 'formel', quelle: t.content }));
			case 'kommentar': return lege(roh(`<!-- ${t.content} -->`));
			default: throw new Unbekannt(t.type);
		}
	});
	return wurzel;
}

/* ---------- Ganze Datei ---------- */

const roh = (quelle: string) => schema.node('quellblock', { art: 'roh', quelle });

export function lesen(text: string): { doc: Node; herkunft: Herkunft } {
	const kopf = KOPF.exec(text)?.[0] ?? '';
	const versatz = (kopf.match(/\n/g) ?? []).length;
	const zeilen = text.slice(kopf.length).split('\n');
	const umgebung = {};
	const tokens = md.parse(zeilen.join('\n'), umgebung);

	// Von … bis (ausschließlich) in Zeilen, ohne leere Ränder
	const teile: { von: number; bis: number; node: Node }[] = [];
	const leer = (z: number) => !zeilen[z]?.trim();
	const quelle = (von: number, bis: number) => zeilen.slice(von, bis).join('\n');
	const rest = (von: number, bis: number) => {
		while (von < bis && leer(von)) von++;
		while (bis > von && leer(bis - 1)) bis--;
		// Linkziele wie `[name]: adresse` erzeugen keine Tokens
		if (von < bis) teile.push({ von, bis, node: roh(quelle(von, bis)) });
	};

	let ende = 0;
	for (let i = 0; i < tokens.length; ) {
		let j = i;
		let tiefe = 0;
		do tiefe += tokens[j++].nesting;
		while (tiefe > 0);
		const [von, bisRoh] = tokens[i].map!;
		let bis = bisRoh;
		while (bis > von + 1 && leer(bis - 1)) bis--;
		rest(ende, von);
		let node: Node;
		try {
			// Linkziele darin gelten für die ganze Notiz und gingen beim Umschreiben verloren.
			if (tokens[i].type === 'ausrichtung_open' && /^ {0,3}\[[^\]^][^\]]*\]:/m.test(quelle(von, bis))) throw new Unbekannt('reference');
			[node] = bloecke(tokens.slice(i, j));
		} catch {
			node = roh(quelle(von, bis));
		}
		teile.push({ von, bis, node });
		ende = bis;
		i = j;
	}
	rest(ende, zeilen.length);

	const anfang = teile.length ? zeilen.slice(0, teile[0].von).map((z) => `${z}\n`).join('') : '';
	const liste = teile.map(({ von, bis, node }, i): Block => {
		const naechster = teile[i + 1]?.von ?? zeilen.length;
		const luecke = bis < zeilen.length ? `\n${quelle(bis, naechster)}${i + 1 < teile.length && naechster > bis ? '\n' : ''}` : '';
		return { node, quelle: quelle(von, bis), luecke, zeile: von + versatz };
	});
	return {
		doc: schema.node('doc', null, liste.length ? liste.map((b) => b.node) : [schema.node('absatz')]),
		herkunft: { kopf: kopf + anfang, bloecke: liste, umgebung }
	};
}
