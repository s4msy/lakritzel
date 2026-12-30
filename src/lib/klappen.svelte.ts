import { api } from './api.ts';
import { ordnerVon } from './baum.ts';

const FACH = 'zugeklappt';

const kennung = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

interface Merkzettel {
	zu: string[];
	/** Kennung dieses Browsers, damit er seinen eigenen Stand auf dem Server wiedererkennt */
	geraet: string;
	/** Der Server hat diesen Stand noch nicht. */
	offen: boolean;
}

/** `null`: Hier hat noch niemand etwas zugeklappt, oder der Browser hat seinen Speicher geleert. */
function gemerkt(): Merkzettel | null {
	try {
		const o = JSON.parse(localStorage.getItem(FACH) ?? 'null');
		// Bis 0.20.0 lag hier nur die Liste.
		const m = Array.isArray(o) ? { zu: o, geraet: '', offen: true } : o;
		return Array.isArray(m?.zu) && m.zu.every((p: unknown) => typeof p === 'string') ? m : null;
	} catch {
		return null;
	}
}

/**
 * Welche Ordner der Notizliste zu sind. Das ändert nur ein Klick auf den Ordner, und es bleibt bis zum nächsten Klick so.
 * Der Browserspeicher allein hält das nicht: Android schreibt ihn erst nach Sekunden fest, und Abmelden leert ihn. Deshalb
 * steht es zusätzlich in einer Datei, in der App auf dem Gerät und sonst auf dem Server.
 */
export class Klappordner {
	#zu = $state.raw<string[]>([]);
	/** Ordner der geöffneten Notiz. Sie sind zu sehen, solange die Notiz offen ist, gemerkt wird das nicht. */
	#gezeigt = $state.raw<string[]>([]);
	#angefasst = false;
	#geraet: string;
	#kette: Promise<unknown> = Promise.resolve();
	readonly #app: boolean;

	constructor(app: boolean) {
		this.#app = app;
		const hier = gemerkt();
		this.#zu = hier?.zu ?? [];
		this.#geraet = hier?.geraet || kennung();
	}

	offen = (ordner: string) => !this.#zu.includes(ordner) || this.#gezeigt.includes(ordner);

	/** Der Server hilft aus, wenn dieser Browser nichts mehr weiß oder den letzten Klick verloren hat. Was andere Geräte zuklappen, gilt hier nicht. */
	async laden() {
		const hier = gemerkt();
		const dort = await api.ordnerLesen().catch(() => undefined);
		if (dort === undefined || this.#angefasst) return;
		if (dort && (this.#app || !hier || (!hier.offen && dort.geraet === hier.geraet))) {
			this.#zu = dort.zu;
			this.#hierMerken(false);
		} else if (hier && (hier.offen || !dort)) this.#dortMerken();
	}

	/** `vorhanden`: alle Notizen, sofern das schon feststeht. Ordner, die es nicht mehr gibt, braucht sich niemand zu merken. */
	klappen(ordner: string, vorhanden: string[] | null) {
		const zu = this.#zu.filter((o) => o !== ordner);
		if (this.offen(ordner)) zu.push(ordner);
		this.#gezeigt = this.#gezeigt.filter((o) => o !== ordner);
		const da = vorhanden && new Set(vorhanden.flatMap(ordnerVon));
		this.#zu = da ? zu.filter((o) => da.has(o)) : zu;
		this.#angefasst = true;
		this.#hierMerken(true);
		this.#dortMerken();
	}

	zeigen(pfad: string | null) {
		this.#gezeigt = pfad === null ? [] : ordnerVon(pfad);
	}

	/** Beim Abmelden bleibt nichts auf dem Gerät. */
	static vergessen() {
		localStorage.removeItem(FACH);
	}

	#hierMerken(offen: boolean) {
		try {
			localStorage.setItem(FACH, JSON.stringify({ zu: this.#zu, geraet: this.#geraet, offen } satisfies Merkzettel));
		} catch {
			// Speicher voll, dann bleibt die Datei.
		}
	}

	#dortMerken() {
		const zu = this.#zu;
		// Nacheinander, sonst könnte ein älterer Stand den neueren überholen. Ohne Netz holt es der nächste Start nach.
		this.#kette = this.#kette
			.then(() => api.ordnerMerken({ zu, geraet: this.#geraet }))
			.then(() => zu === this.#zu && this.#hierMerken(false))
			.catch(() => {});
	}
}
