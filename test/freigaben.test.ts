import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { Ablage, Belegt } from '#lib/server/ablage.ts';
import { Freigaben, gastname } from '#lib/server/freigaben.ts';

let ort: string;
let ablage: Ablage;
let freigaben: Freigaben;
const START = 'Eins hier.\n\nZwei hier.\n\nDrei hier.\n';

const git = (...a: string[]) => execFileSync('git', ['-C', path.join(ort, 'n'), ...a]).toString().trim();
const dort = async (p = 'n.md') => (await ablage.lesen(p)).inhalt;
const setze = async (text: string, p = 'n.md') => ablage.speichern(p, text, (await ablage.lesen(p)).hash);

/** Ein Browser, der sich an die Regeln hält. `sync(false)`: Die Antwort geht verloren. */
async function gast(token: string, name = 'Anna') {
	const schluessel = `${name}-0123456789abcdef`;
	let basis = (await freigaben.ansehen(token, null, null)).inhalt!;
	let runde = 0;
	let offene: string[] = [];
	const g = {
		text: basis,
		async sync(antwort = true) {
			const versuch = `versuch-${Math.random().toString(36).slice(2).padEnd(12, '0')}`;
			const r = await freigaben.abgleichen(token, { schluessel, name, text: g.text, basis, runde, versuch, offene });
			offene.push(versuch);
			if (!antwort) return r;
			[basis, runde, offene, g.text] = [r.basis.inhalt, r.runde, [], r.text];
			return r;
		},
		bescheid: async () => (await freigaben.ansehen(token, schluessel, null)).bescheid
	};
	return g;
}

const link = async (recht: 'lesen' | 'schreiben' | 'praesentieren' = 'schreiben', p = 'n.md') => {
	await freigaben.anlegen(p, recht, 7);
	return freigaben.zu(p).at(-1)!;
};
const entscheide = async (id: string, art: 'angenommen' | 'abgelehnt', nr = 1) => {
	const v = (await freigaben.vorschlag(id, nr))!;
	await freigaben.entscheiden(id, nr, art, v.alt.hash, v.neu.hash);
	return v;
};

beforeEach(async () => {
	ort = mkdtempSync(path.join(tmpdir(), 'freigaben-'));
	ablage = new Ablage({ ordner: path.join(ort, 'n'), remote: '', branch: 'main', benutzer: '', token: '', autorName: 'Martin', autorEmail: 'm@test' });
	await ablage.starten();
	freigaben = new Freigaben(path.join(ort, 'f'), ablage);
	await freigaben.starten();
	await ablage.speichern('n.md', START, null);
	await ablage.abgleichen();
});

test('Angenommenes wird ein eigener Commit mit dem Gast als Autor', async () => {
	const f = await link();
	const g = await gast(f.token);
	g.text = START.replace('Zwei hier', 'Zwei von Anna');
	await g.sync();
	expect(await dort()).toBe(START);
	expect(freigaben.uebersicht()).toEqual({ 'n.md': 1 });
	// Der Besitzer schreibt derweil weiter, das ist noch nicht in Git.
	await setze(START.replace('Eins hier', 'Eins von Martin'));
	const v = await entscheide(f.id, 'angenommen');
	expect(await dort()).toBe('Eins von Martin.\n\nZwei von Anna.\n\nDrei hier.\n');
	expect(git('log', '-2', '--format=%an|%ae|%cn')).toBe('Anna (Gast)|gast@lakritzel.invalid|Martin\nMartin|m@test|Martin');
	expect(git('show', '--format=', '--unified=0', 'HEAD')).not.toContain('+Eins');
	expect(freigaben.uebersicht()).toEqual({ 'n.md': 0 });
	expect(await g.bescheid()).toMatchObject({ art: 'angenommen', bis: v.gesendet });
	await g.sync();
	expect(g.text).toBe(await dort());
	expect(freigaben.uebersicht()).toEqual({ 'n.md': 0 });
});

