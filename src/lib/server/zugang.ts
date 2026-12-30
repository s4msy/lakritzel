import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Appzugang, Passkey } from '#lib/typen.ts';
import { schloss } from './schloss.ts';
import { neuesGeheimnis, pruefeTotp } from './totp.ts';

export interface PasskeyEintrag extends Passkey {
	/** Öffentlicher Schlüssel, base64url */
	schluessel: string;
	zaehler: number;
	transports?: string[];
}

/** Eine Android-App, die diesen Server für PDF und Gäste mitbenutzt */
export interface AppEintrag extends Appzugang {
	/** SHA-256 des Schlüssels. Er selbst steht nur in der App. */
	abdruck: string;
	/** Gehört zu diesem Passwort. Ein neues macht den Schlüssel ungültig. */
	pw: string;
}

interface Daten {
	/** Steht in jeder Sitzung. Ein neuer Wert meldet alle Geräte ab. */
	stand: string;
	/** Kennung des Kontos gegenüber den Passkey-Speichern, base64url */
	benutzer: string;
	passkeys: PasskeyEintrag[];
	/** `letzter`: Zeitschritt des zuletzt benutzten Codes */
	totp: { geheimnis: string; seit: string; letzter: number } | null;
	/** SHA-256 der unbenutzten Notfallcodes */
	notfall: string[];
	/** Fehlt in Dateien aus der Zeit vor 0.20. */
	apps?: AppEintrag[];
}

export type Codeurteil = { art: 'richtig'; notfall: boolean } | { art: 'falsch' } | { art: 'gesperrt'; minuten: number };

const NOTFALLCODES = 10;
/** Ohne i, l, o, u, 0 und 1: beim Abschreiben nicht zu verwechseln. */
const ZEICHEN = 'abcdefghjkmnpqrstvwxyz23456789';
const FREIVERSUCHE = 5;
const MINUTE = 60_000;
const EINRICHTEZEIT = 15 * MINUTE;

const zufall = (n: number) => randomBytes(n).toString('base64url');
const abdruck = (s: string) => createHash('sha256').update(s).digest('hex');
const neuerNotfallcode = () => {
	const z = Array.from({ length: 10 }, () => ZEICHEN[randomInt(ZEICHEN.length)]).join('');
	return `${z.slice(0, 5)}-${z.slice(5)}`;
};

/** Zweiter Faktor, Passkeys und Gültigkeit der Sitzungen. Liegt als eine Datei neben dem Notiz-Repo, nie in Git. */
export class Zugang {
	readonly #datei: string;
	readonly #einzeln = schloss();
	#d!: Daten;
	#neu: { geheimnis: string; bis: number } | null = null;
	#fehler = 0;
	#gesperrtBis = 0;

	constructor(ordner: string) {
		this.#datei = path.join(ordner, 'zugang.json');
	}

	/** Fehlt die Datei, gilt nur das Passwort, und alle Sitzungen sind ungültig. Eine kaputte Datei hält den Start an. */
	async starten() {
		await mkdir(path.dirname(this.#datei), { recursive: true, mode: 0o700 });
		let roh: string;
		try {
			roh = await readFile(this.#datei, 'utf8');
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
			await this.#speichern({ stand: zufall(12), benutzer: zufall(24), passkeys: [], totp: null, notfall: [] });
			return;
		}
		try {
			this.#d = JSON.parse(roh);
			if (!this.#d.stand || !Array.isArray(this.#d.passkeys)) throw new Error('unvollständig');
		} catch (e) {
			throw new Error(`${this.#datei} ist beschädigt (siehe Handbuch, „Ausgesperrt“)`, { cause: e });
		}
	}

	async #speichern(d: Daten) {
		const temp = `${this.#datei}.neu`;
		await writeFile(temp, JSON.stringify(d), { mode: 0o600 });
		await rename(temp, this.#datei);
		this.#d = d;
	}

	get stand() {
		return this.#d.stand;
	}

	get benutzer() {
		return this.#d.benutzer;
	}

	get totpSeit() {
		return this.#d.totp?.seit ?? null;
	}

	get notfallcodes() {
		return this.#d.notfall.length;
	}

	get passkeys(): readonly PasskeyEintrag[] {
		return this.#d.passkeys;
	}

	alleAbmelden(): Promise<void> {
		return this.#einzeln(() => this.#speichern({ ...this.#d, stand: zufall(12), apps: [] }));
	}

	/* ---------- Android-Apps ---------- */

	apps(pw: string): Appzugang[] {
		return (this.#d.apps ?? []).filter((a) => a.pw === pw).map(({ id, name, angelegt, zuletzt }) => ({ id, name, angelegt, zuletzt }));
	}

	/** Liefert den Schlüssel. Er ist nur dieses eine Mal zu haben. */
	appDazu(name: string, pw: string): Promise<string> {
		return this.#einzeln(async () => {
			const schluessel = zufall(32);
			const neu = { id: zufall(9), name: name.trim().slice(0, 60) || 'Android-App', angelegt: new Date().toISOString(), zuletzt: null, abdruck: abdruck(schluessel), pw };
			await this.#speichern({ ...this.#d, apps: [...(this.#d.apps ?? []).filter((a) => a.pw === pw), neu] });
			return schluessel;
		});
	}

	appWeg(id: string): Promise<void> {
		return this.#einzeln(() => this.#speichern({ ...this.#d, apps: (this.#d.apps ?? []).filter((a) => a.id !== id) }));
	}

	/** Gehört der Schlüssel zu einer App? Wann sie zuletzt da war, steht auf den Tag genau dabei. */
	pruefeApp(schluessel: string, pw: string): boolean {
		const wer = Buffer.from(abdruck(schluessel));
		const da = (this.#d.apps ?? []).find((a) => a.pw === pw && timingSafeEqual(Buffer.from(a.abdruck), wer));
		if (!da) return false;
		const heute = new Date().toISOString();
		if (da.zuletzt?.slice(0, 10) !== heute.slice(0, 10)) {
			void this.#einzeln(() => this.#speichern({ ...this.#d, apps: (this.#d.apps ?? []).map((a) => (a.id === da.id ? { ...a, zuletzt: heute } : a)) })).catch((e) => console.error('Appzugang:', e));
		}
		return true;
	}

	/* ---------- Passkeys ---------- */

	passkeyDazu(p: PasskeyEintrag): Promise<void> {
		return this.#einzeln(() =>
			this.#speichern({ ...this.#d, passkeys: [...this.#d.passkeys.filter((x) => x.id !== p.id), p] })
		);
	}

	passkeyBenutzt(id: string, zaehler: number): Promise<void> {
		return this.#einzeln(() =>
			this.#speichern({
				...this.#d,
				passkeys: this.#d.passkeys.map((p) => (p.id === id ? { ...p, zaehler, zuletzt: new Date().toISOString() } : p))
			})
		);
	}

