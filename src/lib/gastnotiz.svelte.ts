import { ApiFehler, gastApi, ohneVerbindung } from './api.ts';
import type { Bescheid, Fassung, GastSyncErgebnis, Recht, Verlaufseintrag } from './typen.ts';
import type { Vergleich } from './vergleich.ts';

/** Was der Browser eines Gastes über die geteilte Notiz behält */
interface Gemerkt {
	schluessel: string;
	name: string;
	runde: number;
	/** Stand des Besitzers, auf dem `kopie` beruht */
	basis: string;
	/** Stand des Besitzers davor, um dessen Neues zu zeigen */
	vorher: string | null;
	/** Eigener Text nach dem letzten Sync */
	kopie: string;
	text: string;
	/** Syncs, auf die keine Antwort kam */
	versuche: string[];
	/** Zeitpunkt des letzten Bescheids, der hier ankam */
	bescheid: string | null;
}

const zufall = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Eine geteilte Notiz im Browser eines Gastes. Geschriebenes bleibt hier, bis der Gast auf Sync drückt. */
export class Gastnotiz {
	/** Kennung des Links für die Bilder */
	id = $state('');
	titel = $state('');
	/** Wann sich hier zuletzt etwas getan hat, auf der einen oder anderen Seite */
	neuesUm = Date.now();
	recht = $state<Recht | null>(null);
	bis = $state<string | null>(null);
	name = $state('');
	text = $state('');
	bescheid = $state<Bescheid | null>(null);
	/** Eigene Syncs, der neueste zuerst */
	verlauf = $state.raw<Verlaufseintrag[]>([]);
	/** Abgelehnter Text, damit er nicht verloren ist */
	sicherung = $state<string | null>(null);
	/** Beim letzten Sync hatten beide dieselbe Stelle geändert. */
	ueberschneidung = $state(false);
	laeuft = $state(false);
	offline = $state(false);
	fehler = $state<string | null>(null);
	/** Der Link gilt nicht mehr. */
	beendet = $state(false);
	/** Die Notiz ist schon in einem anderen Tab offen. */
	besetzt = $state(false);
	/** Falsch, wenn der Browser nichts speichert. */
	dauerhaft = $state(true);

	#basis = $state('');
	#vorher = $state<string | null>(null);
	#kopie = $state('');
	#fern = $state.raw<Fassung | null>(null);

