import { json } from '@sveltejs/kit';
import { ordnerstand } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Zugeklappte Ordner der Notizliste */
export const GET: RequestHandler = async () => json({ stand: await ordnerstand.lesen() });

export const PUT: RequestHandler = async ({ request }) => {
	const daten = await request.json().catch(() => null);
	return (await ordnerstand.merken(daten)) ? json({}) : json({ meldung: 'Ungültige Ordner' }, { status: 400 });
};
