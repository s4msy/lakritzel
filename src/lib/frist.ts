/** Der Browser hat sich nicht rechtzeitig gemeldet. */
export class Stumm extends Error {}

const SCHLAG = 100;

/**
 * Führt `lauf` aus und gibt nach `ms` auf. Browserspeicher kann am Handy verstummen: Es kommt dann weder ein
 * Ergebnis noch ein Fehler, und wer darauf wartet, wartet für immer. `abbrechen` räumt nach dem Aufgeben auf.
 *
 * Gezählt werden Schläge statt Uhrzeit. War die Seite selbst beschäftigt oder eingefroren, lag es nicht am Speicher,
 * und seine Antwort steht vielleicht schon an.
 */
export async function mitFrist<T>(ms: number, lauf: () => Promise<T>, abbrechen: () => void): Promise<T> {
	let uhr: ReturnType<typeof setInterval> | undefined;
	const zuSpaet = new Promise<never>((_, fehler) => {
		let uebrig = Math.ceil(ms / SCHLAG);
		uhr = setInterval(() => {
			if (--uebrig > 0) return;
			clearInterval(uhr);
			fehler(new Stumm('Der Speicher des Browsers antwortet nicht'));
			abbrechen();
		}, SCHLAG);
	});
	try {
		return await Promise.race([lauf(), zuSpaet]);
	} finally {
		clearInterval(uhr);
	}
}

/** Lässt bei langer Rechenarbeit zwischendurch den Browser zum Zug kommen. Ohne JIT, wie in Vanadium, zählt das doppelt. */
export function pausen(ms = 12): () => Promise<void> {
	let seit = performance.now();
	return async () => {
		if (performance.now() - seit < ms) return;
		await new Promise((weiter) => setTimeout(weiter));
		seit = performance.now();
	};
}
