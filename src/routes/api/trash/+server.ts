import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Gelöschte Notizen */
export const GET: RequestHandler = () => antwort(() => ablage.geloeschte());

/** Holt eine gelöschte Notiz samt ihren Bildern zurück. */
export const POST: RequestHandler = async ({ request }) => {
	const { pfad, commit } = await request.json().catch(() => ({}));
	if (typeof pfad !== 'string' || typeof commit !== 'string') return json({ meldung: 'Ungültige Anfrage' }, { status: 400 });
	return antwort(async () => {
		await ablage.wiederherstellen(pfad, commit);
		ablage.spaeterAbgleichen(2_000);
		return { pfad };
	});
};
