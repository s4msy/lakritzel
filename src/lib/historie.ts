import { VERWEISE } from './constants.ts';
import { genannt } from './genannt.ts';
import { ordnerVon } from './verknuepfung.ts';
import type { Altfassung } from './typen.ts';

export interface Schritt {
	/** `weg`: gelöscht, `umzug`: kam unter `vorher` von woanders */
	art: 'text' | 'weg' | 'umzug';
	pfad: string;
	vorher?: string;
	blob: string;
	/** Inhalt vor diesem Commit */
	blobDavor: string;
}

export interface Eintrag {
	commit: string;
	eltern: string;
	zeit: string;
	name: string;
	email: string;
	betreff: string;
	schritte: Schritt[];
}

/** Bis 0.14 hieß er anders, die Commits gibt es weiterhin. */
const NUR_WEGE = new RegExp(`^(?:${VERWEISE}|Bildwege: )`);

/** So heißt der Autor, wenn niemand etwas anderes einstellt. Server und App können verschiedene Mailadressen tragen. */
const LAKRITZEL = 'Lakritzel';

const alsFassung = (e: Eintrag, commit: string, pfad: string, eigene: string): Altfassung => ({
	commit,
	pfad,
	zeit: e.zeit,
	autor: e.name === LAKRITZEL || `${e.name} <${e.email}>` === eigene ? null : e.name
});

/** Frühere Fassungen einer Notiz, die neueste zuerst, auch über Umbenennungen hinweg. Was genau dem heutigen Stand gleicht, fehlt. */
export function fassungenVon(log: Eintrag[], pfad: string, heute: string, eigene: string): Altfassung[] {
	const aus: Altfassung[] = [];
	const gleich = new Set([heute]);
	let name = pfad;
	let letzter = '';
	for (const e of log) {
		const s = e.schritte.find((s) => s.pfad === name);
		if (!s || s.art === 'weg') continue;
		if (NUR_WEGE.test(e.betreff)) {
			if (gleich.has(s.blob)) gleich.add(s.blobDavor);
			continue;
		}
		if (!gleich.has(s.blob)) {
			// Beim Umbenennen bleibt der Text derselbe. Es zählt, wann er geschrieben wurde.
			if (s.blob === letzter) aus.pop();
			aus.push(alsFassung(e, e.commit, name, eigene));
		}
		letzter = s.blob;
		if (s.art === 'umzug') name = s.vorher!;
	}
	return aus;
}

/** Verfolgt Umbenennungen bis zum heutigen Namen. Null: Zuletzt wurde die Notiz nicht umbenannt. */
export function nachUmzug(log: Eintrag[], pfad: string): string | null {
	const umzug = (e: Eintrag, von: string) => e.schritte.find((s) => s.vorher === von)?.pfad;
	const letzte = log.findIndex((e) => e.schritte.some((s) => s.pfad === pfad || s.vorher === pfad));
	let name = letzte < 0 ? undefined : umzug(log[letzte], pfad);
	if (!name) return null;
	for (let i = letzte - 1; i >= 0; i--) name = umzug(log[i], name) ?? name;
	return name;
}

/** Notizen, die es nicht mehr gibt, zuletzt Gelöschtes zuerst. `commit` ist der Stand direkt vor dem Löschen. */
export function geloeschteVon(log: Eintrag[], vorhanden: Iterable<string>, eigene: string): Altfassung[] {
	const erledigt = new Set(vorhanden);
	const aus: Altfassung[] = [];
	for (const e of log) {
		for (const s of e.schritte) {
			if (s.art !== 'weg' || erledigt.has(s.pfad)) continue;
			erledigt.add(s.pfad);
			aus.push(alsFassung(e, e.eltern, s.pfad, eigene));
		}
	}
	return aus;
}

/** Löst `..` und `.` auf. Führt der Weg oben hinaus, passt das Ergebnis zu keiner Datei. */
function zusammen(heim: string, name: string): string {
	const weg: string[] = [];
	for (const t of `${heim}/${name}`.split('/')) {
		if (t === '..' && weg.length && weg.at(-1) !== '..') weg.pop();
		else if (t && t !== '.') weg.push(t);
	}
	return weg.join('/');
}

/** Hochgeladene Bilder, die ein Text nennt: der Name, wie er dasteht, und die Datei dazu. */
export function bilderVon(pfad: string, inhalt: string, vorhanden: Set<string>): Map<string, string> {
	const aus = new Map<string, string>();
	for (const [name, endungen] of genannt(inhalt)) {
		// Dieselbe Reihenfolge wie beim Export: erst neben der Notiz, dann ab der obersten Ebene.
		const orte = [ordnerVon(pfad), ''].flatMap((o) => ['', ...endungen].map((e) => zusammen(o, name + e)));
		const da = orte.find((o) => vorhanden.has(o));
		if (da && /\.(?:png|jpe?g)$/i.test(da)) aus.set(name, da);
	}
	return aus;
}

/** Ersetzt den Namen eines Bildes überall, wo er als Ziel dasteht. */
export function bildUmbenennen(inhalt: string, alt: string, neu: string): string {
	let text = inhalt;
	for (const wort of new Set([alt, encodeURI(alt)])) {
		text = text.replace(new RegExp(`(?<=[(<{\\s])${wort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[)>}\\s]|$)`, 'g'), () => neu);
	}
	return text;
}
