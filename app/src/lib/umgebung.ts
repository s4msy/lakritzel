import { fotoPfad } from '#lib/eingang.ts';
import { Fluechtig, Lager } from '#lib/lager.ts';
import type { umgebung as Original } from '../../../src/lib/umgebung.ts';
import { bildAblegen } from './api.ts';
import { drucken, kopieren, ruf } from './bruecke.ts';
import { server } from './verbunden.ts';

/** Was eine andere App geteilt hat (android/kern, Eingang.java). `bilder` nennt die Arten, die Bilder liegen unter /eingang/. */
interface Sendung {
	id: string;
	titel: string;
	text: string;
	bilder: string[];
}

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
		async geteilte() {
			const { sendungen } = await ruf<{ sendungen: Sendung[] }>('geteilt');
			const alle = sendungen.map(async ({ id, titel, text, bilder }) => ({
				titel,
				text,
				url: '',
				bilder: await Promise.all(bilder.map(async (typ, n) => new File([await (await fetch(`/eingang/${id}/${n}`)).blob()], `${n}`, { type: typ })))
			}));
			return { schluessel: sendungen.map((s) => s.id), sendungen: await Promise.all(alle) };
		},
		erledigt: async (ids) => void (await ruf('erledigt', { ids })),
		bildVormerken: async (bild) => bildAblegen(await fotoPfad(bild), bild),
		leeren: async () => {}
	}),
	server: () => server.adresse,
	kopieren,
	drucken,
	ohneNetz: () => false
};
