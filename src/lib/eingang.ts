import { api, ApiFehler, ohneVerbindung } from './api.ts';
import { BILDLAGER, BILDORDNER } from './constants.ts';
import { mitFrist, Stumm } from './frist.ts';
import type { Geteilt } from './geteilt.ts';
import { alsUrl } from './pfade.ts';
import { zugang } from './zugang.ts';

export interface Sendung extends Geteilt {
	bilder: File[];
}

interface Bild {
	/** Hier liegt es, sobald der Server es hat. Notizen dürfen schon vorher darauf verweisen. */
	pfad: string;
	daten: Blob;
}

const GETEILT = 'geteilt';
const BILDER = 'bilder';
const FRIST = 120_000;
/** So lange darf der Browserspeicher schweigen. Mehrere große Fotos brauchen beim Schreiben etwas. */
const SPEICHERFRIST = { readonly: 6_000, readwrite: 30_000 };
const OEFFNUNGSFRISTEN = [1_500, 4_000];

const antwort = <T>(r: IDBRequest<T>) =>
	new Promise<T>((ok, fehler) => {
		r.onsuccess = () => ok(r.result);
		r.onerror = () => fehler(r.error);
	});

/** Pfad für ein geteiltes Foto. Weil ihn der Inhalt bestimmt, trägt ihn kein anderes Bild. */
export async function fotoPfad(bild: Blob): Promise<string> {
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await bild.arrayBuffer()));
	const kurz = [...hash.slice(0, 5)].map((b) => b.toString(16).padStart(2, '0')).join('');
	return `${BILDORDNER}/foto-${new Date().toISOString().slice(0, 10)}-${kurz}.${bild.type === 'image/png' ? 'png' : 'jpg'}`;
}

/**
 * Nimmt an, was andere Apps teilen, bis es in einer Notiz steht, und hält abgelegte Fotos fest, bis der Server sie hat.
 * Eine eigene Datenbank, weil eine neue Fassung von „lakritzel“ ältere, noch laufende Programmstände aussperrte.
 */
export class Eingang {
	#tue<T>(speicher: string, modus: 'readonly' | 'readwrite', was: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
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
		const oeffne = (db: IDBDatabase) => {
			tx = db.transaction(speicher, modus);
			if (vorbei) abbrechen();
			return tx;
		};
		return mitFrist(SPEICHERFRIST[modus], () => this.#lauf(speicher, oeffne, was), abbrechen);
	}

	async #oeffnen(versuch: number): Promise<IDBDatabase> {
		let vorbei = false;
		const weg = zugang.jetzt();
		const lauf = async () => {
			const r = weg.open('lakritzel-eingang', 1);
			r.onupgradeneeded = () => {
				r.result.createObjectStore(GETEILT, { autoIncrement: true });
				r.result.createObjectStore(BILDER, { keyPath: 'pfad' });
			};
			const db = await antwort(r);
			if (vorbei) db.close();
			return db;
		};
		try {
			return await mitFrist(OEFFNUNGSFRISTEN[versuch], lauf, () => (vorbei = true));
		} catch (e) {
			if (!(e instanceof Stumm) || versuch === OEFFNUNGSFRISTEN.length - 1) throw e;
			zugang.wechseln(weg);
			return this.#oeffnen(versuch + 1);
		}
	}

	async #lauf<T>(speicher: string, oeffne: (db: IDBDatabase) => IDBTransaction, was: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
		const db = await this.#oeffnen(0);
		try {
			const tx = oeffne(db);
			const fertig = new Promise<void>((ok, fehler) => {
				tx.oncomplete = () => ok();
				tx.onabort = () => fehler(tx.error ?? new Error('Der Speicher des Geräts hat abgebrochen'));
			});
			fertig.catch(() => {});
			const ergebnis = await antwort(was(tx.objectStore(speicher)));
			await fertig;
			return ergebnis;
		} finally {
			db.close();
		}
	}

	annehmen = (s: Sendung) => this.#tue(GETEILT, 'readwrite', (l) => l.add(s));

	async geteilte(): Promise<{ schluessel: IDBValidKey[]; sendungen: Sendung[] }> {
		const schluessel = await this.#tue(GETEILT, 'readonly', (l) => l.getAllKeys());
		const alle = await Promise.all(schluessel.map((k) => this.#tue<Sendung | undefined>(GETEILT, 'readonly', (l) => l.get(k))));
		return { schluessel, sendungen: alle.filter((s) => s !== undefined) };
	}

	async erledigt(schluessel: IDBValidKey[]) {
		for (const k of schluessel) await this.#tue(GETEILT, 'readwrite', (l) => l.delete(k));
	}

	/** Merkt ein PNG oder JPG zum Senden vor und nennt den Pfad, unter dem es im Notiz-Repo liegen wird. */
	async bildVormerken(bild: File): Promise<string> {
		// Der Server behält diesen Namen bei.
		const pfad = await fotoPfad(bild);
		await this.#tue(BILDER, 'readwrite', (l) => l.put({ pfad, daten: bild } satisfies Bild));
		return pfad;
	}

	/** Ein Foto, das der Server noch nicht hat */
	async bild(pfad: string): Promise<Blob | null> {
		return (await this.#tue<Bild | undefined>(BILDER, 'readonly', (l) => l.get(pfad)))?.daten ?? null;
	}

	async wartet(): Promise<boolean> {
		if (typeof indexedDB === 'undefined') return false;
		return (await this.#tue(BILDER, 'readonly', (l) => l.count()).catch(() => 0)) > 0;
	}

	/** Ohne Verbindung oder Anmeldung bricht der Lauf ab. Andere Fehler betreffen nur ein Foto und kommen am Ende. */
	async senden(): Promise<void> {
		if (!(await this.wartet())) return;
		let fehler: Error | undefined;
		for (const pfad of (await this.#tue(BILDER, 'readonly', (l) => l.getAllKeys())) as string[]) {
			const daten = await this.bild(pfad);
			if (!daten) continue;
			try {
				await api.bildHochladen(new File([daten], pfad.slice(pfad.lastIndexOf('/') + 1), { type: daten.type }), FRIST);
			} catch (e) {
				if (ohneVerbindung(e) || !(e instanceof ApiFehler) || e.status === 401) throw e;
				fehler ??= new Error(`Ein Foto ließ sich nicht übertragen: ${e.message}`);
				continue;
			}
			// Bleibt auf dem Gerät sichtbar, auch wenn gleich wieder das Netz fehlt.
			const lager = await globalThis.caches?.open(BILDLAGER).catch(() => null);
			await lager?.put(`/files/${alsUrl(pfad)}`, new Response(daten)).catch(() => {});
			await this.#tue(BILDER, 'readwrite', (l) => l.delete(pfad));
		}
		if (fehler) throw fehler;
	}

	async leeren() {
		for (const s of [GETEILT, BILDER]) await this.#tue(s, 'readwrite', (l) => l.clear());
	}
}
