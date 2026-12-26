import { diffArrays } from 'diff';

/** Das erste Kästchen einer Zeile, davor höchstens Einrückung, Zitat- und Listenzeichen */
export const KASTEN = /^((?:[\s>]|[-+*]\s|\d{1,9}[.)]\s)*)\[([ xX])\](?=\s)/;

const mitHaken = (zeile: string, an: boolean) => zeile.replace(KASTEN, `$1[${an ? 'x' : ' '}]`);
const ohneHaken = (zeile: string) => mitHaken(zeile, false);

/** Setzt oder entfernt den Haken einer Aufgabe. `null`: Sie steht so nicht mehr in der Notiz. */
export function abhaken(text: string, { zeile, quelle }: { zeile: number; quelle: string }, an: boolean): string | null {
	const zeilen = text.split('\n');
	const gesucht = ohneHaken(quelle);
	let hier = -1;
	zeilen.forEach((z, i) => {
		if (ohneHaken(z) === gesucht && (hier < 0 || Math.abs(i - zeile) < Math.abs(hier - zeile))) hier = i;
	});
	return hier < 0 ? null : zeilen.with(hier, mitHaken(zeilen[hier], an)).join('\n');
}

/** Überträgt auf `ziel`, was zwischen `basis` und `gehakt` abgehakt wurde. `null`: Dort hat sich mehr geändert als Haken. */
function nachhaken(ziel: string, basis: string, gehakt: string): string | null {
	const [b, g, z] = [basis, gehakt, ziel].map((s) => s.split('\n'));
	if (b.length !== g.length || b.some((s, i) => ohneHaken(s) !== ohneHaken(g[i]))) return null;
	const offen = new Set(b.keys().filter((i) => b[i] !== g[i]));
	const teile = diffArrays(b.map(ohneHaken), z.map(ohneHaken), { timeout: 700 });
	if (!teile) return null;
	let [i, j] = [0, 0];
	for (const t of teile) {
		for (let n = 0; n < t.value.length; n++) {
			if (!t.added && !t.removed && offen.delete(i)) z[j] = mitHaken(z[j], KASTEN.exec(g[i])![2] !== ' ');
			if (!t.added) i++;
			if (!t.removed) j++;
		}
	}
	return offen.size ? null : z.join('\n');
}

/**
 * Führt zwei Fassungen zusammen, von denen eine nur Haken geändert hat. Git hält Änderungen in benachbarten
 * Zeilen für einen Widerspruch. Wer am Handy und am Rechner dieselbe Liste abhakt, bekäme sonst eine Konfliktkopie.
 */
export const hakenVereinen = (da: string, basis: string, neu: string) => nachhaken(da, basis, neu) ?? nachhaken(neu, basis, da);
