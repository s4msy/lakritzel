import { pruefeNotizPfad } from './pfade.ts';
import type { Fassung } from './typen.ts';

/** Was dieses Gerät über eine Notiz weiß. */
export interface Eintrag {
	pfad: string;
	/** Letzte bekannte Fassung vom Server. `null`: Die Notiz ist hier entstanden und dort noch unbekannt. */
	server: Fassung | null;
	/** Eigener Text, den der Server noch nicht bestätigt hat. */
	lokal: string | null;
	/** Text, der unterwegs ist oder war, ohne dass eine Antwort zurückkam. */
	gesendet: string | null;
	/** Serverfassung, die hier zu sehen war, bevor die jetzige sie ablöste. Ein Editor kann noch darauf beruhen. */
	davor?: Fassung | null;
	/** Für den Index: nur gesetzt, solange etwas zu senden ist. */
	offen?: 1;
}

export type Nachricht = { art: 'geaendert'; pfade: string[] } | { art: 'umgezogen'; von: string; nach: string };

export const textVon = (e: Eintrag) => e.lokal ?? e.server?.inhalt ?? '';

type Aenderung = (da: (Eintrag | undefined)[]) => (Eintrag | null | undefined)[];

interface Speicher {
	alle(): Promise<Eintrag[]>;
	pfade(): Promise<string[]>;
	offene(): Promise<string[]>;
	lesen(pfad: string): Promise<Eintrag | undefined>;
	/** Liest und schreibt in einem Zug. `null` löscht, `undefined` lässt den Eintrag in Ruhe. */
	aendern(pfade: string[], wie: Aenderung): Promise<void>;
	leeren(): Promise<void>;
}

