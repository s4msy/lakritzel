import { antwort } from '#lib/server/api.ts';
import { vorlagen } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ params }) =>
	antwort(async () => {
		await vorlagen.entfernen(params.id);
		return {};
	});
