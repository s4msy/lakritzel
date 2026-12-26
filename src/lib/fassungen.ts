import type { Altfassung } from './typen.ts';

/** Wer länger nicht schreibt, beginnt danach einen neuen Abschnitt. */
const PAUSE = 10 * 60_000;

export interface Abschnitt {
	/** Stand am Ende des Abschnitts */
	letzte: Altfassung;
	/** Was dabei zwischendurch gespeichert wurde, das Neueste zuerst */
	zwischen: Altfassung[];
}

/** Fasst zusammen, was jemand in einem Zug geschrieben hat. Lakritzel sichert alle paar Sekunden, die Liste wäre sonst endlos. */
export function abschnitte(fassungen: Altfassung[]): Abschnitt[] {
	const aus: Abschnitt[] = [];
	let davor: Altfassung | undefined;
	for (const f of fassungen) {
		const dicht = davor && davor.autor === f.autor && Math.abs(Date.parse(davor.zeit) - Date.parse(f.zeit)) < PAUSE;
		if (dicht) aus.at(-1)!.zwischen.push(f);
		else aus.push({ letzte: f, zwischen: [] });
		davor = f;
	}
	return aus;
}
