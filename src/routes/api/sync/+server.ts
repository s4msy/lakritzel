import { json } from '@sveltejs/kit';
import { ablage, serverstand } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async () => {
	await ablage.abgleichen();
	return json(serverstand());
};
