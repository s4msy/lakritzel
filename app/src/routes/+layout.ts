import { redirect } from '@sveltejs/kit';
import { ruf } from '../lib/bruecke.ts';
import { server } from '../lib/verbunden.ts';
import type { LayoutLoad } from './$types';

export const ssr = false;

export interface Verbindung {
	eingerichtet: boolean;
	adresse?: string;
	/** Eigener Lakritzel-Server für PDF und Gäste */
	server?: string | null;
}

export const load: LayoutLoad = async ({ route, depends }) => {
	depends('app:verbindung');
	const verbindung = await ruf<Verbindung>('stand');
	server.adresse = verbindung.server ?? null;
	if (!verbindung.eingerichtet && route.id !== '/einrichten') redirect(307, '/einrichten');
	return { verbindung };
};
