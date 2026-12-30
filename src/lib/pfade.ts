export class PfadFehler extends Error {}

export const alsUrl = (pfad: string) => pfad.split('/').map(encodeURIComponent).join('/');

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Prüft einen relativen Pfad. Versteckte Dateien (auch .git) sind tabu. */
export function pruefePfad(rel: string): string {
	const teile = rel.split('/');
	const ungueltig =
		!rel ||
		rel.length > 400 ||
		/[\\\0-\x1f\x7f]/.test(rel) ||
		teile.some((t) => !t || t.startsWith('.') || t !== t.trim() || bytes(t) > 200);
	if (ungueltig) throw new PfadFehler('Ungültiger Dateiname');
	return rel.normalize('NFC');
}

export function pruefeNotizPfad(rel: string): string {
	const p = pruefePfad(rel);
	if (!p.toLowerCase().endsWith('.md')) throw new PfadFehler('Notizen brauchen die Endung .md');
	return p;
}

/** Dateiname ohne alles, woran sich LaTeX, Links oder andere Betriebssysteme stören. */
export function bildname(original: string): string {
	const umlaute: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
	const name = original
		.normalize('NFC')
		.replace(/\.[^.]*$/, '')
		.replace(/[äöüÄÖÜß]/g, (c) => umlaute[c])
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/[^A-Za-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 80);
	// Eingefügte Bildschirmfotos heißen immer „image“.
	return !name || /^(image|bild|unnamed)$/i.test(name) ? `bild-${new Date().toISOString().slice(0, 10)}` : name;
}
