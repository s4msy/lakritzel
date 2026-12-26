import { antwort } from '#lib/server/api.ts';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Frühere Fassungen einer Notiz */
export const GET: RequestHandler = ({ params }) => antwort(() => ablage.fassungen(params.path));
