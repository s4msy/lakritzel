import { antwort } from '#lib/server/api.ts';
import { adressbuch } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => antwort(() => adressbuch.lesen());

/** Neue Adresse. Wie bei allen Änderungen kommt das ganze Adressbuch zurück. */
export const POST: RequestHandler = async ({ request }) => {
	const daten = await request.json().catch(() => null);
	return antwort(() => adressbuch.dazu(daten ?? {}));
};

/** Eigener Absender */
export const PUT: RequestHandler = async ({ request }) => {
	const daten = await request.json().catch(() => null);
	return antwort(() => adressbuch.absenderSetzen(daten ?? {}));
};

/** Schrift für neue Notizen */
export const PATCH: RequestHandler = async ({ request }) => {
	const daten = await request.json().catch(() => null);
	return antwort(() => adressbuch.schriftMerken(daten?.schrift ?? null));
};
