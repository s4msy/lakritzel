import path from 'node:path';
import {
	DATA_DIR, GIT_AUTHOR_EMAIL, GIT_AUTHOR_NAME, GIT_BRANCH, GIT_REMOTE_URL, GIT_TOKEN, GIT_USERNAME, SATZ_SOCKET, SYNC_MINUTES, TEMPLATE_DIR
} from '$app/env/private';
import { Ablage } from './ablage.ts';
import { Exporter } from './export.ts';
import { Vorlagen } from './vorlagen.ts';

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

export const exporter = new Exporter(ablage, vorlagen, path.join(daten, 'export'), path.resolve(SATZ_SOCKET));

export async function starten() {
	await ablage.starten();
	// Nicht abwarten: Die App soll auch ohne erreichbaren Git-Server hochfahren.
	void ablage.abgleichen();
	setInterval(() => void ablage.abgleichen(), SYNC_MINUTES * 60_000).unref();
}
