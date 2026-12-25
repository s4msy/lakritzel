import type { MarkdownIt } from 'markdown-it';

/** Die Namen stehen so in der Datei, in CSS heißen sie ebenso. */
export type Ausrichtung = 'left' | 'center' | 'right';

/** `::: name`, `::: {.name}`. Pandoc erlaubt dahinter weitere Doppelpunkte. */
const AUF = /^:{3,}[ \t]*(?:\{([^{}]*)\}|([^\s:{}]+))[ \t]*:*[ \t]*$/;
const ZU = /^:{3,}[ \t]*$/;
const CODE = /^(`{3,}|~{3,})/;

/** Ausrichtung, die eine Zeile einleitet. Andere Blöcke wie `:::info` gehen uns nichts an. */
export function anfang(zeile: string): Ausrichtung | null {
	const t = AUF.exec(zeile);
	const name = t?.[2] ?? /^\.(\S+)$/.exec(t?.[1]?.trim() ?? '')?.[1];
	return name === 'left' || name === 'center' || name === 'right' ? name : null;
}

/** Würde der Text eines Absatzes einen Block öffnen oder einen umgebenden schließen? */
export function stoert(text: string): boolean {
	let tiefe = 0;
	for (const z of text.split('\n')) {
		if (anfang(z)) return true;
		if (AUF.test(z)) tiefe++;
		else if (ZU.test(z) && --tiefe < 0) return true;
	}
	return false;
}

/**
 * `::: center` bis `:::`, die Schreibweise von Pandoc. Wie dort braucht der Block eine Leerzeile davor,
 * und die Doppelpunkte dürfen nicht eingerückt sein.
 */
export function ausrichtungen(md: MarkdownIt) {
	md.block.ruler.before('fence', 'ausrichtung', (state, zeile, letzte, silent) => {
		const text = (z: number) => state.src.slice(state.bMarks[z] + state.tShift[z], state.eMarks[z]);
		const buendig = (z: number) => state.sCount[z] === state.blkIndent;
		const wert = buendig(zeile) && anfang(text(zeile));
		if (!wert) return false;

		let ende = -1;
		let tiefe = 1;
		let zaun = '';
		for (let z = zeile + 1; z < letzte && ende < 0; z++) {
			if (state.isEmpty(z)) continue;
			if (state.sCount[z] < state.blkIndent) break;
			const s = text(z);
			const code = CODE.exec(s)?.[1];
			if (zaun) {
				if (code?.startsWith(zaun) && !s.slice(code.length).trim()) zaun = '';
			} else if (code) zaun = code;
			else if (!buendig(z)) continue;
			else if (AUF.test(s)) tiefe++;
			else if (ZU.test(s) && --tiefe === 0) ende = z;
		}
		if (ende < 0) return false;
		if (silent) return true;

		const { parentType, lineMax } = state;
		const auf = state.push('ausrichtung_open', 'div', 1);
		auf.block = true;
		auf.map = [zeile, ende + 1];
		auf.meta = { wert };
		auf.attrSet('class', 'ausrichtung');
		auf.attrSet('style', `text-align: ${wert}`);
		state.lineMax = ende;
		state.md.block.tokenize(state, zeile + 1, ende);
		state.push('ausrichtung_close', 'div', -1).block = true;
		state.parentType = parentType;
		state.lineMax = lineMax;
		state.line = ende + 1;
		return true;
	});
}
