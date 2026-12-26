import { antwort } from '#lib/server/api.ts';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Text einer früheren Fassung. `as` nennt den damaligen Namen der Notiz. */
export const GET: RequestHandler = ({ params, url }) =>
	antwort(async () => ({ inhalt: await ablage.alteFassung(params.path, params.commit, url.searchParams.get('as') ?? params.path) }));

/** Holt die Bilder dieser Fassung zurück. Den Text setzt der Editor ein. */
export const POST: RequestHandler = ({ params, url }) =>
	antwort(async () => {
		const inhalt = await ablage.fassungHolen(params.path, params.commit, url.searchParams.get('as') ?? params.path);
		ablage.spaeterAbgleichen();
		return { inhalt };
	});
