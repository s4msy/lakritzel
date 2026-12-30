import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { folien, type Folie } from '#lib/folien.ts';
import { relativ } from '#lib/markdown.ts';
import type { Bescheid, Fassung, Freigabe, Gastnotiz, GastSync, GastSyncErgebnis, Recht, Verlaufseintrag, Vorschlag } from '#lib/typen.ts';
import { auszug } from '#lib/vergleich.ts';
import { Belegt, hash, NichtGefunden, type Ablage } from './ablage.ts';
import { istBild } from './ausliefern.ts';
import { genannt } from '#lib/genannt.ts';
import { einbindungen } from './einbindungen.ts';
import { PfadFehler, pruefeNotizPfad } from './pfade.ts';
import { schloss } from './schloss.ts';

interface Gast {
	nr: number;
	/** Damit weist sich der Browser des Gastes aus. */
	schluessel: string;
	name: string;
	runde: number;
	/** Fassung des Besitzers, auf der `kopie` beruht. Gleich `kopie`: Es ist nichts offen. */
	basis: string;
	/** Text des Gastes nach dem letzten Sync */
	kopie: string;
	/** Was der Gast zuletzt geschickt hat, falls ihn die Antwort nicht erreicht */
	eingang: { versuch: string; text: string } | null;
	gesendet: string;
	bescheid: Bescheid | null;
	/** Fehlt bei Gästen aus der Zeit vor 0.11. */
	verlauf?: Verlaufseintrag[];
}

interface Eintrag {
	id: string;
	token: string;
	pfad: string;
	recht: Recht;
	bis: string | null;
	erstellt: string;
	gaeste: Gast[];
}

const TAG = 86_400_000;
export const MAX_TEXT = 300_000;
const MAX_GAESTE = 20;
const MAX_VERLAUF = 10;
const RECHTE: Recht[] = ['lesen', 'praesentieren', 'schreiben'];
/** `.invalid` gehört niemandem. So ordnet Forgejo den Commit keinem Konto zu. */
const GASTMAIL = 'gast@lakritzel.invalid';

const offen = (g: Gast) => g.basis !== g.kopie;
/** Alles bisher Offene ist entschieden. */
const abgehakt = (g: Gast, stand: Verlaufseintrag['stand']) =>
	(g.verlauf ?? []).map((v) => (v.stand === 'offen' ? { ...v, stand } : v));
const abgelaufen = (f: Eintrag) => f.bis !== null && Date.parse(f.bis) <= Date.now();
const titel = (pfad: string) => path.posix.basename(pfad).replace(/\.md$/i, '');
/** Gäste erfahren nur den Namen der Notiz, nicht die Ordner darüber. */
const gastpfad = (pfad: string) => path.posix.basename(pfad);

