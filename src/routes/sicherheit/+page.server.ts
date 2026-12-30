import { fail, redirect } from '@sveltejs/kit';
import { renderSVG } from 'uqr';
import { anmelden, apps } from '#lib/server/auth.ts';
import { zugang } from '#lib/server/dienste.ts';
import { totpAdresse } from '#lib/server/totp.ts';
import type { Actions, PageServerLoad } from './$types';

/** Wer ein offenes Gerät findet, soll die Anmeldung nicht umbauen können. */
function verlangeFrisch(locals: App.Locals) {
	if (!locals.frisch) redirect(303, '/login?erneut');
}

function einrichtung(url: URL) {
	const geheimnis = zugang.totpNeu;
	if (!geheimnis) return null;
	const adresse = totpAdresse(geheimnis, url.hostname);
	return { geheimnis: geheimnis.match(/.{4}/g)!.join(' '), adresse, qr: renderSVG(adresse, { border: 3 }) };
}

export const load: PageServerLoad = ({ locals }) => {
	verlangeFrisch(locals);
	return {
		passkeys: zugang.passkeys.map(({ id, name, angelegt, zuletzt }) => ({ id, name, angelegt, zuletzt })),
		apps: apps.liste(),
		totpSeit: zugang.totpSeit,
		notfallcodes: zugang.notfallcodes
	};
};

export const actions: Actions = {
	passkeyWeg: async ({ locals, request }) => {
		verlangeFrisch(locals);
		await zugang.passkeyWeg(String((await request.formData()).get('id') ?? ''));
		return { meldung: 'Passkey entfernt. In deinem Passwortspeicher kannst du ihn jetzt auch löschen.' };
	},
	appDazu: async ({ locals, request, url }) => {
		verlangeFrisch(locals);
		const schluessel = await apps.dazu(String((await request.formData()).get('name') ?? ''));
		return { appcode: `${url.origin}/#${schluessel}` };
	},
	appWeg: async ({ locals, request }) => {
		verlangeFrisch(locals);
		await zugang.appWeg(String((await request.formData()).get('id') ?? ''));
		return { meldung: 'Die App kommt nicht mehr auf diesen Server. Ihre Notizen gleicht sie weiter mit Git ab.' };
	},
	totpBeginnen: ({ locals, url }) => {
		verlangeFrisch(locals);
		zugang.totpBeginnen();
		return { einrichtung: einrichtung(url) };
	},
	totpBestaetigen: async ({ locals, request, url }) => {
		verlangeFrisch(locals);
		const codes = await zugang.totpBestaetigen(String((await request.formData()).get('code') ?? ''));
		if (codes) return { codes };
		const e = einrichtung(url);
		return fail(400, {
			einrichtung: e,
			fehler: e ? 'Der Code passt nicht. Stimmt die Uhrzeit auf dem Handy?' : 'Das hat zu lange gedauert. Bitte noch einmal einrichten.'
		});
	},
	totpAus: async ({ locals }) => {
		verlangeFrisch(locals);
		await zugang.totpAus();
		return { meldung: 'Beim Passwort wird kein Code mehr verlangt.' };
	},
	notfallcodesNeu: async ({ locals }) => {
		verlangeFrisch(locals);
		if (!zugang.totpSeit) return fail(400, { fehler: 'Notfallcodes gibt es nur zusammen mit der Authenticator-App.' });
		return { codes: await zugang.notfallcodesNeu() };
	},
	andereAbmelden: async ({ locals, cookies, url }) => {
		verlangeFrisch(locals);
		await zugang.alleAbmelden();
		await anmelden(cookies, url.protocol === 'https:');
		return { meldung: 'Alle anderen Geräte müssen sich neu anmelden.' };
	}
};
