import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { access, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SpeicherErgebnis, SyncStatus } from '#lib/typen.ts';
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

	#git(args: string[], netz = false): Promise<Buffer> {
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
		const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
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

	async lesen(rel: string): Promise<{ inhalt: string; hash: string }> {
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

	async #konfliktName(rel: string): Promise<string> {
		const { dir, name, ext } = path.posix.parse(rel);
		const zeit = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
		for (let n = 1; ; n++) {
			const p = path.posix.join(dir, `${name}.konflikt-${zeit}${n > 1 ? `-${n}` : ''}${ext}`);
			if (!(await existiert(path.join(this.ordner, p)))) return p;
		}
	}

	/**
	 * Speichert eine Notiz. `basis` ist der Hash, auf dem die Bearbeitung beruht (null: neue Notiz).
	 * Hat sich die Datei inzwischen geändert, bleibt sie stehen und die Eingabe wird als Kopie abgelegt.
	 */
	speichern(rel: string, inhalt: string, basis: string | null): Promise<SpeicherErgebnis> {
		return this.#dateien(async () => {
			const p = pruefeNotizPfad(rel);
			const aktuell = await this.lesen(p).catch((e) => {
				if (e instanceof NichtGefunden) return null;
				throw e;
			});
			const neu = hash(inhalt);
			if (basis === null && aktuell) throw new Belegt('Diese Notiz gibt es schon');
			if (aktuell?.hash === neu) return { pfad: p, hash: neu, konflikt: false };
			if (aktuell && aktuell.hash !== basis) {
				const kopie = await this.#konfliktName(p);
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

	#merkeKonflikt(p: string) {
		this.#status = { ...this.#status, konflikte: [...this.#status.konflikte, p].slice(-20) };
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
				const kopie = await this.#konfliktName(p);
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
