import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { freigaben } from '#lib/server/dienste.ts';
import { MAX_TEXT } from '#lib/server/freigaben.ts';
import { bilderErlauben, tokenAus } from '#lib/server/gastlink.ts';
import { lies, ZuGross } from '#lib/server/koerper.ts';
import type { GastSync } from '#lib/typen.ts';
import type { RequestHandler } from './$types';

/** Platz für zwei Texte der größten Länge samt Umlauten und Umbrüchen */
const MAX_ANFRAGE = 2 * 1024 * 1024;

export const GET: RequestHandler = ({ request, url, cookies }) =>
	antwort(async () => {
		const token = tokenAus(request);
		const n = await freigaben.ansehen(token, request.headers.get('X-Gast'), url.searchParams.get('hash'));
		bilderErlauben(cookies, url, n.id, token);
		return n;
	});

const kennung = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{16,64}$/.test(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TEXT && !v.includes('\0');

/** Sync eines Gastes: nimmt seine Änderungen an und liefert den aktuellen Stand. */
export const POST: RequestHandler = ({ request }) =>
	antwort(async () => {
		// Erst der Link, dann die Daten: Ohne gültigen Link liest der Server nichts ein.
		const token = tokenAus(request);
		freigaben.pruefe(token);
		const zuLang = () => json({ meldung: 'Die Notiz ist zu lang zum Senden' }, { status: 413 });
		let d: Partial<GastSync>;
		try {
			d = JSON.parse(await lies(request, MAX_ANFRAGE)) ?? {};
		} catch (e) {
			if (e instanceof ZuGross) return zuLang();
			d = {};
		}
		if (typeof d.text === 'string' && d.text.length > MAX_TEXT) return zuLang();
		const { schluessel, name, runde, versuch, offene } = d;
		const gueltig =
			kennung(schluessel) && kennung(versuch) && typeof name === 'string' && name.length <= 200 &&
			text(d.text) && text(d.basis) && Number.isSafeInteger(runde) &&
			Array.isArray(offene) && offene.length <= 100 && offene.every(kennung);
		if (!gueltig) return json({ meldung: 'Ungültige Anfrage' }, { status: 400 });
		return freigaben.abgleichen(token, { schluessel, name, runde: runde!, versuch, offene, text: d.text!, basis: d.basis! });
	});
