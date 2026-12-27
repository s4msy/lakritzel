import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { enthalten } from '#lib/enthalten.ts';
import { Ablage, Belegt } from '#lib/server/ablage.ts';

let basis: string;
let remote: string;

const neu = async (name: string, url = remote) => {
	const a = new Ablage({
		ordner: path.join(basis, name), remote: url, branch: 'main',
		benutzer: '', token: '', autorName: name, autorEmail: `${name}@test`
	});
	await a.starten();
	return a;
};

beforeEach(() => {
	basis = mkdtempSync(path.join(tmpdir(), 'ablage-'));
	remote = path.join(basis, 'remote.git');
	execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
});

test('Notizen wandern über den Server auf ein zweites Gerät, auch mit Umlauten', async () => {
	const a = await neu('a');
	await a.speichern('Übung/Größe 1.md', '# Hallo', null);
	expect((await a.abgleichen()).zustand).toBe('aktuell');
	const b = await neu('b');
	await b.abgleichen();
	expect(await b.liste()).toEqual(['Übung/Größe 1.md']);
	expect((await b.lesen('Übung/Größe 1.md')).inhalt).toBe('# Hallo');
	expect(b.status.stand).toBe(a.status.stand);
});

test('Änderungen an verschiedenen Stellen werden zusammengeführt', async () => {
	const zeilen = Array.from({ length: 20 }, (_, i) => `Zeile ${i}`);
	const a = await neu('a');
	const { hash } = await a.speichern('n.md', zeilen.join('\n'), null);
	await a.abgleichen();
	const b = await neu('b');
	await b.abgleichen();
	await a.speichern('n.md', zeilen.with(0, 'A').join('\n'), hash);
	await b.speichern('n.md', zeilen.with(19, 'B').join('\n'), hash);
	await a.abgleichen();
	await b.abgleichen();
	expect((await b.lesen('n.md')).inhalt).toBe(zeilen.with(0, 'A').with(19, 'B').join('\n'));
	expect(b.status.konflikte).toEqual([]);
});

test('Bei Git-Konflikten bleiben beide Fassungen erhalten', async () => {
	const a = await neu('a');
	const { hash } = await a.speichern('ordner/n.md', 'alt', null);
	await a.abgleichen();
	const b = await neu('b');
	await b.abgleichen();
	await a.speichern('ordner/n.md', 'von a', hash);
	await b.speichern('ordner/n.md', 'von b', hash);
	await a.abgleichen();
	const s = await b.abgleichen();
	expect(s.zustand).toBe('aktuell');
	expect(s.konflikte).toHaveLength(1);
	expect((await b.lesen('ordner/n.md')).inhalt).toBe('von a');
	expect((await b.lesen(s.konflikte[0])).inhalt).toBe('von b');
	await a.abgleichen();
	expect(await a.liste()).toHaveLength(2);
});

test('Gelöscht gegen geändert: die Änderung überlebt', async () => {
	const a = await neu('a');
	const { hash } = await a.speichern('n.md', 'alt', null);
	await a.abgleichen();
	const b = await neu('b');
	await b.abgleichen();
	await a.loeschen('n.md');
	await b.speichern('n.md', 'wichtig', hash);
	await a.abgleichen();
	expect((await b.abgleichen()).zustand).toBe('aktuell');
	expect((await b.lesen('n.md')).inhalt).toBe('wichtig');
});

test('Erster Start ohne Server: lokale Notizen treffen später auf ein gefülltes Repo', async () => {
	const a = await neu('a');
	await a.speichern('n.md', 'server', null);
	await a.abgleichen();
	const b = await neu('b', path.join(basis, 'fehlt.git'));
	await b.speichern('n.md', 'lokal', null);
	expect((await b.abgleichen()).zustand).toBe('fehler');
	const b2 = await neu('b');
	const s = await b2.abgleichen();
	expect(s.zustand).toBe('aktuell');
	expect((await b2.lesen(s.konflikte[0])).inhalt).toBe('lokal');
});

test('Veralteter Browserstand überschreibt nichts', async () => {
	const a = await neu('a', '');
	const { hash } = await a.speichern('n.md', 'eins', null);
	await a.speichern('n.md', 'zwei', hash);
	const r = await a.speichern('n.md', 'drei', hash);
	expect(r.konflikt).toBe(true);
	expect((await a.lesen('n.md')).inhalt).toBe('zwei');
	expect((await a.lesen(r.pfad)).inhalt).toBe('drei');
	await expect(a.speichern('n.md', 'x', null)).rejects.toThrow(Belegt);
	await expect(a.umbenennen('n.md', r.pfad)).rejects.toThrow(Belegt);
});

