import { json } from '@sveltejs/kit';
import { neuBeginnen, neuPruefen } from '#lib/server/passkeys.ts';
import type { RequestHandler } from './$types';

const veraltet = () => json({ meldung: 'Bitte bestätige zuerst, dass du es bist.' }, { status: 403 });

/** Beginnt einen neuen Passkey. */
export const POST: RequestHandler = async ({ locals, cookies, url }) =>
	locals.frisch ? json(await neuBeginnen(cookies, url)) : veraltet();

/** Schließt ihn ab. */
export const PUT: RequestHandler = async ({ locals, request, cookies, url }) => {
	if (!locals.frisch) return veraltet();
	const { name, antwort } = await request.json().catch(() => ({}));
	const klar = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
	if (!(await neuPruefen(cookies, url, klar || 'Passkey', antwort))) {
		return json({ meldung: 'Der Passkey ließ sich nicht anlegen. Versuch es noch einmal.' }, { status: 400 });
	}
	return json({ ok: true });
};
