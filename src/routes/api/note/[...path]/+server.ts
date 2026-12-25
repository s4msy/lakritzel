import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { ablage, exporter, freigaben } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

const ungueltig = () => json({ meldung: 'Ungültige Anfrage' }, { status: 400 });

export const GET: RequestHandler = ({ params }) => antwort(() => ablage.lesen(params.path));

export const PUT: RequestHandler = async ({ params, request }) => {
	const { inhalt, basis, basisInhalt } = await request.json().catch(() => ({}));
	if (typeof inhalt !== 'string' || !(basis === null || typeof basis === 'string')) return ungueltig();
	if (basisInhalt !== undefined && typeof basisInhalt !== 'string') return ungueltig();
	return antwort(async () => {
		const ergebnis = await ablage.speichern(params.path, inhalt, basis, basisInhalt);
		ablage.spaeterAbgleichen();
		exporter.spaeterBauen(ergebnis.pfad);
		return ergebnis;
	});
};

export const PATCH: RequestHandler = async ({ params, request }) => {
	const { nach } = await request.json().catch(() => ({}));
	if (typeof nach !== 'string') return ungueltig();
	return antwort(async () => {
		await ablage.umbenennen(params.path, nach);
		await freigaben.umziehen(params.path, nach);
		await exporter.verwerfen(params.path);
		ablage.spaeterAbgleichen(2_000);
		exporter.spaeterBauen(nach);
		return { pfad: nach };
	});
};

export const DELETE: RequestHandler = ({ params }) =>
	antwort(async () => {
		await ablage.loeschen(params.path);
		await freigaben.entfernen(params.path);
		await exporter.verwerfen(params.path);
		ablage.spaeterAbgleichen(2_000);
		return {};
	});