test('Pfade außerhalb der Ablage und versteckte Dateien sind gesperrt', async () => {
	const a = await neu('a', '');
	writeFileSync(path.join(basis, 'geheim.md'), 'geheim');
	symlinkSync(basis, path.join(a.ordner, 'link'));
	for (const p of ['../geheim.md', 'link/geheim.md', '.git/x.md', '/etc/x.md', 'a/../../geheim.md', 'a//b.md', 'x.txt']) {
		await expect(a.lesen(p), p).rejects.toThrow(/Pfad|Dateiname|Endung/);
		await expect(a.speichern(p, 'x', null), p).rejects.toThrow(/Pfad|Dateiname|Endung/);
	}
	expect(readFileSync(path.join(basis, 'geheim.md'), 'utf8')).toBe('geheim');
	expect(existsSync(path.join(a.ordner, '.git/x.md'))).toBe(false);
});

test('Das Token geht als Basic-Auth an den Server und bleibt nicht auf der Platte', async () => {
	let auth = '';
	const server = createServer((req, res) => {
		auth ||= req.headers.authorization ?? '';
		res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' }).end();
	});
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
	const { port } = server.address() as AddressInfo;
	const a = new Ablage({
		ordner: path.join(basis, 'a'), remote: `http://127.0.0.1:${port}/n.git`, branch: 'main',
		benutzer: 'martin', token: 'geheimes-token', autorName: 'a', autorEmail: 'a@test'
	});
	await a.starten();
	const s = await a.abgleichen();
	server.close();
	expect(s.zustand).toBe('fehler');
	expect(s.fehler).not.toContain('geheimes-token');
	expect(Buffer.from(auth.replace('Basic ', ''), 'base64').toString()).toBe('martin:geheimes-token');
	expect(readFileSync(path.join(a.ordner, '.git/config'), 'utf8')).not.toContain('geheimes-token');
});

test('Bilder landen in images, doppelte nur einmal, und ziehen beim Umbenennen mit', async () => {
	const a = await neu('a');
	const png = (s: string) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(s)]);
	expect(await a.bildAblegen('Größe & Maß.PNG', png('1'))).toBe('images/Groesse-Mass.png');
	expect(await a.bildAblegen('Größe & Maß.PNG', png('1'))).toBe('images/Groesse-Mass.png');
	expect(await a.bildAblegen('Größe & Maß.PNG', png('2'))).toBe('images/Groesse-Mass-2.png');
	expect(await a.bildAblegen('../../.git/x.svg', Buffer.from('ffd8ffe0', 'hex'))).toMatch(/^images\/[\w-]+\.jpg$/);
	expect(await a.bildAblegen('image.png', png('3'))).toMatch(/^images\/bild-\d{4}-\d\d-\d\d\.png$/);
	expect(() => a.bildAblegen('x.png', Buffer.from('<svg onload="x">'))).toThrow();

	await a.speichern('n.md', '![](images/a.png) und images/ im Text', null);
	await a.umbenennen('n.md', 'tief/er/n.md');
	expect((await a.lesen('tief/er/n.md')).inhalt).toBe('![](../../images/a.png) und images/ im Text');
	await a.umbenennen('tief/er/n.md', 'n.md');
	expect((await a.lesen('n.md')).inhalt).toBe('![](images/a.png) und images/ im Text');
	await a.abgleichen();
	const b = await neu('b');
	await b.abgleichen();
	expect(await b.datei('images/Groesse-Mass.png')).toContain('images');
});

test('Mit der Notiz gehen nur ihre eigenen Bilder aus images', async () => {
	const a = await neu('a');
	const png = (s: string) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(s)]);
	for (const n of ['nur', 'geteilt', 'latex', 'fremd']) await a.bildAblegen(`${n}.png`, png(n));
	mkdirSync(path.join(a.ordner, 'fotos'));
	writeFileSync(path.join(a.ordner, 'fotos/alt.png'), 'x');
	const bilder = ['nur', 'geteilt', 'latex'].map((n) => `![](../images/${n}.png){width=50%}`).join('\n');
	await a.speichern('tief/n.md', `${bilder}\n![](../fotos/alt.png) ![](../images/fehlt.png)`, null);
	await a.speichern('b.md', '![x](images/geteilt.png)', null);
	await a.speichern('c.md', '\\includegraphics{images/latex}', null);
	await a.loeschen('tief/n.md');
	expect(readdirSync(path.join(a.ordner, 'images')).sort()).toEqual(['fremd.png', 'geteilt.png', 'latex.png']);
	expect(existsSync(path.join(a.ordner, 'fotos/alt.png'))).toBe(true);
	await a.loeschen('b.md');
	expect(readdirSync(path.join(a.ordner, 'images')).sort()).toEqual(['fremd.png', 'latex.png']);
	await expect(a.loeschen('b.md')).rejects.toThrow('nicht gefunden');
});

