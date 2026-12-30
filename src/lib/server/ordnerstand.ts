import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Klappstand } from '#lib/typen.ts';
import { schloss } from './schloss.ts';

const MAX_ORDNER = 5000;
const MAX_LAENGE = 1000;

const kurz = (v: unknown) => typeof v === 'string' && v.length <= MAX_LAENGE;

function gueltig(v: unknown): Klappstand | null {
	const { zu, geraet } = (v ?? {}) as Klappstand;
	return Array.isArray(zu) && zu.length <= MAX_ORDNER && zu.every(kurz) && kurz(geraet) ? { zu, geraet } : null;
}

/** Die zugeklappten Ordner der Notizliste, für Geräte, die ihren Stand verloren haben. Liegt neben dem Notiz-Repo, nie in Git. */
export class Ordnerstand {
	readonly #datei: string;
	readonly #einzeln = schloss();

	constructor(ordner: string) {
		this.#datei = path.join(ordner, 'zugeklappt.json');
	}

	/** `null`: noch nie gemerkt. Eine kaputte Datei zählt genauso, es hängt nichts daran. */
	async lesen(): Promise<Klappstand | null> {
		try {
			return gueltig(JSON.parse(await readFile(this.#datei, 'utf8')));
		} catch (e) {
			if (e instanceof SyntaxError || (e as NodeJS.ErrnoException).code === 'ENOENT') return null;
			throw e;
		}
	}

	/** Falsch, wenn das kein solcher Stand ist. */
	async merken(neu: unknown): Promise<boolean> {
		const stand = gueltig(neu);
		if (!stand) return false;
		await this.#einzeln(async () => {
			await mkdir(path.dirname(this.#datei), { recursive: true, mode: 0o700 });
			await writeFile(`${this.#datei}.neu`, JSON.stringify(stand), { mode: 0o600 });
			await rename(`${this.#datei}.neu`, this.#datei);
		});
		return true;
	}
}
