import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { access, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Fassung, SpeicherErgebnis, SyncStatus } from '#lib/typen.ts';
import { BILDORDNER } from '#lib/constants.ts';
import { einbindungen } from './einbindungen.ts';
import { bildname, innerhalb, pruefeNotizPfad, PfadFehler, pruefePfad } from './pfade.ts';
import { schloss } from './schloss.ts';

export interface AblageOptionen {
	ordner: string;
	remote: string;
	branch: string;
	benutzer: string;
	token: string;
	autorName: string;
	autorEmail: string;
}

export class NichtGefunden extends Error {}
export class Belegt extends Error {}

export const hash = (inhalt: string | Buffer) => createHash('sha256').update(inhalt).digest('hex');

/** Weg von einer Notiz zum Bildordner */
const zumBildordner = (notiz: string) => `${'../'.repeat(notiz.split('/').length - 1)}${BILDORDNER}/`;

const existiert = (p: string) => access(p).then(() => true, () => false);

/** Notizordner mit Git dahinter. Der Dateistand ist immer die Wahrheit, Git folgt ihm. */
export class Ablage {
	readonly #o: AblageOptionen;
	/** Schützt Arbeitsverzeichnis und Index. Netzwerkzugriffe laufen außerhalb. */
	readonly #dateien = schloss();
	readonly #abgleich = schloss();
	#timer: NodeJS.Timeout | undefined;
	#status: SyncStatus;

	constructor(optionen: AblageOptionen) {
		this.#o = optionen;
		this.#status = { zustand: 'offen', remote: !!optionen.remote, stand: '', letzter: null, fehler: null, konflikte: [] };
	}

	get ordner() {
		return this.#o.ordner;
	}

	get status(): SyncStatus {
		return this.#status;
	}

