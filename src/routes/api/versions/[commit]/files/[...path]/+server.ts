import { antwort } from '#lib/server/api.ts';
import { ausliefern } from '#lib/server/ausliefern.ts';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Bilder, wie sie zu einer früheren Fassung gehörten */
export const GET: RequestHandler = ({ params }) =>
	antwort(async () => ausliefern(params.path, await ablage.alteDatei(params.commit, params.path)));
