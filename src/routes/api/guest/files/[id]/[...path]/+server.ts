import { antwort } from '#lib/server/api.ts';
import { ausliefern } from '#lib/server/ausliefern.ts';
import { ablage, freigaben } from '#lib/server/dienste.ts';
import { bildToken } from '#lib/server/gastlink.ts';
import type { RequestHandler } from './$types';

/** Bilder der geteilten Notiz, sonst nichts. */
export const GET: RequestHandler = ({ params, cookies }) =>
	antwort(async () => {
		const pfad = await freigaben.bild(bildToken(cookies, params.id), params.path);
		return ausliefern(pfad, await ablage.datei(pfad));
	});
