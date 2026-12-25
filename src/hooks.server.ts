import { json, redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { istAngemeldet } from '#lib/server/auth.ts';
import { starten } from '#lib/server/dienste.ts';

export const init: ServerInit = async () => {
	if (!building) await starten();
};

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.angemeldet = await istAngemeldet(event.cookies);
	const pfad = event.url.pathname;
	// Freigabelinks weisen sich mit dem Token in der Adresse aus.
	const gast = pfad.startsWith('/teilen/') || pfad.startsWith('/api/guest/');
	if (!event.locals.angemeldet && !gast && pfad !== '/login') {
		if (pfad.startsWith('/api/') || pfad.startsWith('/files/')) {
			return json({ meldung: 'Bitte neu anmelden' }, { status: 401 });
		}
		redirect(303, '/login');
	}
	const antwort = await resolve(event);
	if (gast) {
		antwort.headers.set('X-Robots-Tag', 'noindex, nofollow');
		antwort.headers.set('Cache-Control', 'private, no-store');
	}
	antwort.headers.set('X-Content-Type-Options', 'nosniff');
	antwort.headers.set('Referrer-Policy', 'same-origin');
	antwort.headers.set('X-Frame-Options', 'DENY');
	return antwort;
};
