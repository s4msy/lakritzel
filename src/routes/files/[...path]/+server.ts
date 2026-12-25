import { antwort } from '#lib/server/api.ts';
import { ausliefern } from '#lib/server/ausliefern.ts';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Bilder aus dem Notiz-Repo für die Vorschau. */
export const GET: RequestHandler = ({ params }) => antwort(async () => ausliefern(params.path, await ablage.datei(params.path)));
