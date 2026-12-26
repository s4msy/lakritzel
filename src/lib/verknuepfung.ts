import { BILDORDNER } from './constants.ts';
import { verweisZu } from './kritzeln/dialog.ts';
import { relativ } from './markdown.ts';

/** Name einer Notiz, wie er in der Liste steht */
export const notizname = (pfad: string) => pfad.slice(pfad.lastIndexOf('/') + 1).replace(/\.md$/i, '');
export const ohneEndung = (pfad: string) => pfad.replace(/\.md$/i, '');

/** Die Notiz, zu der ein Link führt. Null: Er führt woandershin. */
export function notizZiel(pfad: string, ziel: string): string | null {
	const lokal = relativ(pfad, ziel);
	return lokal?.toLowerCase().endsWith('.md') ? lokal.normalize('NFC') : null;
}

/* ---------- Schreiben ---------- */

/** Linkziel, wie es in der Datei zwischen den runden Klammern steht. */
export function alsZiel(adresse: string, titel = ''): string {
	const a = !adresse || /[\s()<>]/.test(adresse) ? `<${adresse.replace(/[<>]/g, '\\$&')}>` : adresse;
	return titel ? `${a} "${titel.replace(/["\\]/g, '\\$&')}"` : a;
}

const alsText = (s: string) => s.replace(/[[\]\\*_`<$~]/g, '\\$&');

/** Gewöhnlicher Markdown-Link von einer Notiz zu einer anderen. */
export const notizlink = (von: string, nach: string) => `[${alsText(notizname(nach))}](${alsZiel(verweisZu(von, nach))})`;

/* ---------- Lesen ---------- */

interface Fund {
	/** Notiz, auf die der Link zeigt */
	notiz: string;
	/** Sprungmarke samt `#`, oder leer */
	marke: string;
	/** Wo das Ziel im Text steht, samt spitzer Klammern */
	ziel: [von: number, bis: number];
	/** Wo der angezeigte Text steht. Fehlt bei `[name]: ziel`. */
	text: [von: number, bis: number] | null;
}

// Alle Wiederholungen sind begrenzt, damit auch seltsame Texte niemanden aufhalten.
const SPITZ = String.raw`<(?:[^<>\n\\]|\\.){0,1000}>`;
const LINK = new RegExp(
	String.raw`(?<![\\!])\[((?:[^[\]\\]|\\.|\[[^[\]]{0,200}\]){0,500})\]\(\s{0,20}(${SPITZ}|(?:[^\s()\\<]|\\\S|\([^\s()]{0,200}\)){1,1000})(?=\s{0,20}[)"'(])`,
	'gd'
);
const ZIELZEILE = new RegExp(String.raw`^ {0,3}\[[^\]^][^\]\n]{0,998}\]:\s{0,20}(${SPITZ}|[^\s<]\S{0,1000})`, 'gmd');
const CODE = /(?<![\\`])(`{1,10})(?!`)(?:[^\n]|\n(?!\s*\n)){1,1000}?(?<!`)\1(?!`)/g;

/** Derselbe Text, in dem Code durch Leerzeichen ersetzt ist. Alle Stellen bleiben, wo sie sind. */
function ohneCode(text: string): string {
	let zaun = '';
	const zeilen = text.split('\n').map((z) => {
		const marke = /^\s{0,3}(?:>\s?)*(`{3,}|~{3,})/.exec(z)?.[1];
		if (!zaun && !marke) return z;
		if (!zaun) zaun = marke!;
		else if (marke?.startsWith(zaun) && !z.trim().replace(/^(?:>\s?)+/, '').slice(marke.length).trim()) zaun = '';
		return ' '.repeat(z.length);
	});
	return zeilen.join('\n').replace(CODE, (s) => s.replace(/[^\n]/g, ' '));
}

const demaskiert = (s: string) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');

