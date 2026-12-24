import type { MarkdownIt } from 'markdown-it';

/**
 * HTML-Kommentare bleiben unsichtbar, wie im PDF.
 * `<!-- .element: class="fragment" -->` (Schreibweise von HedgeDoc) deckt ein Element erst beim Weiterblättern auf.
 */
export function kommentare(md: MarkdownIt) {
	md.inline.ruler.before('autolink', 'kommentar', (state, silent) => {
		if (!state.src.startsWith('<!--', state.pos)) return false;
		const stop = state.src.indexOf('-->', state.pos + 4);
		if (stop < 0 || stop + 3 > state.posMax) return false;
		if (!silent) state.push('kommentar', '', 0).content = state.src.slice(state.pos + 4, stop).trim();
		state.pos = stop + 3;
		return true;
	});

	md.block.ruler.before(
		'fence',
		'kommentarblock',
		(state, zeile, letzte, silent) => {
			const start = state.bMarks[zeile] + state.tShift[zeile];
			if (!state.src.startsWith('<!--', start) || state.sCount[zeile] - state.blkIndent >= 4) return false;
			for (let z = zeile; z < letzte; z++) {
				const ab = z === zeile ? start + 4 : state.bMarks[z];
				const stop = state.src.slice(ab, state.eMarks[z]).indexOf('-->');
				if (stop < 0) continue;
				// Steht dahinter noch Text, ist es ein gewöhnlicher Absatz.
				if (state.src.slice(ab + stop + 3, state.eMarks[z]).trim()) return false;
				if (silent) return true;
				const t = state.push('kommentar', '', 0);
				t.block = true;
				t.content = state.src.slice(start + 4, ab + stop).trim();
				t.map = [zeile, z + 1];
				state.line = z + 1;
				return true;
			}
			return false;
		},
		{ alt: ['paragraph', 'blockquote', 'list'] }
	);

	md.renderer.rules.kommentar = () => '';

	const istFragment = (inhalt: string) => /^\.element:.*\bfragment\b/s.test(inhalt);

	md.core.ruler.after('inline', 'fragmente', (state) => {
		const tokens = state.tokens;
		for (let i = 0; i < tokens.length; i++) {
			const t = tokens[i];
			if (t.type === 'inline' && t.children?.some((k) => k.type === 'kommentar' && istFragment(k.content))) {
				// In kompakten Listen ist der Absatz unsichtbar, gemeint ist dann der Listenpunkt.
				(tokens[i - 1]?.hidden ? tokens[i - 2] : tokens[i - 1])?.attrJoin('class', 'fragment');
			} else if (t.type === 'kommentar' && istFragment(t.content)) {
				// Als eigener Block gilt der Kommentar für den Block davor.
				let v = i - 1;
				if (tokens[v]?.nesting === -1) while (v >= 0 && !(tokens[v].nesting === 1 && tokens[v].level === t.level)) v--;
				if (v < 0 || tokens[v].nesting === -1) continue;
				if (tokens[v].nesting === 1) {
					// Sonst wäre es der Behälter, in dem der Kommentar steht.
					if (tokens[v].level === t.level) tokens[v].attrJoin('class', 'fragment');
				} else {
					const auf = new state.Token('fragment_auf', 'div', 1);
					auf.attrSet('class', 'fragment');
					tokens.splice(v, 0, auf);
					tokens.splice(v + 2, 0, new state.Token('fragment_zu', 'div', -1));
					i += 2;
				}
			}
		}
	});
}
