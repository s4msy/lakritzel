import { type Eintrag, textVon } from './lager.ts';
import { KOPF } from './markdown.ts';
import { notizZiel } from './verknuepfung.ts';

/** Ein Stück eines Auszugs, `treffer` ist hervorgehoben. */
export interface Teil {
	text: string;
	treffer: boolean;
}

export interface Stelle {
	/** Zeile in der Datei, ab 0 */
	zeile: number;
	teile: Teil[];
}

export interface Fundnotiz {
	pfad: string;
	/** Die besten Stellen, in der Reihenfolge der Notiz */
	stellen: Stelle[];
	/** Zahl der weiteren Stellen, die hier nicht aufgeführt sind */
	weitere: number;
}

/** Was in der geöffneten Notiz hervorzuheben ist */
export interface Fund {
	muster: RegExp;
	/** Zeile in der Datei, zu der es geht */
	zeile: number;
	/** Liegt sie im Kopfbereich? Der steht beim Kritzeln höchstens ganz oben. */
	kopf: boolean;
}

/** Zahl der Zeilen, die der Kopfbereich belegt */
export const kopfzeilen = (text: string) => KOPF.exec(text)?.[0].trimEnd().split('\n').length ?? 0;

const DAVOR = 30;
const DANACH = 90;
const STELLEN_MAX = 3;

/** Zerlegt die Eingabe in Suchwörter. Was in Anführungszeichen steht, bleibt zusammen. */
export function suchwoerter(eingabe: string): string[] {
	const alle = [...eingabe.normalize('NFC').matchAll(/["„“”]([^"„“”]+)["„“”]?|[^\s"„“”]+/g)].map((t) => (t[1] ?? t[0]).trim());
	return [...new Set(alle.filter(Boolean).map((w) => w.toLocaleLowerCase('de')))];
}

const alsMuster = (wort: string) => wort.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\s+/g, '\\s+');

/** Findet jedes der Wörter, Groß- und Kleinschreibung zählt nicht. Bei gleichem Anfang gewinnt das längste. */
export const muster = (woerter: string[]) => new RegExp([...woerter].sort((a, b) => b.length - a.length).map(alsMuster).join('|'), 'giu');

/** Stehen alle Wörter im Pfad? */
export function imNamen(pfad: string, woerter: string[]): boolean {
	const p = pfad.replace(/\.md$/i, '').normalize('NFC').toLocaleLowerCase('de');
	return woerter.every((w) => p.includes(w));
}

// Alle Wiederholungen sind begrenzt, damit auch seltsame Texte die Suche nicht aufhalten.
const VERWEIS = /!?\[([^\]\n]{0,500})\]\(<?([^)>\n]{0,1000})>?\)(?:\{[^}\n]{0,200}\})?/g;
const DOPPELT = /(\*{2,3}|~~|`{1,3})(?=\S)([^\n]{1,500}?)\1/g;
const STERN = /(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*\n]{1,500})\*(?!\*)/gu;
const STRICH = /(?<![\p{L}\p{N}_])(_{1,2})(?=[^\s_])([^\n]{1,500}?)\1(?![\p{L}\p{N}_])/gu;

function zeileKlar(z: string): string {
	if (/^\s*:::/.test(z) || /^[\s|:=-]+$/.test(z)) return '';
	let s = z.replace(/^\s*(?:>\s?)+/, '').replace(/^\s*(?:#{1,6}|[-+*])\s+/, '').replace(/^\[[ xX]\]\s+/, '');
	if (/^\s*\|/.test(s)) s = s.replace(/^\s*\|\s*|\s*\|\s*$/g, '').replace(/\s*(?<!\\)\|\s*/g, ' · ');
	return s
		.replace(VERWEIS, (_, text: string, ziel: string) => (!text || text === ziel ? ziel : notizZiel('', ziel) ? text : `${text} (${ziel})`))
		.replace(DOPPELT, '$2')
		.replace(STERN, '$1')
		.replace(STRICH, '$2')
		.replace(/\\([\\`*_{}[\]()#+.!|<>~$-])/g, '$1');
}

