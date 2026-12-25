import { SCHMAL } from './constants.ts';
import { A4 } from './papier.ts';

/** Feste Stufen in Prozent. 100 % ist die Größe auf dem gedruckten Blatt. */
const STUFEN = [50, 75, 100, 125, 150, 200];
export type Zoomwahl = 'seite' | 'breite' | 'ohne' | `${number}`;

export const ZOOMWAHL: [Zoomwahl, string][] = [
	['seite', 'Seitenansicht'],
	['breite', 'Volle Breite'],
	...STUFEN.map((s): [Zoomwahl, string] => [`${s}`, `${s} %`]),
	['ohne', 'Ohne Blatt']
];

/** Abstand zwischen Blatt und Fensterrand in Pixeln */
export const RAND = 20;
const MM = 96 / 25.4;

/** Zoom des Blatts, für „Kritzeln“ und „Beides“ getrennt gemerkt, je Gerät. */
export class Zoom {
	#fach: string;
	wahl = $state<Zoomwahl>('100');
	/** Platz für das Blatt in Pixeln, meldet die Kritzelfläche */
	platz = $state({ breite: 0, hoehe: 0 });

	readonly faktor = $derived.by(() => {
		if (this.wahl !== 'seite' && this.wahl !== 'breite') return this.wahl === 'ohne' ? 1 : Number(this.wahl) / 100;
		const breit = (this.platz.breite - 2 * RAND) / (A4.breite * MM);
		const hoch = (this.platz.hoehe - 2 * RAND) / (A4.hoehe * MM);
		return Math.max(0.2, this.wahl === 'breite' ? breit : Math.min(breit, hoch));
	});

	constructor(ansicht: string) {
		this.#fach = `zoom-${ansicht}`;
		const da = localStorage.getItem(this.#fach);
		if (ZOOMWAHL.some(([w]) => w === da)) this.wahl = da as Zoomwahl;
		// Am Handy wäre die Schrift auf einem ganzen Blatt unlesbar klein.
		else if (matchMedia(SCHMAL).matches) this.wahl = 'ohne';
		else this.wahl = ansicht === 'beides' || innerWidth < 1330 ? 'breite' : '125';
	}

	waehle(wahl: Zoomwahl) {
		this.wahl = wahl;
		localStorage.setItem(this.#fach, wahl);
	}
}
