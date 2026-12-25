import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { ablage, exporter, freigaben } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Die offenen Änderungen eines Gastes. `null`, wenn sie schon in der Notiz stehen. */
export const GET: RequestHandler = ({ params }) => antwort(async () => json(await freigaben.vorschlag(params.id, Number(params.nr))));

export const POST: RequestHandler = async ({ params, request }) => {
	const { art, alt, neu } = await request.json().catch(() => ({}));
	if (!['angenommen', 'abgelehnt'].includes(art) || typeof alt !== 'string' || typeof neu !== 'string') {
		return json({ meldung: 'Ungültige Anfrage' }, { status: 400 });
	}
	return antwort(async () => {
		const pfad = await freigaben.entscheiden(params.id, Number(params.nr), art, alt, neu);
		if (art === 'angenommen') {
			ablage.spaeterAbgleichen(2_000);
			exporter.spaeterBauen(pfad);
		}
		return {};
	});
};
