import path from 'node:path';
import {
	DATA_DIR, FONT_DIR, GIT_AUTHOR_EMAIL, GIT_AUTHOR_NAME, GIT_BRANCH, GIT_REMOTE_URL, GIT_TOKEN, GIT_USERNAME, SATZ_SOCKET, SYNC_MINUTES, TEMPLATE_DIR
} from '$app/env/private';
import { Adressbuchablage } from './adressbuch.ts';
import { Ablage } from './ablage.ts';
import { Exporter } from './export.ts';
import { Freigaben } from './freigaben.ts';
import { Ordnerstand } from './ordnerstand.ts';
import { Vorlagen } from './vorlagen.ts';
import { Zugang } from './zugang.ts';
import type { Serverstand } from '#lib/typen.ts';

const daten = path.resolve(DATA_DIR);

export const ablage = new Ablage({
	ordner: path.join(daten, 'notizen'),
	remote: GIT_REMOTE_URL,
	branch: GIT_BRANCH,
	benutzer: GIT_USERNAME,
	token: GIT_TOKEN,
	autorName: GIT_AUTHOR_NAME,
	autorEmail: GIT_AUTHOR_EMAIL
});

export const vorlagen = new Vorlagen(path.resolve(TEMPLATE_DIR), path.join(daten, 'vorlagen'));

export const exporter = new Exporter(ablage, vorlagen, path.join(daten, 'export'), path.resolve(SATZ_SOCKET), path.resolve(FONT_DIR));

export const freigaben = new Freigaben(path.join(daten, 'freigaben'), ablage);

export const adressbuch = new Adressbuchablage(path.join(daten, 'adressbuch'));

export const ordnerstand = new Ordnerstand(path.join(daten, 'ansicht'));

export const zugang = new Zugang(path.join(daten, 'anmeldung'));

export const serverstand = (): Serverstand => ({ ...ablage.status, geteilt: freigaben.uebersicht() });

export async function starten() {
	await zugang.starten();
	await ablage.starten();
	await freigaben.starten();
	// Nicht abwarten: Die App soll auch ohne erreichbaren Git-Server hochfahren.
	void ablage.abgleichen();
	setInterval(async () => {
		// Nur nach einem sauberen Abgleich steht fest, welche Notizen es nicht mehr gibt.
		if ((await ablage.abgleichen()).zustand === 'aktuell') await freigaben.aufraeumen().catch((e) => console.error('Aufräumen der Freigaben:', e));
	}, SYNC_MINUTES * 60_000).unref();
}
