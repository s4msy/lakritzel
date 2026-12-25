import { KOPF, md, relativ } from './markdown.ts';
import { alsUrl } from './pfade.ts';

export interface Folie {
	html: string;
	/** Sprechernotizen als HTML, leer ohne Notizen */
	notizen: string;
	/** Anzahl der Elemente, die erst beim Weiterblättern erscheinen */
	schritte: number;
	/** Nur Überschrift und kurzer Text: wird groß und mittig gesetzt */
	titel: boolean;
	farbe: string | null;
	bild: string | null;
}

const NOTIZ = /^\s*notes?:[ \t]*/i;

const kopfwert = (kopf: string, name: string) =>
	new RegExp(`^${name}[ \\t]*:[ \\t]*(["']?)(.+?)\\1[ \\t]*$`, 'm').exec(kopf)?.[2];

/** Fußnoten stehen oft am Ende der Notiz. Jede Folie bekommt die mit, auf die sie verweist. */
function fussnotentexte(zeilen: string[]) {
	const texte = new Map<string, string>();
	for (let z = 0; z < zeilen.length; z++) {
		const name = /^\[\^([^\]\s]+)\]:/.exec(zeilen[z])?.[1];
		if (!name) continue;
		let bis = z + 1;
		while (bis < zeilen.length && /^(?: {4}|\t)\S/.test(zeilen[bis])) bis++;
		texte.set(name, zeilen.slice(z, bis).join('\n'));
	}
	return texte;
}

/** Liest `<!-- .slide: data-background="…" -->`, die Schreibweise von HedgeDoc. */
function hintergrund(angaben: string, pfad: string, dateien: string): Pick<Folie, 'farbe' | 'bild'> {
	const wert = (name: string) => new RegExp(`data-background${name}=["']([^"']+)["']`).exec(angaben)?.[1].trim();
	const allgemein = wert('');
	const farbe = wert('-color') ?? (allgemein && /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d\s.,%/]+\))$/i.test(allgemein) ? allgemein : undefined);
	const bild = wert('-image') ?? (allgemein !== farbe ? allgemein : undefined);
	const lokal = bild && relativ(pfad, bild);
	return {
		farbe: farbe ?? null,
		bild: !bild ? null : lokal != null ? `${dateien}${alsUrl(lokal)}` : /^https:/i.test(bild) && URL.canParse(bild) ? new URL(bild).href : null
	};
}

type Token = ReturnType<typeof md.parse>[number];
const istHuelle = (t: Token) => t.type.startsWith('ausrichtung_');

/** Blöcke der obersten Ebene, auch die in ausgerichteten Abschnitten. */
function obere(tokens: Token[]): Token[] {
	let tiefe = 0;
	return tokens.filter((t) => {
		if (!istHuelle(t)) return t.level === tiefe;
		if (t.nesting > 0 && t.level === tiefe) tiefe++;
		else if (t.nesting < 0 && t.level === tiefe - 1) tiefe--;
		return false;
	});
}

/** Trennt ausgerichtete Abschnitte dort, wo eine Folie oder die Sprechernotizen beginnen. */
function huellenTeilen(zeilen: string[]): string[] {
	const aus: string[] = [];
	let ab = 0;
	let auf: number | null = null;
	const bis = (z: number) => {
		aus.push(...zeilen.slice(ab, z));
		ab = z;
	};
	for (const t of md.parse(zeilen.join('\n'), {})) {
		if (t.level === 0 && istHuelle(t)) auf = t.nesting > 0 ? t.map![0] : null;
		if (auf === null || t.level !== 1 || !t.map || t.nesting < 0) continue;
		const allein = t.type === 'hr' || (t.type === 'paragraph_open' && NOTIZ.test(zeilen[t.map[0]]));
		if (!allein && !(t.type === 'heading_open' && /^h[12]$/.test(t.tag) && zeilen.slice(auf + 1, t.map[0]).some((z) => z.trim()))) continue;
		bis(t.map[0]);
		aus.push(':::', '');
		if (allein) bis(t.map[1]);
		aus.push('', zeilen[auf]);
	}
	if (!ab) return zeilen;
	bis(zeilen.length);
	// Beim Trennen können leere Abschnitte übrig bleiben.
	return aus.join('\n').replace(/^:{3,}[ \t]*\S+[^\n]*\n\s*^:{3,}[ \t]*$/gm, '').split('\n');
}

/**
 * Teilt eine Notiz in Folien. `---` beginnt eine neue Folie, `----` ebenso (in HedgeDoc die Folie darunter).
 * Notizen ohne Trennlinien werden an den Überschriften der ersten beiden Ebenen geteilt.
 */
