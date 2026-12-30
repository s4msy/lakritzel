import { json } from '@sveltejs/kit';
import { ablage, freigaben, serverstand } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async () => {
	// Wurde eine geteilte Notiz anderswo umbenannt, zieht ihr Link gleich mit um.
	if ((await ablage.abgleichen()).zustand === 'aktuell') await freigaben.aufraeumen();
	return json(serverstand());
};
