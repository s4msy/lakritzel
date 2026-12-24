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

export interface SpeicherErgebnis {
	pfad: string;
	hash: string;
	konflikt: boolean;
}

export interface ExportStatus {
	zustand: 'fehlt' | 'laeuft' | 'fertig' | 'fehler';
	/** Meldungen von Pandoc oder LaTeX */
	meldung: string | null;
}
