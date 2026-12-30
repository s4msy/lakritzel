import { Eingang } from './eingang.ts';
import { Lager } from './lager.ts';

/**
 * Worin sich Lakritzel im Browser und als App unterscheidet. Beim Bauen der App treten app/src/lib/umgebung.ts
 * und app/src/lib/api.ts an die Stelle dieser Datei und von api.ts. Alles andere ist gemeinsamer Code.
 */
export const umgebung = {
	/** Die Notizen liegen in Dateien auf dem Gerät. Es gibt keine Anmeldung und nur ein Fenster. */
	app: false as boolean,
	/** So lange nach dem letzten Tastendruck geht der Text zum Server. Auf dem Gerät liegt er sofort. */
	sendepause: 1200,
	neuesLager: (): Lager => new Lager(),
	neuerEingang: (): Pick<Eingang, 'wartet' | 'senden' | 'geteilte' | 'erledigt' | 'bildVormerken' | 'leeren'> => new Eingang(),
	/** Adresse des Servers für PDF, Vorlagen und Gäste. Null: Die App hat keinen. */
	server: (): string | null => location.origin,
	/** Wirft, wenn der Browser keine Zwischenablage hergibt, etwa ohne HTTPS. */
	kopieren: (text: string): Promise<void> => navigator.clipboard.writeText(text),
	drucken: (_titel: string): void => window.print(),
	/** Fehlt dem Browser das Netz? Die App hat ihre Notizen immer bei sich. */
	ohneNetz: (): boolean => !navigator.onLine
};
