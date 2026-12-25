import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { freigaben } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => json(freigaben.zu(url.searchParams.get('note') ?? ''));

/** Legt einen Freigabelink an und liefert alle Links der Notiz. */
export const POST: RequestHandler = async ({ request }) => {
	const { pfad, recht, tage } = await request.json().catch(() => ({}));
	if (typeof pfad !== 'string') return json({ meldung: 'Ungültige Anfrage' }, { status: 400 });
	return antwort(async () => {
		await freigaben.anlegen(pfad, recht, tage);
		return freigaben.zu(pfad);
	});
};
