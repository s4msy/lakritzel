import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { freigaben } from '#lib/server/dienste.ts';
import { MAX_TEXT } from '#lib/server/freigaben.ts';
import type { GastSync } from '#lib/typen.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, request, url }) =>
	antwort(() => freigaben.ansehen(params.token, request.headers.get('X-Gast'), url.searchParams.get('hash')));

const kennung = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{16,64}$/.test(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TEXT && !v.includes('\0');

/** Sync eines Gastes: nimmt seine Änderungen an und liefert den aktuellen Stand. */
export const POST: RequestHandler = async ({ params, request }) => {
	const d: Partial<GastSync> = (await request.json().catch(() => null)) ?? {};
	if (typeof d.text === 'string' && d.text.length > MAX_TEXT) return json({ meldung: 'Die Notiz ist zu lang zum Senden' }, { status: 413 });
	const { schluessel, name, runde, versuch, offene } = d;
	const gueltig =
		kennung(schluessel) && kennung(versuch) && typeof name === 'string' && name.length <= 200 &&
		text(d.text) && text(d.basis) && Number.isSafeInteger(runde) &&
		Array.isArray(offene) && offene.length <= 100 && offene.every(kennung);
	if (!gueltig) return json({ meldung: 'Ungültige Anfrage' }, { status: 400 });
	return antwort(() =>
		freigaben.abgleichen(params.token, { schluessel, name, runde: runde!, versuch, offene, text: d.text!, basis: d.basis! })
	);
};
