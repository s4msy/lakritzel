import type { Absender, Adressbuch, Adresse } from './typen.ts';

/** Das setzt der DIN-Brief ein, wenn nichts anderes angegeben ist. */
export const ANREDE = 'Sehr geehrte Damen und Herren,';
export const GRUSS = 'Mit freundlichen Grüßen';

/** Ohne Leerzeilen und Leerraum am Rand */
export const zeilen = (s: string) =>
	s
		.split('\n')
		.map((z) => z.trim())
		.filter(Boolean)
		.join('\n');

export const nameVon = (a: Pick<Adresse, 'anschrift'>) => a.anschrift.split('\n', 1)[0];

/** Name und Ort. Zwei Filialen derselben Firma heißen sonst gleich. */
export function kurz(a: Adresse): string {
	const z = a.anschrift.split('\n');
	return z.length > 1 ? `${z[0]}, ${z.at(-1)}` : z[0];
}

const schluessel = (s: string) => zeilen(s).replace(/[^\S\n]+/g, ' ').toLowerCase();

export const gleicheAnschrift = (a: string, b: string) => schluessel(a) === schluessel(b);

export const finde = (buch: Adressbuch, anschrift: string) => buch.adressen.find((a) => gleicheAnschrift(a.anschrift, anschrift));

/** Etwas, das nach dem Ausfüllen eines Briefs ins Adressbuch passen würde */
export type Merkvorschlag = { art: 'neu'; adresse: Omit<Adresse, 'id'> } | { art: 'geaendert'; adresse: Adresse } | { art: 'absender'; absender: Absender };

/** `gewaehlt` ist der Eintrag, aus dem die Anschrift stammt, bevor jemand sie im Formular geändert hat. */
export function empfaengerMerken(buch: Adressbuch, anschrift: string, anrede: string, gewaehlt: string | null): Merkvorschlag[] {
	const neu = zeilen(anschrift);
	if (!neu || finde(buch, neu)) return [];
	const eigene = anrede.trim() === ANREDE ? '' : anrede.trim();
	const vorher = buch.adressen.find((a) => a.id === gewaehlt);
	// Mit einem anderen Namen ist es ein anderer Empfänger.
	if (vorher && gleicheAnschrift(nameVon(vorher), nameVon({ anschrift: neu }))) {
		return [{ art: 'geaendert', adresse: { id: vorher.id, anschrift: neu, anrede: vorher.anrede } }];
	}
	return [{ art: 'neu', adresse: { anschrift: neu, anrede: eigene } }];
}

/** Der Gruß bleibt außen vor, er gilt oft nur für diesen einen Brief. */
export function absenderMerken(buch: Adressbuch, angaben: Omit<Absender, 'gruss'>): Merkvorschlag[] {
	const neu: Absender = {
		name: angaben.name.trim(),
		anschrift: zeilen(angaben.anschrift),
		telefon: angaben.telefon.trim(),
		email: angaben.email.trim(),
		ort: angaben.ort.trim() || (buch.absender?.ort ?? ''),
		gruss: buch.absender?.gruss ?? ''
	};
	if (!neu.name || !neu.anschrift) return [];
	const da = buch.absender;
	if (da && (['name', 'anschrift', 'telefon', 'email'] as const).every((k) => gleicheAnschrift(da[k], neu[k]))) return [];
	return [{ art: 'absender', absender: neu }];
}
