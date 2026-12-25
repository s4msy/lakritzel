import { antwort } from '#lib/server/api.ts';
import { ausliefern } from '#lib/server/ausliefern.ts';
import { ablage, freigaben } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Bilder der geteilten Notiz, sonst nichts. */
export const GET: RequestHandler = ({ params }) =>
	antwort(async () => {
		const pfad = await freigaben.bild(params.token, params.path);
		return ausliefern(pfad, await ablage.datei(pfad));
	});
