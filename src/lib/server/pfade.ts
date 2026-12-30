import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { PfadFehler } from '#lib/pfade.ts';

export { bildname, PfadFehler, pruefeNotizPfad, pruefePfad } from '#lib/pfade.ts';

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