/** Alle Links einer Notiz zu anderen Notizen, der Reihe nach. */
function links(text: string, pfad: string): Fund[] {
	if (!/\.md/i.test(text)) return [];
	const klar = ohneCode(text);
	const aus: Fund[] = [];
	const dazu = (ziel: [number, number], stelle: Fund['text']) => {
		const roh = text.slice(...ziel);
		if (!/\.md/i.test(roh)) return;
		const adresse = demaskiert(roh.startsWith('<') ? roh.slice(1, -1) : roh);
		const notiz = notizZiel(pfad, adresse);
		if (notiz) aus.push({ notiz, marke: /#.*$/.exec(adresse)?.[0] ?? '', ziel, text: stelle });
	};
	for (const m of klar.matchAll(LINK)) dazu(m.indices![2]!, m.indices![1]!);
	for (const m of klar.matchAll(ZIELZEILE)) dazu(m.indices![1]!, null);
	return aus.sort((a, b) => a.ziel[0] - b.ziel[0]);
}

/** Notizen, auf die ein Text verweist */
export const verlinkteNotizen = (text: string, pfad: string) => new Set(links(text, pfad).map((l) => l.notiz));

/**
 * Passt Links an, nachdem eine Notiz von `von` nach `nach` umgezogen ist. Der Text selbst stand vorher unter `alt`
 * und steht jetzt unter `neu`. Alles andere bleibt Zeichen für Zeichen gleich.
 */
export function verweiseAnpassen(text: string, alt: string, neu: string, von = alt, nach = neu): string {
	let aus = '';
	let i = 0;
	const ersetze = ([a, b]: [number, number], durch: string) => {
		aus += text.slice(i, a) + durch;
		i = b;
	};
	const frueher = von.normalize('NFC');
	for (const l of links(text, alt)) {
		const gemeint = l.notiz === frueher ? nach : l.notiz;
		const stimmt = notizZiel(neu, demaskiert(text.slice(...l.ziel).replace(/^<|>$/g, ''))) === gemeint.normalize('NFC');
		if (stimmt) continue;
		// Wer den Text selbst formuliert hat, behält ihn. Der bloße Name zieht mit.
		if (gemeint === nach && l.text && demaskiert(text.slice(...l.text)).normalize('NFC') === notizname(frueher)) ersetze(l.text, alsText(notizname(nach)));
		ersetze(l.ziel, alsZiel(verweisZu(neu, gemeint) + l.marke));
	}
	return aus + text.slice(i);
}

/** Weiß, welche Notiz welche erwähnt. */
export class Verweisnetz {
	#von = new Map<string, { text: string; ziele: Set<string> }>();

	/** Übernimmt den Text einer Notiz, `null` für eine, die es nicht mehr gibt. Wahr, wenn sich an den Links etwas geändert hat. */
	merke(pfad: string, text: string | null): boolean {
		const da = this.#von.get(pfad);
		if (text === null) {
			this.#von.delete(pfad);
			return !!da?.ziele.size;
		}
		if (da?.text === text) return false;
		const ziele = verlinkteNotizen(text, pfad);
		this.#von.set(pfad, { text, ziele });
		return ziele.size !== (da?.ziele.size ?? 0) || [...ziele].some((z) => !da?.ziele.has(z));
	}

	/** Notizen, in denen ein Link zu dieser steht */
	erwaehnungen(pfad: string): string[] {
		const gesucht = pfad.normalize('NFC');
		return [...this.#von]
			.filter(([p, { ziele }]) => p !== pfad && ziele.has(gesucht))
			.map(([p]) => p)
			.sort((a, b) => notizname(a).localeCompare(notizname(b), 'de', { numeric: true }));
	}
}

/* ---------- Auswahl beim Tippen von [[ ---------- */

/** Was hinter `[[` steht, solange noch ausgewählt wird. */
export const AUSWAHL = /\[\[([^[\]\n]{0,80})$/;
const HOECHSTENS = 30;

/** Notizen, die zur Eingabe passen. Treffer am Anfang des Namens zuerst, dann im Namen, dann im Ordner. */
export function vorschlaege(notizen: string[], pfad: string, eingabe: string): string[] {
	const klein = (s: string) => s.normalize('NFC').toLocaleLowerCase('de');
	const worte = klein(eingabe).split(/\s+/).filter(Boolean);
	const rang = (p: string) => {
		const name = klein(notizname(p));
		return !worte.length || name.startsWith(worte[0]) ? 0 : worte.every((w) => name.includes(w)) ? 1 : 2;
	};
	return notizen
		.filter((p) => p !== pfad && worte.every((w) => klein(ohneEndung(p)).includes(w)))
		.map((p) => [rang(p), p] as const)
		.sort(([a], [b]) => a - b)
		.slice(0, HOECHSTENS)
		.map(([, p]) => p);
}

export const ordnerVon = (pfad: string) => pfad.slice(0, Math.max(0, pfad.lastIndexOf('/')));

/** Weg von einer Notiz zum Bildordner */
const zumBildordner = (notiz: string) => `${'../'.repeat(notiz.split('/').length - 1)}${BILDORDNER}/`;

/** In einem anderen Ordner führt der Weg zu Bildern und anderen Notizen anders entlang. */
export function wegeAnpassen(text: string, von: string, nach: string): string {
	const inhalt = verweiseAnpassen(text, von, nach);
	const [alt, neu] = [zumBildordner(von), zumBildordner(nach)];
	return alt === neu ? inhalt : inhalt.replaceAll(`](${alt}`, `](${neu}`).replaceAll(`](<${alt}`, `](<${neu}`);
}