	readonly ungesendet = $derived(this.text !== this.#kopie);
	readonly wartet = $derived(this.#kopie !== this.#basis);
	/** Der Besitzer hat etwas geändert, das hier noch fehlt. */
	readonly neues = $derived(!!this.#fern && ![this.#basis, this.#kopie, this.text].includes(this.#fern.inhalt));
	readonly vergleich = $derived<Vergleich>({ basis: this.#basis, vorher: this.#vorher });
	readonly unterschiede = $derived(this.text !== this.#basis || (this.#vorher !== null && this.#vorher !== this.#basis));

	readonly #token: string;
	/** Bringt einen neuen Text in den Editor. */
	readonly #zeigen: (text: string) => void;
	#schluessel = zufall();
	#runde = 0;
	#versuche: string[] = [];
	#bescheidVon: string | null = null;
	#timer: ReturnType<typeof setTimeout> | undefined;

	constructor(token: string, zeigen: (text: string) => void) {
		this.#token = token;
		this.#zeigen = zeigen;
	}

	get #fach() {
		return `gast:${this.#token}`;
	}

	#erinnern(): boolean {
		try {
			const g: Gemerkt | null = JSON.parse(localStorage.getItem(this.#fach) ?? 'null');
			if (!g) return false;
			this.#schluessel = g.schluessel;
			this.name = g.name;
			this.#runde = g.runde;
			this.#basis = g.basis;
			this.#vorher = g.vorher;
			this.#kopie = g.kopie;
			this.text = g.text;
			this.#versuche = g.versuche;
			this.#bescheidVon = g.bescheid;
			return true;
		} catch {
			return false;
		}
	}

	merken = () => {
		clearTimeout(this.#timer);
		if (this.recht !== 'schreiben' || this.besetzt) return;
		const g: Gemerkt = {
			schluessel: this.#schluessel, name: this.name, runde: this.#runde, basis: this.#basis, vorher: this.#vorher,
			kopie: this.#kopie, text: this.text, versuche: this.#versuche, bescheid: this.#bescheidVon
		};
		try {
			localStorage.setItem(this.#fach, JSON.stringify(g));
			this.dauerhaft = true;
		} catch {
			this.dauerhaft = false;
		}
	};

	/** Von zwei Tabs würde einer den Text des anderen überschreiben. */
	async #belegen(): Promise<boolean> {
		if (!navigator.locks) return true;
		return new Promise((ok) => {
			void navigator.locks.request(this.#fach, { ifAvailable: true }, (schloss) => {
				ok(!!schloss);
				return schloss ? new Promise(() => {}) : undefined;
			});
		});
	}

	async laden() {
		const bekannt = this.#erinnern();
		try {
			const n = await gastApi.ansehen(this.#token, this.#schluessel);
			this.id = n.id;
			this.titel = n.titel;
			this.bis = n.bis;
			this.recht = n.recht;
			this.verlauf = n.verlauf;
			if (n.recht === 'praesentieren') return;
			this.#fern = { inhalt: n.inhalt!, hash: n.hash };
			if (n.recht === 'schreiben' && !(await this.#belegen())) {
				this.besetzt = true;
				return;
			}
			if (n.recht === 'lesen' || !bekannt || (!this.#runde && !this.ungesendet)) this.#vonVorn(n.inhalt!);
			else {
				this.#bescheiden(n.bescheid);
				// Ohne eigene neue Änderungen gibt es nichts zu fragen, dann ist der aktuelle Stand gleich da.
				if (!this.ungesendet) await this.sync();
			}
			this.merken();
		} catch (e) {
			this.#melde(e);
		}
	}

	#vonVorn(inhalt: string) {
		this.#basis = this.#kopie = this.text = inhalt;
	}

	#melde(e: unknown) {
		this.offline = ohneVerbindung(e);
		if (e instanceof ApiFehler && e.status === 404) this.beendet = true;
		this.fehler = (e as Error).message;
	}

	#bescheiden(b: Bescheid | null) {
		if (!b || b.am === this.#bescheidVon) return;
		this.#bescheidVon = b.am;
		this.bescheid = b;
		if (b.art === 'abgelehnt') this.sicherung = this.text;
		else {
			// Angenommenes gehört jetzt zur Notiz und gilt nicht mehr als Änderung.
			this.#basis = this.#kopie;
			this.#vorher = null;
			this.sicherung = null;
		}
	}

	/** Schaut nach Neuem, ohne am Text des Gastes etwas zu ändern. */
	async nachsehen() {
		if (document.hidden || this.laeuft || this.besetzt || this.beendet || !this.recht || this.recht === 'praesentieren') return;
		try {
			const n = await gastApi.ansehen(this.#token, this.#schluessel, this.#fern?.hash);
			if (this.laeuft) return;
			if (this.offline) this.fehler = null;
			this.offline = false;
			this.titel = n.titel;
			if (n.inhalt !== undefined) {
				this.#fern = { inhalt: n.inhalt, hash: n.hash };
				this.neuesUm = Date.now();
			}
			if (this.recht === 'lesen') {
				if (n.inhalt === undefined) return;
				this.#vonVorn(n.inhalt);
				this.#zeigen(n.inhalt);
			} else {
				this.verlauf = n.verlauf;
				this.#bescheiden(n.bescheid);
				this.merken();
			}
		} catch (e) {
			if (ohneVerbindung(e)) this.offline = true;
			else this.#melde(e);
		}
	}

	schreiben(text: string) {
		this.neuesUm = Date.now();
		this.text = text;
		clearTimeout(this.#timer);
		this.#timer = setTimeout(this.merken, 250);
	}

	/** Braucht der nächste Sync einen Namen? */
	get namenlos() {
		return !this.name && (this.#runde > 0 || this.ungesendet);
	}

	/** Schickt eigene Änderungen und holt den aktuellen Stand des Besitzers. */
	async sync() {
		if (this.laeuft || this.besetzt || this.beendet) return;
		this.laeuft = true;
		this.fehler = null;
		try {
			if (!this.#runde && !this.ungesendet) await this.#nurHolen();
			else await this.#austauschen();
			this.offline = false;
		} catch (e) {
			this.#melde(e);
		} finally {
			this.laeuft = false;
			this.merken();
		}
	}

	async #nurHolen() {
		const n = await gastApi.ansehen(this.#token, this.#schluessel);
		this.#fern = { inhalt: n.inhalt!, hash: n.hash };
		// Wer unterdessen losgeschrieben hat, behält seine Grundlage.
		if (this.ungesendet || n.inhalt === this.text) return;
		this.#vorher = this.text;
		this.#vonVorn(n.inhalt!);
		this.#zeigen(this.text);
	}

	async #austauschen() {
		for (let mal = 0; mal < 5; mal++) {
			const gesendet = this.text;
			const versuch = zufall();
			const offene = this.#versuche.slice(-50);
			this.#versuche = [...offene, versuch];
			this.merken();
			const r = await gastApi.abgleichen(this.#token, {
				schluessel: this.#schluessel, name: this.name, text: gesendet, basis: this.#basis, runde: this.#runde, versuch, offene
			});
			// Wurde weitergeschrieben, gilt die Antwort als verpasst. Der Server rechnet beim nächsten Mal beides zusammen.
			if (this.text !== gesendet) continue;
			this.#uebernehmen(r);
			return;
		}
		throw new Error('Es kommt laufend neuer Text dazu. Drück kurz nach dem Schreiben noch einmal auf Sync.');
	}

	#uebernehmen(r: GastSyncErgebnis) {
		this.verlauf = r.verlauf;
		this.#bescheiden(r.bescheid);
		if (r.basis.inhalt !== this.#basis) this.#vorher = this.#basis;
		this.#runde = r.runde;
		this.#versuche = [];
		this.#basis = r.basis.inhalt;
		this.#fern = r.basis;
		this.#kopie = r.text;
		this.ueberschneidung = r.ueberschneidung;
		if (this.text === r.text) return;
		this.text = r.text;
		this.#zeigen(r.text);
	}
}
