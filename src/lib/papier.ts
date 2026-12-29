import { ANREDE, GRUSS } from './adressen.ts';
import { ANGABEN, ersteZeileIstTitel, feldwerte, istPraesentation, schriftVon, vorlageVon } from './kopfbereich.ts';
import { schriftDerVorlage, schriftMit, ueberschriftVon } from './schriften.ts';
import type { VorlagenFeld } from './typen.ts';
import { langesDatum } from './zeit.ts';

/** Maße in Millimetern, an den PDFs der mitgelieferten Vorlagen abgelesen. Ändert sich eine Vorlage, hier nachziehen. */
export interface Papiermass {
	oben: number;
	unten: number;
	links: number;
	rechts: number;
	/** Zeilenabstand als Vielfaches der Schriftgröße */
	zeile: number;
	/** Hier endet der Text auf der ersten Seite, falls dort weniger Platz ist als auf den folgenden */
	erstesEnde?: number;
}

export const A4 = { breite: 210, hoehe: 297 };

const STANDARD: Papiermass = { oben: 25, unten: 25, links: 25, rechts: 25, zeile: 1.232 };
const MASSE: Record<string, Papiermass> = {
	bericht: { oben: 38, unten: 41, links: 25, rechts: 25, zeile: 1.478 },
	'din-brief': { oben: 25, unten: 31, links: 25, rechts: 20, zeile: 1.232, erstesEnde: 240 }
};

const zeilen = (name: string): VorlagenFeld => ({ name, titel: name, art: 'zeilen' });
/** Angaben des DIN-Briefs, so wie sie im Kopfbereich heißen */
export const BRIEF = ['absender', 'author', 'telefon', 'email', 'title', 'ort', 'date', 'anrede', 'gruss']
	.map((name): VorlagenFeld => ({ name, titel: name, art: 'text' }))
	.concat(['absenderadresse', 'empfaenger', 'anlagen'].map(zeilen));

export interface Brief {
	absender: string[];
	ruecksendung: string;
	empfaenger: string[];
	datum: string;
	betreff: string;
	anrede: string;
	gruss: string;
	name: string;
	anlagen: string[];
}

export interface Papier {
	mass: Papiermass;
	/** Die Überschrift ganz oben ist im PDF der Titel, im Brief der Betreff. */
	titelzeile: boolean;
	/** Dann bestimmt die Vorlage, wo er steht. Auf Folien ist er eine gewöhnliche Überschrift. */
	titelfest: boolean;
	/** Titel, Autor und Datum aus dem Kopfbereich */
	titel: string;
	zeilen: string[];
	brief: Brief | null;
	/** `font-family` wie im PDF. Null: Eine installierte Vorlage bringt ihre eigene mit, dann bleibt die der Oberfläche. */
	schrift: string | null;
	/** Nur gesetzt, wenn Überschriften eine andere haben */
	ueberschrift: string | null;
}


/** Was auf dem Blatt außer dem Text der Notiz zu sehen ist. */
export function papierVon(text: string): Papier {
	const vorlage = vorlageVon(text);
	const kopf = feldwerte(text, ANGABEN);
	const titelzeile = ersteZeileIstTitel(text);
	const schrift = schriftMit(schriftVon(text)) ?? schriftDerVorlage(vorlage);
	const papier: Papier = {
		mass: MASSE[vorlage] ?? STANDARD,
		titelzeile,
		titelfest: titelzeile && !istPraesentation(text),
		titel: String(kopf?.title ?? ''),
		zeilen: [kopf?.author, kopf?.date].filter(Boolean).map(String),
		brief: null,
		schrift: schrift?.familie ?? null,
		ueberschrift: ueberschriftVon(vorlage, schrift)
	};
	const roh = vorlage === 'din-brief' ? feldwerte(text, BRIEF) : null;
	if (roh) {
		const wert = (name: string) => String(roh[name] ?? '').trim();
		const liste = (name: string) => wert(name).split('\n').filter(Boolean);
		const name = wert('absender') || wert('author');
		const anschrift = liste('absenderadresse');
		papier.brief = {
			absender: [name, ...anschrift, wert('telefon') && `Telefon: ${wert('telefon')}`, wert('email') && `E-Mail: ${wert('email')}`].filter(Boolean),
			ruecksendung: name && [name, ...anschrift].join(', '),
			empfaenger: liste('empfaenger'),
			datum: [wert('ort'), wert('date') || langesDatum()].filter(Boolean).join(', '),
			betreff: wert('title'),
			anrede: wert('anrede') || ANREDE,
			gruss: wert('gruss') || GRUSS,
			name,
			anlagen: liste('anlagen')
		};
	}
	return papier;
}

/** Höhe des Bogens und die Stellen, an denen eine Seite endet. Alles in Millimetern ab der Oberkante. */
export function seiten(mass: Papiermass, inhalt: number): { hoehe: number; enden: number[] } {
	const erstes = mass.erstesEnde ?? A4.hoehe - mass.unten;
	const weitere = A4.hoehe - mass.oben - mass.unten;
	// Ein halber Millimeter Luft, damit Rundungen keine leere Seite erzeugen
	const anzahl = Math.max(0, Math.ceil((mass.oben + inhalt - erstes - 0.5) / weitere));
	const enden = Array.from({ length: anzahl }, (_, i) => erstes + i * weitere);
	return { hoehe: anzahl ? erstes + anzahl * weitere + mass.unten : A4.hoehe, enden };
}
