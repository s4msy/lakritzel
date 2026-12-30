/** Endungen, die LaTeX bei Bildern weglassen darf */
export const BILD = ['.png', '.jpg', '.jpeg', '.pdf'];

/** Ziele aller Bilder `![Text](ziel)`. Sucht jede Klammer nur einmal, auch wenn hunderttausend davon offen bleiben. */
function* bildziele(text: string): Generator<string> {
	const ziel = /\(\s{0,50}(?:<([^>\n]{1,1000})>|([^)\s]+))/y;
	for (let i = text.indexOf('!['); i >= 0; i = text.indexOf('![', i)) {
		i += 2;
		while (i < text.length && text[i] !== ']') i += text[i] === '\\' ? 2 : 1;
		if (i >= text.length) return;
		ziel.lastIndex = i + 1;
		const m = ziel.exec(text);
		if (!m) continue;
		yield m[1] ?? m[2];
		i = ziel.lastIndex;
	}
}

/**
 * Alle Dateinamen, die ein Text einbindet, so wie sie dastehen.
 * Der Text kann von Gästen stammen. Jede Wiederholung hat deshalb eine Obergrenze, sonst hält ein präparierter Text den Server auf.
 */
export function* genannt(text: string): Generator<[name: string, endungen: string[]]> {
	const dekodiert = (s: string) => {
		try {
			return decodeURIComponent(s);
		} catch {
			return s;
		}
	};
	const angaben = String.raw`\s{0,50}(?:\[[^\]]{0,1000}\])?\s{0,50}\{([^{}]{1,2000})\}`;
	for (const z of bildziele(text)) yield [dekodiert(z), []];
	for (const m of text.matchAll(/^ {0,3}\[[^\]^][^\]]{0,998}\]:\s{0,50}(?:<([^>\n]{1,1000})>|(\S+))/gm)) yield [dekodiert(m[1] ?? m[2]), []];
	for (const m of text.matchAll(new RegExp(String.raw`\\includegraphics\s{0,50}\*?${angaben}`, 'g'))) yield [m[1].trim(), BILD];
	for (const m of text.matchAll(new RegExp(String.raw`\\(?:input|include|lstinputlisting|verbatiminput)${angaben}`, 'g'))) yield [m[1].trim(), ['.tex']];
	for (const m of text.matchAll(new RegExp(String.raw`\\(?:usepackage|RequirePackage)${angaben}`, 'g')))
		for (const n of m[1].split(',')) yield [n.trim(), ['.sty']];
	for (const m of text.matchAll(new RegExp(String.raw`\\(?:documentclass|LoadClass)${angaben}`, 'g'))) yield [m[1].trim(), ['.cls']];
	for (const m of text.matchAll(/^documentclass:\s{0,50}["']?([^{}"'\s]+)/gm)) yield [m[1], ['.cls']];
}