	#git(args: string[], netz = false, umgebung: NodeJS.ProcessEnv = {}): Promise<Buffer> {
		const o = this.#o;
		const konfig = [
			'safe.directory=*',
			'core.quotePath=false',
			'core.hooksPath=/dev/null',
			'commit.gpgSign=false',
			`user.name=${o.autorName}`,
			`user.email=${o.autorEmail}`
		];
		if (netz && o.token) {
			// Das Token bleibt in der Umgebung und landet weder auf der Platte noch in der Prozessliste.
			konfig.push('credential.helper=');
			konfig.push('credential.helper=!f() { echo "username=$NOTIZ_USER"; echo "password=$NOTIZ_TOKEN"; }; f');
		}
		const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...umgebung };
		if (netz) Object.assign(env, { NOTIZ_USER: o.benutzer || 'git', NOTIZ_TOKEN: o.token });
		return new Promise((ok, fehler) => {
			execFile(
				'git',
				[...konfig.flatMap((k) => ['-c', k]), ...args],
				{ cwd: o.ordner, env, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, timeout: netz ? 120_000 : 60_000 },
				(e, stdout, stderr) => {
					if (!e) return ok(stdout);
					fehler(new Error(stderr.toString().trim() || stdout.toString().trim() || e.message));
				}
			);
		});
	}

	async #gitText(...args: string[]) {
		return (await this.#git(args)).toString().trim();
	}

	#ref(name: string) {
		return this.#gitText('rev-parse', '--verify', '--quiet', `${name}^{commit}`).catch(() => '');
	}

	async starten() {
		const { ordner, remote, branch } = this.#o;
		await mkdir(ordner, { recursive: true });
		if (!(await existiert(path.join(ordner, '.git')))) await this.#git(['init', '-q', '-b', branch]);
		await this.#git(['config', '--remove-section', 'remote.origin']).catch(() => {});
		if (remote) await this.#git(['remote', 'add', 'origin', remote]);
	}

	async liste(): Promise<string[]> {
		const alle = await readdir(this.ordner, { recursive: true, withFileTypes: true });
		return alle
			.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
			.map((e) => path.relative(this.ordner, path.join(e.parentPath, e.name)))
			.filter((p) => !p.split(path.sep).some((t) => t.startsWith('.')))
			.sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
	}

	/** Alle Notizen mit ihrem Hash. Damit holt sich ein Gerät nur, was sich geändert hat. */
	async verzeichnis(): Promise<Record<string, string>> {
		const alle: Record<string, string> = {};
		for (const p of await this.liste()) {
			const n = await this.#fallsVorhanden(p);
			if (n) alle[p] = n.hash;
		}
		return alle;
	}

	async mehrereLesen(pfade: string[]): Promise<(Fassung & { pfad: string })[]> {
		const alle = [];
		for (const pfad of pfade) {
			const n = await this.#fallsVorhanden(pfad);
			if (n) alle.push({ pfad, ...n });
		}
		return alle;
	}

	#fallsVorhanden(rel: string): Promise<Fassung | null> {
		return this.lesen(rel).catch((e) => {
			if (e instanceof NichtGefunden || e instanceof PfadFehler) return null;
			throw e;
		});
	}

	async lesen(rel: string): Promise<Fassung> {
		const ziel = await innerhalb(this.ordner, pruefeNotizPfad(rel));
		try {
			const inhalt = await readFile(ziel, 'utf8');
			return { inhalt, hash: hash(inhalt) };
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new NichtGefunden('Notiz nicht gefunden');
			throw e;
		}
	}

	/** Pfad einer beliebigen Datei (z. B. Bild) für die Auslieferung. */
	async datei(rel: string): Promise<string> {
		const ziel = await innerhalb(this.ordner, pruefePfad(rel));
		const info = await lstat(ziel).catch(() => null);
		if (!info?.isFile()) throw new NichtGefunden('Datei nicht gefunden');
		return ziel;
	}

	async #schreiben(rel: string, inhalt: string | Buffer) {
		const ziel = await innerhalb(this.ordner, rel);
		await mkdir(path.dirname(ziel), { recursive: true });
		const temp = path.join(path.dirname(ziel), `.tmp-${randomBytes(6).toString('hex')}`);
		try {
			await writeFile(temp, inhalt);
			await rename(temp, ziel);
		} finally {
			await rm(temp, { force: true });
		}
	}

	/** Legt ein Bild ab und liefert seinen Pfad. Dasselbe Bild unter demselben Namen gibt es nur einmal. */
	bildAblegen(original: string, daten: Buffer): Promise<string> {
		const png = daten.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
		const jpg = daten.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
		if (!png && !jpg) throw new PfadFehler('Nur PNG und JPG lassen sich ablegen');
		const name = bildname(original);
		return this.#dateien(async () => {
			for (let n = 1; ; n++) {
				const rel = `${BILDORDNER}/${name}${n > 1 ? `-${n}` : ''}.${png ? 'png' : 'jpg'}`;
				const da = await readFile(await innerhalb(this.ordner, rel)).catch((e) => {
					if (e.code === 'ENOENT') return null;
					throw e;
				});
				if (da?.equals(daten)) return rel;
				if (da) continue;
				await this.#schreiben(rel, daten);
				return rel;
			}
		});
	}

	/** Name für die Kopie. Kam dieselbe Eingabe schon einmal an, nur die Antwort nicht zurück, ist es die vorhandene. */
	async #konfliktName(rel: string, inhalt: string | Buffer): Promise<string> {
		const { dir, name, ext } = path.posix.parse(rel);
		const eingabe = Buffer.from(inhalt);
		for (const d of await readdir(path.join(this.ordner, dir)).catch(() => [])) {
			if (!d.startsWith(`${name}.konflikt-`) || !d.endsWith(ext)) continue;
			const p = path.posix.join(dir, d);
			const da = await readFile(await innerhalb(this.ordner, p)).catch(() => null);
			if (da?.equals(eingabe)) return p;
		}
		const zeit = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
		for (let n = 1; ; n++) {
			const p = path.posix.join(dir, `${name}.konflikt-${zeit}${n > 1 ? `-${n}` : ''}${ext}`);
			if (!(await existiert(path.join(this.ordner, p)))) return p;
		}
	}

	/**
	 * Speichert eine Notiz. `basis` ist der Hash, auf dem die Bearbeitung beruht (null: neue Notiz).
	 * Hat sich die Datei inzwischen geändert, werden beide Fassungen zusammengeführt, sofern der Text der Basis
	 * dabei ist und sich nichts widerspricht. Sonst bleibt sie stehen und die Eingabe wird als Kopie abgelegt.
	 */
	speichern(rel: string, inhalt: string, basis: string | null, basisInhalt?: string): Promise<SpeicherErgebnis> {
		return this.#dateien(async () => {
			const p = pruefeNotizPfad(rel);
			const aktuell = await this.#fallsVorhanden(p);
			const neu = hash(inhalt);
			if (basis === null && aktuell) throw new Belegt('Diese Notiz gibt es schon');
			if (aktuell?.hash === neu) return { pfad: p, hash: neu, konflikt: false };
			if (aktuell && aktuell.hash !== basis) {
				if (basisInhalt !== undefined && hash(basisInhalt) === basis) {
					const beides = await this.#verschmelzen(aktuell.inhalt, basisInhalt, inhalt);
					if (beides !== null) {
						await this.#schreiben(p, beides);
						return { pfad: p, hash: neu, konflikt: false, zusammengefuehrt: { inhalt: beides, hash: hash(beides) } };
					}
				}
				const kopie = await this.#konfliktName(p, inhalt);
				await this.#schreiben(kopie, inhalt);
				this.#merkeKonflikt(kopie);
				return { pfad: kopie, hash: neu, konflikt: true };
			}
			await this.#schreiben(p, inhalt);
			return { pfad: p, hash: neu, konflikt: false };
		});
	}

	umbenennen(von: string, nach: string) {
		return this.#dateien(async () => {
			const quelle = await innerhalb(this.ordner, pruefeNotizPfad(von));
			const ziel = await innerhalb(this.ordner, pruefeNotizPfad(nach));
			if (!(await existiert(quelle))) throw new NichtGefunden('Notiz nicht gefunden');
			if (await existiert(ziel)) throw new Belegt('Unter diesem Namen gibt es schon eine Notiz');
			await mkdir(path.dirname(ziel), { recursive: true });
			await rename(quelle, ziel);
			// In einem anderen Ordner führt der Weg zu den Bildern anders entlang.
			const [alt, neu] = [zumBildordner(von), zumBildordner(nach)];
			if (alt !== neu) {
				const inhalt = await readFile(ziel, 'utf8');
				const angepasst = inhalt.replaceAll(`](${alt}`, `](${neu}`).replaceAll(`](<${alt}`, `](<${neu}`);
				if (angepasst !== inhalt) await this.#schreiben(pruefeNotizPfad(nach), angepasst);
			}
			this.#vergissKonflikt(von);
		});
	}

	/** Hochgeladene Bilder einer Notiz, die in keiner anderen Datei der Ablage vorkommen. */
	async #eigeneBilder(rel: string, inhalt: string): Promise<string[]> {
		const bilder = (await einbindungen(this.ordner, rel, inhalt))
			.map((e) => e.pfad)
			.filter((p) => p.startsWith(`${BILDORDNER}/`) && /\.(?:png|jpe?g)$/i.test(p));
		if (!bilder.length) return [];
		const offen = new Set(bilder);
		const dateien = await readdir(this.ordner, { recursive: true, withFileTypes: true });
		for (const d of dateien) {
			const p = path.relative(this.ordner, path.join(d.parentPath, d.name));
			if (!d.isFile() || p === rel || p.split(path.sep).includes('.git') || !/\.(?:md|markdown|tex|sty|cls|html?)$/i.test(p)) continue;
			// Im Zweifel behalten: Schon der bloße Dateiname zählt als Verwendung.
			const text = (await readFile(path.join(this.ordner, p), 'utf8')).normalize('NFC');
			for (const bild of offen) {
				const name = path.posix.basename(bild);
				const ohne = name.replace(/\.[^.]+$/, '');
				if ([name, encodeURIComponent(name), `/${ohne}}`].some((n) => text.includes(n))) offen.delete(bild);
			}
		}
		return [...offen];
	}

	/** Löscht eine Notiz und die Bilder, die nur sie verwendet hat. */
	loeschen(rel: string) {
		return this.#dateien(async () => {
			const p = pruefeNotizPfad(rel);
			const ziel = await innerhalb(this.ordner, p);
			const { inhalt } = await this.lesen(p);
			const bilder = await this.#eigeneBilder(p, inhalt);
			await rm(ziel);
			for (const b of bilder) await rm(await innerhalb(this.ordner, b), { force: true });
			this.#vergissKonflikt(rel);
		});
	}

	/** Führt zwei Fassungen zeilenweise zusammen, so wie Git es täte. `null` heißt: Sie widersprechen sich. */
	async #verschmelzen(da: string, basis: string, neu: string, ...optionen: string[]): Promise<string | null> {
		const temp = await mkdtemp(path.join(tmpdir(), 'lakritzel-'));
		try {
			const dateien = await Promise.all(
				[da, basis, neu].map(async (inhalt, i) => {
					const datei = path.join(temp, String(i));
					await writeFile(datei, inhalt);
					return datei;
				})
			);
			return (await this.#git(['merge-file', '-p', '-q', ...optionen, ...dateien])).toString();
		} catch {
			return null;
		} finally {
			await rm(temp, { recursive: true, force: true });
		}
	}

	/**
	 * Arbeitet den Text eines Gastes in den eigenen Stand ein: erst zeilenweise, dann Wort für Wort.
	 * Haben beide dieselbe Stelle geändert, gilt dort die Fassung des Gastes. Entschieden wird erst beim Annehmen.
	 */
	async einarbeiten(eigen: string, basis: string, gast: string): Promise<{ text: string; ueberschneidung: boolean }> {
		if (gast === basis || gast === eigen) return { text: eigen, ueberschneidung: false };
		if (eigen === basis) return { text: gast, ueberschneidung: false };
		// Ohne Umbruch am Ende klebt Git die letzten Zeilen aneinander.
		const mit = (s: string) => (s.endsWith('\n') ? s : `${s}\n`);
		const drei = [mit(eigen), mit(basis), mit(gast)] as const;
		const umbruch = (eigen.endsWith('\n') === basis.endsWith('\n') ? gast : eigen).endsWith('\n');
		const fertig = (s: string) => (umbruch ? s : s.replace(/\n$/, ''));

		const zeilen = await this.#verschmelzen(...drei);
		if (zeilen !== null) return { text: fertig(zeilen), ueberschneidung: false };
		// Je Zeile ein Wort samt Leerraum dahinter. So gelten direkt benachbarte Wörter weiter als dieselbe Stelle.
		const [a, b, c] = drei.map((s) =>
			(s.match(/\n|\S+[^\S\n]*|[^\S\n]+/g) ?? []).map((w) => `${w === '\n' ? '\\n' : `.${w}`}\n`).join('')
		);
		const worte = await this.#verschmelzen(a, b, c);
		if (worte !== null) {
			const text = worte.split('\n').slice(0, -1).map((w) => (w === '\\n' ? '\n' : w.slice(1))).join('');
			return { text: fertig(text), ueberschneidung: false };
		}
		const vorrang = await this.#verschmelzen(...drei, '--theirs');
		return { text: vorrang === null ? gast : fertig(vorrang), ueberschneidung: true };
	}

	/**
	 * Schreibt den angenommenen Text eines Gastes als eigenen Commit mit dem Gast als Autor.
	 * `erwartet` ist der Hash der Fassung, zu der die Zustimmung gegeben wurde.
	 */
	vorschlagUebernehmen(rel: string, neu: string, erwartet: string, autor: { name: string; email: string }): Promise<void> {
		return this.#dateien(async () => {
			const p = pruefeNotizPfad(rel);
			const da = await this.lesen(p);
			if (da.hash !== erwartet) throw new Belegt('Die Notiz hat sich gerade geändert. Sieh dir den Vorschlag bitte noch einmal an.');
			// Eigenes zuerst, damit unter dem Namen des Gastes nur dessen Änderungen stehen.
			await this.#commit();
			await this.#schreiben(p, neu);
			try {
				await this.#git(['add', '--', `:(literal)${p}`]);
				await this.#git(['commit', '-q', '-m', `Notiz: ${p}`, '-m', `Vorschlag von ${autor.name}, in Lakritzel angenommen`], false, {
					GIT_AUTHOR_NAME: autor.name,
					GIT_AUTHOR_EMAIL: autor.email
				});
			} catch (e) {
				await this.#schreiben(p, da.inhalt);
				throw e;
			}
		});
	}

	#merkeKonflikt(p: string) {
		this.#status = { ...this.#status, konflikte: [...new Set([...this.#status.konflikte, p])].slice(-20) };
	}

	#vergissKonflikt(p: string) {
		this.#status = { ...this.#status, konflikte: this.#status.konflikte.filter((k) => k !== p) };
	}

	/** Bündelt schnelle Folgeänderungen zu einem Commit. */
	spaeterAbgleichen(ms = 20_000) {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.abgleichen(), ms);
		this.#timer.unref();
		if (this.#status.zustand === 'aktuell') this.#status = { ...this.#status, zustand: 'offen' };
	}

	async #commit() {
		await this.#git(['add', '-A']);
		const namen = (await this.#git(['diff', '--cached', '--name-only', '-z'])).toString().split('\0').filter(Boolean);
		if (!namen.length) return;
		const betreff = namen.length === 1 ? `${namen[0].startsWith(`${BILDORDNER}/`) ? 'Bild' : 'Notiz'}: ${namen[0]}` : `${namen.length} Dateien geändert`;
		await this.#git(['commit', '-q', '-m', betreff]);
	}

	async #zusammenfuehren() {
		const entfernt = `refs/remotes/origin/${this.#o.branch}`;
		const [kopf, fremd] = [await this.#ref('HEAD'), await this.#ref(entfernt)];
		if (!fremd || kopf === fremd) return;
		if (!kopf) {
			await this.#git(['reset', '-q', '--hard', entfernt]);
			return;
		}
		try {
			await this.#git(['merge', '-q', '--no-edit', '--allow-unrelated-histories', '-m', 'Abgleich mit Server', entfernt]);
		} catch (ursache) {
			try {
				await this.#konflikteAufloesen(ursache);
			} catch (e) {
				await this.#git(['merge', '--abort']).catch(() => {});
				throw e;
			}
		}
	}

	/** Beide Fassungen bleiben: die Serverfassung unter dem Namen, die lokale als Kopie daneben. */
	async #konflikteAufloesen(ursache: unknown) {
		const eintraege = (await this.#git(['ls-files', '-u', '-z'])).toString().split('\0').filter(Boolean);
		if (!eintraege.length) throw ursache;
		const stufen = new Map<string, Set<string>>();
		for (const e of eintraege) {
			const [kopf, p] = [e.slice(0, e.indexOf('\t')), e.slice(e.indexOf('\t') + 1)];
			if (!stufen.has(p)) stufen.set(p, new Set());
			stufen.get(p)!.add(kopf.split(' ')[2]);
		}
		const kopien: string[] = [];
		for (const [p, s] of stufen) {
			const eigene = s.has('2') ? await this.#git(['show', `:2:${p}`]) : null;
			const fremde = s.has('3') ? await this.#git(['show', `:3:${p}`]) : null;
			const haupt = fremde ?? eigene;
			// Wurde die Datei auf einer Seite gelöscht und auf der anderen geändert, gewinnt die Änderung.
			if (haupt) await this.#schreiben(p, haupt);
			else await rm(path.join(this.ordner, p), { force: true });
			if (eigene && fremde && !eigene.equals(fremde)) {
				const kopie = await this.#konfliktName(p, eigene);
				await this.#schreiben(kopie, eigene);
				kopien.push(kopie);
			}
		}
		await this.#git(['add', '-A']);
		await this.#git(['commit', '-q', '-m', 'Abgleich mit Server, Konflikte als Kopie abgelegt']);
		kopien.forEach((k) => this.#merkeKonflikt(k));
	}

	/** Commit, Abholen, Zusammenführen, Hochladen. Wirft nie, der Ausgang steht im Status. */
	abgleichen(): Promise<SyncStatus> {
		clearTimeout(this.#timer);
		return this.#abgleich(async () => {
			const { remote, branch } = this.#o;
			this.#status = { ...this.#status, zustand: 'laeuft' };
			let fehler: string | null = null;
			try {
				await this.#dateien(() => this.#commit());
				if (remote) await this.#mitServer(branch);
			} catch (e) {
				fehler = (e as Error).message.slice(0, 500);
				console.error('Abgleich fehlgeschlagen:', fehler);
			}
			this.#status = {
				...this.#status,
				zustand: fehler ? 'fehler' : 'aktuell',
				fehler,
				stand: await this.#ref('HEAD'),
				letzter: fehler ? this.#status.letzter : new Date().toISOString()
			};
			return this.#status;
		});
	}

	async #mitServer(branch: string) {
		for (let versuch = 1; ; versuch++) {
			await this.#git(['fetch', '-q', '--prune', 'origin'], true);
			await this.#dateien(async () => {
				await this.#commit();
				await this.#zusammenfuehren();
			});
			const kopf = await this.#ref('HEAD');
			if (!kopf || kopf === (await this.#ref(`refs/remotes/origin/${branch}`))) return;
			try {
				await this.#git(['push', '-q', 'origin', `HEAD:refs/heads/${branch}`], true);
				return;
			} catch (e) {
				// Ein anderes Gerät war schneller: noch einmal holen und zusammenführen.
				if (versuch >= 3 || !/rejected|fetch first|non-fast-forward/.test((e as Error).message)) throw e;
			}
		}
	}

	quittieren() {
		this.#status = { ...this.#status, konflikte: [] };
	}
}
