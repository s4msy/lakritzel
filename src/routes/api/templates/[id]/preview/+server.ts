import { json } from '@sveltejs/kit';
import { vorlagen } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const bild = await vorlagen.bild(params.id);
	if (!bild) return json({ meldung: 'Kein Vorschaubild' }, { status: 404 });
	return new Response(new Uint8Array(bild), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-cache' } });
};
