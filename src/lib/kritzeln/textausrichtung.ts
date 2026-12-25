import type { Ausrichtung } from '#lib/ausrichtung.ts';
import { ersteZeileIstTitel, istPraesentation } from '#lib/kopfbereich.ts';
import { KOPF, md } from '#lib/markdown.ts';

export interface Ersetzung {
	from: number;
	to: number;
	insert: string;
}

/** Richtet die Absätze und Überschriften aus, die eine Auswahl im Markdown-Text berührt. */
export function textAusrichten(text: string, von: number, bis: number, wert: Ausrichtung): { changes: Ersetzung[]; marke?: number } {
	const kopf = KOPF.exec(text)?.[0].length ?? 0;
	const zeilen = text.slice(kopf).split('\n');
	const starts = [kopf];
	for (const z of zeilen) starts.push(starts.at(-1)! + z.length + 1);
	const nummer = (stelle: number) => Math.max(0, starts.findLastIndex((s) => s <= stelle));
	const [erste, letzte] = [nummer(von), Math.min(nummer(bis), zeilen.length - 1)];
	const leer = (z: number) => !zeilen[z]?.trim();
	const ende = (z: number) => starts[z] + zeilen[z].length;

	const titel = ersteZeileIstTitel(text) && !istPraesentation(text);
	const alle = md.parse(zeilen.join('\n'), {}).filter((t) => t.level === 0 && t.nesting >= 0 && t.map);
	const bloecke = alle.filter((t, i) => t.map![0] <= letzte && t.map![1] > erste && !(titel && i === 0));
	const auf = `::: ${wert}\n`;

	if (!bloecke.length) {
		// Auf einer leeren Zeile entsteht ein leerer Block, in dem es weitergeht.
		if (wert === 'left' || !leer(erste) || alle.some((t) => t.map![0] <= erste && t.map![1] > erste)) return { changes: [] };
		const insert = `${erste && !leer(erste - 1) ? '\n' : ''}${auf}\n:::${leer(erste + 1) ? '' : '\n'}`;
		return { changes: [{ from: starts[erste], to: ende(erste), insert }], marke: starts[erste] + insert.indexOf(auf) + auf.length };
	}

	const changes: Ersetzung[] = [];
	let lauf: [number, number] | null = null;
	const abschliessen = () => {
		if (!lauf || wert === 'left') return void (lauf = null);
		let [a, b] = lauf;
		while (b > a + 1 && leer(b - 1)) b--;
		changes.push({ from: starts[a], to: starts[a], insert: (a && !leer(a - 1) ? '\n' : '') + auf });
		changes.push({ from: ende(b - 1), to: ende(b - 1), insert: `\n:::${leer(b) ? '' : '\n'}` });
		lauf = null;
	};
	for (const t of bloecke) {
		const [a, b] = t.map!;
		if (t.type === 'paragraph_open' || t.type === 'heading_open') {
			lauf = [lauf?.[0] ?? a, b];
			continue;
		}
		abschliessen();
		if (t.type !== 'ausrichtung_open') continue;
		if (wert !== 'left') changes.push({ from: starts[a], to: ende(a), insert: auf.trimEnd() });
		else for (const z of [a, b - 1]) changes.push({ from: starts[z], to: Math.min(starts[z + 1], text.length), insert: '' });
	}
	abschliessen();
	return { changes };
}
