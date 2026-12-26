import { KASTEN } from './haken.ts';
import { ohneAufgaben } from './kopfbereich.ts';
import { md } from './kritzeln/lesen.ts';
import { type Eintrag, textVon } from './lager.ts';
import { KOPF } from './markdown.ts';
import { istVorlage } from './textvorlagen.ts';

export interface Aufgabe {
	/** Zeile in der Datei, ab 0 */
	zeile: number;
	/** Wortlaut dieser Zeile. Daran ist die Aufgabe wiederzuerkennen, wenn sich darüber etwas verschoben hat. */
	quelle: string;
	/** Ohne Markdown-Zeichen, so wie man es beim Kritzeln liest */
	text: string;
	erledigt: boolean;
	/** Zahl der Aufgaben, unter denen sie eingerückt steht */
	tiefe: number;
}

export interface Aufgabennotiz {
	pfad: string;
	aufgaben: Aufgabe[];
	/** Steht `aufgaben: nein` im Kopfbereich? */
	ausgeblendet: boolean;
}

/** Die meisten Notizen haben keine Kästchen. Nur die übrigen lohnen das Zerlegen. */
const VERDACHT = /^[ \t>]*(?:[-+*]|\d{1,9}[.)])[ \t].*\[[ xX]\][ \t]/m;

/** Alle Aufgaben einer Notiz. Es gilt dieselbe Deutung wie beim Kritzeln, Kästchen in Codeblöcken zählen also nicht. */
export function aufgabenIn(text: string): Aufgabe[] {
	if (!VERDACHT.test(text)) return [];
	const kopf = KOPF.exec(text)?.[0] ?? '';
	const versatz = kopf.split('\n').length - 1;
	const zeilen = text.split('\n');
	const aus: Aufgabe[] = [];
	/** Für jeden umgebenden Listenpunkt: Ist er eine Aufgabe? */
	const punkte: boolean[] = [];
	for (const t of md.parse(text.slice(kopf.length), {})) {
		if (t.type === 'list_item_open') punkte.push(false);
		else if (t.type === 'list_item_close') punkte.pop();
		const kasten = t.children?.[0];
		if (kasten?.type !== 'kaestchen' || !t.map) continue;
		const zeile = t.map[0] + versatz;
		if (!KASTEN.test(zeilen[zeile])) continue;
		const inhalt = t.children!.map((k) => (/break$/.test(k.type) ? ' ' : /^(?:kommentar|fussnote)$/.test(k.type) ? '' : k.content));
		const wortlaut = inhalt.join('').replace(/\s+/g, ' ').trim();
		// Freie Stelle aus der Vorlage „Protokoll“
		if (wortlaut === '…') continue;
		aus.push({
			zeile,
			quelle: zeilen[zeile],
			text: wortlaut || '(ohne Text)',
			erledigt: !!kasten.meta?.an,
			tiefe: punkte.filter(Boolean).length
		});
		punkte[punkte.length - 1] = true;
	}
	return aus;
}

const reihenfolge = new Intl.Collator('de', { numeric: true });

/** Aufgaben aller Notizen. Zerlegt wird nur, was sich geändert hat. */
export class Aufgabensammlung {
	#notizen = new Map<string, Aufgabennotiz>();

	setze(alle: Eintrag[]) {
		this.#notizen.clear();
		for (const e of alle) this.aendere(e.pfad, e);
	}

	/** `undefined`: Die Notiz gibt es nicht mehr. */
	aendere(pfad: string, e: Eintrag | undefined) {
		// Was in einer Textvorlage steht, hat niemand zu erledigen.
		const text = e && !istVorlage(pfad) ? textVon(e) : '';
		const aufgaben = aufgabenIn(text);
		if (aufgaben.length) this.#notizen.set(pfad, { pfad, aufgaben, ausgeblendet: ohneAufgaben(text) });
		else this.#notizen.delete(pfad);
	}

	/** Notizen mit Aufgaben, auch erledigten und ausgeblendeten, sortiert wie die Notizliste */
	liste(): Aufgabennotiz[] {
		return [...this.#notizen.values()].sort((a, b) => reihenfolge.compare(a.pfad, b.pfad));
	}
}
