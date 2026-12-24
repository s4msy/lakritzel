import { fail, redirect } from '@sveltejs/kit';
import { anmelden, pruefePasswort } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.angemeldet) redirect(303, '/');
};

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		const passwort = String((await request.formData()).get('passwort') ?? '');
		if (!passwort || !(await pruefePasswort(passwort))) {
			return fail(400, { fehler: 'Das Passwort stimmt nicht.' });
		}
		await anmelden(cookies, url.protocol === 'https:');
		redirect(303, '/');
	}
};