/** Ersatz, wenn der Browser keinen dauerhaften Speicher hergibt. */
export class Fluechtig implements Speicher {
	#m = new Map<string, Eintrag>();
	alle = async () => [...this.#m.values()];
	pfade = async () => [...this.#m.keys()];
	offene = async () => [...this.#m.values()].filter((e) => e.offen).map((e) => e.pfad);
	lesen = async (pfad: string) => this.#m.get(pfad);
	async aendern(pfade: string[], wie: Aenderung) {
		wie(pfade.map((p) => this.#m.get(p))).forEach((e, i) => {
			if (e) this.#m.set(pfade[i], e);
			else if (e === null) this.#m.delete(pfade[i]);
		});
	}
	leeren = async () => this.#m.clear();
}

const NOTIZEN = 'notizen';

const antwort = <T>(r: IDBRequest<T>) =>
	new Promise<T>((ok, fehler) => {
		r.onsuccess = () => ok(r.result);
		r.onerror = () => fehler(r.error);
	});

class Dauerhaft implements Speicher {
	#db: Promise<IDBDatabase> | null = null;

	#oeffnen(): Promise<IDBDatabase> {
		return (this.#db ??= new Promise<IDBDatabase>((ok, fehler) => {
			const r = indexedDB.open('lakritzel', 1);
			r.onupgradeneeded = () => r.result.createObjectStore(NOTIZEN, { keyPath: 'pfad' }).createIndex('offen', 'offen');
			r.onerror = () => fehler(r.error);
			r.onsuccess = () => {
				const db = r.result;
				const vergessen = () => (this.#db = null);
				db.onversionchange = () => (db.close(), vergessen());
				// Android schließt die Datenbank manchmal, während die App im Hintergrund liegt.
				db.onclose = vergessen;
				ok(db);
			};
		}).catch((e) => {
			this.#db = null;
			throw e;
		}));
	}

	async #tx(modus: IDBTransactionMode) {
		try {
			return (await this.#oeffnen()).transaction(NOTIZEN, modus);
		} catch (e) {
			if ((e as Error).name !== 'InvalidStateError') throw e;
			this.#db = null;
			return (await this.#oeffnen()).transaction(NOTIZEN, modus);
		}
	}

	async #lies<T>(was: (s: IDBObjectStore) => IDBRequest<T>) {
		return antwort(was((await this.#tx('readonly')).objectStore(NOTIZEN)));
	}

	alle = () => this.#lies<Eintrag[]>((s) => s.getAll());
	pfade = () => this.#lies((s) => s.getAllKeys()) as Promise<string[]>;
	offene = () => this.#lies((s) => s.index('offen').getAllKeys()) as Promise<string[]>;
	lesen = (pfad: string) => this.#lies<Eintrag | undefined>((s) => s.get(pfad));

	async aendern(pfade: string[], wie: Aenderung) {
		const tx = await this.#tx('readwrite');
		const fertig = new Promise<void>((ok, fehler) => {
			tx.oncomplete = () => ok();
			tx.onabort = () => fehler(tx.error ?? new Error('Der Speicher des Geräts hat abgebrochen'));
		});
		// Ein Fehler beim Lesen bricht auch die Transaktion ab, dann meldet sich `fertig`.
		fertig.catch(() => {});
		const s = tx.objectStore(NOTIZEN);
		try {
			const da = await Promise.all(pfade.map((p) => antwort<Eintrag | undefined>(s.get(p))));
			wie(da).forEach((e, i) => {
				if (e) s.put(e);
				else if (e === null) s.delete(pfade[i]);
			});
		} catch (e) {
			try {
				tx.abort();
			} catch {
				// war schon abgebrochen
			}
			throw e;
		}
		await fertig;
	}

	async leeren() {
		const tx = await this.#tx('readwrite');
		await antwort(tx.objectStore(NOTIZEN).clear());
	}
}

/** Der Eintrag mit neuem eigenen Text. Steht wieder da, was der Server schon hat, ist nichts zu senden. */
const mitText = (e: Eintrag, text: string): Eintrag => ({ ...e, lokal: e.gesendet === null && e.server?.inhalt === text ? null : text });

const mitMarke = (e: Eintrag): Eintrag => {
	const { offen: _, ...rest } = e;
	return e.lokal === null ? rest : { ...rest, offen: 1 };
};

const KANAL = 'lakritzel-lager';

/**
 * Notizen auf diesem Gerät. Jeder Tastendruck landet zuerst hier, erst danach geht er zum Server.
 * Alle Tabs und der Service Worker teilen sich das Lager und sagen einander Bescheid.
 */
export class Lager {
	#s: Speicher;
	#kanal = new BroadcastChannel(KANAL);
	/** Übersteht der Inhalt das Schließen des Tabs? */
	dauerhaft: boolean;

	constructor(speicher?: Speicher) {
		this.dauerhaft = !speicher && typeof indexedDB !== 'undefined';
		this.#s = speicher ?? (this.dauerhaft ? new Dauerhaft() : new Fluechtig());
		// Unter Node (Tests) soll der Kanal den Prozess nicht offen halten.
		(this.#kanal as { unref?: () => void }).unref?.();
	}

	/** Voller oder gesperrter Speicher darf das Schreiben nicht aufhalten: Dann geht es im Arbeitsspeicher weiter. */
	async #tue<T>(was: (s: Speicher) => Promise<T>): Promise<T> {
		const benutzt = this.#s;
		try {
			return await was(benutzt);
		} catch (e) {
			if (benutzt instanceof Fluechtig) throw e;
			// Mehrere Aufrufe können gleichzeitig scheitern, den Ersatz legt nur der erste an.
			if (this.#s === benutzt) {
				console.error('Der Speicher des Browsers fällt aus:', e);
				this.dauerhaft = false;
				this.#s = new Fluechtig();
			}
			return was(this.#s);
		}
	}

	async #aendern(pfade: string[], wie: Aenderung) {
		let betroffen: string[] = [];
		await this.#tue((s) =>
			s.aendern(pfade, (da) => {
				const neu = wie(da).map((e) => e && mitMarke(e));
				betroffen = pfade.filter((_, i) => neu[i] !== undefined);
				return neu;
			})
		);
		if (betroffen.length) this.#melde({ art: 'geaendert', pfade: betroffen });
	}

	#melde(n: Nachricht) {
		this.#kanal.postMessage(n);
	}

	/** Hört auf Änderungen aus allen Tabs, auch aus diesem. Gibt die Aufräumfunktion zurück. */
	hoeren(bei: (n: Nachricht) => void) {
		const k = new BroadcastChannel(KANAL);
		k.onmessage = ({ data }) => bei(data);
		return () => k.close();
	}

	alle = () => this.#tue((s) => s.alle());
	offene = () => this.#tue((s) => s.offene());
	lesen = (pfad: string) => this.#tue((s) => s.lesen(pfad));
	leeren = () => this.#tue((s) => s.leeren());
	entfernen = (pfad: string) => this.#aendern([pfad], () => [null]);

	async liste(): Promise<string[]> {
		return (await this.#tue((s) => s.pfade())).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
	}

	/** Falsch, wenn es die Notiz schon gibt. `gesendet` steht für einen Versuch, dessen Ausgang offen ist. */
	async anlegen(pfad: string, text: string, gesendet: string | null = null): Promise<boolean> {
		let neu = false;
		await this.#aendern([pfad], ([da]) => {
			neu = !da;
			return [da ? undefined : { pfad, server: null, lokal: text, gesendet }];
		});
		return neu;
	}

	/**
	 * Hält den Text eines Editors fest. `vorher` ist der Stand, den dieser Editor zuletzt hier gesehen hat,
	 * `basis` die Serverfassung dazu. Liefert den Pfad, unter dem der Text jetzt liegt.
	 */
	async schreiben(pfad: string, text: string, vorher: string, basis: Fassung | null): Promise<string> {
		const kopie = kopieName(pfad);
		let ziel = pfad;
		await this.#aendern([pfad, kopie], ([da]) => {
			ziel = pfad;
			const jetzt = da && textVon(da);
			if (jetzt === text) return [undefined, undefined];
			if (da && jetzt === vorher) return [mitText(da, text), undefined];
			// Der Server war schneller. Mit der alten Basis kann er beide Fassungen zusammenführen.
			if (!da || da.lokal === null) return [{ pfad, server: da?.davor?.inhalt === vorher ? da.davor : basis, lokal: text, gesendet: null }, undefined];
			// Ein anderer Tab hat dieselbe Notiz bearbeitet und noch nicht gesendet.
			ziel = kopie;
			return [undefined, { pfad: kopie, server: null, lokal: text, gesendet: null }];
		});
		return ziel;
	}

	/**
	 * Ändert eine Notiz, die in diesem Tab nicht geöffnet ist. `wie` bekommt den Text, der gerade hier liegt,
	 * und liefert `null`, wenn die Änderung nicht mehr passt. Dann bleibt alles, wie es ist, und die Antwort ist falsch.
	 */
	async umschreiben(pfad: string, wie: (text: string) => string | null): Promise<boolean> {
		let passt = false;
		await this.#aendern([pfad], ([da]) => {
			const alt = da && textVon(da);
			const neu = alt === undefined ? null : wie(alt);
			passt = neu !== null;
			return [da && neu !== null && neu !== alt ? mitText(da, neu) : undefined];
		});
		return passt;
	}

	/**
	 * Übernimmt eine Fassung vom Server (`null`: dort gelöscht), sofern sich hier seit der Anfrage nichts getan hat.
	 * `erwartet` ist der Hash, der bei der Anfrage hier lag.
	 */
	vomServer(neue: { pfad: string; fassung: Fassung | null; erwartet: string | undefined }[]) {
		return this.#aendern(
			neue.map((n) => n.pfad),
			(da) =>
				da.map((e, i) => {
					const { pfad, fassung, erwartet } = neue[i];
					if ((e && e.lokal !== null) || e?.server?.hash !== erwartet || e?.server?.hash === fassung?.hash) return undefined;
					return fassung && { pfad, server: fassung, lokal: null, gesendet: null, davor: e?.server };
				})
		);
	}

	/** Merkt sich den Text, der gleich auf die Reise geht. */
	unterwegs = (pfad: string, text: string) => this.#aendern([pfad], ([da]) => [da && { ...da, gesendet: text }]);

	/** Der Ausgang des letzten Versuchs ist geklärt. `basis` ist die Fassung, auf der der eigene Text jetzt beruht. */
	bestaetigt(pfad: string, basis: Fassung | null, neu?: Fassung) {
		return this.#aendern([pfad], ([da]) => {
			if (!da) return [undefined];
			const text = textVon(da);
			// Zusammengeführtes erst übernehmen, wenn hier niemand weitergeschrieben hat.
			if (neu && text === basis?.inhalt) return [{ pfad, server: neu, lokal: null, gesendet: null, davor: basis }];
			return [{ pfad, server: basis, lokal: text === basis?.inhalt ? null : text, gesendet: null }];
		});
	}

	/** Der Server hat den Text als Kopie abgelegt. Der Editor zieht mit, unter dem alten Namen gilt die fremde Fassung. */
	async umziehen(von: string, nach: string, basis: Fassung) {
		let umgezogen = true;
		await this.#aendern([von, nach], ([da, kopie]) => {
			const text = da ? textVon(da) : basis.inhalt;
			umgezogen = kopie?.lokal == null;
			// Die Kopie wird hier gerade selbst bearbeitet. Neueres geht dann einfach noch einmal hin.
			if (!umgezogen) return [text === basis.inhalt ? null : { pfad: von, server: basis, lokal: text, gesendet: null }, undefined];
			return [null, { pfad: nach, server: basis, lokal: text === basis.inhalt ? null : text, gesendet: null }];
		});
		if (umgezogen) this.#melde({ art: 'umgezogen', von, nach });
	}
}

function kopieName(pfad: string) {
	const zufall = crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
	const kopie = `${pfad.replace(/\.md$/i, '')}.konflikt-${new Date().toISOString().slice(0, 10)}-${zufall}.md`;
	try {
		return pruefeNotizPfad(kopie);
	} catch {
		return `konflikt-${zufall}.md`;
	}
}
