import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { vorlagen } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => antwort(() => vorlagen.liste());

/** Installiert eine Vorlage: JSON mit `url` für Git, sonst ein ZIP im Formularfeld `zip`. */
export const POST: RequestHandler = async ({ request }) => {
	const ungueltig = () => json({ meldung: 'Ungültige Anfrage' }, { status: 400 });
	if (request.headers.get('Content-Type')?.startsWith('application/json')) {
		const { url } = await request.json().catch(() => ({}));
		if (typeof url !== 'string') return ungueltig();
		return antwort(async () => ({ id: await vorlagen.ausGit(url) }));
	}
	const zip = (await request.formData().catch(() => null))?.get('zip');
	if (!(zip instanceof File)) return ungueltig();
	return antwort(async () => ({ id: await vorlagen.ausZip(new Uint8Array(await zip.arrayBuffer()), zip.name) }));
};
