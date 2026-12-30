import { createHash } from 'node:crypto';
import type { Eintrag, Schritt } from '#lib/historie.ts';

/** Name, unter dem Git einen Text ablegt. Die Länge verrät, ob das Repo SHA-1 oder SHA-256 benutzt. */
export const blobHash = (text: string, laenge = 40) =>
	createHash(laenge === 64 ? 'sha256' : 'sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');

/** Argumente für `git log`, dessen Ausgabe `entziffern` versteht. Zusammenführungen zählen nur, wo sie selbst Text ergeben haben. */
export const LOG = [
	'log', '-z', '--date-order', '--full-history', '-c', '--raw', '--no-abbrev', '-M', '--format=%x01%H%x00%P%x00%aI%x00%aN%x00%aE%x00%s', 'HEAD', '--', ':(icase)*.md'
];

export function entziffern(log: string): Eintrag[] {
	return log
		.split(/\x01(?=[0-9a-f]{40,64}\0)/)
		.slice(1)
		.map((block) => {
			const [commit, eltern, zeit, name, email, betreff, ...rest] = block.split('\0');
			const schritte: Schritt[] = [];
			for (let i = 0; i < rest.length; i++) {
				const kopf = rest[i].trim();
				if (!kopf.startsWith(':')) continue;
				const teile = kopf.split(' ');
				const [blobDavor, blob, art] = [teile.at(-3)!, teile.at(-2)!, teile.at(-1)!];
				const erster = rest[++i];
				if (/^R\d+$/.test(art)) schritte.push({ art: 'umzug', pfad: rest[++i], vorher: erster, blob, blobDavor });
				else schritte.push({ art: /^0+$/.test(blob) ? 'weg' : 'text', pfad: erster, blob, blobDavor });
			}
			return { commit, eltern: eltern.split(' ')[0], zeit, name, email, betreff, schritte };
		});
}
