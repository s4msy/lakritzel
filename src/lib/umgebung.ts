import { Eingang } from './eingang.ts';
import { Lager } from './lager.ts';

/**
 * Worin sich Lakritzel im Browser und als App unterscheidet. Beim Bauen der App treten app/src/lib/umgebung.ts
 * und app/src/lib/api.ts an die Stelle dieser Datei und von api.ts. Alles andere ist gemeinsamer Code.
 */
export const umgebung = {
	/** Läuft ohne eigenen Server: Es gibt keine PDFs, keine Vorlagen, keine Gäste, keine Anmeldung und nur ein Fenster. */
	app: false as boolean,
	/** So lange nach dem letzten Tastendruck geht der Text zum Server. Auf dem Gerät liegt er sofort. */
	sendepause: 1200,
	neuesLager: (): Lager => new Lager(),
	neuerEingang: (): Pick<Eingang, 'wartet' | 'senden' | 'geteilte' | 'leeren'> => new Eingang(),
	/** Fehlt dem Browser das Netz? Die App hat ihre Notizen immer bei sich. */
	ohneNetz: (): boolean => !navigator.onLine
};
