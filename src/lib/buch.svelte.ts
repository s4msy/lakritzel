import { api, ohneVerbindung } from './api.ts';
import type { Merkvorschlag } from './adressen.ts';
import type { Absender, Adressbuch, Adresse } from './typen.ts';

const MERKER = 'adressbuch';

function gemerkt(): Adressbuch {
	try {
		const d = JSON.parse(localStorage.getItem(MERKER) ?? '');
		if (Array.isArray(d.adressen)) return { ...d, schrift: d.schrift ?? null };
	} catch {
		// noch nie geladen
	}
	return { absender: null, adressen: [], schrift: null };
}

/** Das Adressbuch auf diesem Gerät. Ohne Netz gilt der letzte Stand, ändern lässt es sich nur auf dem Server. */
class Buch {
	daten = $state.raw<Adressbuch>(gemerkt());

	#setze(neu: Adressbuch) {
		this.daten = neu;
		try {
			localStorage.setItem(MERKER, JSON.stringify(neu));
		} catch {
			// Speicher voll: Dann fehlt es nur ohne Netz.
		}
	}

	async laden() {
		try {
			this.#setze(await api.adressbuch());
		} catch (e) {
			if (!ohneVerbindung(e)) throw e;
		}
	}

	schrift = async (id: string | null) => this.#setze(await api.schriftMerken(id));
	absender = async (a: Absender) => this.#setze(await api.absenderSpeichern(a));
	dazu = async (a: Omit<Adresse, 'id'>) => this.#setze(await api.adresseNeu(a));
	aendern = async (a: Adresse) => this.#setze(await api.adresseAendern(a));
	loeschen = async (id: string) => this.#setze(await api.adresseLoeschen(id));

	merken(v: Merkvorschlag): Promise<void> {
		return v.art === 'absender' ? this.absender(v.absender) : v.art === 'geaendert' ? this.aendern(v.adresse) : this.dazu(v.adresse);
	}

	/** Beim Abmelden bleiben keine Adressen auf dem Gerät. */
	vergessen() {
		localStorage.removeItem(MERKER);
		this.daten = { absender: null, adressen: [], schrift: null };
	}
}

export const buch = new Buch();
