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

/** Ein Wort oder Zeichen, wie es verglichen wird */
export interface Glied {
	schluessel: string;
	/** Nummer der Zeile, in der es steht */
	zeile: number;
	/** `zeichen` sind Satzzeichen und Umbrüche. Sie sagen nichts darüber, ob zwei Zeilen dasselbe meinen. */
	art: 'wort' | 'leer' | 'zeichen';
}

export const gliedart = (w: string): Glied['art'] => (/^[^\S\n]+$/.test(w) ? 'leer' : /[\p{L}\p{N}]/u.test(w) ? 'wort' : 'zeichen');

export function glieder(text: string): Glied[] {
	let zeile = 0;
	return woerter(text).map((w) => ({ schluessel: w, zeile: w === '\n' ? zeile++ : zeile, art: gliedart(w) }));
}

type Bereich = [von: number, bis: number];

/** Gleiche Stücke zweier Folgen als Paare von Stellen, `null` nach Ablauf der Zeit */
function gleiche(alt: string[], neu: string[], timeout: number): Bereich[] | null {
	const teile = diffArrays(alt, neu, { timeout });
	if (!teile) return null;
	const aus: Bereich[] = [];
	let [a, b] = [0, 0];
	for (const t of teile) {
		if (!t.added && !t.removed) for (let i = 0; i < t.value.length; i++) aus.push([a + i, b + i]);
		if (!t.added) a += t.value.length;
		if (!t.removed) b += t.value.length;
	}
	return aus;
}

function zeilen(folge: Glied[]): Bereich[] {
	const aus: Bereich[] = [];
	folge.forEach((g, i) => {
		if (i && g.zeile === folge[i - 1].zeile) aus.at(-1)![1] = i + 1;
		else aus.push([i, i + 1]);
	});
	return aus;
}

/** Wirft Übereinstimmungen weg, die nur Zufall sind: ein „für“ oder ein Leerzeichen in zwei ganz verschiedenen Zeilen. */
function ohneZufall(paare: Bereich[], alt: Glied[], neu: Glied[]): Bereich[] {
	const zaehle = (folge: Glied[]) => {
		const n = new Map<number, number>();
		for (const g of folge) if (g.art === 'wort') n.set(g.zeile, (n.get(g.zeile) ?? 0) + 1);
		return n;
	};
	const [imAlten, imNeuen] = [zaehle(alt), zaehle(neu)];
	const paar = ([a, b]: Bereich) => `${alt[a].zeile} ${neu[b].zeile}`;
	const gemeinsam = new Map<string, number>();
	for (const p of paare) if (alt[p[0]].art === 'wort') gemeinsam.set(paar(p), (gemeinsam.get(paar(p)) ?? 0) + 1);
	return paare.filter((p) => {
		const [x, y] = [imAlten.get(alt[p[0]].zeile) ?? 0, imNeuen.get(neu[p[1]].zeile) ?? 0];
		const n = gemeinsam.get(paar(p)) ?? 0;
		// Die zweite Bedingung gilt für geteilte, verbundene und stark verlängerte Absätze.
		return x + y === 0 || 2 * n >= 0.5 * (x + y) || (n > 0 && n >= 0.8 * Math.min(x, y));
	});
}

/**
 * Unterschiede zweier Folgen. Erst zählen ganze Zeilen, nur in ähnlichen Zeilen einzelne Wörter. Eine ersetzte Zeile
 * erscheint so als Ganzes. Ein unverändertes Leerzeichen zwischen zwei Änderungen zählt mit, das liest sich ruhiger.
 */
export function vergleiche(alt: Glied[], neu: Glied[]): Aenderung[] {
	const ende = Date.now() + 700;
	const [altZeilen, neuZeilen] = [zeilen(alt), zeilen(neu)];
	const text = (folge: Glied[], z: Bereich[]) => z.map((b) => folge.slice(...b).map((g) => g.schluessel).join('\x01'));
	const paare: Bereich[] = [];
	let [a, b] = [0, 0];
	for (const [i, j] of [...(gleiche(text(alt, altZeilen), text(neu, neuZeilen), 700) ?? []), [altZeilen.length, neuZeilen.length]]) {
		const [vonA, vonB] = [altZeilen[i]?.[0] ?? alt.length, neuZeilen[j]?.[0] ?? neu.length];
		if (vonA > a && vonB > b) {
			const [x, y] = [alt.slice(a, vonA), neu.slice(b, vonB)];
			const namen = (folge: Glied[]) => folge.map((g) => g.schluessel);
			// Bei völlig verschiedenen Texten hilft keine Feinarbeit, sie hielte nur den Browser auf.
			const gleich = gleiche(namen(x), namen(y), Math.max(1, ende - Date.now())) ?? [];
			for (const [k, l] of ohneZufall(gleich, x, y)) paare.push([a + k, b + l]);
		}
		const laenge = altZeilen[i] ? altZeilen[i][1] - vonA : 0;
		for (let k = 0; k < laenge; k++) paare.push([vonA + k, vonB + k]);
		[a, b] = [vonA + laenge, vonB + laenge];
	}

	const aus: Aenderung[] = [];
	[a, b] = [0, 0];
	for (const [i, j] of [...paare, [alt.length, neu.length]]) {
		if (i > a || j > b) {
			const letzte = aus.at(-1);
			if (letzte && neu.slice(letzte.neu[1], b).every((g) => g.art === 'leer')) [letzte.alt[1], letzte.neu[1]] = [i, j];
			else aus.push({ alt: [a, i], neu: [b, j] });
		}
		[a, b] = [i + 1, j + 1];
	}
	return aus;
}

/** Stellen in `text`, die aus der Basis stammen und dort seit `vorher` neu sind. */
export function neuesDerBasis(vorher: Glied[], basis: Glied[], text: Glied[], eigene: Aenderung[]): Set<number> {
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
	const [alt, neu] = [glieder(basis), glieder(text)];
	const eigene = vergleiche(alt, neu);
	const orte = [0];
	for (const w of neu) orte.push(orte.at(-1)! + w.schluessel.length);
	const aus: Fund[] = [];
	for (const e of eigene) {
		if (e.alt[1] > e.alt[0]) aus.push({ art: 'weg', von: orte[e.neu[0]], bis: orte[e.neu[0]], text: alt.slice(...e.alt).map((g) => g.schluessel).join('') });
		if (e.neu[1] > e.neu[0]) aus.push({ art: 'neu', von: orte[e.neu[0]], bis: orte[e.neu[1]], text: '' });
	}
	if (vorher !== null && vorher !== basis) {
		for (const i of neuesDerBasis(glieder(vorher), alt, neu, eigene)) {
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
