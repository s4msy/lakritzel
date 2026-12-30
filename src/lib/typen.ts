import type { Stueck } from './vergleich.ts';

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

/** Was die Oberfläche regelmäßig erfragt */
export interface Serverstand extends SyncStatus {
	/** Geteilte Notizen und wie viele Gäste dort auf eine Antwort warten */
	geteilt: Record<string, number>;
}

/** Zugeklappte Ordner der Notizliste und welcher Browser sie zuletzt gemerkt hat */
export interface Klappstand {
	zu: string[];
	geraet: string;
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

/** Was ein Freigabelink erlaubt */
export type Recht = 'lesen' | 'praesentieren' | 'schreiben';

/** Antwort des Besitzers auf die Änderungen eines Gastes */
export interface Bescheid {
	art: 'angenommen' | 'abgelehnt';
	/** Bis zu diesem Sync des Gastes reicht die Entscheidung. */
	bis: string;
	am: string;
}

/** Ein Freigabelink, wie ihn der Besitzer sieht */
export interface Freigabe {
	id: string;
	token: string;
	recht: Recht;
	bis: string | null;
	abgelaufen: boolean;
	gaeste: { nr: number; name: string; gesendet: string; offen: boolean }[];
}

/** Änderungen eines Gastes, gerechnet auf den aktuellen Stand der Notiz */
export interface Vorschlag {
	name: string;
	pfad: string;
	gesendet: string;
	alt: Fassung;
	neu: Fassung;
	/** Beide haben dieselbe Stelle geändert. */
	ueberschneidung: boolean;
	/** Dateien aus dem Repo, die die Notiz erst durch den Vorschlag einbindet */
	dateien: string[];
}

/** Ein früherer Sync eines Gastes, bei dem er etwas geändert hat */
export interface Verlaufseintrag {
	zeit: string;
	/** `erledigt`: Es blieb kein Unterschied zur Notiz, etwa weil der Gast es selbst zurückgenommen hat. */
	stand: 'offen' | Bescheid['art'] | 'erledigt';
	auszug: Stueck[];
}

/** Die geteilte Notiz, wie ein Gast sie bekommt */
export interface Gastnotiz {
	/** Kennung des Links, nicht geheim */
	id: string;
	titel: string;
	recht: Recht;
	bis: string | null;
	hash: string;
	/** Fehlt, wenn der Gast diese Fassung schon hat. */
	inhalt?: string;
	bescheid: Bescheid | null;
	/** Eigene Syncs, der neueste zuerst */
	verlauf: Verlaufseintrag[];
}

export interface GastSync {
	schluessel: string;
	name: string;
	text: string;
	/** Fassung des Besitzers, auf der ein neuer Gast aufbaut */
	basis: string;
	/** Zahl der Syncs, deren Antwort angekommen ist */
	runde: number;
	versuch: string;
	/** Frühere Versuche, auf die keine Antwort kam */
	offene: string[];
}

export interface GastSyncErgebnis {
	runde: number;
	/** Aktueller Stand des Besitzers */
	basis: Fassung;
	/** Derselbe Stand mit den Änderungen des Gastes */
	text: string;
	ueberschneidung: boolean;
	zeit: string;
	bescheid: Bescheid | null;
	verlauf: Verlaufseintrag[];
}

/** Eine Android-App, die diesen Server mitbenutzt */
export interface Appzugang {
	id: string;
	name: string;
	angelegt: string;
	zuletzt: string | null;
}

export interface Passkey {
	id: string;
	name: string;
	angelegt: string;
	zuletzt: string | null;
}

/** Eine frühere Fassung oder eine gelöschte Notiz, zu finden in Git */
export interface Altfassung {
	/** Commit, in dem der Text steht */
	commit: string;
	/** So hieß die Notiz damals. */
	pfad: string;
	/** Wann die Fassung entstand oder die Notiz gelöscht wurde */
	zeit: string;
	/** Fehlt, wenn es Lakritzel selbst war. */
	autor: string | null;
}

/** Ein Empfänger im Adressbuch */
export interface Adresse {
	id: string;
	/** Anschrift wie auf dem Umschlag, eine Zeile je Angabe. Die erste ist der Name. */
	anschrift: string;
	/** Leer: „Sehr geehrte Damen und Herren,“ */
	anrede: string;
}

/** Eigene Angaben für den Briefkopf */
export interface Absender {
	name: string;
	anschrift: string;
	telefon: string;
	email: string;
	ort: string;
	/** Leer: „Mit freundlichen Grüßen“ */
	gruss: string;
}

/** Alles, was für neue Notizen gemerkt ist */
export interface Adressbuch {
	absender: Absender | null;
	adressen: Adresse[];
	/** Schrift für neue Notizen. Null: die der Vorlage. */
	schrift: string | null;
}
