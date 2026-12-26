import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { abschnitte } from '#lib/fassungen.ts';
import { Ablage, Belegt, NichtGefunden } from '#lib/server/ablage.ts';
import { bildUmbenennen } from '#lib/server/historie.ts';
import { PfadFehler } from '#lib/pfade.ts';

let basis: string;
let remote: string;

const neu = async (name: string) => {
	const a = new Ablage({
		ordner: path.join(basis, name), remote, branch: 'main',
		benutzer: '', token: '', autorName: name, autorEmail: `${name}@test`
	});
	await a.starten();
	return a;
};
const png = (s: string) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(s)]);
const alle = async (a: Ablage, p: string) => Promise.all((await a.fassungen(p)).map((f) => a.alteFassung(p, f.commit, f.pfad)));

beforeEach(() => {
	basis = mkdtempSync(path.join(tmpdir(), 'historie-'));
	remote = path.join(basis, 'remote.git');
	execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
});

test('Frühere Fassungen, auch über Umbenennen, Löschen und Zurückholen hinweg', async () => {
	const a = await neu('a');
	const eins = await a.speichern('Übung.md', '![](images/x.png)\neins', null);
	expect(await a.fassungen('Übung.md')).toEqual([]);
	await a.speichern('Übung.md', '![](images/x.png)\nzwei', eins.hash);
	expect(await a.fassungen('Übung.md')).toMatchObject([{ pfad: 'Übung.md', autor: null }]);
	// Noch nicht abgeglichen: Umbenennen darf die Änderung nicht verschlucken.
	await a.umbenennen('Übung.md', 'tief/-b.md');
	expect(await alle(a, 'tief/-b.md')).toEqual(['![](../images/x.png)\neins']);
	const { hash } = await a.lesen('tief/-b.md');
	await a.speichern('tief/-b.md', 'ganz anders', hash);
	expect(await alle(a, 'tief/-b.md')).toEqual(['![](../images/x.png)\nzwei', '![](../images/x.png)\neins']);
	await a.loeschen('tief/-b.md');
	const [weg, ...rest] = await a.geloeschte();
	expect(rest).toEqual([]);
	expect(weg).toMatchObject({ pfad: 'tief/-b.md', autor: null });
	await a.wiederherstellen(weg.pfad, weg.commit);
	expect((await a.lesen('tief/-b.md')).inhalt).toBe('ganz anders');
	expect(await a.geloeschte()).toEqual([]);
	expect((await alle(a, 'tief/-b.md')).at(-1)).toBe('![](../images/x.png)\neins');
	await expect(a.wiederherstellen(weg.pfad, weg.commit)).rejects.toThrow(Belegt);
	expect((await a.abgleichen()).zustand).toBe('aktuell');
});

test('Sofort nach dem Schreiben gelöscht: Text und Bilder kommen zurück', async () => {
	const a = await neu('a');
	const bild = await a.bildAblegen('foto.png', png('alt'));
	await a.speichern('n.md', `# N\n\n![](${bild}){width=50%}`, null);
	await a.loeschen('n.md');
	expect(existsSync(path.join(a.ordner, bild))).toBe(false);
	// Eine ähnliche neue Notiz gleich danach darf nicht als Umbenennung gelten.
	await a.speichern('m.md', `# N\n\n![](${bild}){width=50%}`, null);
	const [f] = await a.geloeschte();
	expect(f.pfad).toBe('n.md');
	expect(await a.fassungen('m.md')).toEqual([]);
	expect(await a.alteDatei(f.commit, bild)).toEqual(png('alt'));
	await a.wiederherstellen('n.md', f.commit);
	expect(readFileSync(path.join(a.ordner, bild))).toEqual(png('alt'));
	expect((await a.lesen('n.md')).inhalt).toContain(`![](${bild})`);
});

