import katex from 'katex';
import MarkdownItKlasse, { type MarkdownIt } from 'markdown-it';
import fussnoten from 'markdown-it-footnote';
import { ausrichtungen } from './ausrichtung.ts';
import { kommentare } from './kommentare.ts';
import { alsUrl } from './pfade.ts';

export const KOPF = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

export const formel = (tex: string, gross: boolean) =>
	katex.renderToString(tex, { displayMode: gross, throwOnError: false, trust: false, strict: false });

/** Sucht das schließende Zeichen und überspringt maskierte Zeichen wie `\$`. */
function ende(s: string, ab: number, marke: string): number {
	for (let i = ab; i < s.length; i++) {
		if (s[i] === '\\') i++;
		else if (s.startsWith(marke, i)) return i;
	}
	return -1;
}

/** `$…$` und `$$…$$` nach den Regeln von Pandoc, damit Anzeige und PDF übereinstimmen. */
export function mathe(md: MarkdownIt) {
	md.inline.ruler.after('escape', 'formel', (state, silent) => {
		const { src, pos } = state;
		if (src[pos] !== '$') return false;
		const marke = src[pos + 1] === '$' ? '$$' : '$';
		const start = pos + marke.length;
		const stop = ende(src, start, marke);
		if (stop <= start || stop + marke.length > state.posMax) return false;
		if (marke === '$' && (/\s/.test(src[start]) || /\s/.test(src[stop - 1]) || /\d/.test(src[stop + 1] ?? ''))) {
			return false;
		}
		if (!silent) {
			const t = state.push('formel', '', 0);
			t.content = src.slice(start, stop);
			t.meta = { gross: marke === '$$' };
		}
		state.pos = stop + marke.length;
		return true;
	});

	md.block.ruler.before(
		'fence',
		'formelblock',
		(state, zeile, letzte, silent) => {
			const start = state.bMarks[zeile] + state.tShift[zeile];
			if (!state.src.startsWith('$$', start) || state.sCount[zeile] - state.blkIndent >= 4) return false;
			const zeilen: string[] = [];
			for (let z = zeile; z < letzte; z++) {
				const text =
					z === zeile
						? state.src.slice(start + 2, state.eMarks[z])
						: state.getLines(z, z + 1, state.blkIndent, false);
				if (z > zeile && !text.trim()) return false;
				const stop = ende(text, 0, '$$');
				if (stop < 0) {
					zeilen.push(text);
					continue;
				}
				if (text.slice(stop + 2).trim()) return false;
				if (silent) return true;
				zeilen.push(text.slice(0, stop));
				const t = state.push('formel', '', 0);
				t.block = true;
				t.content = zeilen.join('\n');
				t.meta = { gross: true };
				t.map = [zeile, z + 1];
				state.line = z + 1;
				return true;
			}
			return false;
		},
		{ alt: ['paragraph', 'blockquote', 'list'] }
	);

	md.renderer.rules.formel = (tokens, i) => formel(tokens[i].content, !!tokens[i].meta?.gross);
}

