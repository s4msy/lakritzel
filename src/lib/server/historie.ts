import path from 'node:path';
import { BILDORDNER } from '#lib/constants.ts';
import type { Altfassung } from '#lib/typen.ts';
import { genannt } from './einbindungen.ts';

interface Schritt {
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

/** Betreff eines Commits, der nur die Wege zu den Bildern an einen neuen Ordner anpasst */
export const BILDWEGE = 'Bildwege: ';

/** Argumente für `git log`, dessen Ausgabe `entziffern` versteht. Zusammenführungen zählen nur, wo sie selbst Text ergeben haben. */
export const LOG = [
	'log', '-z', '--date-order', '--full-history', '-c', '--raw', '--no-abbrev', '-M', '--format=%x01%H%x00%P%x00%aI%x00%aN%x00%aE%x00%s', 'HEAD', '--', ':(icase)*.md'
];

export function entziffern(log: string): Eintrag[] {
	return log
		.split(/\x01(?=[0-9a-f]{40,64}\0)/)
		.slice(1)
		.map((block) => {
			const [commit, eltern, zeit, name, email, betreff, ...rest] = block.split('\0');
			const schritte: Schritt[] = [];
			for (let i = 0; i < rest.length; i++) {
				const kopf = rest[i].trim();
				if (!kopf.startsWith(':')) continue;
				const teile = kopf.split(' ');
				const [blobDavor, blob, art] = [teile.at(-3)!, teile.at(-2)!, teile.at(-1)!];
				const erster = rest[++i];
				if (/^R\d+$/.test(art)) schritte.push({ art: 'umzug', pfad: rest[++i], vorher: erster, blob, blobDavor });
				else schritte.push({ art: /^0+$/.test(blob) ? 'weg' : 'text', pfad: erster, blob, blobDavor });
			}
			return { commit, eltern: eltern.split(' ')[0], zeit, name, email, betreff, schritte };
		});
}

const alsFassung = (e: Eintrag, commit: string, pfad: string, eigene: string): Altfassung => ({
	commit,
	pfad,
	zeit: e.zeit,
	autor: `${e.name} <${e.email}>` === eigene ? null : e.name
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
		if (e.betreff.startsWith(BILDWEGE)) {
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

/** Weg von einer Notiz zum Bildordner */
const zumBildordner = (notiz: string) => `${'../'.repeat(notiz.split('/').length - 1)}${BILDORDNER}/`;

/** In einem anderen Ordner führt der Weg zu den Bildern anders entlang. */
export function wegeAnpassen(inhalt: string, von: string, nach: string): string {
	const [alt, neu] = [zumBildordner(von), zumBildordner(nach)];
	return alt === neu ? inhalt : inhalt.replaceAll(`](${alt}`, `](${neu}`).replaceAll(`](<${alt}`, `](<${neu}`);
}

/** Hochgeladene Bilder, die ein Text nennt: der Name, wie er dasteht, und die Datei dazu. */
export function bilderVon(pfad: string, inhalt: string, vorhanden: Set<string>): Map<string, string> {
	const aus = new Map<string, string>();
	for (const [name, endungen] of genannt(inhalt)) {
		// Dieselbe Reihenfolge wie beim Export: erst neben der Notiz, dann ab der obersten Ebene.
		const orte = [path.posix.dirname(pfad), '.'].flatMap((o) => ['', ...endungen].map((e) => path.posix.join(o, name + e)));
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
