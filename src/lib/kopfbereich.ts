import { Document, isMap, parseDocument, visit, YAMLMap } from 'yaml';
import { KOPF } from './markdown.ts';
import type { VorlagenFeld } from './typen.ts';

export type Feldwert = string | boolean;

/** Angaben, die zu jeder Notiz passen. Dieselben Namen benutzen auch die Vorlagen. */
export const ANGABEN: VorlagenFeld[] = [
	{ name: 'title', titel: 'Titel', art: 'text', hinweis: 'Leer: die Überschrift der Notiz' },
	{ name: 'author', titel: 'Verfasst von', art: 'text' },
	{ name: 'date', titel: 'Datum', art: 'text' }
];

/** Pandoc liest Texte im Kopfbereich als Markdown. „1. Januar“ würde sonst zur Liste. */
const schuetzen = (s: string) => s.replace(/^(\d+)([.)]\s)/, '$1\\$2').replace(/^([-+*#]+\s)/, '\\$1');
const freilegen = (s: string) => s.replace(/^(\d+)\\([.)]\s)/, '$1$2').replace(/^\\([-+*#]+\s)/, '$1');

function lies(text: string) {
	const kopf = KOPF.exec(text);
	const doc = parseDocument(kopf?.[1] ?? '');
	const brauchbar = !doc.errors.length && (doc.contents === null || isMap(doc.contents));
	return { doc: doc as Document, brauchbar, laenge: kopf?.[0].length ?? 0 };
}

/** Name der gewählten Vorlage. Auch bei kaputtem Kopfbereich, dann meldet sich Pandoc. */
export function vorlageVon(text: string): string {
	const { doc, brauchbar } = lies(text);
	const v = brauchbar && isMap(doc.contents) ? doc.get('vorlage') : null;
	return typeof v === 'string' && v.trim() ? v.trim() : 'standard';
}

/** Eine einzelne H1 ganz oben ist der Titel, sofern der Kopfbereich keinen nennt. */
export function ersteZeileIstTitel(text: string): boolean {
	const kopf = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/.exec(text);
	if (kopf && /^title\s*:/m.test(kopf[1])) return false;
	const rumpf = text
		.slice(kopf?.[0].length ?? 0)
		.replace(/^( {0,3})(`{3,}|~{3,})[\s\S]*?^ {0,3}\2[`~]*\s*$/gm, 'code');
	return /^\s*# /.test(rumpf) && (rumpf.match(/^ {0,3}# /gm)?.length ?? 0) === 1 && !/^=+\s*$/m.test(rumpf);
}

/** Werte der Felder für das Formular. Null, wenn der Kopfbereich kein gültiges YAML ist. */
export function feldwerte(text: string, felder: VorlagenFeld[]): Record<string, Feldwert> | null {
	const { doc, brauchbar } = lies(text);
	if (!brauchbar) return null;
	const daten = (doc.toJS() ?? {}) as Record<string, unknown>;
	return Object.fromEntries(
		felder.map((f) => {
			const roh = daten[f.name] ?? f.vorgabe;
			if (f.art === 'ja') return [f.name, roh === true];
			const teile = (Array.isArray(roh) ? roh : [roh ?? '']).map((t) => (typeof t === 'object' ? '' : freilegen(String(t))));
			return [f.name, teile.join(f.art === 'zeilen' ? '\n' : ', ')];
		})
	);
}

/** Schreibt Vorlage und Felder in den Kopfbereich. Alles andere darin bleibt stehen, auch Kommentare. */
export function kopfSetzen(text: string, vorlage: string, felder: VorlagenFeld[], werte: Record<string, Feldwert>): string {
	const { doc, brauchbar, laenge } = lies(text);
	if (!brauchbar) throw new Error('Der Kopfbereich der Notiz ist kein gültiges YAML');
	if (doc.contents === null) doc.contents = new YAMLMap() as never;
	const setze = (name: string, wert: unknown) => (wert === undefined ? doc.delete(name) : doc.set(name, wert));

	setze('vorlage', vorlage === 'standard' ? undefined : vorlage);
	const vorher = feldwerte(text, felder)!;
	for (const f of felder) {
		const wert = werte[f.name];
		// Unberührte Felder bleiben genau so stehen, wie sie jemand von Hand geschrieben hat.
		if (wert === undefined || wert === vorher[f.name]) continue;
		if (wert === (f.vorgabe ?? (f.art === 'ja' ? false : ''))) setze(f.name, undefined);
		else if (typeof wert === 'boolean') setze(f.name, wert);
		else if (f.art === 'zeilen') setze(f.name, wert.split('\n').map((z) => schuetzen(z.trim())).filter(Boolean));
		else setze(f.name, schuetzen(wert.trim()));
	}
	const rumpf = text.slice(laenge);
	if (!(doc.contents as unknown as YAMLMap).items.length) return laenge ? rumpf.replace(/^\r?\n/, '') : text;
	return `---\n${doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n${laenge ? '' : '\n'}${rumpf}`;
}

/** Wendet `ersetze` auf den ganzen Text an, im Kopfbereich aber nur auf die Werte und so, dass er gültiges YAML bleibt. */
export function kopfErsetzen(text: string, ersetze: (s: string) => string): string {
	const kopf = KOPF.exec(text);
	if (!kopf) return ersetze(text);
	const rumpf = ersetze(text.slice(kopf[0].length));
	if (!kopf[1].includes('{{')) return kopf[0] + rumpf;
	// Ohne Anführungszeichen hält YAML `{{datum}}` für eine Liste von Schlüsseln.
	const inhalt = kopf[1].replace(/^([ \t]*(?:- +)?(?:[\w-]+:[ \t]+)?)(\{\{[^"\\\r\n]*)$/gm, '$1"$2"');
	const { doc, brauchbar } = lies(`---\n${inhalt}\n---\n`);
	if (!brauchbar) return ersetze(text);
	visit(doc, {
		Scalar(art, knoten) {
			if (art !== 'key' && typeof knoten.value === 'string') knoten.value = schuetzen(ersetze(freilegen(knoten.value)));
		}
	});
	return `---\n${doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n${rumpf}`;
}

const TYP = /^type[ \t]*:[ \t]*(["']?)([^"'#\r\n]*?)\1[ \t]*(?:#.*)?$/m;

/** `type: slide` im Kopfbereich macht eine Notiz zur Präsentation, wie bei HedgeDoc. */
export const istPraesentation = (text: string) => TYP.exec(KOPF.exec(text)?.[1] ?? '')?.[2].toLowerCase() === 'slide';

/** Ändert nur die Zeile `type`. Der übrige Kopfbereich behält seinen Wortlaut. */
export function praesentationSetzen(text: string, an: boolean): string {
	if (an === istPraesentation(text)) return text;
	const kopf = KOPF.exec(text);
	if (!kopf) return `---\ntype: slide\n---\n${text.startsWith('\n') ? '' : '\n'}${text}`;
	const rumpf = text.slice(kopf[0].length);
	const zeilen = kopf[1].split('\n').filter((z) => !TYP.test(z));
	if (an) zeilen.unshift('type: slide');
	if (!zeilen.some((z) => z.trim())) return rumpf.replace(/^\r?\n/, '');
	const ab = kopf[0].indexOf('\n') + 1;
	return kopf[0].slice(0, ab) + zeilen.join('\n') + kopf[0].slice(ab + kopf[1].length) + rumpf;
}
