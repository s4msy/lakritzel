/** Der Browser hat sich nicht rechtzeitig gemeldet. */
export class Stumm extends Error {}

/**
 * Führt `lauf` aus und gibt nach `ms` auf. Browserspeicher kann am Handy verstummen: Es kommt dann weder ein
 * Ergebnis noch ein Fehler, und wer darauf wartet, wartet für immer. `abbrechen` räumt nach dem Aufgeben auf.
 */
export async function mitFrist<T>(ms: number, lauf: () => Promise<T>, abbrechen: () => void): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const zuSpaet = new Promise<never>((_, fehler) => {
		timer = setTimeout(() => {
			fehler(new Stumm('Der Speicher des Browsers antwortet nicht'));
			abbrechen();
		}, ms);
	});
	try {
		return await Promise.race([lauf(), zuSpaet]);
	} finally {
		clearTimeout(timer);
	}
}
