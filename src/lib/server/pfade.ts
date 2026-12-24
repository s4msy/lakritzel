import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { PfadFehler } from '#lib/pfade.ts';

export { PfadFehler, pruefeNotizPfad, pruefePfad } from '#lib/pfade.ts';

/** Dateiname ohne alles, woran sich LaTeX, Links oder andere Betriebssysteme stören. */
export function bildname(original: string): string {
	const umlaute: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
	const name = original
		.normalize('NFC')
		.replace(/\.[^.]*$/, '')
		.replace(/[äöüÄÖÜß]/g, (c) => umlaute[c])
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/[^A-Za-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 80);
	// Eingefügte Bildschirmfotos heißen immer „image“.
	return !name || /^(image|bild|unnamed)$/i.test(name) ? `bild-${new Date().toISOString().slice(0, 10)}` : name;
}

/** Löst den Pfad auf und stellt sicher, dass kein Symlink aus der Ablage hinausführt. */
export async function innerhalb(wurzel: string, rel: string): Promise<string> {
	const basis = await realpath(wurzel);
	const ziel = path.join(basis, rel);
	let vorhanden = ziel;
	for (;;) {
		try {
			const echt = await realpath(vorhanden);
			const rest = path.relative(basis, echt);
			if (rest.split(path.sep)[0] === '..' || rest.split(path.sep)[0] === '.git') {
				throw new PfadFehler('Der Pfad führt aus der Ablage hinaus');
			}
			return ziel;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
			vorhanden = path.dirname(vorhanden);
		}
	}
}
