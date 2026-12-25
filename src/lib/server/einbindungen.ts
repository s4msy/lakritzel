import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export interface Einbindung {
	/** Pfad relativ zur Ablage, mit `/` */
	pfad: string;
	/** Aufgelöster Ort auf der Platte */
	quelle: string;
	stand: string;
}

const BILD = ['.png', '.jpg', '.jpeg', '.pdf'];
/** Nur diese Arten verlassen die Ablage. Andere Notizen gehören ausdrücklich nicht dazu. */
const ERLAUBT = new Set([...BILD, '.tex', '.sty', '.cls', '.bib', '.csv', '.lua', '.ttf', '.otf']);

/** Alle Dateinamen, die ein Text einbindet, so wie sie dastehen. */
export function* genannt(text: string): Generator<[name: string, endungen: string[]]> {
	const dekodiert = (s: string) => {
		try {
			return decodeURIComponent(s);
		} catch {
			return s;
		}
	};
	for (const m of text.matchAll(/!\[(?:[^\]\\]|\\.)*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))/g)) yield [dekodiert(m[1] ?? m[2]), []];
	for (const m of text.matchAll(/^ {0,3}\[[^\]^][^\]]*\]:\s*(?:<([^>\n]+)>|(\S+))/gm)) yield [dekodiert(m[1] ?? m[2]), []];
	for (const m of text.matchAll(/\\includegraphics\s*\*?\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g)) yield [m[1].trim(), BILD];
	for (const m of text.matchAll(/\\(?:input|include|lstinputlisting|verbatiminput)\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g)) yield [m[1].trim(), ['.tex']];
	for (const m of text.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g))
		for (const n of m[1].split(',')) yield [n.trim(), ['.sty']];
	for (const m of text.matchAll(/(?:\\documentclass\s*(?:\[[^\]]*\])?\s*\{|\\LoadClass\s*(?:\[[^\]]*\])?\s*\{|^documentclass:\s*["']?)([^{}"'\s]+)/gm)) yield [m[1], ['.cls']];
}

/** Findet die Dateien der Ablage, die eine Notiz nennt, auch über eingebundene TeX-Dateien hinweg. */
export async function einbindungen(ablage: string, notiz: string, inhalt: string): Promise<Einbindung[]> {
	const wurzel = await realpath(ablage);
	const heim = path.join(wurzel, path.dirname(notiz));
	const funde = new Map<string, Einbindung>();

	const suche = async (name: string, endungen: string[]) => {
		if (!name || /^[a-z][a-z0-9+.-]*:|^[/#]|\0/i.test(name)) return null;
		// Wie LaTeX: erst neben der Notiz, dann ab der obersten Ebene der Ablage.
		for (const basis of [heim, wurzel]) {
			for (const endung of ['', ...endungen]) {
				const ziel = path.resolve(basis, name + endung);
				const rel = path.relative(wurzel, ziel);
				if (rel.split(path.sep).some((t) => t.startsWith('.')) || !ERLAUBT.has(path.extname(ziel).toLowerCase())) continue;
				const quelle = await realpath(ziel).catch(() => null);
				if (!quelle) continue;
				const echt = path.relative(wurzel, quelle);
				if (path.isAbsolute(echt) || echt.split(path.sep).some((t) => t.startsWith('.'))) continue;
				if (!ERLAUBT.has(path.extname(quelle).toLowerCase())) continue;
				const info = await stat(quelle).catch(() => null);
				if (info?.isFile()) return { pfad: rel.split(path.sep).join('/'), quelle, stand: `${info.mtimeMs}:${info.size}` };
			}
		}
		return null;
	};

	const offen = [inhalt];
	while (offen.length) {
		for (const [name, endungen] of genannt(offen.pop()!)) {
			const e = await suche(name, endungen);
			if (!e || funde.has(e.pfad)) continue;
			funde.set(e.pfad, e);
			if (/\.(tex|sty|cls)$/i.test(e.pfad)) offen.push(await readFile(e.quelle, 'utf8').catch(() => ''));
		}
	}
	return [...funde.values()].sort((a, b) => (a.pfad < b.pfad ? -1 : 1));
}
