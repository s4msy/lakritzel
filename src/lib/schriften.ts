export interface Schrift {
	/** So steht sie im Kopfbereich: `schrift: inter` */
	id: string;
	name: string;
	/** Woran man sie erkennt, ein kurzer Satz */
	hinweis: string;
	gruppe: 'eigen' | 'klassisch' | 'modern';
	/** `font-family` im Browser, erklärt in schriften.css */
	familie: string;
	/** Anfang der Dateinamen in schriften/<id>/. Fehlt bei der LaTeX-Schrift, die bringt der Satzdienst mit. */
	datei?: string;
}

const LATEX = 'latin-modern';

export const SCHRIFTEN: Schrift[] = [
	{ id: LATEX, name: 'LaTeX-Schrift', hinweis: 'Latin Modern, das Original', gruppe: 'eigen', familie: "'Lakritzel Latin Modern', serif" },
	{ id: 'atkinson', name: 'Atkinson Hyperlegible', hinweis: 'Besonders gut lesbar, wie die Oberfläche', gruppe: 'eigen', familie: "'Atkinson Hyperlegible', sans-serif", datei: 'AtkinsonHyperlegible' },
	{ id: 'liberation-sans', name: 'Liberation Sans', hinweis: 'Wie Arial', gruppe: 'klassisch', familie: "'Lakritzel Liberation Sans', sans-serif", datei: 'LiberationSans' },
	{ id: 'liberation-serif', name: 'Liberation Serif', hinweis: 'Wie Times New Roman', gruppe: 'klassisch', familie: "'Lakritzel Liberation Serif', serif", datei: 'LiberationSerif' },
	{ id: 'carlito', name: 'Carlito', hinweis: 'Wie Calibri', gruppe: 'klassisch', familie: "'Lakritzel Carlito', sans-serif", datei: 'Carlito' },
	{ id: 'caladea', name: 'Caladea', hinweis: 'Wie Cambria', gruppe: 'klassisch', familie: "'Lakritzel Caladea', serif", datei: 'Caladea' },
	{ id: 'inter', name: 'Inter', hinweis: 'Klar und sachlich, aus vielen Apps bekannt', gruppe: 'modern', familie: "'Lakritzel Inter', sans-serif", datei: 'Inter' },
	{ id: 'figtree', name: 'Figtree', hinweis: 'Freundlich und rund', gruppe: 'modern', familie: "'Lakritzel Figtree', sans-serif", datei: 'Figtree' },
	{ id: 'source-serif', name: 'Source Serif', hinweis: 'Ruhige Buchschrift', gruppe: 'modern', familie: "'Lakritzel Source Serif', serif", datei: 'SourceSerif4' },
	{ id: 'fraunces', name: 'Fraunces', hinweis: 'Weich, mit viel Charakter', gruppe: 'modern', familie: "'Lakritzel Fraunces', serif", datei: 'Fraunces' }
];

export const GRUPPEN: [Schrift['gruppe'], string][] = [
	['eigen', 'Hausschriften'],
	['klassisch', 'Klassiker aus LibreOffice'],
	['modern', 'Modern']
];

/** Schrift der mitgelieferten Vorlagen, solange die Notiz keine andere nennt */
const VORLAGENSCHRIFT: Record<string, string> = { standard: LATEX, 'din-brief': LATEX, bericht: 'atkinson' };

/** Findet eine Schrift auch unter ihrem Namen, denn der Kopfbereich ist von Hand schreibbar. */
export function schriftMit(wert: string | null | undefined): Schrift | null {
	const w = wert?.trim().toLowerCase().replace(/\s+/g, '-');
	return SCHRIFTEN.find((s) => s.id === w || s.name.toLowerCase().replace(/\s+/g, '-') === w) ?? null;
}

/** „Standard“ setzt Überschriften ohne Serifen, wenn es bei der LaTeX-Schrift bleibt. */
export const ueberschriftVon = (vorlage: string, schrift: Schrift | null) =>
	vorlage === 'standard' && schrift?.id === LATEX ? "'Lakritzel Latin Modern Sans', sans-serif" : null;

/** Null bei installierten Vorlagen: Welche Schrift sie benutzen, weiß nur LaTeX. */
export const schriftDerVorlage = (vorlage: string) => schriftMit(VORLAGENSCHRIFT[vorlage]);