test('Liegt unter dem Bildnamen inzwischen ein anderes Bild, bleiben beide', async () => {
	const a = await neu('a');
	await a.bildAblegen('foto.png', png('alt'));
	await a.speichern('o/n.md', '![a](../images/foto.png)\n\\includegraphics{images/foto}', null);
	await a.loeschen('o/n.md');
	expect(await a.bildAblegen('foto.png', png('neu'))).toBe('images/foto.png');
	const [f] = await a.geloeschte();
	await a.wiederherstellen('o/n.md', f.commit);
	expect((await a.lesen('o/n.md')).inhalt).toBe('![a](../images/foto-2.png)\n\\includegraphics{images/foto-2.png}');
	expect(readFileSync(path.join(a.ordner, 'images/foto.png'))).toEqual(png('neu'));
	expect(readFileSync(path.join(a.ordner, 'images/foto-2.png'))).toEqual(png('alt'));
	expect(bildUmbenennen('![](a.png) a.png2 ![](<b/a.png>) ![](a.png)', 'a.png', '$&.png')).toBe('![]($&.png) a.png2 ![](<b/a.png>) ![]($&.png)');
});

test('Eine Fassung holen sichert erst den jetzigen Text und bringt die Bilder mit', async () => {
	const a = await neu('a');
	const bild = await a.bildAblegen('foto.png', png('1'));
	const eins = await a.speichern('n.md', `![](${bild})`, null);
	await a.abgleichen();
	await a.speichern('n.md', 'ohne Bild', eins.hash);
	writeFileSync(path.join(a.ordner, bild), png('ersetzt'));
	const [f] = await a.fassungen('n.md');
	await a.speichern('n.md', 'eben noch', (await a.lesen('n.md')).hash);
	expect(await a.fassungHolen('n.md', f.commit, f.pfad)).toBe('![](images/foto-2.png)');
	expect((await a.lesen('n.md')).inhalt).toBe('eben noch');
	await a.speichern('n.md', 'jetzt', (await a.lesen('n.md')).hash);
	expect(await alle(a, 'n.md')).toEqual(['eben noch', 'ohne Bild', '![](images/foto.png)']);
});

test('Zusammengeführtes und Löschungen anderer Geräte erscheinen mit Namen', async () => {
	const zeilen = Array.from({ length: 20 }, (_, i) => `Zeile ${i}`);
	const a = await neu('a');
	const { hash } = await a.speichern('n.md', zeilen.join('\n'), null);
	await a.speichern('weg.md', 'weg', null);
	await a.abgleichen();
	const b = await neu('b');
	await b.abgleichen();
	await a.speichern('n.md', zeilen.with(0, 'A').join('\n'), hash);
	await a.loeschen('weg.md');
	await b.speichern('n.md', zeilen.with(19, 'B').join('\n'), hash);
	await a.abgleichen();
	await b.abgleichen();
	expect((await b.geloeschte()).map((f) => [f.pfad, f.autor])).toEqual([['weg.md', 'a']]);
	const beides = await b.fassungen('n.md');
	expect(beides.map((f) => f.autor).sort()).toEqual(['a', 'a', null]);
	await b.speichern('n.md', 'x', (await b.lesen('n.md')).hash);
	expect((await alle(b, 'n.md'))[0]).toBe(zeilen.with(0, 'A').with(19, 'B').join('\n'));
});

test('Nur gültige Fassungen und Pfade', async () => {
	const a = await neu('a');
	expect(await a.geloeschte()).toEqual([]);
	await a.speichern('n.md', 'x', null);
	await a.abgleichen();
	const kopf = a.status.stand;
	for (const c of ['HEAD', '--help', kopf.slice(0, 10), '']) await expect(a.alteFassung('n.md', c, 'n.md'), c).rejects.toThrow(PfadFehler);
	await expect(a.alteFassung('n.md', 'a'.repeat(40), 'n.md')).rejects.toThrow(NichtGefunden);
	await expect(a.alteFassung('n.md', kopf, 'fehlt.md')).rejects.toThrow(NichtGefunden);
	await expect(a.alteDatei(kopf, '../n.md')).rejects.toThrow(PfadFehler);
	await expect(a.fassungen('fehlt.md')).rejects.toThrow(NichtGefunden);
});

test('Was in einem Zug entstand, wird ein Abschnitt', () => {
	const f = (min: number, autor: string | null = null) => ({ commit: `${min}`, pfad: 'n.md', zeit: new Date(min * 60_000).toISOString(), autor });
	const a = abschnitte([f(100), f(95), f(88), f(60), f(59, 'Anna (Gast)'), f(58)]);
	expect(a.map((x) => [x.letzte.commit, x.zwischen.length])).toEqual([['100', 2], ['60', 0], ['59', 0], ['58', 0]]);
});