	passkeyWeg(id: string): Promise<void> {
		return this.#einzeln(() => this.#speichern({ ...this.#d, passkeys: this.#d.passkeys.filter((p) => p.id !== id) }));
	}

	/* ---------- Codes aus der App ---------- */

	/** Gilt erst, wenn ein Code daraus bestätigt ist. Bis dahin bleibt alles, wie es war. */
	totpBeginnen(): string {
		this.#neu = { geheimnis: neuesGeheimnis(), bis: Date.now() + EINRICHTEZEIT };
		return this.#neu.geheimnis;
	}

	/** Geheimnis der laufenden Einrichtung */
	get totpNeu(): string | null {
		return this.#neu && this.#neu.bis > Date.now() ? this.#neu.geheimnis : null;
	}

	/** Liefert die Notfallcodes. Null: Der Code passt nicht. */
	totpBestaetigen(eingabe: string): Promise<string[] | null> {
		return this.#einzeln(async () => {
			const geheimnis = this.totpNeu;
			const letzter = geheimnis && pruefeTotp(geheimnis, eingabe.replace(/\s/g, ''), 0);
			if (!geheimnis || !letzter) return null;
			const codes = Array.from({ length: NOTFALLCODES }, neuerNotfallcode);
			await this.#speichern({ ...this.#d, totp: { geheimnis, seit: new Date().toISOString(), letzter }, notfall: codes.map(abdruck) });
			this.#neu = null;
			this.#fehler = this.#gesperrtBis = 0;
			return codes;
		});
	}

	totpAus(): Promise<void> {
		return this.#einzeln(() => this.#speichern({ ...this.#d, totp: null, notfall: [] }));
	}

	notfallcodesNeu(): Promise<string[]> {
		return this.#einzeln(async () => {
			const codes = Array.from({ length: NOTFALLCODES }, neuerNotfallcode);
			await this.#speichern({ ...this.#d, notfall: codes.map(abdruck) });
			return codes;
		});
	}

	/**
	 * Prüft den zweiten Schritt nach dem Passwort. Hierher kommt nur, wer das Passwort kennt. Deshalb darf die Sperre
	 * für alle Absender zusammen gelten. Notfallcodes sind zu lang zum Raten und helfen auch bei Sperre.
	 */
	pruefeCode(eingabe: string, jetzt = Date.now()): Promise<Codeurteil> {
		return this.#einzeln(async () => {
			const klar = eingabe.toLowerCase().replace(/[\s-]/g, '');
			if (klar.length === 10) {
				const a = abdruck(`${klar.slice(0, 5)}-${klar.slice(5)}`);
				if (!this.#d.notfall.includes(a)) return { art: 'falsch' };
				await this.#speichern({ ...this.#d, notfall: this.#d.notfall.filter((x) => x !== a) });
				return { art: 'richtig', notfall: true };
			}
			const { totp } = this.#d;
			if (!totp) return { art: 'falsch' };
			if (jetzt < this.#gesperrtBis) return { art: 'gesperrt', minuten: Math.ceil((this.#gesperrtBis - jetzt) / MINUTE) };
			const letzter = pruefeTotp(totp.geheimnis, klar, totp.letzter, jetzt);
			if (letzter === null) {
				this.#fehler++;
				if (this.#fehler >= FREIVERSUCHE) this.#gesperrtBis = jetzt + Math.min(15, 2 ** (this.#fehler - FREIVERSUCHE)) * MINUTE;
				return { art: 'falsch' };
			}
			await this.#speichern({ ...this.#d, totp: { ...totp, letzter } });
			this.#fehler = this.#gesperrtBis = 0;
			return { art: 'richtig', notfall: false };
		});
	}
}
