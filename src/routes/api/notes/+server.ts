import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => antwort(() => ablage.liste());

/** Liest mehrere Notizen auf einmal. Fehlende bleiben in der Antwort weg. */
export const POST: RequestHandler = async ({ request }) => {
	const { pfade } = await request.json().catch(() => ({}));
	if (!Array.isArray(pfade) || pfade.length > 100 || pfade.some((p) => typeof p !== 'string')) {
		return json({ meldung: 'Ungültige Anfrage' }, { status: 400 });
	}
	return antwort(() => ablage.mehrereLesen(pfade));
};
