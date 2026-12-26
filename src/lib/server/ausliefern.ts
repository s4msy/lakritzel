import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { json } from '@sveltejs/kit';

const TYPEN: Record<string, string> = {
	'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
	'.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.pdf': 'application/pdf'
};

const typVon = (name: string) => TYPEN[path.extname(name).toLowerCase()];

export const istBild = (name: string) => !!typVon(name)?.startsWith('image/');

/** Antwort mit einer Datei aus dem Notiz-Repo. `quelle` ist ihr geprüfter Pfad auf der Platte oder ihr Inhalt. */
export async function ausliefern(name: string, quelle: string | Buffer): Promise<Response> {
	const typ = typVon(name);
	if (!typ) return json({ meldung: 'Dieser Dateityp wird nicht ausgeliefert' }, { status: 415 });
	return new Response(new Uint8Array(typeof quelle === 'string' ? await readFile(quelle) : quelle), {
		headers: {
			'Content-Type': typ,
			'Cache-Control': 'private, no-cache',
			// SVG-Dateien können Skripte enthalten
			'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox"
		}
	});
}
