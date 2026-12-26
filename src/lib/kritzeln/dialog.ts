import type { Quellart } from './befehle.ts';

export type Dialogart = 'verweis' | 'bild' | 'tabelle' | Quellart;

/** Womit ein Eingabedialog startet. Fehlt `neu`, wird Vorhandenes geändert. */
export interface Dialogstart {
	art: Dialogart;
	neu: boolean;
	ziel?: string;
	text?: string;
	quelle?: string;
	gross?: boolean;
}

/** Kürzester Verweis von einer Notiz zu einer anderen Datei im Repo. */
export function verweisZu(von: string, nach: string): string {
	const a = von.split('/').slice(0, -1);
	const b = nach.split('/');
	let gleich = 0;
	while (gleich < a.length && gleich < b.length - 1 && a[gleich] === b[gleich]) gleich++;
	const weg = [...a.slice(gleich).map(() => '..'), ...b.slice(gleich)].join('/').replace(/[%?#`]/g, encodeURIComponent);
	// „Termin: Montag.md“ sähe sonst aus wie eine Adresse mit eigenem Protokoll.
	return /^[^/]*:/.test(weg) ? `./${weg}` : weg;
}