export const gastname = (roh: string) =>
	roh.normalize('NFC').replace(/[\p{C}<>]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();

const autor = (name: string) => `${name} (Gast)`;

/** Freigabelinks und die Vorschläge der Gäste. Sie liegen neben dem Notiz-Repo und kommen nie nach Git. */
export class Freigaben {
	readonly #ordner: string;
	readonly #ablage: Ablage;
	readonly #einzeln = schloss();
	#alle = new Map<string, Eintrag>();

	constructor(ordner: string, ablage: Ablage) {
		this.#ordner = ordner;
		this.#ablage = ablage;
	}

	async starten() {
		await mkdir(this.#ordner, { recursive: true, mode: 0o700 });
		for (const d of await readdir(this.#ordner)) {
			if (!d.endsWith('.json')) continue;
			try {
				const f: Eintrag = JSON.parse(await readFile(path.join(this.#ordner, d), 'utf8'));
				this.#alle.set(f.id, f);
			} catch (e) {
				console.error(`Freigabe ${d} ist nicht lesbar:`, (e as Error).message);
			}
		}
	}

	#datei = (id: string) => path.join(this.#ordner, `${id}.json`);

	async #speichern(f: Eintrag) {
		const temp = `${this.#datei(f.id)}.neu`;
		await writeFile(temp, JSON.stringify(f), { mode: 0o600 });
		await rename(temp, this.#datei(f.id));
		this.#alle.set(f.id, f);
	}

	async #weg(f: Eintrag) {
		await rm(this.#datei(f.id), { force: true });
		this.#alle.delete(f.id);
	}

	/** Ersetzt einen Gast, ohne den Eintrag im Speicher anzufassen, bevor er auf der Platte liegt. */
	#gastSpeichern(f: Eintrag, g: Gast) {
		const andere = f.gaeste.filter((x) => x.nr !== g.nr);
		return this.#speichern({ ...f, gaeste: [...andere, g].sort((a, b) => a.nr - b.nr) });
	}

	/* ---------- Für den Besitzer ---------- */

	uebersicht(): Record<string, number> {
		const alle: Record<string, number> = {};
		for (const f of this.#alle.values()) {
			const wartend = f.gaeste.filter(offen).length;
			if (abgelaufen(f) && !wartend) continue;
			alle[f.pfad] = (alle[f.pfad] ?? 0) + wartend;
		}
		return alle;
	}

	zu(pfad: string): Freigabe[] {
		return [...this.#alle.values()]
			.filter((f) => f.pfad === pfad)
			.sort((a, b) => a.erstellt.localeCompare(b.erstellt))
			.map((f) => ({
				id: f.id,
				token: f.token,
				recht: f.recht,
				bis: f.bis,
				abgelaufen: abgelaufen(f),
				gaeste: f.gaeste.map((g) => ({ nr: g.nr, name: autor(g.name), gesendet: g.gesendet, offen: offen(g) }))
			}));
	}

	anlegen(pfad: string, recht: Recht, tage: number | null): Promise<void> {
		return this.#einzeln(async () => {
			const p = pruefeNotizPfad(pfad);
			if (!RECHTE.includes(recht) || !(tage === null || (Number.isInteger(tage) && tage >= 1 && tage <= 3650))) throw new PfadFehler('Ungültige Anfrage');
			await this.#ablage.lesen(p);
			await this.#speichern({
				id: randomBytes(9).toString('hex'),
				token: randomBytes(24).toString('base64url'),
				pfad: p,
				recht,
				bis: tage === null ? null : new Date(Date.now() + tage * TAG).toISOString(),
				erstellt: new Date().toISOString(),
				gaeste: []
			});
		});
	}

	#mitId(id: string): Eintrag {
		const f = this.#alle.get(id);
		if (!f) throw new NichtGefunden('Diesen Link gibt es nicht mehr');
		return f;
	}

	beenden(id: string): Promise<void> {
		return this.#einzeln(() => this.#weg(this.#mitId(id)));
	}

	umziehen(von: string, nach: string): Promise<void> {
		return this.#einzeln(async () => {
			for (const f of [...this.#alle.values()]) if (f.pfad === von) await this.#speichern({ ...f, pfad: nach });
		});
	}

	entfernen(pfad: string): Promise<void> {
		return this.#einzeln(async () => {
			for (const f of [...this.#alle.values()]) if (f.pfad === pfad) await this.#weg(f);
		});
	}

	/** Ein Link darf nicht wieder aufleben, wenn später eine andere Notiz denselben Namen bekommt. */
	aufraeumen(): Promise<void> {
		return this.#einzeln(async () => {
			const da = new Set(await this.#ablage.liste());
			for (const f of [...this.#alle.values()]) {
				const lange = f.bis !== null && Date.parse(f.bis) + 30 * TAG < Date.now();
				// Umbenannt wird auch in der App oder am Rechner. Der Link zieht dann mit.
				const neu = da.has(f.pfad) ? null : await this.#ablage.umgezogen(f.pfad);
				if (neu && da.has(neu)) await this.#speichern({ ...f, pfad: neu });
				else if (!da.has(f.pfad) || (lange && !f.gaeste.some(offen))) await this.#weg(f);
			}
		});
	}

	async #vorschlag(id: string, nr: number): Promise<{ f: Eintrag; g: Gast; v: Vorschlag }> {
		const f = this.#mitId(id);
		const g = f.gaeste.find((x) => x.nr === nr);
		if (!g) throw new NichtGefunden('Diesen Vorschlag gibt es nicht mehr');
		const alt = await this.#ablage.lesen(f.pfad);
		const { text, ueberschneidung } = await this.#ablage.einarbeiten(alt.inhalt, g.basis, g.kopie);
		const vorher = new Set((await einbindungen(this.#ablage.ordner, f.pfad, alt.inhalt)).map((e) => e.pfad));
		const nachher = await einbindungen(this.#ablage.ordner, f.pfad, text);
		return {
			f,
			g,
			v: {
				name: autor(g.name),
				pfad: f.pfad,
				gesendet: g.gesendet,
				alt,
				neu: { inhalt: text, hash: hash(text) },
				ueberschneidung,
				dateien: nachher.map((e) => e.pfad).filter((p) => !vorher.has(p))
			}
		};
	}

	/** Null: Die Änderungen stehen längst in der Notiz, es gibt nichts zu entscheiden. */
	vorschlag(id: string, nr: number): Promise<Vorschlag | null> {
		return this.#einzeln(async () => {
			const { f, g, v } = await this.#vorschlag(id, nr);
			if (!offen(g)) return null;
			if (v.alt.hash !== v.neu.hash) return v;
			await this.#entschieden(f, g, 'angenommen');
			return null;
		});
	}

	/** Die Fassung des Gastes ist jetzt seine Basis: Angenommenes gilt als bekannt, Abgelehntes fällt beim nächsten Sync weg. */
	#entschieden(f: Eintrag, g: Gast, art: Bescheid['art']) {
		return this.#gastSpeichern(f, {
			...g,
			basis: g.kopie,
			bescheid: { art, bis: g.gesendet, am: new Date().toISOString() },
			verlauf: abgehakt(g, art)
		});
	}

	/** `alt` und `neu` sind die Hashes, die der Besitzer gesehen hat. Liefert den Pfad der Notiz. */
	entscheiden(id: string, nr: number, art: Bescheid['art'], alt: string, neu: string): Promise<string> {
		return this.#einzeln(async () => {
			const { f, g, v } = await this.#vorschlag(id, nr);
			if (!offen(g) || v.neu.hash !== neu || v.alt.hash !== alt) {
				throw new Belegt('Inzwischen hat sich etwas geändert. Sieh dir den Vorschlag bitte noch einmal an.');
			}
			if (art === 'angenommen') await this.#ablage.vorschlagUebernehmen(f.pfad, v.neu.inhalt, alt, { name: v.name, email: GASTMAIL });
			await this.#entschieden(f, g, art);
			return f.pfad;
		});
	}

	/* ---------- Für Gäste ---------- */

	#mitToken(token: string): Eintrag {
		const f = [...this.#alle.values()].find((x) => x.token === token);
		if (!f) throw new NichtGefunden('Diesen Link gibt es nicht oder er wurde beendet.');
		if (abgelaufen(f)) throw new NichtGefunden('Dieser Link ist abgelaufen.');
		return f;
	}

	/** Wirft, wenn der Link nicht gilt. Liefert seine Kennung. */
	pruefe(token: string): string {
		return this.#mitToken(token).id;
	}

	async #notiz(f: Eintrag): Promise<Fassung> {
		return this.#ablage.lesen(f.pfad).catch((e) => {
			throw e instanceof NichtGefunden ? new NichtGefunden('Diese Notiz gibt es nicht mehr.') : e;
		});
	}

	async ansehen(token: string, schluessel: string | null, bekannt: string | null): Promise<Gastnotiz> {
		const f = this.#mitToken(token);
		const n = await this.#notiz(f);
		const g = f.gaeste.find((x) => x.schluessel === schluessel);
		const mitText = f.recht !== 'praesentieren' && n.hash !== bekannt;
		return {
			id: f.id,
			titel: titel(f.pfad),
			recht: f.recht,
			bis: f.bis,
			hash: n.hash,
			...(mitText ? { inhalt: n.inhalt } : {}),
			bescheid: g?.bescheid ?? null,
			verlauf: g?.verlauf ?? []
		};
	}

	/** Fertige Folien statt Quelltext, denn darin stünden auch die Sprechernotizen. */
	async folien(token: string, dateien: string, bekannt: string | null): Promise<{ titel: string; recht: Recht; hash: string; folien?: Folie[] }> {
		const f = this.#mitToken(token);
		const n = await this.#notiz(f);
		const kopf = { titel: titel(f.pfad), recht: f.recht, hash: n.hash };
		if (n.hash === bekannt) return kopf;
		return { ...kopf, folien: folien(n.inhalt, gastpfad(f.pfad), dateien).map((x) => ({ ...x, notizen: '' })) };
	}

	/**
	 * Pfad eines Bildes im Repo. Herausgegeben wird nur, was die Notiz des Besitzers einbindet,
	 * sonst käme ein Gast mit einem selbst geschriebenen Verweis an jedes Bild.
	 */
	async bild(token: string, gesucht: string): Promise<string> {
		const f = this.#mitToken(token);
		const { inhalt } = await this.#notiz(f);
		const namen = [...genannt(inhalt)].map(([n]) => n);
		for (const m of inhalt.matchAll(/data-background(?:-image)?=["']([^"']+)["']/g)) namen.push(m[1].trim());
		for (const name of namen) {
			if (relativ(gastpfad(f.pfad), name) !== gesucht) continue;
			const echt = relativ(f.pfad, name);
			if (echt && istBild(echt)) return echt;
		}
		throw new NichtGefunden('Bild nicht gefunden');
	}

	/** Nimmt die Änderungen eines Gastes entgegen und gibt ihm den aktuellen Stand mit seinen Änderungen darin zurück. */
	abgleichen(token: string, e: GastSync): Promise<GastSyncErgebnis> {
		return this.#einzeln(async () => {
			const f = this.#mitToken(token);
			if (f.recht !== 'schreiben') throw new PfadFehler('Dieser Link ist nur zum Lesen');
			const name = gastname(e.name);
			if (!name) throw new PfadFehler('Bitte gib deinen Namen an');
			const eigen = await this.#notiz(f);

			let g = f.gaeste.find((x) => x.schluessel === e.schluessel);
			let text = e.text;
			if (!g) {
				if (f.gaeste.length >= MAX_GAESTE) throw new Belegt('Über diesen Link schreiben schon zu viele Leute mit.');
				const nr = Math.max(0, ...f.gaeste.map((x) => x.nr)) + 1;
				g = { nr, schluessel: e.schluessel, name, runde: 0, basis: e.basis, kopie: e.basis, eingang: null, gesendet: '', bescheid: null };
			} else if (g.eingang && e.offene.includes(g.eingang.versuch)) {
				// Der letzte Sync kam an, die Antwort darauf nicht zurück, vielleicht schon mehrmals. Neu ist nur, was der Gast seither geschrieben hat.
				text = (await this.#ablage.einarbeiten(g.kopie, g.eingang.text, e.text)).text;
			} else if (e.runde !== g.runde) {
				throw new Belegt('Du hast diese Notiz in einem anderen Fenster weitergeschrieben. Lade diese Seite neu.');
			}

			const { text: kopie, ueberschneidung } = await this.#ablage.einarbeiten(eigen.inhalt, g.basis, text);
			if (kopie.length > MAX_TEXT) throw new PfadFehler('Die Notiz ist zu lang');
			const zeit = new Date().toISOString();
			// Verglichen wird mit dem, was ohne neuen Text herausgekommen wäre. So steht nur Eigenes des Gastes im Verlauf.
			const vorher = text === g.kopie ? kopie : (await this.#ablage.einarbeiten(eigen.inhalt, g.basis, g.kopie)).text;
			let verlauf = g.verlauf ?? [];
			if (vorher !== kopie) verlauf = [{ zeit, stand: 'offen' as const, auszug: auszug(kopie, vorher) }, ...verlauf].slice(0, MAX_VERLAUF);
			if (kopie === eigen.inhalt) verlauf = abgehakt({ ...g, verlauf }, 'erledigt');
			const neu: Gast = {
				...g,
				name,
				runde: g.runde + 1,
				basis: eigen.inhalt,
				kopie,
				eingang: { versuch: e.versuch, text: e.text },
				// Ein Sync ohne neuen Text verschiebt den Zeitpunkt nicht.
				gesendet: kopie !== eigen.inhalt && (text !== g.kopie || !g.gesendet) ? zeit : g.gesendet,
				verlauf
			};
			await this.#gastSpeichern(f, neu);
			return { runde: neu.runde, basis: eigen, text: kopie, ueberschneidung, zeit, bescheid: neu.bescheid, verlauf };
		});
	}
}