test('Bringt der Browser seine Basis mit, wird zusammengeführt, bei Widerspruch entsteht genau eine Kopie', async () => {
	const zeilen = Array.from({ length: 9 }, (_, i) => `Zeile ${i}`);
	const alt = zeilen.join('\n');
	const a = await neu('a', '');
	const { hash } = await a.speichern('n.md', alt, null);
	await a.speichern('n.md', zeilen.with(0, 'dort').join('\n'), hash);
	const r = await a.speichern('n.md', zeilen.with(8, 'hier').join('\n'), hash, alt);
	const beides = zeilen.with(0, 'dort').with(8, 'hier').join('\n');
	expect(r).toMatchObject({ pfad: 'n.md', konflikt: false, zusammengefuehrt: { inhalt: beides } });
	expect(await a.lesen('n.md')).toEqual(r.zusammengefuehrt);
	// Eine Basis, die nicht zum Hash passt, zählt nicht.
	expect((await a.speichern('n.md', 'x', hash, 'erfunden')).konflikt).toBe(true);
	const k = await a.speichern('n.md', zeilen.with(0, 'hier').join('\n'), hash, alt);
	expect(k.konflikt).toBe(true);
	// Die Antwort ging verloren, der Browser sendet noch einmal.
	expect(await a.speichern('n.md', zeilen.with(0, 'hier').join('\n'), hash, alt)).toEqual(k);
	expect((await a.lesen('n.md')).inhalt).toBe(beides);
	expect(await a.liste()).toHaveLength(3);
	expect(await a.verzeichnis()).toMatchObject({ 'n.md': r.zusammengefuehrt!.hash, [k.pfad]: k.hash });
});

test('Ein alter Zwischenstand, der noch einmal kommt, ergibt keine Kopie', async () => {
	const a = await neu('a', '');
	const [alt, halb, ganz] = ['# N\n\n- eins\n', '# N\n\n- eins\n- eine kleine Ergä\n', '# N\n\n- eins\n- eine kleine Ergänzung, fertig\n'];
	const { hash } = await a.speichern('n.md', alt, null);
	await a.abgleichen();
	await a.speichern('n.md', ganz, hash);
	// Diesen Stand hat der Server nie gesehen, er steckt aber im heutigen.
	expect(await a.speichern('n.md', halb, hash, alt)).toMatchObject({ pfad: 'n.md', konflikt: false, zusammengefuehrt: { inhalt: ganz } });
	// Diesen hatte er schon, danach wurde die Zeile neu geschrieben, auch über einen Neustart hinweg.
	await a.abgleichen();
	const heute = '# N\n\n- eins\n- ganz anders\n';
	await a.speichern('n.md', heute, (await a.lesen('n.md')).hash);
	expect((await a.speichern('n.md', ganz, hash, alt)).konflikt).toBe(false);
	await a.abgleichen();
	const danach = await neu('a', '');
	expect((await danach.speichern('n.md', ganz, hash, alt)).konflikt).toBe(false);
	expect((await danach.lesen('n.md')).inhalt).toBe(heute);
	expect(await danach.liste()).toEqual(['n.md']);
	// Neuer Text an derselben Stelle bleibt ein Konflikt.
	expect((await danach.speichern('n.md', '# N\n\n- eins\n- etwas Eigenes\n', hash, alt)).konflikt).toBe(true);
	expect((await danach.lesen('n.md')).inhalt).toBe(heute);
});

test('Enthalten heißt: Kein Wort ginge verloren', () => {
	expect(enthalten('a b', 'a x b')).toBe(true);
	expect(enthalten('a b c', 'a c b')).toBe(false);
	expect(enthalten('- [x] a', '- [ ] a')).toBe(false);
	expect(enthalten('eins zw drei', 'eins zwei drei')).toBe(true);
	expect(enthalten('ei zw drei', 'eins zwei drei')).toBe(false);
	expect(enthalten('eins zwei', 'eins')).toBe(false);
	expect(enthalten('', 'eins')).toBe(true);
});
