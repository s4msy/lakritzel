import { GRUSS } from './adressen.ts';
import { feldwerte, kopfErsetzen, kopfSetzen, schriftSetzen, schriftVon, vorlageVon, type Feldwert } from './kopfbereich.ts';
import { BRIEF } from './papier.ts';
import { schriftDerVorlage } from './schriften.ts';
import type { Absender } from './typen.ts';
import { wegeAnpassen } from './verknuepfung.ts';
import { langesDatum } from './zeit.ts';

/** Notizen in diesem Ordner sind eigene Textvorlagen. */
export const VORLAGENORDNER = 'Textvorlagen';

export interface Textvorlage {
	name: string;
	text: string;
	/** Fehlt bei den mitgelieferten */
	pfad?: string;
}

const LEER: Textvorlage = { name: 'Leer', text: '# {{titel}}\n\n' };

const MITGELIEFERT: Textvorlage[] = [
	LEER,
	{ name: 'Brief', text: '---\nvorlage: din-brief\n---\n\n# {{titel}}\n\n' },
	{
		name: 'Protokoll',
		text: `---
author: "{{name}}"
date: "{{datum}}"
---

# {{titel}}

**Ort:** …

**Beginn:** {{uhrzeit}} Uhr

**Teilnehmende:** …

## Themen

1. …

## Beschlüsse

- …

## Aufgaben

- [ ] …

## Nächster Termin

…
`
	}
];

export const istVorlage = (pfad: string) => pfad.toLowerCase().startsWith(`${VORLAGENORDNER.toLowerCase()}/`);

/** Mitgelieferte und eigene Vorlagen. Eine eigene ersetzt die mitgelieferte mit demselben Namen. */
export function textvorlagen(notizen: { pfad: string; text: string }[]): Textvorlage[] {
	const eigene = notizen
		.filter((n) => istVorlage(n.pfad))
		.map((n) => ({ ...n, name: n.pfad.slice(VORLAGENORDNER.length + 1).replace(/\.md$/i, '') }))
		.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
	const gleich = (a: string) => (b: Textvorlage) => a.toLowerCase() === b.name.toLowerCase();
	return [...MITGELIEFERT.map((m) => eigene.find(gleich(m.name)) ?? m), ...eigene.filter((e) => !MITGELIEFERT.some(gleich(e.name)))];
}

export const istBrief = (v: Textvorlage) => vorlageVon(v.text) === 'din-brief';

export interface Fuellung {
	/** Pfad der neuen Notiz */
	pfad: string;
	absender: Absender | null;
	empfaenger?: string;
	anrede?: string;
	/** Gemerkte Schrift für neue Notizen */
	schrift?: string | null;
	jetzt?: Date;
}

/** Text der neuen Notiz. Eine Notiz, die selbst Vorlage werden soll, behält die Platzhalter. */
export function fuellen(v: Textvorlage, f: Fuellung): string {
	const text = v.pfad ? wegeAnpassen(v.text, v.pfad, f.pfad) : v.text;
	const titel = f.pfad.slice(f.pfad.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	if (istVorlage(f.pfad)) return v === LEER ? text.replace('{{titel}}', () => titel) : text;

	const jetzt = f.jetzt ?? new Date();
	const werte: Record<string, string> = {
		titel,
		datum: langesDatum(jetzt),
		uhrzeit: jetzt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }),
		name: f.absender?.name ?? '',
		ort: f.absender?.ort ?? ''
	};
	const ersetze = (s: string) => s.replace(/\{\{\s*([a-zäöü]+)\s*\}\}/gi, (alles, wort) => werte[wort.toLowerCase()] ?? alles);
	const fertig = mitSchrift(kopfErsetzen(text, ersetze), f.schrift);
	return istBrief(v) ? briefkopf(fertig, f, werte.datum) : fertig;
}

/** Nennt die Vorlage selbst eine Schrift oder hat sie die gemerkte ohnehin, bleibt der Kopfbereich, wie er ist. */
const mitSchrift = (text: string, id?: string | null) =>
	!id || schriftVon(text) || schriftDerVorlage(vorlageVon(text))?.id === id ? text : schriftSetzen(text, id);

/** Trägt Absender, Empfänger und Datum ein. Was die Vorlage selbst schon festlegt, bleibt. */
function briefkopf(text: string, f: Fuellung, heute: string): string {
	const da = feldwerte(text, BRIEF);
	if (!da) return text;
	const a = f.absender;
	const neu: Record<string, string | undefined> = {
		date: heute,
		empfaenger: f.empfaenger,
		anrede: f.anrede,
		gruss: a?.gruss === GRUSS ? '' : a?.gruss,
		ort: a?.ort,
		// Halb eigene, halb fremde Angaben im Briefkopf wären falsch.
		...(da.absender || da.author || da.absenderadresse ? {} : { absender: a?.name, absenderadresse: a?.anschrift, telefon: a?.telefon, email: a?.email })
	};
	const werte: Record<string, Feldwert> = {};
	for (const [k, v] of Object.entries(neu)) if (v && (!da[k] || k === 'empfaenger')) werte[k] = v;
	return kopfSetzen(text, 'din-brief', BRIEF, werte);
}
