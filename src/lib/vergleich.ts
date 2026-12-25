import { diffArrays } from 'diff';

/** Womit ein Text verglichen wird */
export interface Vergleich {
	basis: string;
	/** Frühere Fassung der Basis. Was seitdem dort dazukam, erscheint in einer zweiten Farbe. */
	vorher: string | null;
}

export interface Aenderung {
	/** Bereiche der alten und der neuen Folge, Ende ausschließlich */
	alt: [von: number, bis: number];
	neu: [von: number, bis: number];
}

/** Zerlegt Text in Wörter, Leerraum und einzelne Zeichen. */
export const woerter = (text: string) => text.match(/\n|[^\S\n]+|[\p{L}\p{M}\p{N}]+|./gsu) ?? [];

/** Unterschiede zweier Folgen. Ein unverändertes Leerzeichen zwischen zwei Änderungen zählt mit, das liest sich ruhiger. */
export function vergleiche(alt: string[], neu: string[]): Aenderung[] {
	// Bei völlig verschiedenen Texten hilft keine Feinarbeit, sie hielte nur den Browser auf.
	const teile = diffArrays(alt, neu, { timeout: 700 });
	if (!teile) return [{ alt: [0, alt.length], neu: [0, neu.length] }];
	const aus: Aenderung[] = [];
	let [a, b] = [0, 0];
	for (const t of teile) {
		const n = t.value.length;
		if (t.added || t.removed) {
			const letzte = aus.at(-1);
			const dicht = letzte && neu.slice(letzte.neu[1], b).every((w) => /^[^\S\n]+$/.test(w));
			const ziel = dicht ? letzte : { alt: [a, a], neu: [b, b] } satisfies Aenderung;
			if (!dicht) aus.push(ziel as Aenderung);
			ziel.alt[1] = t.removed ? a + n : a;
			ziel.neu[1] = t.added ? b + n : b;
		}
		if (!t.added) a += n;
		if (!t.removed) b += n;
	}
	return aus;
}

/** Stellen in `text`, die aus der Basis stammen und dort seit `vorher` neu sind. */
export function neuesDerBasis(vorher: string[], basis: string[], text: string[], eigene: Aenderung[]): Set<number> {
	const neu = new Set(vergleiche(vorher, basis).flatMap(({ neu: [von, bis] }) => Array.from({ length: bis - von }, (_, i) => von + i)));
	const aus = new Set<number>();
	if (!neu.size) return aus;
	let [a, b] = [0, 0];
	for (const e of [...eigene, { alt: [basis.length, 0], neu: [text.length, 0] }]) {
		for (; a < e.alt[0]; a++, b++) if (neu.has(a)) aus.add(b);
		[a, b] = [e.alt[1], e.neu[1]];
	}
	return aus;
}

export interface Fund {
	art: 'neu' | 'fremd' | 'weg';
	von: number;
	bis: number;
	/** Bei `weg`: was hier stand */
	text: string;
}

/** Vergleicht zwei Texte und nennt die Stellen als Zeichenpositionen im neuen. */
export function textfunde(text: string, { basis, vorher }: Vergleich): Fund[] {
	const [alt, neu] = [woerter(basis), woerter(text)];
	const eigene = vergleiche(alt, neu);
	const orte = [0];
	for (const w of neu) orte.push(orte.at(-1)! + w.length);
	const aus: Fund[] = [];
	for (const e of eigene) {
		if (e.alt[1] > e.alt[0]) aus.push({ art: 'weg', von: orte[e.neu[0]], bis: orte[e.neu[0]], text: alt.slice(...e.alt).join('') });
		if (e.neu[1] > e.neu[0]) aus.push({ art: 'neu', von: orte[e.neu[0]], bis: orte[e.neu[1]], text: '' });
	}
	if (vorher !== null && vorher !== basis) {
		for (const i of neuesDerBasis(woerter(vorher), alt, neu, eigene)) {
			const letzter = aus.at(-1);
			if (letzter?.art === 'fremd' && letzter.bis === orte[i]) letzter.bis = orte[i + 1];
			else aus.push({ art: 'fremd', von: orte[i], bis: orte[i + 1], text: '' });
		}
	}
	return aus.sort((x, y) => x.von - y.von || x.bis - y.bis);
}

export interface Stueck {
	art: 'gleich' | 'neu' | 'weg';
	text: string;
}

/** Der neue Text in Stücken, Gelöschtes steht an seiner alten Stelle. */
export function stuecke(neu: string, alt: string): Stueck[] {
	const aus: Stueck[] = [];
	let stelle = 0;
	for (const f of textfunde(neu, { basis: alt, vorher: null })) {
		aus.push({ art: 'gleich', text: neu.slice(stelle, f.von) });
		aus.push(f.art === 'weg' ? { art: 'weg', text: f.text } : { art: 'neu', text: neu.slice(f.von, f.bis) });
		stelle = f.bis;
	}
	return [...aus, { art: 'gleich' as const, text: neu.slice(stelle) }].filter((s) => s.text);
}

const UMFELD = 30;
const AUSZUG_MAX = 3000;

/** Nur die geänderten Stellen, mit ein paar Worten darum herum. Lange Auszüge enden mit „…“. */
export function auszug(neu: string, alt: string): Stueck[] {
	const alle = stuecke(neu, alt);
	const aus: Stueck[] = [];
	let platz = AUSZUG_MAX;
	for (const [i, { art, text }] of alle.entries()) {
		let t = text;
		if (art === 'gleich') {
			// Nie über die Zeile hinaus, sonst stehen fremde Absätze im Auszug.
			const nach = i ? /^[^\n]*/.exec(text)![0].slice(0, UMFELD) : '';
			const vor = i < alle.length - 1 ? text.slice(text.lastIndexOf('\n') + 1).slice(-UMFELD) : '';
			if (nach.length + vor.length < text.length) {
				const luecke = i && i < alle.length - 1 ? ' …\n' : '';
				t = `${nach}${luecke}${vor}`;
			}
		}
		if (t.length > platz) {
			aus.push({ art, text: `${t.slice(0, platz)} …` });
			break;
		}
		platz -= t.length;
		if (t) aus.push({ art, text: t });
	}
	return aus;
}
