import { mitFrist, Stumm } from './frist.ts';
import { pruefeNotizPfad } from './pfade.ts';
import type { Fassung } from './typen.ts';
import { zugang } from './zugang.ts';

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
	#m: Map<string, Eintrag>;
	constructor(start: Iterable<[string, Eintrag]> = []) {
		this.#m = new Map(start);
	}
	alle = async () => [...this.#m.values()];
	pfade = async () => [...this.#m.keys()];
	offene = async () => [...this.#m.values()].filter((e) => e.offen).map((e) => e.pfad);
	lesen = async (pfad: string) => this.#m.get(pfad);
	async aendern(pfade: string[], wie: Aenderung) {
		wie(pfade.map((p) => this.#m.get(p))).forEach((e, i) => {
			if (e) this.#m.set(e.pfad, e);
			else if (e === null) this.#m.delete(pfade[i]);
		});
	}
	leeren = async () => this.#m.clear();
}

const NOTIZEN = 'notizen';

/** So lange darf der Speicher schweigen. Danach folgt ein zweiter Versuch auf einem anderen Weg. */
const FRISTEN = [1_500, 4_000];

/** Misst nach einem Ausfall, ob und wann der Speicher doch noch antwortet. Für das Protokoll. */
export async function speicherprobe(): Promise<string> {
	const start = performance.now();
	const dauer = () => `${((performance.now() - start) / 1000).toFixed(1)} s`;
	const oeffnen = async (name: string) => {
		const r = indexedDB.open(name);
		// Nur ansehen, nichts anlegen. Eine leere Datenbank unter diesem Namen legte das Lager lahm.
		r.onupgradeneeded = () => r.transaction!.abort();
		await antwort(r).then((db) => db.close(), () => {});
		return dauer();
	};
	const eine = (name: string) => mitFrist(60_000, () => oeffnen(name), () => {}).catch(() => 'nie');
	const [notizen, fremd, sperren] = await Promise.all([eine('lakritzel'), eine('lakritzel-probe'), navigator.locks?.query().catch(() => null)]);
	return `Notizen antworten nach: ${notizen}, andere Datenbank nach: ${fremd}, Sperren: ${sperren?.held?.length ?? '?'} gehalten, ${sperren?.pending?.length ?? '?'} wartend`;
}

/** Öffnet eine Transaktion. */
type Oeffner = (modus: IDBTransactionMode) => Promise<IDBTransaction>;

const antwort = <T>(r: IDBRequest<T>) =>
	new Promise<T>((ok, fehler) => {
		r.onsuccess = () => ok(r.result);
		r.onerror = () => fehler(r.error);
	});

class Dauerhaft implements Speicher {
	#db: Promise<IDBDatabase> | null = null;
	readonly #gerettet: (wie: string) => void;

	/** `gerettet` erfährt, wenn erst der zweite Weg zum Ziel führte. */
	constructor(gerettet: (wie: string) => void) {
		this.#gerettet = gerettet;
	}

	#oeffnen(): Promise<IDBDatabase> {
		if (this.#db) return this.#db;
		const versuch: Promise<IDBDatabase> = new Promise<IDBDatabase>((ok, fehler) => {
			const r = zugang.jetzt().open('lakritzel', 1);
			r.onupgradeneeded = () => r.result.createObjectStore(NOTIZEN, { keyPath: 'pfad' }).createIndex('offen', 'offen');
			r.onerror = () => fehler(r.error);
			r.onsuccess = () => {
				const db = r.result;
				const vergessen = () => {
					if (this.#db === versuch) this.#db = null;
				};
				db.onversionchange = () => (db.close(), vergessen());
				// Android schließt die Datenbank manchmal, während die App im Hintergrund liegt.
				db.onclose = vergessen;
				ok(db);
			};
		}).catch((e) => {
			if (this.#db === versuch) this.#db = null;
			throw e;
		});
		return (this.#db = versuch);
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

	/** Bricht ab, was nicht vorankommt, damit es später nicht doch noch schreibt. */
	async #zuegig<T>(was: (oeffne: Oeffner) => Promise<T>): Promise<T> {
		const wo: string[] = [];
		for (let i = 0; ; i++) {
			let stufe = 'beim Öffnen';
			const benutzt = zugang.jetzt();
			let tx: IDBTransaction | undefined;
			let vorbei = false;
			const abbrechen = () => {
				vorbei = true;
				try {
					tx?.abort();
				} catch {
					// war schon fertig
				}
			};
			let verbindung = this.#db;
			const oeffne: Oeffner = async (modus) => {
				const offen = this.#tx(modus);
				verbindung = this.#db;
				tx = await offen;
				stufe = modus === 'readonly' ? 'beim Lesen' : 'beim Schreiben';
				if (vorbei) abbrechen();
				return tx;
			};
			try {
				const ergebnis = await mitFrist(FRISTEN[i], () => was(oeffne), abbrechen);
				if (i) this.#gerettet(`${wo[0]}, zweiter Weg ${benutzt === indexedDB ? 'gleich' : 'über einen Rahmen'}`);
				return ergebnis;
			} catch (e) {
				if (!(e instanceof Stumm)) throw e;
				wo.push(stufe);
				if (i === FRISTEN.length - 1) throw new Stumm(`${e.message} (${wo.join(', dann ')})`);
				// Hat ein gleichzeitiger Aufruf schon gewechselt, gilt dessen Verbindung.
				if (verbindung !== this.#db) continue;
				this.#db = null;
				zugang.wechseln(benutzt);
				void verbindung?.then((db) => db.close()).catch(() => {});
			}
		}
	}

	#lies<T>(was: (s: IDBObjectStore) => IDBRequest<T>) {
		return this.#zuegig(async (oeffne) => antwort(was((await oeffne('readonly')).objectStore(NOTIZEN))));
	}

	alle = () => this.#lies<Eintrag[]>((s) => s.getAll());
	pfade = () => this.#lies((s) => s.getAllKeys()) as Promise<string[]>;
	offene = () => this.#lies((s) => s.index('offen').getAllKeys()) as Promise<string[]>;
	lesen = (pfad: string) => this.#lies<Eintrag | undefined>((s) => s.get(pfad));

	aendern = (pfade: string[], wie: Aenderung) => this.#zuegig((oeffne) => this.#aendern(oeffne, pfade, wie));

	async #aendern(oeffne: Oeffner, pfade: string[], wie: Aenderung) {
		const tx = await oeffne('readwrite');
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

	leeren = () =>
		this.#zuegig(async (oeffne) => {
			await antwort((await oeffne('readwrite')).objectStore(NOTIZEN).clear());
		});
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
	/** Was dieser Tab zuletzt im Speicher gesehen hat. Fällt der aus, geht es damit weiter statt mit einer leeren Liste. */
	#gesehen = new Map<string, Eintrag>();
	/** Speicher, der ausgefallen ist und zurückkehren soll */
	#ausgefallen: Speicher | null = null;
	/** Je Notiz alle Texte, die seit dem Ausfall aus diesem Tab stammen. Nur solche darf er nach der Rückkehr ersetzen. */
	#eigene = new Map<string, Set<string>>();
	/** Zählt Änderungen, damit bei der Rückkehr keine verloren geht. */
	#stand = 0;
	#heilung: Promise<boolean> | null = null;
	/** Wird gerufen, wenn der Speicher des Browsers ausfällt. */
	beiAusfall: ((grund: Error) => void) | null = null;
	/** Wird gerufen, wenn der Speicher erst schwieg und auf einem zweiten Weg doch antwortete. */
	beiRettung: ((wie: string) => void) | null = null;

	constructor(speicher?: Speicher) {
		this.dauerhaft = !speicher && typeof indexedDB !== 'undefined';
		this.#s = speicher ?? (this.dauerhaft ? new Dauerhaft((wie) => this.beiRettung?.(wie)) : new Fluechtig());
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
				this.#ausgefallen = benutzt;
				this.#eigene = new Map([...this.#gesehen].map(([p, e]) => [p, new Set([textVon(e)])]));
				this.#s = new Fluechtig(this.#gesehen);
				this.beiAusfall?.(e as Error);
			}
			return was(this.#s);
		}
	}

	async #aendern(pfade: string[], wie: Aenderung) {
		let betroffen: string[] = [];
		let neu: ReturnType<Aenderung> = [];
		const versuche: Eintrag[] = [];
		const vorher = this.#s;
		await this.#tue((s) =>
			s.aendern(pfade, (da) => {
				neu = wie(da).map((e) => e && mitMarke(e));
				versuche.push(...neu.filter((e) => !!e));
				this.#stand++;
				betroffen = pfade.filter((_, i) => neu[i] !== undefined);
				return neu;
			})
		);
		if (this.#ausgefallen) {
			// Auch ein abgebrochener Versuch kann noch im Speicher gelandet sein.
			for (const e of versuche) this.#eigene.set(e.pfad, (this.#eigene.get(e.pfad) ?? new Set()).add(textVon(e)));
			// Der Speicher fiel aus, während dieser Aufruf dort noch durchkam.
			if (vorher !== this.#s) await this.#s.aendern(pfade, () => neu);
		}
		neu.forEach((e, i) => e !== undefined && this.#merke(pfade[i], e));
		if (betroffen.length) this.#melde({ art: 'geaendert', pfade: betroffen });
	}

	/**
	 * Kehrt nach einem Ausfall zum Speicher des Browsers zurück und bringt ihn auf den Stand dieses Tabs.
	 * Bliebe dort ein alter Zwischenstand als ungesendet liegen, ginge er beim nächsten Öffnen noch einmal zum Server.
	 * Falsch, wenn der Speicher weiter schweigt.
	 */
	heilen(): Promise<boolean> {
		return (this.#heilung ??= this.#zurueck()
			.catch(() => false)
			.finally(() => (this.#heilung = null)));
	}

	async #zurueck(): Promise<boolean> {
		const ziel = this.#ausgefallen;
		if (!ziel) return true;
		for (;;) {
			const stand = this.#stand;
			const hier = new Map((await this.#s.alle()).map((e) => [e.pfad, e]));
			const pfade = [...new Set([...hier.keys(), ...this.#eigene.keys()])];
			await ziel.aendern(pfade, (da) => da.map((dort, i) => this.#abgeloest(dort, hier.get(pfade[i]), pfade[i])));
			// Wurde unterdessen getippt, muss auch das noch hinüber.
			if (stand !== this.#stand) continue;
			this.#s = ziel;
			this.#ausgefallen = null;
			this.#eigene.clear();
			this.dauerhaft = true;
			return true;
		}
	}

	/** Was nach der Rückkehr im Speicher stehen soll. `undefined` lässt es, wie es ist. */
	#abgeloest(dort: Eintrag | undefined, hier: Eintrag | undefined, pfad: string): Eintrag | null | undefined {
		if (dort && dort.lokal !== null && !this.#eigene.get(pfad)?.has(dort.lokal)) {
			// Das hat ein anderer Tab geschrieben, oder dieser vor langer Zeit. Es wartet noch auf den Server.
			if (!hier || hier.lokal === null || hier.lokal === dort.lokal) return undefined;
			return mitMarke({ pfad: kopieName(pfad), server: null, lokal: hier.lokal, gesendet: null });
		}
		if (!hier) return dort && null;
		return dort?.lokal === hier.lokal && dort.gesendet === hier.gesendet && dort.server?.hash === hier.server?.hash ? undefined : hier;
	}

	#merke(pfad: string, e: Eintrag | null | undefined) {
		if (e) this.#gesehen.set(pfad, e);
		else this.#gesehen.delete(pfad);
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

	async alle(): Promise<Eintrag[]> {
		const alle = await this.#tue((s) => s.alle());
		this.#gesehen = new Map(alle.map((e) => [e.pfad, e]));
		return alle;
	}

	async lesen(pfad: string): Promise<Eintrag | undefined> {
		const e = await this.#tue((s) => s.lesen(pfad));
		this.#merke(pfad, e);
		return e;
	}

	async leeren() {
		await this.#tue((s) => s.leeren());
		this.#stand++;
		this.#gesehen.clear();
	}

	offene = () => this.#tue((s) => s.offene());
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
