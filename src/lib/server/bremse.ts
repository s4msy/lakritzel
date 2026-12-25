/** So viele Fehlversuche in Folge kosten nichts außer der Zeit. */
const FREI = 5;
const MINUTE = 60_000;
/** Danach verdoppelt sich die Pause mit jedem Fehlversuch bis hierhin. */
const MAX_PAUSE = 15 * MINUTE;
const VERGESSEN = 60 * MINUTE;
const MAX_ABSENDER = 10_000;

interface Stand {
	fehler: number;
	bis: number;
	zuletzt: number;
	/** Ein Versuch läuft gerade. */
	laeuft: boolean;
}

/** Zu viele Versuche. Die Meldung ist für den Menschen am Formular. */
export class Gebremst extends Error {}

/** Bei IPv6 gehört einem Anschluss ein ganzes /64, also zählt nur die vordere Hälfte. */
export function absenderGruppe(adresse: string): string {
	const a = adresse.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
	if (!a.includes(':')) return a;
	const [vorn, hinten] = a.split('%')[0].split('::');
	const teile = vorn ? vorn.split(':') : [];
	const rest = hinten ? hinten.split(':') : [];
	if (hinten !== undefined) teile.push(...Array(Math.max(0, 8 - teile.length - rest.length)).fill('0'), ...rest);
	return `${teile.slice(0, 4).map((t) => t.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

const spanne = (ms: number) => {
	const s = Math.ceil(ms / 1000);
	return s < 90 ? `${s} Sekunden` : `${Math.ceil(s / 60)} Minuten`;
};

/**
 * Bremst das Durchprobieren je Absender. Wer rät, hält damit nur sich selbst auf.
 * Sie weiß nicht, was geprüft wird, und taugt für jede Art der Anmeldung.
 */
export class Bremse {
	readonly #alle = new Map<string, Stand>();
	readonly #jetzt: () => number;
	readonly #melde: (zeile: string) => void;

	constructor(jetzt: () => number = Date.now, melde: (zeile: string) => void = console.warn) {
		this.#jetzt = jetzt;
		this.#melde = melde;
	}

	/**
	 * Führt `pruefung` aus und zählt, wenn sie falsch ergibt. Wirft `Gebremst`, wenn der Absender warten muss.
	 * `was` steht im Protokoll, etwa „Passwort“.
	 */
	async versuche(adresse: string, was: string, pruefung: () => Promise<boolean>): Promise<boolean> {
		const wer = absenderGruppe(adresse);
		const s = this.#stand(wer);
		const rest = s.bis - this.#jetzt();
		if (rest > 0) throw new Gebremst(`Zu viele Fehlversuche. Versuch es in ${spanne(rest)} noch einmal.`);
		if (s.laeuft) throw new Gebremst('Es läuft schon ein Versuch. Warte bitte kurz.');
		s.laeuft = true;
		try {
			const ok = await pruefung();
			if (ok) this.#alle.delete(wer);
			else this.#gescheitert(s, adresse, was);
			return ok;
		} finally {
			s.laeuft = false;
		}
	}

	#gescheitert(s: Stand, adresse: string, was: string) {
		s.fehler++;
		s.zuletzt = this.#jetzt();
		const pause = s.fehler < FREI ? 0 : Math.min(MAX_PAUSE, (MINUTE / 2) * 2 ** (s.fehler - FREI));
		s.bis = s.zuletzt + pause;
		// Abgewiesene Versuche während der Pause stehen nicht im Protokoll, sonst ließe es sich vollschreiben.
		const sauber = adresse.replace(/[^\w.:%-]/g, '?').slice(0, 60) || 'unbekannt';
		this.#melde(`Anmeldung fehlgeschlagen (${was}) von ${sauber}, Versuch ${s.fehler}${pause ? `, Pause ${spanne(pause)}` : ''}`);
	}

	#stand(wer: string): Stand {
		const jetzt = this.#jetzt();
		let s = this.#alle.get(wer);
		if (s && !s.laeuft && s.zuletzt + VERGESSEN < jetzt) s = undefined;
		s ??= { fehler: 0, bis: 0, zuletzt: jetzt, laeuft: false };
		// Hinten einreihen: Vorn steht dann, wer am längsten nichts versucht hat.
		this.#alle.delete(wer);
		this.#alle.set(wer, s);
		if (this.#alle.size > MAX_ABSENDER) this.#alle.delete(this.#alle.keys().next().value!);
		return s;
	}
}

/** Gilt für alle Wege der Anmeldung gemeinsam. */
export const bremse = new Bremse();

/** Adresse des Absenders. Hinter einem Proxy kommt sie aus dem Kopf, den ADDRESS_HEADER nennt. */
export function absender(event: { getClientAddress(): string }): string {
	try {
		return event.getClientAddress();
	} catch {
		// Der Kopf fehlt, etwa beim Aufruf ohne Proxy.
		return '';
	}
}
