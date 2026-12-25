import { fail, redirect } from '@sveltejs/kit';
import { anmelden, imZwischenschritt, pruefePasswort, zwischenschritt } from '#lib/server/auth.ts';
import { absender, bremse, Gebremst } from '#lib/server/bremse.ts';
import { zugang } from '#lib/server/dienste.ts';
import { lies } from '#lib/server/koerper.ts';
import type { Codeurteil } from '#lib/server/zugang.ts';
import type { Actions, PageServerLoad } from './$types';

const MAX_FORMULAR = 10_000;

/** `?erneut`: Wer schon angemeldet ist, bestätigt sich für die Sicherheitsseite noch einmal. */
const ziel = (url: URL) => (url.searchParams.has('erneut') ? '/sicherheit' : '/');

const feld = async (request: Request, name: string) =>
	new URLSearchParams(await lies(request, MAX_FORMULAR).catch(() => '')).get(name) ?? '';

export const load: PageServerLoad = ({ locals, url }) => {
	const erneut = url.searchParams.has('erneut');
	if (locals.angemeldet && !erneut) redirect(303, '/');
	return { erneut: erneut && locals.angemeldet, passkeys: zugang.passkeys.length > 0 };
};

export const actions: Actions = {
	passwort: async (event) => {
		const { request, cookies, url } = event;
		const passwort = await feld(request, 'passwort');
		if (!passwort) return fail(400, { fehler: 'Bitte gib dein Passwort ein.' });
		let ok: boolean;
		try {
			ok = await pruefePasswort(passwort, absender(event));
		} catch (e) {
			if (e instanceof Gebremst) return fail(429, { fehler: e.message });
			throw e;
		}
		if (!ok) return fail(400, { fehler: 'Das Passwort stimmt nicht.' });
		const sicher = url.protocol === 'https:';
		if (zugang.totpSeit) {
			await zwischenschritt(cookies, sicher);
			return { code: true };
		}
		await anmelden(cookies, sicher);
		redirect(303, ziel(url));
	},
	code: async (event) => {
		const { request, cookies, url } = event;
		if (!(await imZwischenschritt(cookies))) return fail(400, { fehler: 'Das hat zu lange gedauert. Bitte noch einmal von vorn.' });
		const code = await feld(request, 'code');
		let urteil: Codeurteil = { art: 'falsch' };
		try {
			// Das richtige Passwort setzt die Bremse zurück. Gegen das Raten von Codes hilft deshalb die eigene Sperre in `zugang`.
			await bremse.versuche(absender(event), 'Code', async () => (urteil = await zugang.pruefeCode(code)).art === 'richtig');
		} catch (e) {
			if (e instanceof Gebremst) return fail(429, { code: true, fehler: e.message });
			throw e;
		}
		// TypeScript sieht die Zuweisung in der Prüfung nicht.
		const { art, minuten } = urteil as { art: Codeurteil['art']; minuten?: number };
		if (art === 'falsch') return fail(400, { code: true, fehler: 'Der Code stimmt nicht oder wurde schon benutzt.' });
		if (art === 'gesperrt') {
			return fail(429, {
				code: true,
				fehler: `Zu viele falsche Codes. Warte ${minuten === 1 ? 'eine Minute' : `${minuten} Minuten`} oder nimm einen Notfallcode oder Passkey.`
			});
		}
		await anmelden(cookies, url.protocol === 'https:');
		redirect(303, ziel(url));
	}
};
