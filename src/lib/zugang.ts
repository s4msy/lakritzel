let rahmen: IDBFactory | null = null;

/** Zugang zum Speicher des Browsers. Schweigt er, geht es für den ganzen Tab auf einem zweiten Weg weiter. */
export const zugang = {
	jetzt: (): IDBFactory => rahmen ?? indexedDB,
	/** Seiten setzen hier rahmen.ts ein. Der Service Worker hat keinen zweiten Weg. */
	zweiter: (): IDBFactory => indexedDB,
	wechseln() {
		rahmen ??= zugang.zweiter();
	}
};
