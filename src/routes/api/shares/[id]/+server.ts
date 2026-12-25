import { antwort } from '#lib/server/api.ts';
import { freigaben } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ params }) =>
	antwort(async () => {
		await freigaben.beenden(params.id);
		return {};
	});
