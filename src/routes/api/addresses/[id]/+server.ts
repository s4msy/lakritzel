import { antwort } from '#lib/server/api.ts';
import { adressbuch } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ params, request }) => {
	const daten = await request.json().catch(() => null);
	return antwort(() => adressbuch.aendern(params.id, daten ?? {}));
};

export const DELETE: RequestHandler = ({ params }) => antwort(() => adressbuch.loeschen(params.id));
