import { pruefeNotizPfad } from './pfade.ts';

/** Was eine andere App beim Teilen mitgibt. Android füllt `url` nie, Links stehen dort im Text oder Titel. */
export interface Geteilt {
	titel: string;
	text: string;
	url: string;
}

export interface Fundstueck {
	titel: string;
	text: string;
	url: string | null;
	/** Der Text ist eine Stelle aus der verlinkten Seite. */
	zitat: boolean;
}

const URL_IM_TEXT = /https?:\/\/[^\s<>"]+/g;
const glatt = (s: string) => s.replace(/\s+/g, ' ').trim();

function alsLink(s: string): string | null {
	const u = s.trim();
	return /^https?:\/\/[^\s<>"]+$/.test(u) && URL.canParse(u) ? u : null;
}

/** Trennt Link, Titel und Text voneinander. */
export function zerlegen(g: Geteilt): Fundstueck {
	let titel = glatt(g.titel);
	let text = g.text.replace(/\r\n?/g, '\n').trim();
	let url = alsLink(g.url);
	if (url) text = text.replace(url, '').trim();
	else {
		const links = text.match(URL_IM_TEXT) ?? [];
		// Mitten im Satz oder zwischen anderen bleibt ein Link, wo er ist.
		if (links.length === 1 && (text.endsWith(links[0]) || text.startsWith(links[0]))) {
			const roh = links[0];
			url = alsLink(roh.replace(/[.,;:!?]+$/, ''));
			if (url) text = (text.endsWith(roh) ? text.slice(0, -roh.length) : text.slice(roh.length)).trim();
		}
	}
	if (alsLink(titel)) {
		url ??= alsLink(titel);
		titel = '';
	}
	const zitat = !!url && /^["“„][\s\S]+["“”]$/.test(text);
	if (zitat) text = text.slice(1, -1).trim();
	if (!titel && url && !zitat && text && !text.includes('\n') && text.length <= 120) {
		titel = text;
		text = '';
	}
	if (glatt(text) === titel) text = '';
	return { titel, text, url, zitat };
}

/** Mit diesen Anfängen hat eine Zeile in Markdown schon eine Bedeutung, ein Umbruch dahinter würde sie stören. */
const BLOCK = /^(?: {4}|\t| {0,3}(?:[-+*>|]|#{1,6} |\d+[.)] |```|~~~|:::|\$\$))/;

/** Nachrichten und Adressen leben von ihren Zeilen, Markdown zöge sie zu einer zusammen. */
function zeilenHalten(text: string): string {
	const zeilen = text.split('\n').map((z) => z.trimEnd());
	let zaun: string | null = null;
	return zeilen
		.map((z, i) => {
			const marke = /^ {0,3}(```|~~~|\$\$)/.exec(z)?.[1];
			if (marke && (zaun === null || zaun === marke)) {
				zaun = zaun === null ? marke : null;
				return z;
			}
			if (zaun !== null) return z;
			// Eine Linie direkt unter Text machte ihn zur Überschrift.
			if (/^ {0,3}(?:-+|=+)$/.test(z) && zeilen[i - 1]) return `\\${z.trimStart()}`;
			const danach = zeilen[i + 1];
			if (!z || !danach || BLOCK.test(z) || BLOCK.test(danach)) return z;
			// Ein Backslash direkt hinter einem Link gehörte zum Link.
			return /(?:https?:\/\/|www\.)\S+$/.test(z) ? `${z}  ` : `${z}\\`;
		})
		.join('\n');
}

const beschriftung = (s: string) => s.replace(/[\\`*_[\]<$^~]/g, '\\$&');
const ziel = (url: string) => url.replace(/[()\\]/g, (c) => ({ '(': '%28', ')': '%29', '\\': '%5C' })[c]!);

export function alsMarkdown(f: Fundstueck): string {
	const teile: string[] = [];
	if (f.url) teile.push(f.titel ? `[${beschriftung(f.titel)}](${ziel(f.url)})` : `<${f.url}>`);
	else if (f.titel) teile.push(`**${beschriftung(f.titel)}**`);
	const text = f.text && zeilenHalten(f.text);
	if (text) teile.push(f.zitat ? text.split('\n').map((z) => `> ${z}`.trimEnd()).join('\n') : text);
	return teile.join('\n\n');
}

/** Hängt etwas als eigenen Absatz ans Ende einer Notiz. */
export const anhaengen = (notiz: string, neu: string) => `${notiz.trimEnd() ? `${notiz.trimEnd()}\n\n` : ''}${neu.trim()}\n`;

function kuerzen(s: string, max = 60): string {
	// Zeichenweise, damit kein Emoji zerbricht
	const zeichen = [...s];
	if (zeichen.length <= max) return s;
	const kurz = zeichen.slice(0, max).join('');
	const wortende = kurz.lastIndexOf(' ');
	return (wortende < 20 ? kurz : kurz.slice(0, wortende)).trim();
}

/** Vorschlag für den Namen einer neuen Notiz, ohne Endung. Vergebene Namen bekommen eine Nummer. */
export function namensvorschlag(f: Fundstueck | undefined, vorhanden: string[], heute: string): string {
	const roh = f?.titel || f?.text.split('\n')[0] || (f?.url && new URL(f.url).hostname.replace(/^www\./, '')) || `Foto ${heute}`;
	// Ohne Zeichen, die Windows in Dateinamen verbietet, sonst scheitert dort das Klonen des Repos.
	const name = kuerzen(glatt(roh.replace(/:\s/g, ' - ').replace(/[\\/:*?"<>|\0-\x1f\x7f]+/g, ' ')).replace(/^[.#\-\s]+|[.\s]+$/g, '').normalize('NFC')) || `Geteilt ${heute}`;
	const belegt = new Set(vorhanden.map((p) => p.toLocaleLowerCase('de')));
	for (let n = 1; ; n++) {
		const kandidat = n > 1 ? `${name} ${n}` : name;
		if (belegt.has(`${kandidat}.md`.toLocaleLowerCase('de'))) continue;
		try {
			pruefeNotizPfad(`${kandidat}.md`);
			return kandidat;
		} catch {
			return `Geteilt ${heute}`;
		}
	}
}
