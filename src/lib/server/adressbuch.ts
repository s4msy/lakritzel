import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gleicheAnschrift, nameVon, zeilen } from '#lib/adressen.ts';
import { schriftMit } from '#lib/schriften.ts';
import type { Absender, Adressbuch, Adresse } from '#lib/typen.ts';
import { schloss } from './schloss.ts';

export class AdressbuchFehler extends Error {}

const MAX_ADRESSEN = 5000;
const MAX_ZEILEN = 10;
const MAX_LAENGE = 200;

function zeile(v: unknown, was: string): string {
	if (typeof v !== 'string') throw new AdressbuchFehler(`${was} fehlt`);
	const s = v.replace(/[\0-\x1f\x7f]+/g, ' ').trim();
	if (s.length > MAX_LAENGE) throw new AdressbuchFehler(`${was} ist zu lang`);
	return s;
}

function anschriftVon(v: unknown): string {
	const alle = zeilen(typeof v === 'string' ? v : '').split('\n').map((z) => zeile(z, 'Eine Zeile der Anschrift'));
	if (alle.length > MAX_ZEILEN) throw new AdressbuchFehler(`Eine Anschrift hat höchstens ${MAX_ZEILEN} Zeilen`);
	return alle.join('\n');
}

function adresseVon(roh: Record<string, unknown>): Omit<Adresse, 'id'> {
	const anschrift = anschriftVon(roh.anschrift);
	if (!anschrift) throw new AdressbuchFehler('Die Anschrift ist leer');
	return { anschrift, anrede: zeile(roh.anrede ?? '', 'Die Anrede') };
}

/**
 * Empfänger und eigener Absender. Liegt als eine Datei neben dem Notiz-Repo, nie in Git: Dort ließe sich eine Adresse
 * nicht mehr wirklich löschen. Gäste kommen nicht heran, weil alles unter /api/ außer /api/guest eine Anmeldung braucht.
 */
export class Adressbuchablage {
	readonly #datei: string;
	readonly #einzeln = schloss();

	constructor(ordner: string) {
		this.#datei = path.join(ordner, 'adressbuch.json');
	}

	/** Eine kaputte Datei wird gemeldet und nie überschrieben. */
	async lesen(): Promise<Adressbuch> {
		let roh: string;
		try {
			roh = await readFile(this.#datei, 'utf8');
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
			return { absender: null, adressen: [], schrift: null };
		}
		try {
			const d = JSON.parse(roh);
			if (!Array.isArray(d.adressen)) throw new Error('unvollständig');
			return { absender: d.absender ?? null, adressen: d.adressen, schrift: schriftMit(d.schrift)?.id ?? null };
		} catch (e) {
			console.error(`${this.#datei} ist beschädigt:`, (e as Error).message);
			throw new AdressbuchFehler('Das Adressbuch auf dem Server ist beschädigt (adressbuch.json).');
		}
	}

	#aendern(wie: (d: Adressbuch) => Adressbuch): Promise<Adressbuch> {
		return this.#einzeln(async () => {
			const neu = wie(await this.lesen());
			neu.adressen.sort((a, b) => nameVon(a).localeCompare(nameVon(b), 'de', { numeric: true }));
			await mkdir(path.dirname(this.#datei), { recursive: true, mode: 0o700 });
			const temp = `${this.#datei}.neu`;
			await writeFile(temp, JSON.stringify(neu, null, '\t'), { mode: 0o600 });
			await rename(temp, this.#datei);
			return neu;
		});
	}

	absenderSetzen(roh: Record<string, unknown>): Promise<Adressbuch> {
		return this.#aendern((d) => {
			const absender: Absender = {
				name: zeile(roh.name ?? '', 'Der Name'),
				anschrift: anschriftVon(roh.anschrift),
				telefon: zeile(roh.telefon ?? '', 'Die Telefonnummer'),
				email: zeile(roh.email ?? '', 'Die E-Mail-Adresse'),
				ort: zeile(roh.ort ?? '', 'Der Ort'),
				gruss: zeile(roh.gruss ?? '', 'Der Gruß')
			};
			return { ...d, absender: Object.values(absender).some(Boolean) ? absender : null };
		});
	}

	schriftMerken(id: unknown): Promise<Adressbuch> {
		return this.#aendern((d) => {
			const schrift = typeof id === 'string' ? schriftMit(id) : null;
			if (id !== null && !schrift) throw new AdressbuchFehler('Diese Schrift gibt es nicht');
			return { ...d, schrift: schrift?.id ?? null };
		});
	}

	/** Dieselbe Anschrift gibt es nur einmal. Eine neue Anrede gilt dann für den vorhandenen Eintrag. */
	dazu(roh: Record<string, unknown>): Promise<Adressbuch> {
		return this.#aendern((d) => {
			const neu = adresseVon(roh);
			const da = d.adressen.find((a) => gleicheAnschrift(a.anschrift, neu.anschrift));
			if (da) return { ...d, adressen: d.adressen.map((a) => (a === da ? { ...a, anrede: neu.anrede || a.anrede } : a)) };
			if (d.adressen.length >= MAX_ADRESSEN) throw new AdressbuchFehler('Das Adressbuch ist voll');
			return { ...d, adressen: [...d.adressen, { id: randomBytes(9).toString('base64url'), ...neu }] };
		});
	}

	aendern(id: string, roh: Record<string, unknown>): Promise<Adressbuch> {
		return this.#aendern((d) => {
			const neu = adresseVon(roh);
			if (!d.adressen.some((a) => a.id === id)) throw new AdressbuchFehler('Diese Adresse gibt es nicht mehr');
			return { ...d, adressen: d.adressen.map((a) => (a.id === id ? { id, ...neu } : a)) };
		});
	}

	loeschen(id: string): Promise<Adressbuch> {
		return this.#aendern((d) => ({ ...d, adressen: d.adressen.filter((a) => a.id !== id) }));
	}
}