/** Breite aus Angaben wie `{width=50%}` hinter einem Bild. Leer: keine. */
export const bildbreite = (zusatz: string) =>
	/(?:^\{|\s)width=["']?(\d+(?:\.\d+)?(?:%|px|cm|mm|in|pt|em))/.exec(zusatz)?.[1] ?? '';

/** `![](bild.png){width=50%}`, die Schreibweise von Pandoc. */
export function bildzusatz(md: MarkdownIt) {
	md.inline.ruler.after('image', 'bildzusatz', (state, silent) => {
		const bild = state.tokens.at(-1);
		if (silent || state.src[state.pos] !== '{' || state.pending || bild?.type !== 'image' || bild.meta?.zusatz) return false;
		const zusatz = /^\{[^{}\n]*\}/.exec(state.src.slice(state.pos, state.posMax))?.[0];
		if (!zusatz) return false;
		bild.meta = { ...bild.meta, zusatz };
		state.pos += zusatz.length;
		return true;
	});
}

/** `- [ ]` und `- [x]` werden zu Kästchen. */
export function aufgaben(md: MarkdownIt) {
	md.core.ruler.after('inline', 'aufgaben', (state) => {
		state.tokens.forEach((t, i) => {
			if (t.type !== 'inline' || state.tokens[i - 2]?.type !== 'list_item_open') return;
			const erstes = t.children?.[0];
			const treffer = erstes?.type === 'text' && /^\[([ xX])\]\s+/.exec(erstes.content);
			if (!treffer) return;
			erstes.content = erstes.content.slice(treffer[0].length);
			const box = new state.Token('kaestchen', '', 0);
			box.meta = { an: treffer[1] !== ' ' };
			t.children!.unshift(box);
			state.tokens[i - 2].attrJoin('class', 'aufgabe');
		});
	});
	md.renderer.rules.kaestchen = (tokens, i) =>
		`<input type="checkbox" disabled${tokens[i].meta?.an ? ' checked' : ''}> `;
}

/** Merkt sich die Quellzeile, damit die Anzeige der Quelle folgen kann. */
function zeilen(md: MarkdownIt) {
	md.core.ruler.push('zeilen', (state) => {
		for (const t of state.tokens) {
			if (t.map && t.nesting >= 0 && t.type !== 'inline') t.attrSet('data-zeile', String(t.map[0] + Number(state.env.versatz ?? 0)));
		}
	});
}

export const md = new MarkdownItKlasse({ html: false, linkify: true, typographer: true, quotes: '„“‚‘' })
	.use(fussnoten)
	.use(mathe)
	.use(aufgaben)
	.use(bildzusatz)
	.use(kommentare)
	.use(ausrichtungen)
	.use(zeilen);

const codeblock = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, i, o, env, self) => {
	const t = tokens[i];
	if (t.info.trim().split(/\s+/)[0] === 'mermaid') {
		return `<pre class="mermaid-quelle" data-zeile="${t.attrGet('data-zeile')}">${md.utils.escapeHtml(t.content)}</pre>\n`;
	}
	return codeblock(tokens, i, o, env, self);
};

/** Löst einen Verweis relativ zur Notiz auf. Null: Der Verweis zeigt nach draußen. */
export function relativ(pfad: string, ziel: string): string | null {
	if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(ziel)) return null;
	const basis = new URL(pfad.split('/').map(encodeURIComponent).join('/'), 'http://notiz/');
	try {
		return decodeURIComponent(new URL(ziel, basis).pathname.slice(1));
	} catch {
		return null;
	}
}

md.renderer.rules.image = (tokens, i, o, env, self) => {
	const t = tokens[i];
	const lokal = relativ(String(env?.pfad ?? ''), String(t.attrGet('src') ?? ''));
	if (lokal !== null) t.attrSet('src', `${env?.dateien ?? '/files/'}${alsUrl(lokal)}`);
	const breite = bildbreite(String(t.meta?.zusatz ?? ''));
	if (breite) t.attrSet('style', `width: ${breite}`);
	t.attrSet('alt', self.renderInlineAsText(t.children ?? [], o, env));
	// Folien brauchen ihre Bilder sofort, auch für den Druck.
	if (!env?.folie) t.attrSet('loading', 'lazy');
	return self.renderToken(tokens, i, o);
};

md.renderer.rules.link_open = (tokens, i, o, env, self) => {
	const t = tokens[i];
	const href = String(t.attrGet('href') ?? '');
	const lokal = relativ(String(env?.pfad ?? ''), href);
	if (lokal?.toLowerCase().endsWith('.md')) {
		t.attrSet('href', `/?notiz=${encodeURIComponent(lokal)}`);
		// Ein Klick darf den Vortrag nicht beenden.
		if (env?.folie) t.attrSet('target', '_blank');
	} else if (!href.startsWith('#')) {
		if (lokal !== null) t.attrSet('href', `${env?.dateien ?? '/files/'}${alsUrl(lokal)}`);
		t.attrSet('target', '_blank');
		t.attrSet('rel', 'noopener noreferrer');
	}
	return self.renderToken(tokens, i, o);
};

export function rendern(text: string, pfad: string): string {
	const kopf = KOPF.exec(text);
	const rumpf = text.slice(kopf?.[0].length ?? 0);
	const versatz = (kopf?.[0].match(/\n/g) ?? []).length;
	const titel = kopf && /^title\s*:\s*(["']?)(.+?)\1\s*$/m.exec(kopf[1])?.[2];
	return (titel ? `<p class="dokumenttitel">${md.utils.escapeHtml(titel)}</p>\n` : '') + md.render(rumpf, { pfad, versatz });
}
