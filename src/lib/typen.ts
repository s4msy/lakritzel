export interface SyncStatus {
	zustand: 'offen' | 'laeuft' | 'aktuell' | 'fehler';
	/** Ist ein Git-Server eingerichtet? */
	remote: boolean;
	/** Aktueller Commit. Ändert er sich, lohnt ein Blick auf die Liste. */
	stand: string;
	letzter: string | null;
	fehler: string | null;
	/** Kopien, die bei Konflikten entstanden sind. */
	konflikte: string[];
}

export interface Fassung {
	inhalt: string;
	hash: string;
}

export interface SpeicherErgebnis {
	pfad: string;
	/** Hash des gesendeten Textes */
	hash: string;
	konflikt: boolean;
	/** Gesetzt, wenn der Server fremde Änderungen eingearbeitet hat. Das steht jetzt in der Datei. */
	zusammengefuehrt?: Fassung;
}

export interface ExportStatus {
	zustand: 'fehlt' | 'laeuft' | 'fertig' | 'fehler';
	/** Meldungen von Pandoc oder LaTeX */
	meldung: string | null;
}

export interface VorlagenFeld {
	/** Schlüssel im Kopfbereich der Notiz */
	name: string;
	titel: string;
	/** `zeilen` wird zur Liste, `ja` zum Häkchen */
	art: 'text' | 'zeilen' | 'ja' | 'auswahl';
	hinweis?: string;
	auswahl?: string[];
	vorgabe?: string | boolean;
}

export interface Vorlage {
	id: string;
	name: string;
	beschreibung: string;
	quelle: string;
	lizenz: string;
	felder: VorlagenFeld[];
	bild: boolean;
	/** Gehört zu Lakritzel und lässt sich nicht entfernen */
	eingebaut: boolean;
	/** Gesetzt, wenn die Vorlage von einer Git-Adresse stammt */
	git: { url: string; commit: string } | null;
}
