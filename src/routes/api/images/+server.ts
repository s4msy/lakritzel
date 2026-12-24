import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

const MAX = 20 * 1024 * 1024;

/** Nimmt ein Bild an und legt es im Ordner `images` des Notiz-Repos ab. */
export const POST: RequestHandler = async ({ request }) => {
	const bild = (await request.formData().catch(() => null))?.get('bild');
	if (!(bild instanceof File)) return json({ meldung: 'Ungültige Anfrage' }, { status: 400 });
	if (bild.size > MAX) return json({ meldung: 'Das Bild ist größer als 20 MB' }, { status: 413 });
	return antwort(async () => {
		const pfad = await ablage.bildAblegen(bild.name, Buffer.from(await bild.arrayBuffer()));
		ablage.spaeterAbgleichen();
		return { pfad };
	});
};
