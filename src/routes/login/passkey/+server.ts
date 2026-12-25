import { json } from '@sveltejs/kit';
import { anmelden } from '#lib/server/auth.ts';
import { lies } from '#lib/server/koerper.ts';
import { anmeldenBeginnen, anmeldenPruefen } from '#lib/server/passkeys.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ cookies, url }) =>
	json(await anmeldenBeginnen(cookies, url), { headers: { 'Cache-Control': 'no-store' } });

const MAX_ANTWORT = 20_000;

/** Läuft an der Bremse vorbei: Passkeys lassen sich nicht erraten und helfen so auch, wenn jemand die Anmeldung bremst. */
export const POST: RequestHandler = async ({ request, cookies, url }) => {
	const antwort = await lies(request, MAX_ANTWORT).then(JSON.parse).catch(() => null);
	const name = await anmeldenPruefen(cookies, url, antwort);
	if (name === null) return json({ meldung: 'Dieser Passkey gilt hier nicht. Melde dich mit dem Passwort an.' }, { status: 400 });
	await anmelden(cookies, url.protocol === 'https:');
	return json({ name });
};
