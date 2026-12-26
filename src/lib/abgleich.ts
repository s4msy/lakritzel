import { api, ApiFehler, ohneVerbindung } from './api.ts';
import { Eingang } from './eingang.ts';
import { type Eintrag, type Lager, textVon } from './lager.ts';

type Server = Pick<typeof api, 'lesen' | 'speichern' | 'verzeichnis' | 'mehrereLesen'>;

const PAKET = 50;

/** Tauscht Notizen zwischen dem Lager auf dem Gerät und dem Server aus. Läuft im Tab und im Service Worker. */
export class Abgleich {
	readonly #lager: Lager;
	readonly #server: Server;
	/** Fotos, auf die Notizen schon verweisen */
	readonly #fotos: Pick<Eingang, 'wartet' | 'senden'>;
	#ende: Promise<unknown> = Promise.resolve();

	constructor(lager: Lager, server: Server = api, fotos: Pick<Eingang, 'wartet' | 'senden'> = new Eingang()) {
		this.#lager = lager;
		this.#server = server;
		this.#fotos = fotos;
	}

	/** Es sendet immer nur einer, auch über Tabs und Service Worker hinweg. */
	#einzeln<T>(aufgabe: () => Promise<T>): Promise<T> {
		if (globalThis.isSecureContext && navigator.locks) {
			return navigator.locks.request('lakritzel-senden', aufgabe) as Promise<T>;
		}
		const lauf = this.#ende.then(aufgabe, aufgabe);
		this.#ende = lauf.catch(() => {});
		return lauf;
	}

	/** Gibt es etwas, das der Server noch nicht hat? */
	wartet = async () => (await this.#lager.offene()).length > 0 || (await this.#fotos.wartet());

	/**
	 * Schickt alles Ungesendete zum Server. Ohne Verbindung oder Anmeldung bricht der Lauf ab,
	 * andere Fehler betreffen nur eine Notiz und werden erst am Ende gemeldet.
	 */
	senden(keepalive = false): Promise<void> {
		return this.#einzeln(async () => {
			let fehler: Error | undefined;
			// Beim Wegwischen der App reicht die Zeit nur für Text, die Fotos kommen beim nächsten Mal.
			if (!keepalive) {
				await this.#fotos.senden().catch((e) => {
					if (ohneVerbindung(e) || e instanceof ApiFehler) throw e;
					fehler = e;
				});
			}
			for (const pfad of await this.#lager.offene()) {
				try {
					await this.#sendeEine(pfad, keepalive);
				} catch (e) {
					if (ohneVerbindung(e) || !(e instanceof ApiFehler) || e.status === 401) throw e;
					fehler ??= new Error(`„${pfad}“ ließ sich nicht übertragen: ${e.message}`);
				}
			}
			if (fehler) throw fehler;
		});
	}

	async #sendeEine(pfad: string, keepalive: boolean) {
		for (;;) {
			let e = await this.#lager.lesen(pfad);
			if (!e || e.lokal === null) return;
			if (e.gesendet !== null && e.gesendet !== e.lokal) e = await this.#ausgangKlaeren(e);
			const text = textVon(e);
			await this.#lager.unterwegs(pfad, text);
			// Leere Basis statt `null`: Gibt es den Namen inzwischen, wird daraus eine Kopie und kein Fehler.
			const r = await this.#server.speichern(pfad, text, e.server?.hash ?? '', e.server?.inhalt, keepalive);
			const angekommen = { inhalt: text, hash: r.hash };
			if (r.konflikt) {
				await this.#lager.umziehen(pfad, r.pfad, angekommen);
				await this.#holen(pfad);
				return;
			}
			await this.#lager.bestaetigt(pfad, angekommen, r.zusammengefuehrt);
		}
	}

	/** Der letzte Versuch blieb ohne Antwort. Kam er doch an, ist er die neue Basis und kein Konflikt. */
	async #ausgangKlaeren(e: Eintrag): Promise<Eintrag> {
		const da = await this.#server.lesen(e.pfad).catch((f) => {
			if (f instanceof ApiFehler && f.status === 404) return null;
			throw f;
		});
		await this.#lager.bestaetigt(e.pfad, da?.inhalt === e.gesendet ? da : e.server);
		return (await this.#lager.lesen(e.pfad)) ?? e;
	}

	async #holen(pfad: string) {
		const erwartet = (await this.#lager.lesen(pfad))?.server?.hash;
		const fassung = await this.#server.lesen(pfad).catch(() => null);
		if (fassung) await this.#lager.vomServer([{ pfad, fassung, erwartet }]);
	}

	/** Holt alle Notizen aufs Gerät, übertragen wird nur Geändertes. */
	async spiegeln(): Promise<void> {
		const hier = new Map((await this.#lager.alle()).map((e) => [e.pfad, e.server?.hash]));
		const dort = await this.#server.verzeichnis();
		const weg = [...hier.keys()].filter((p) => !Object.hasOwn(dort, p));
		if (weg.length) await this.#lager.vomServer(weg.map((pfad) => ({ pfad, fassung: null, erwartet: hier.get(pfad) })));
		const neu = Object.keys(dort).filter((p) => dort[p] !== hier.get(p));
		for (let i = 0; i < neu.length; i += PAKET) {
			const notizen = await this.#server.mehrereLesen(neu.slice(i, i + PAKET));
			await this.#lager.vomServer(notizen.map(({ pfad, ...fassung }) => ({ pfad, fassung, erwartet: hier.get(pfad) })));
		}
	}

	/**
	 * Liefert sofort, was auf dem Gerät liegt, und holt eine neuere Fassung danach. Sie kommt über das Lager an.
	 * Nur was hier noch fehlt, muss auf den Server warten.
	 */
	async zeigen(pfad: string, ohneNetz = navigator.onLine === false): Promise<Eintrag> {
		const da = await this.#lager.lesen(pfad);
		if (!da) return this.lesen(pfad, ohneNetz);
		if (da.lokal === null && !ohneNetz) void this.lesen(pfad).catch(() => {});
		return da;
	}

	/**
	 * Liest eine Notiz: eigener ungesendeter Text zuerst, dann der Server, ohne Verbindung das Lager.
	 * Bei schlechtem Netz wartet niemand lange, wenn die Notiz schon hier liegt.
	 */
	async lesen(pfad: string, ohneNetz = navigator.onLine === false): Promise<Eintrag> {
		const da = await this.#lager.lesen(pfad);
		if (da && (da.lokal !== null || ohneNetz)) return da;
		try {
			const fassung = await this.#server.lesen(pfad, da ? 3_000 : undefined);
			await this.#lager.vomServer([{ pfad, fassung, erwartet: da?.server?.hash }]);
			return (await this.#lager.lesen(pfad)) ?? { pfad, server: fassung, lokal: null, gesendet: null };
		} catch (e) {
			if (e instanceof ApiFehler && e.status === 404 && da) {
				await this.#lager.vomServer([{ pfad, fassung: null, erwartet: da.server?.hash }]);
			} else if (da && e instanceof ApiFehler) return da;
			if (ohneVerbindung(e)) throw new ApiFehler(0, 'Diese Notiz liegt noch nicht auf diesem Gerät. Sie lässt sich erst mit Netz öffnen.');
			throw e;
		}
	}
}