test('Mehrere Syncs sammeln sich, Sync holt den Stand des Besitzers', async () => {
	const f = await link();
	const g = await gast(f.token);
	g.text = START.replace('Eins', '1');
	await g.sync();
	await setze(START.replace('Drei', '3'));
	g.text = g.text.replace('Zwei', '2');
	await g.sync();
	expect(g.text).toBe('1 hier.\n\n2 hier.\n\n3 hier.\n');
	const v = (await freigaben.vorschlag(f.id, 1))!;
	expect([v.alt.inhalt, v.neu.inhalt]).toEqual([START.replace('Drei', '3'), g.text]);
});

test('Abgelehntes fällt beim nächsten Sync weg, neu Geschriebenes bleibt', async () => {
	const f = await link();
	const g = await gast(f.token);
	g.text = START.replace('Eins', 'Quatsch');
	await g.sync();
	await entscheide(f.id, 'abgelehnt');
	expect(await dort()).toBe(START);
	g.text = g.text.replace('Drei', '3');
	await g.sync();
	expect(g.text).toBe(START.replace('Drei', '3'));
	expect(await g.bescheid()).toMatchObject({ art: 'abgelehnt' });
});

test('Nach dem Annehmen Weitergeschriebenes bleibt ein neuer Vorschlag', async () => {
	const f = await link();
	const g = await gast(f.token);
	g.text = START.replace('Eins', '1');
	await g.sync();
	g.text = g.text.replace('Zwei', '2');
	await entscheide(f.id, 'angenommen');
	await g.sync();
	const v = (await freigaben.vorschlag(f.id, 1))!;
	expect(v.alt.inhalt).toBe(START.replace('Eins', '1'));
	expect(v.neu.inhalt).toBe(START.replace('Eins', '1').replace('Zwei', '2'));
});

test('Geht die Antwort verloren, verdoppelt oder verschwindet nichts', async () => {
	const f = await link();
	const g = await gast(f.token);
	g.text = START.replace('Eins', '1');
	await g.sync(false);
	await setze(START.replace('Drei', '3'));
	g.text = `${g.text}\nNeu.\n`;
	await g.sync(false);
	g.text = g.text.replace('Zwei', '2');
	await g.sync();
	expect(g.text).toBe('1 hier.\n\n2 hier.\n\n3 hier.\n\nNeu.\n');
	// Ein zweiter Tab mit altem Stand darf nichts überschreiben.
	const alt = await gast(f.token);
	alt.text = 'alt';
	await expect(alt.sync()).rejects.toThrow(Belegt);
});

test('Verschiedene Wörter im selben Absatz passen zusammen, dieselbe Stelle gehört vorerst dem Gast', async () => {
	const basis = 'Der rote Hund lief schnell über die Straße';
	const zwei = await ablage.einarbeiten(basis.replace('rote', 'blaue'), basis, basis.replace('Straße', 'Wiese'));
	expect(zwei).toEqual({ text: 'Der blaue Hund lief schnell über die Wiese', ueberschneidung: false });
	const eine = await ablage.einarbeiten(basis.replace('rote', 'blaue'), basis, basis.replace('rote', 'gelbe'));
	expect(eine).toEqual({ text: basis.replace('rote', 'gelbe'), ueberschneidung: true });
	expect((await ablage.einarbeiten('a \\n b\nx\n', 'a \\n b', 'c \\n b')).text).toBe('c \\n b\nx\n');
});

test('Angenommen wird nur, was der Besitzer gesehen hat', async () => {
	const f = await link();
	const g = await gast(f.token);
	g.text = START.replace('Eins', '1');
	await g.sync();
	const v = (await freigaben.vorschlag(f.id, 1))!;
	g.text = g.text.replace('Zwei', 'Böses');
	await g.sync();
	await expect(freigaben.entscheiden(f.id, 1, 'angenommen', v.alt.hash, v.neu.hash)).rejects.toThrow(Belegt);
	expect(await dort()).toBe(START);
});

test('Ein Link zeigt nur seine Notiz und deren Bilder', async () => {
	mkdirSync(path.join(ort, 'n/images'));
	for (const b of ['da', 'geheim']) writeFileSync(path.join(ort, `n/images/${b}.png`), 'x');
	await ablage.speichern('Privat/x.md', '![](../images/da.png)', null);
	const f = await link('schreiben', 'Privat/x.md');
	const a = await freigaben.ansehen(f.token, null, null);
	expect(JSON.stringify(a)).not.toContain('Privat');
	expect(await freigaben.bild(f.token, 'images/da.png')).toBe('images/da.png');
	const g = await gast(f.token);
	g.text += '\n\n![](../images/geheim.png)';
	await g.sync();
	await expect(freigaben.bild(f.token, 'images/geheim.png')).rejects.toThrow();
	expect((await freigaben.vorschlag(f.id, 1))!.dateien).toEqual(['images/geheim.png']);
});

