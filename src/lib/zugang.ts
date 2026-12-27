let rahmen: IDBFactory | null = null;
let imRahmen = false;

/** Zugang zum Speicher des Browsers. Schweigt er, geht es für den ganzen Tab auf dem jeweils anderen Weg weiter. */
export const zugang = {
	jetzt: (): IDBFactory => (imRahmen && rahmen) || indexedDB,
	/** Seiten setzen hier rahmen.ts ein. Der Service Worker hat keinen zweiten Weg. */
	zweiter: (): IDBFactory => indexedDB,
	/** `schwieg` ist der Weg, der nicht antwortete. Hat schon jemand gewechselt, bleibt es dabei. */
	wechseln(schwieg: IDBFactory) {
		if (schwieg !== zugang.jetzt()) return;
		rahmen ??= zugang.zweiter();
		imRahmen = !imRahmen;
	}
};