/** Der Text ohne Markdown-Zeichen, so wie man ihn beim Kritzeln liest. Die Zeilen bleiben, wo sie sind. */
export function klartext(text: string): string {
	const kopf = kopfzeilen(text);
	let zaun = '';
	return text
		.normalize('NFC')
		.split('\n')
		.map((z, i) => {
			// Im Kopfbereich zählen die Angaben, nicht ihre Namen.
			if (i < kopf) return /^(?:---|\.\.\.)\s*$/.test(z) ? '' : z.replace(/^\s*(?:- )?(?:[\w-]+:(?=\s|$))?\s*/, '');
			const marke = /^\s{0,3}(`{3,}|~{3,})/.exec(z)?.[1];
			if (marke && (!zaun || marke.startsWith(zaun))) {
				zaun = zaun ? '' : marke;
				return '';
			}
			return zaun ? z : zeileKlar(z);
		})
		.join('\n');
}

const glatt = (s: string) => s.replace(/\s+/g, ' ');

function stelle(text: string, ort: number, zeile: number, alle: RegExp): Stelle {
	const von = text.lastIndexOf('\n', ort - 1) + 1;
	const ende = text.indexOf('\n', ort);
	const zeilenende = ende < 0 ? text.length : ende;
	let a = Math.max(von, ort - DAVOR);
	// Nicht mitten im Wort anfangen
	if (a > von) a = Math.min(ort, a + (/^\S*\s*/.exec(text.slice(a, ort))?.[0].length ?? 0));
	if (a === ort && ort - von > DAVOR) a = ort - DAVOR;
	const b = Math.max(Math.min(zeilenende, ort + DANACH), Math.min(text.length, ort + 1));
	const auszug = text.slice(a, b);
	const teile: Teil[] = [];
	let i = 0;
	const dazu = (t: string, treffer: boolean) => t && teile.push({ text: glatt(t), treffer });
	for (const t of auszug.matchAll(alle)) {
		dazu(auszug.slice(i, t.index), false);
		dazu(t[0], true);
		i = t.index + t[0].length;
	}
	dazu(auszug.slice(i), false);
	if (a > von) teile.unshift({ text: '… ', treffer: false });
	if (b < zeilenende) teile.push({ text: ' …', treffer: false });
	return { zeile, teile };
}

/** Durchsucht Notiztexte. Merkt sich den Klartext, damit beim Weitertippen nur noch gesucht werden muss. */
export class Suche {
	#klar = new Map<string, { roh: string; klar: string }>();

	/** Übernimmt den Stand des Lagers. Neu aufbereitet wird nur, was sich geändert hat. */
	setze(notizen: Eintrag[]) {
		const neu = new Map<string, { roh: string; klar: string }>();
		for (const e of notizen) {
			const roh = textVon(e);
			const da = this.#klar.get(e.pfad);
			neu.set(e.pfad, da?.roh === roh ? da : { roh, klar: klartext(roh) });
		}
		this.#klar = neu;
	}

	/** Notizen, in denen alle Wörter vorkommen und mindestens eines davon im Text. Die treffendsten zuerst. */
	finde(woerter: string[]): Fundnotiz[] {
		if (!woerter.length) return [];
		const alle = muster(woerter);
		const einzeln = woerter.map((w) => muster([w]));
		const funde: (Fundnotiz & { guete: number })[] = [];
		for (const [pfad, { klar }] of this.#klar) {
			if (!woerter.every((w, i) => imNamen(pfad, [w]) || klar.search(einzeln[i]) >= 0)) continue;
			const name = pfad.slice(pfad.lastIndexOf('/') + 1).replace(/\.md$/i, '').normalize('NFC');
			const orte: { zeile: number; ort: number; guete: number }[] = [];
			let [zeile, gezaehlt] = [0, 0];
			for (const t of klar.matchAll(alle)) {
				for (let n = klar.indexOf('\n', gezaehlt); n >= 0 && n < t.index; n = klar.indexOf('\n', gezaehlt)) {
					zeile++;
					gezaehlt = n + 1;
				}
				// Je Zeile eine Stelle, nur sehr lange Absätze bekommen mehrere.
				const davor = orte.at(-1);
				if (davor?.zeile === zeile && t.index < davor.ort + DANACH) continue;
				const ende = klar.indexOf('\n', t.index);
				const ganz = klar.slice(gezaehlt, ende < 0 ? undefined : ende);
				// Die Überschrift wiederholt meist nur den Namen, der steht schon da.
				if (ganz.trim() === name) continue;
				const umfeld = klar.slice(t.index, Math.max(t.index + t[0].length, Math.min(gezaehlt + ganz.length, t.index + DANACH)));
				orte.push({ zeile, ort: t.index, guete: einzeln.filter((m) => umfeld.search(m) >= 0).length });
			}
			if (!orte.length) continue;
			const beste = [...orte].sort((a, b) => b.guete - a.guete).slice(0, STELLEN_MAX);
			funde.push({
				pfad,
				guete: beste[0].guete,
				stellen: beste.sort((a, b) => a.ort - b.ort).map((o) => stelle(klar, o.ort, o.zeile, alle)),
				weitere: orte.length - beste.length
			});
		}
		const reihenfolge = new Intl.Collator('de', { numeric: true });
		return funde.sort((a, b) => b.guete - a.guete || reihenfolge.compare(a.pfad, b.pfad)).map(({ guete: _, ...f }) => f);
	}
}
