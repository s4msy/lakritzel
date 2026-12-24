import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { json } from '@sveltejs/kit';
import { antwort } from '#lib/server/api.ts';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

const TYPEN: Record<string, string> = {
	'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
	'.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.pdf': 'application/pdf'
};

/** Bilder aus dem Notiz-Repo für die Vorschau. */
export const GET: RequestHandler = ({ params }) => {
	const typ = TYPEN[path.extname(params.path).toLowerCase()];
	if (!typ) return json({ meldung: 'Dieser Dateityp wird nicht ausgeliefert' }, { status: 415 });
	return antwort(
		async () =>
			new Response(new Uint8Array(await readFile(await ablage.datei(params.path))), {
				headers: {
					'Content-Type': typ,
					'Cache-Control': 'private, no-cache',
					// SVG-Dateien können Skripte enthalten
					'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox"
				}
			})
	);
};
