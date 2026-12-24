import { json } from '@sveltejs/kit';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => json(ablage.status);

/** Konflikthinweise als gelesen markieren. */
export const DELETE: RequestHandler = () => {
	ablage.quittieren();
	return json(ablage.status);
};
