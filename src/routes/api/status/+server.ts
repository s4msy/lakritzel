import { json } from '@sveltejs/kit';
import { ablage, serverstand } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => json(serverstand());

/** Konflikthinweise als gelesen markieren. */
export const DELETE: RequestHandler = () => {
	ablage.quittieren();
	return json(serverstand());
};
