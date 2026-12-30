import { json, redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { appAnfrage, sitzung } from '#lib/server/auth.ts';
import { starten } from '#lib/server/dienste.ts';

export const init: ServerInit = async () => {
	if (!building) await starten();
};

/** Bis 0.11.0 stand das Token eines Freigabelinks im Pfad. Solche Links gelten weiter. */
const ALTER_LINK = /^\/(teilen|api\/guest)\/([\w-]{32})(\/praesentation)?(?=\/|$)/;

function altesTeilen(pfad: string): Response | null {
	const [alt, art, token, folien = ''] = ALTER_LINK.exec(pfad) ?? [];
	if (!alt) return null;
	if (art === 'teilen') redirect(303, `/teilen${folien}#${token}`);
	// Eine Seite, die beim Update schon offen war. 409 statt 404, sonst hielte sie den Link für beendet.
	return json({ meldung: 'Lakritzel wurde aktualisiert. Bitte lade diese Seite neu, dein Text bleibt erhalten.' }, { status: 409 });
}

export const handle: Handle = async ({ event, resolve }) => {
	Object.assign(event.locals, await sitzung(event.cookies));
	const pfad = event.url.pathname;
	const app = appAnfrage(event.request, pfad);
	if (app === false) return json({ meldung: 'Der Lakritzel-Server nimmt die Verbindung dieser App nicht mehr an. Verbinde sie bitte neu.' }, { status: 401 });
	if (app) event.locals.angemeldet = true;
	const alt = altesTeilen(pfad);
	if (alt) return alt;
	// Freigabelinks weisen sich mit dem Token aus, siehe gastlink.ts.
	const gast = /^\/(?:teilen|api\/guest)(?:\/|$)/.test(pfad);
	if (!event.locals.angemeldet && !gast && pfad !== '/login' && pfad !== '/login/passkey') {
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