test('Lesen heißt lesen, Folien kommen ohne Sprechernotizen', async () => {
	await setze('---\ntype: slide\n---\n\n# A\n\nNote: geheim\n');
	const l = await link('lesen');
	await expect((await gast(l.token)).sync()).rejects.toThrow('nur zum Lesen');
	const p = await link('praesentieren');
	expect(await freigaben.ansehen(p.token, null, null)).not.toHaveProperty('inhalt');
	const r = await freigaben.folien(p.token, '/x/', null);
	expect(r.folien).toHaveLength(1);
	expect(JSON.stringify(r)).not.toContain('geheim');
});

test('Links enden, ziehen mit um und überstehen einen Neustart', async () => {
	const f = await link();
	await ablage.umbenennen('n.md', 'neu.md');
	await freigaben.umziehen('n.md', 'neu.md');
	const nochmal = new Freigaben(path.join(ort, 'f'), ablage);
	await nochmal.starten();
	expect((await nochmal.ansehen(f.token, null, null)).titel).toBe('neu');
	// Umbenannt ohne diesen Server, etwa in der App
	await ablage.umbenennen('neu.md', 'Ordner/anders.md');
	await freigaben.aufraeumen();
	expect(freigaben.zu('Ordner/anders.md')).toHaveLength(1);
	await ablage.umbenennen('Ordner/anders.md', 'neu.md');
	await freigaben.umziehen('Ordner/anders.md', 'neu.md');
	await freigaben.beenden(f.id);
	await expect(freigaben.ansehen(f.token, null, null)).rejects.toThrow('beendet');
	const g = await link('lesen', 'neu.md');
	await ablage.loeschen('neu.md');
	await freigaben.aufraeumen();
	await expect(freigaben.ansehen(g.token, null, null)).rejects.toThrow('beendet');
});

test('Der Verlauf zeigt nur Eigenes, mit dem Stand der Entscheidung, höchstens zehn', async () => {
	const f = await link();
	const g = await gast(f.token);
	const verlauf = async () => (await freigaben.ansehen(f.token, 'Anna-0123456789abcdef', null)).verlauf;
	const kurz = async () => (await verlauf()).map((v) => [v.stand, v.auszug.filter((s) => s.art === 'neu').map((s) => s.text).join()]);
	await g.sync();
	expect(await verlauf()).toEqual([]);
	g.text = START.replace('Eins', 'Uno');
	await g.sync(false);
	await setze(START.replace('Drei', 'Martins'));
	g.text = g.text.replace('Zwei', 'Due');
	await g.sync();
	await g.sync();
	expect(await kurz()).toEqual([['offen', 'Due'], ['offen', 'Uno']]);
	await entscheide(f.id, 'angenommen');
	g.text = g.text.replace('Uno', 'Quatsch');
	await g.sync();
	expect(await kurz()).toEqual([['offen', 'Quatsch'], ['angenommen', 'Due'], ['angenommen', 'Uno']]);
	await entscheide(f.id, 'abgelehnt');
	await g.sync();
	expect((await kurz()).map(([s]) => s)).toEqual(['abgelehnt', 'angenommen', 'angenommen']);
	g.text += 'x';
	await g.sync();
	g.text = g.text.slice(0, -1);
	await g.sync();
	expect((await kurz()).slice(0, 2).map(([s]) => s)).toEqual(['erledigt', 'erledigt']);
	for (let i = 0; i < 12; i++) {
		g.text += `${i}\n`;
		await g.sync();
	}
	expect(await verlauf()).toHaveLength(10);
	expect((await freigaben.ansehen(f.token, 'Bernd-0123456789abcdef', null)).verlauf).toEqual([]);
});

test('Namen taugen als Git-Autor', () => {
	expect(gastname('  Anna\n<x@y>\u202e Müller ')).toBe('Anna x@y Müller');
	expect(gastname('\u0000<>')).toBe('');
});
