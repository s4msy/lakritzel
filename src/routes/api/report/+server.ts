import { json } from '@sveltejs/kit';
import { lies } from '#lib/server/koerper.ts';
import type { RequestHandler } from './$types';

/** Störungen im Browser sieht sonst niemand. So stehen sie bei `docker compose logs lakritzel`. */
export const POST: RequestHandler = async ({ request }) => {
	const daten = await lies(request, 4_000).then(JSON.parse).catch(() => null);
	// Als JSON, damit niemand Zeilen ins Protokoll fälscht.
	const kurz = (s: unknown) => JSON.stringify(String(s ?? '').slice(0, 300));
	console.error(`Meldung aus dem Browser: ${kurz(daten?.meldung)}, Gerät: ${kurz(request.headers.get('User-Agent'))}`);
	return json({});
};
