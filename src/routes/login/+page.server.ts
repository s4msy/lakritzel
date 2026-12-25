import { fail, redirect } from '@sveltejs/kit';
import { anmelden, pruefePasswort } from '#lib/server/auth.ts';
import { absender, Gebremst } from '#lib/server/bremse.ts';
import { lies } from '#lib/server/koerper.ts';
import type { Actions, PageServerLoad } from './$types';

const MAX_FORMULAR = 10_000;

export const load: PageServerLoad = ({ locals }) => {
	if (locals.angemeldet) redirect(303, '/');
};

export const actions: Actions = {
	default: async (event) => {
		const { request, cookies, url } = event;
		const passwort = new URLSearchParams(await lies(request, MAX_FORMULAR).catch(() => '')).get('passwort') ?? '';
		if (!passwort) return fail(400, { fehler: 'Bitte gib dein Passwort ein.' });
		let ok: boolean;
		try {
			ok = await pruefePasswort(passwort, absender(event));
		} catch (e) {
			if (e instanceof Gebremst) return fail(429, { fehler: e.message });
			throw e;
		}
		if (!ok) return fail(400, { fehler: 'Das Passwort stimmt nicht.' });
		await anmelden(cookies, url.protocol === 'https:');
		redirect(303, '/');
	}
};
