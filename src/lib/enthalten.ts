import { woerter } from './vergleich.ts';

const glieder = (text: string) => woerter(text).filter((w) => /\S/.test(w));

/**
 * Steht alles aus `teil` in derselben Reihenfolge auch in `ganzes`? Dann geht nichts verloren, wenn nur `ganzes` bleibt.
 * Ein einzelnes Wort darf in `teil` noch unfertig sein, denn ein Zwischenstand endet oft mitten darin.
 */
export function enthalten(teil: string, ganzes: string): boolean {
	const [t, g] = [glieder(teil), glieder(ganzes)];
	/** vorn[i]: So viele Glieder von `ganzes` braucht es mindestens für die ersten i von `teil`. */
	const vorn = [0];
	for (let j = 0; j < g.length && vorn.length <= t.length; j++) if (g[j] === t[vorn.length - 1]) vorn.push(j + 1);
	if (vorn.length > t.length) return true;
	/** hinten[n]: Ab hier passen die letzten n von `teil`. */
	const hinten = [g.length];
	for (let j = g.length - 1; j >= 0 && hinten.length <= t.length; j--) if (g[j] === t[t.length - hinten.length]) hinten.push(j);
	for (let i = 0; i < vorn.length; i++) {
		const bis = hinten[t.length - i - 1];
		if (bis === undefined || !/^[\p{L}\p{N}]/u.test(t[i])) continue;
		for (let j = vorn[i]; j < bis; j++) if (g[j].startsWith(t[i])) return true;
	}
	return false;
}
