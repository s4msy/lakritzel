import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { antwort } from '#lib/server/api.ts';
import { exporter } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

const TYPEN: Record<string, string> = {
	'.pdf': 'application/pdf',
	'.tex': 'application/x-tex; charset=utf-8',
	'.zip': 'application/zip'
};

/** Ohne `format` kommt der Status, mit `format=pdf` oder `format=tex` die Datei. */
export const GET: RequestHandler = ({ params, url }) =>
	antwort(async () => {
		const format = url.searchParams.get('format');
		if (format !== 'pdf' && format !== 'tex') return exporter.status(params.path);
		const datei = await exporter.holen(params.path, format);
		const daten = await readFile(datei);
		const endung = path.extname(datei);
		const name = `${path.basename(params.path).replace(/\.md$/i, '')}${endung}`;
		return new Response(new Uint8Array(daten), {
			headers: {
				'Content-Type': TYPEN[endung],
				'Content-Disposition': `${format === 'pdf' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
				'Cache-Control': 'no-store'
			}
		});
	});
