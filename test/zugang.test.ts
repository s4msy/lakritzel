import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { base32, code, pruefeTotp, schrittVon } from '../src/lib/server/totp.ts';
import { Zugang } from '../src/lib/server/zugang.ts';

describe('TOTP', () => {
	const geheimnis = base32(Buffer.from('12345678901234567890'));

	it('rechnet wie RFC 6238', () => {
		expect(geheimnis).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
		for (const [s, c] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']] as const) {
			expect(code(geheimnis, schrittVon(s * 1000))).toBe(c);
		}
	});

	it('duldet einen Schritt Abweichung und jeden Code nur einmal', () => {
		const jetzt = 1_800_000_000_000;
		const s = schrittVon(jetzt);
		for (const d of [-1, 0, 1]) expect(pruefeTotp(geheimnis, code(geheimnis, s + d), 0, jetzt)).toBe(s + d);
		for (const d of [-2, 2]) expect(pruefeTotp(geheimnis, code(geheimnis, s + d), 0, jetzt)).toBeNull();
		expect(pruefeTotp(geheimnis, code(geheimnis, s), s, jetzt)).toBeNull();
		expect(pruefeTotp(geheimnis, '', 0, jetzt)).toBeNull();
	});
});

describe('Zugang', () => {
	let ordner: string;
	let z: Zugang;
	const MIN = 60_000;

	beforeEach(async () => {
		ordner = await mkdtemp(path.join(tmpdir(), 'zugang-'));
		z = new Zugang(ordner);
		await z.starten();
	});

	it('kennt Apps an ihrem Schlüssel, bis man sie trennt', async () => {
		const a = await z.appDazu(' Pixel ', 'pw1');
		const b = await z.appDazu('', 'pw1');
		expect(z.apps('pw1').map((x) => x.name)).toEqual(['Pixel', 'Android-App']);
		expect(JSON.stringify(z.apps('pw1'))).not.toContain(a);
		expect(await readFile(path.join(ordner, 'zugang.json'), 'utf8')).not.toContain(a);
		expect(z.pruefeApp(a, 'pw1')).toBe(true);
		expect(z.pruefeApp(`${a}x`, 'pw1')).toBe(false);
		// Ein neues Passwort sperrt alle aus.
		expect(z.pruefeApp(a, 'pw2')).toBe(false);
		await z.appWeg(z.apps('pw1')[0].id);
		expect(z.pruefeApp(a, 'pw1')).toBe(false);
		const nochmal = new Zugang(ordner);
		await nochmal.starten();
		expect(nochmal.pruefeApp(b, 'pw1')).toBe(true);
		await nochmal.alleAbmelden();
		expect(nochmal.pruefeApp(b, 'pw1')).toBe(false);
	});

	async function einschalten() {
		const g = z.totpBeginnen();
		const codes = await z.totpBestaetigen(code(g, schrittVon(Date.now())));
		return { g, codes: codes! };
	}
	const falsch = (g: string, jetzt: number) => {
		const gut = [-1, 0, 1].map((d) => code(g, schrittVon(jetzt) + d));
		return ['000000', '111111', '222222', '333333'].find((c) => !gut.includes(c))!;
	};

	it('verlangt erst nach der Bestätigung einen Code und übersteht den Neustart', async () => {
		z.totpBeginnen();
		expect(await z.totpBestaetigen('abc')).toBeNull();
		expect(z.totpSeit).toBeNull();
		const { codes } = await einschalten();
		expect(new Set(codes).size).toBe(10);
		const neu = new Zugang(ordner);
		await neu.starten();
		expect(neu.totpSeit).toBe(z.totpSeit);
		expect(neu.stand).toBe(z.stand);
		const datei = path.join(ordner, 'zugang.json');
		expect((await stat(datei)).mode & 0o777).toBe(0o600);
		expect(await readFile(datei, 'utf8')).not.toContain(codes[0]);
	});

	it('nimmt jeden Notfallcode einmal, auch gleichzeitig und anders geschrieben', async () => {
		const { codes } = await einschalten();
		const u = await Promise.all([z.pruefeCode(codes[0]), z.pruefeCode(codes[0].toUpperCase().replace('-', ' '))]);
		expect(u.map((x) => x.art).sort()).toEqual(['falsch', 'richtig']);
		expect(z.notfallcodes).toBe(9);
	});

	it('sperrt nach fünf falschen Codes, Notfallcodes gehen weiter', async () => {
		const { g, codes } = await einschalten();
		const t = Date.now() + 10 * MIN;
		for (let i = 0; i < 5; i++) expect((await z.pruefeCode(falsch(g, t), t)).art).toBe('falsch');
		expect(await z.pruefeCode(code(g, schrittVon(t)), t)).toEqual({ art: 'gesperrt', minuten: 1 });
		expect((await z.pruefeCode(codes[1], t)).art).toBe('richtig');
		expect((await z.pruefeCode(code(g, schrittVon(t)), t)).art).toBe('gesperrt');
		const spaeter = t + 2 * MIN;
		expect((await z.pruefeCode(code(g, schrittVon(spaeter)), spaeter)).art).toBe('richtig');
	});

	it('lässt das alte Handy gelten, bis das neue bestätigt ist', async () => {
		const { g } = await einschalten();
		z.totpBeginnen();
		const t = Date.now() + 5 * MIN;
		expect((await z.pruefeCode(code(g, schrittVon(t)), t)).art).toBe('richtig');
	});

	it('startet mit beschädigter Datei nicht', async () => {
		await writeFile(path.join(ordner, 'zugang.json'), '{"totp":');
		await expect(new Zugang(ordner).starten()).rejects.toThrow('beschädigt');
	});
});