export function folien(text: string, pfad: string, dateien = '/files/'): Folie[] {
	const kopf = KOPF.exec(text);
	const zeilen = huellenTeilen(text.slice(kopf?.[0].length ?? 0).replace(/\r\n?/g, '\n').split('\n'));
	const kopftext = kopf?.[1] ?? '';
	const alleSchritte = kopfwert(kopftext, 'schrittweise') === 'true';

	// Linkziele gelten für die ganze Notiz, deshalb sammelt sie der erste Durchlauf.
	const verweise = {};
	const alle = md.parse(zeilen.join('\n'), { pfad, references: verweise });
	const oben = alle.filter((t) => t.level === 0 && t.map);
	const linien = oben.filter((t) => t.type === 'hr' && /^-{3,4}$/.test(t.markup));

	const stuecke: string[][] = [];
	let ab = 0;
	if (linien.length) {
		for (const l of linien) {
			stuecke.push(zeilen.slice(ab, l.map![0]));
			ab = l.map![1];
		}
	} else {
		for (const t of oben) {
			// Ein ausgerichteter Abschnitt zählt wie sein erster Block.
			const erster = istHuelle(t) ? alle[alle.indexOf(t) + 1] : t;
			if (erster.type !== 'heading_open' || !/^h[12]$/.test(erster.tag)) continue;
			// Kommentare vor der Überschrift, etwa für den Hintergrund, gehören schon zu ihrer Folie.
			const davor = oben.some((v) => v.type !== 'kommentar' && v.map![0] >= ab && v.map![0] < t.map![0]);
			if (!davor) continue;
			stuecke.push(zeilen.slice(ab, t.map![0]));
			ab = t.map![0];
		}
	}
	stuecke.push(zeilen.slice(ab));

	const fussnoten = fussnotentexte(zeilen);
	const ergebnis: Folie[] = [];

	const titel = kopfwert(kopftext, 'title');
	if (titel && !linien.length) {
		const unten = [kopfwert(kopftext, 'author'), kopfwert(kopftext, 'date')].filter((x) => x !== undefined);
		const html = `<h1>${md.utils.escapeHtml(titel)}</h1>${unten.map((u) => `<p>${md.utils.escapeHtml(u)}</p>`).join('')}`;
		ergebnis.push({ html, notizen: '', schritte: 0, titel: true, farbe: null, bild: null });
	}

	for (const stueck of stuecke) {
		const umgebung = () => ({ pfad, dateien, folie: true, references: verweise });
		const setze = (z: string[]) => {
			let quelle = z.join('\n');
			for (const [name, inhalt] of fussnoten) {
				if (quelle.includes(`[^${name}]`) && !quelle.includes(inhalt)) quelle += `\n\n${inhalt}`;
			}
			const e = umgebung();
			return { e, tokens: md.parse(quelle, e) };
		};

		// Ab einer Zeile mit `Note:` folgt, was nur die vortragende Person sieht.
		const absatz = md
			.parse(stueck.join('\n'), umgebung())
			.filter((t) => t.type === 'paragraph_open' && t.level === 0 && t.map)
			.flatMap((t) => stueck.slice(...(t.map as [number, number])).map((z, n) => ({ z, zeile: t.map![0] + n })))
			.find(({ z }) => NOTIZ.test(z));
		const ende = absatz?.zeile ?? stueck.length;
		const { e, tokens } = setze(stueck.slice(0, ende));

		if (alleSchritte) {
			for (const t of tokens) {
				if (t.type === 'list_item_open' && !String(t.attrGet('class') ?? '').includes('fragment')) t.attrJoin('class', 'fragment');
			}
		}
		const angaben = tokens
			.flatMap((t) => [t, ...(t.children ?? [])])
			.filter((t) => t.type === 'kommentar' && t.content.startsWith('.slide:'))
			.map((t) => t.content)
			.join(' ');
		const html = md.renderer.render(tokens, md.options, e).trim();
		let notizen = '';
		if (absatz) {
			const n = setze([absatz.z.replace(NOTIZ, ''), ...stueck.slice(ende + 1)]);
			notizen = md.renderer.render(n.tokens, md.options, n.e).trim();
		}
		const grund = hintergrund(angaben, pfad, dateien);
		if (!html && !notizen && !grund.farbe && !grund.bild) continue;

		const bloecke = obere(tokens).filter((t) => t.nesting >= 0 && t.type !== 'kommentar');
		ergebnis.push({
			html,
			notizen,
			schritte: tokens.filter((t) => /\bfragment\b/.test(String(t.attrGet('class') ?? ''))).length,
			titel:
				bloecke.some((t) => t.tag === 'h1') &&
				bloecke.every((t) => t.type === 'heading_open' || t.type === 'paragraph_open') &&
				!tokens.some((t) => t.children?.some((k) => k.type === 'image')),
			...grund
		});
	}
	return ergebnis;
}
