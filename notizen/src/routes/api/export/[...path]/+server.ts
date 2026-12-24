import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { antwort } from '#lib/server/api.ts';
import { exporter } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

/** Ohne `format` kommt der Status, mit `format=pdf` oder `format=tex` die Datei. */
export const GET: RequestHandler = ({ params, url }) =>
	antwort(async () => {
		const format = url.searchParams.get('format');
		if (format !== 'pdf' && format !== 'tex') return exporter.status(params.path);
		const daten = await readFile(await exporter.holen(params.path, format));
		const name = `${path.basename(params.path).replace(/\.md$/i, '')}.${format}`;
		return new Response(new Uint8Array(daten), {
			headers: {
				'Content-Type': format === 'pdf' ? 'application/pdf' : 'application/x-tex; charset=utf-8',
				'Content-Disposition': `${format === 'pdf' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
				'Cache-Control': 'no-store'
			}
		});
	});
