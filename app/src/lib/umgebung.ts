import { Fluechtig, Lager } from '#lib/lager.ts';
import type { umgebung as Original } from '../../../src/lib/umgebung.ts';

/** Fassung der App, siehe src/lib/umgebung.ts */
export const umgebung: typeof Original = {
	app: true,
	// „Senden“ heißt hier nur: in die Datei auf diesem Gerät schreiben.
	sendepause: 300,
	// Die Notizen liegen als Dateien bereit. Der Browserspeicher, der am Handy schon verstummt ist, wird nicht gebraucht.
	neuesLager: () => new Lager(new Fluechtig()),
	neuerEingang: () => ({
		wartet: async () => false,
		senden: async () => {},
		geteilte: async () => ({ schluessel: [], sendungen: [] }),
		leeren: async () => {}
	}),
	ohneNetz: () => false
};
