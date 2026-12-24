import { Abgleich } from './abgleich.ts';
import { folien, type Folie } from './folien.ts';
import { Lager, textVon } from './lager.ts';

interface Stand {
	i: number;
	schritt: number;
	schwarz: boolean;
}

/** Stand eines Vortrags. Alle Fenster mit derselben Notiz blättern gemeinsam. */
export class Vortrag {
	readonly pfad: string;
	folien = $state.raw<Folie[]>([]);
	i = $state(0);
	schritt = $state(0);
	schwarz = $state(false);
	geladen = $state(false);
	fehler = $state<string | null>(null);

	readonly folie = $derived(this.folien[this.i]);
	readonly naechste = $derived(this.folien[this.i + 1]);

	#inhalt: string | null = null;
	#abgleich = new Abgleich(new Lager());
	#kanal: BroadcastChannel;

	constructor(pfad: string, start = 0) {
		this.pfad = pfad;
		this.i = start;
		this.#kanal = new BroadcastChannel(`vortrag:${pfad}`);
		this.#kanal.onmessage = ({ data }: MessageEvent<Stand | 'wo?'>) => {
			if (data === 'wo?') this.#senden();
			else this.#setze(data);
		};
	}

	async laden() {
		try {
			const inhalt = textVon(await this.#abgleich.lesen(this.pfad));
			this.fehler = null;
			if (inhalt === this.#inhalt) return;
			this.#inhalt = inhalt;
			this.folien = folien(inhalt, this.pfad);
			this.#setze(this);
			// Ein neues Fenster übernimmt den Stand der schon offenen.
			if (!this.geladen) this.#kanal.postMessage('wo?');
			this.geladen = true;
		} catch (e) {
			// Mitten im Vortrag stört eine Fehlermeldung nur, die Folien sind ja da.
			if (!this.geladen) this.fehler = (e as Error).message;
		}
	}

	/** Lädt nach und übernimmt Änderungen aus dem Editor. Gibt die Aufräumfunktion zurück. */
	starten() {
		void this.laden();
		const takt = setInterval(() => document.hidden || void this.laden(), 5000);
		return () => {
			clearInterval(takt);
			this.#kanal.close();
		};
	}

	#setze({ i, schritt, schwarz }: Stand) {
		// Vor dem Laden ist die Zahl der Folien noch unbekannt.
		this.i = this.folien.length ? Math.max(0, Math.min(i, this.folien.length - 1)) : i;
		this.schritt = Math.max(0, Math.min(schritt, this.folie?.schritte ?? 0));
		this.schwarz = schwarz;
	}

	#senden() {
		if (this.geladen) this.#kanal.postMessage({ i: this.i, schritt: this.schritt, schwarz: this.schwarz } satisfies Stand);
	}

	gehe(i: number, schritt = 0) {
		this.#setze({ i, schritt, schwarz: false });
		this.#senden();
	}

	vor() {
		if (this.schritt < (this.folie?.schritte ?? 0)) this.gehe(this.i, this.schritt + 1);
		else if (this.naechste) this.gehe(this.i + 1);
	}

	zurueck() {
		if (this.schritt > 0) this.gehe(this.i, this.schritt - 1);
		else if (this.i > 0) this.gehe(this.i - 1, this.folien[this.i - 1].schritte);
	}

	verdunkeln() {
		this.schwarz = !this.schwarz;
		this.#senden();
	}

	#ziffern = '';

	/** Tasten, die Präsentation und Sprecheransicht gemeinsam haben. */
	taste(e: KeyboardEvent): boolean {
		if (e.ctrlKey || e.metaKey || e.altKey) return false;
		const aufElement = e.target instanceof Element && e.target.closest('button, a');
		if (aufElement && (e.key === ' ' || e.key === 'Enter')) return false;
		if (/^\d$/.test(e.key)) {
			this.#ziffern = (this.#ziffern + e.key).slice(-4);
			return true;
		}
		const ziel = Number(this.#ziffern);
		this.#ziffern = '';
		switch (e.key) {
			case 'Enter':
				if (ziel) this.gehe(ziel - 1);
				else this.vor();
				break;
			case ' ':
				if (e.shiftKey) this.zurueck();
				else this.vor();
				break;
			case 'ArrowRight':
			case 'ArrowDown':
			case 'PageDown':
				this.vor();
				break;
			case 'ArrowLeft':
			case 'ArrowUp':
			case 'PageUp':
			case 'Backspace':
				this.zurueck();
				break;
			case 'Home':
				this.gehe(0);
				break;
			case 'End':
				this.gehe(this.folien.length - 1);
				break;
			case 'b':
			case '.':
				this.verdunkeln();
				break;
			default:
				return false;
		}
		e.preventDefault();
		return true;
	}
}
