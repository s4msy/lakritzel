import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';
import { Abgleich } from '#lib/abgleich.ts';
import { ApiFehler } from '#lib/api.ts';
import { mitFrist, Stumm } from '#lib/frist.ts';
import { Fluechtig, Lager, textVon } from '#lib/lager.ts';
import { Ablage, NichtGefunden } from '#lib/server/ablage.ts';

const ZEILEN = Array.from({ length: 9 }, (_, i) => `Zeile ${i}`);
const mit = (i: number, neu: string, z = ZEILEN) => z.with(i, neu);

let ablage: Ablage;
/** `weg`: kein Netz. `stumm`: Die Anfrage kommt an, die Antwort nicht zurück. */
let netz: 'da' | 'weg' | 'stumm';
let vorAntwort: (() => Promise<unknown>) | null;

async function ueber<T>(was: () => Promise<T>): Promise<T> {
	if (netz === 'weg') throw new ApiFehler(0, 'weg');
	const r = await was().catch((e) => {
		throw e instanceof NichtGefunden ? new ApiFehler(404, e.message) : e;
	});
	const f = vorAntwort;
	vorAntwort = null;
	await f?.();
	if (netz === 'stumm') throw new ApiFehler(0, 'stumm');
	return r;
}

function geraet() {
	const lager = new Lager(new Fluechtig());
	const abgleich = new Abgleich(lager, {
		lesen: (p) => ueber(() => ablage.lesen(p)),
		speichern: (p, i, b, bi) => ueber(() => ablage.speichern(p, i, b, bi)),
		verzeichnis: () => ueber(() => ablage.verzeichnis()),
		mehrereLesen: (p) => ueber(() => ablage.mehrereLesen(p))
	});
	/** Tippt wie der Editor: auf dem Stand, der gerade zu sehen ist. */
	const tippe = async (p: string, text: string) => {
		const e = (await lager.lesen(p))!;
		return lager.schreiben(p, text, textVon(e), e.server);
	};
	const text = async (p: string) => textVon((await lager.lesen(p))!);
	return { lager, abgleich, tippe, text };
}

const dort = async (p: string) => (await ablage.lesen(p)).inhalt;

beforeEach(async () => {
	netz = 'da';
	vorAntwort = null;
	ablage = new Ablage({
		ordner: mkdtempSync(path.join(tmpdir(), 'abgleich-')), remote: '', branch: 'main',
		benutzer: '', token: '', autorName: 't', autorEmail: 't@test'
	});
	await ablage.starten();
	await ablage.speichern('n.md', ZEILEN.join('\n'), null);
});

test('Ohne Netz geschrieben, danach übertragen, auch neue Notizen', async () => {
	const g = geraet();
	await g.abgleich.spiegeln();
	netz = 'weg';
	expect(textVon(await g.abgleich.lesen('n.md'))).toBe(ZEILEN.join('\n'));
	await g.tippe('n.md', 'neu');
	await g.lager.anlegen('unterwegs/a.md', 'A');
	await expect(g.abgleich.senden()).rejects.toThrow(ApiFehler);
	expect(await g.lager.offene()).toEqual(['n.md', 'unterwegs/a.md']);
	netz = 'da';
	await g.abgleich.senden();
	expect(await g.lager.offene()).toEqual([]);
	expect([await dort('n.md'), await dort('unterwegs/a.md')]).toEqual(['neu', 'A']);
	expect(await ablage.liste()).toHaveLength(2);
});

test('Beide Seiten geändert: Verschiedene Stellen verschmelzen, gleiche ergeben eine Kopie', async () => {
	const [a, b] = [geraet(), geraet()];
	await a.abgleich.spiegeln();
	await b.abgleich.spiegeln();
	await a.tippe('n.md', mit(0, 'a').join('\n'));
	await b.tippe('n.md', mit(8, 'b').join('\n'));
	await a.abgleich.senden();
	await b.abgleich.senden();
	const beides = mit(8, 'b', mit(0, 'a')).join('\n');
	expect([await dort('n.md'), await b.text('n.md')]).toEqual([beides, beides]);

	await a.tippe('n.md', 'ganz anders');
	await b.tippe('n.md', 'wieder anders');
	await b.abgleich.senden();
	await a.abgleich.senden();
	const kopie = (await a.lager.liste()).find((p) => p.includes('.konflikt-'))!;
	expect([await dort('n.md'), await dort(kopie)]).toEqual(['wieder anders', 'ganz anders']);
	expect([await a.text('n.md'), await a.text(kopie)]).toEqual(['wieder anders', 'ganz anders']);
});

test('Zwei Geräte haken benachbarte Zeilen ab: keine Konfliktkopie', async () => {
	await ablage.speichern('l.md', '- [ ] a\n- [ ] b\n', null);
	const [a, b] = [geraet(), geraet()];
	await a.abgleich.spiegeln();
	await b.abgleich.spiegeln();
	await a.tippe('l.md', '- [x] a\n- [ ] b\n');
	await b.tippe('l.md', '- [ ] a\n- [x] b\n');
	await a.abgleich.senden();
	await b.abgleich.senden();
	expect([await dort('l.md'), await b.text('l.md')]).toEqual(['- [x] a\n- [x] b\n', '- [x] a\n- [x] b\n']);
	expect(await ablage.liste()).toEqual(['l.md', 'n.md']);
});

test('Verlorene Antwort: Weiterschreiben ergibt keinen Konflikt mit sich selbst', async () => {
	const g = geraet();
	await g.abgleich.spiegeln();
	await g.tippe('n.md', 'eins');
	netz = 'stumm';
	await expect(g.abgleich.senden()).rejects.toThrow();
	expect(await dort('n.md')).toBe('eins');
	await g.tippe('n.md', 'eins zwei');
	netz = 'da';
	await g.abgleich.senden();
	expect(await dort('n.md')).toBe('eins zwei');
	// Dasselbe, wenn die Eingabe zurückgenommen wird
	await g.tippe('n.md', 'drei');
	netz = 'stumm';
	await expect(g.abgleich.senden()).rejects.toThrow();
	await g.tippe('n.md', 'eins zwei');
	netz = 'da';
	await g.abgleich.senden();
	expect(await dort('n.md')).toBe('eins zwei');
	expect(await ablage.liste()).toEqual(['n.md']);
});

test('Neue Notiz trifft auf eine gleichnamige: Beide bleiben', async () => {
	const g = geraet();
	await g.lager.anlegen('n.md', 'meins');
	await g.abgleich.senden();
	const liste = await ablage.liste();
	expect(liste).toHaveLength(2);
	expect(await dort('n.md')).toBe(ZEILEN.join('\n'));
	expect(await dort(liste.find((p) => p !== 'n.md')!)).toBe('meins');
});

test('Tippen während des Sendens geht nicht verloren, auch beim Zusammenführen', async () => {
	const g = geraet();
	await g.abgleich.spiegeln();
	await ablage.speichern('n.md', mit(0, 'fremd').join('\n'), (await ablage.lesen('n.md')).hash);
	await g.tippe('n.md', mit(8, 'e').join('\n'));
	vorAntwort = () => g.tippe('n.md', mit(8, 'eigen').join('\n'));
	await g.abgleich.senden();
	const beides = mit(8, 'eigen', mit(0, 'fremd')).join('\n');
	expect([await dort('n.md'), await g.text('n.md')]).toEqual([beides, beides]);

	// Der Editor zeigt noch den alten Stand, während das Lager schon Neues vom Server hat.
	const e = (await g.lager.lesen('n.md'))!;
	await ablage.speichern('n.md', mit(4, 'mitte', beides.split('\n')).join('\n'), e.server!.hash);
	await g.abgleich.spiegeln();
	const getippt = mit(8, 'eigen!', beides.split('\n'));
	await g.lager.schreiben('n.md', getippt.join('\n'), beides, null);
	await g.abgleich.senden();
	expect(await dort('n.md')).toBe(mit(4, 'mitte', getippt).join('\n'));
	expect(await ablage.liste()).toEqual(['n.md']);
});

test('Dieselbe Notiz in zwei Tabs ohne Netz: Keiner überschreibt den anderen', async () => {
	const g = geraet();
	await g.abgleich.spiegeln();
	const alt = ZEILEN.join('\n');
	const { server } = (await g.lager.lesen('n.md'))!;
	expect(await g.lager.schreiben('n.md', 'Tab 1', alt, server)).toBe('n.md');
	const kopie = await g.lager.schreiben('n.md', 'Tab 2', alt, server);
	expect(kopie).not.toBe('n.md');
	await g.abgleich.senden();
	expect([await dort('n.md'), await dort(kopie)]).toEqual(['Tab 1', 'Tab 2']);
});

test('Gelöschtes verschwindet auch hier, Ungesendetes überlebt', async () => {
	const g = geraet();
	await ablage.speichern('m.md', 'm', null);
	await g.abgleich.spiegeln();
	await g.tippe('m.md', 'm, geändert');
	await ablage.loeschen('n.md');
	await ablage.loeschen('m.md');
	await g.abgleich.spiegeln();
	expect(await g.lager.liste()).toEqual(['m.md']);
	await g.abgleich.senden();
	expect(await dort('m.md')).toBe('m, geändert');
});

test('Fällt der Speicher des Browsers aus, geht es im Arbeitsspeicher weiter', async () => {
	const kaputt = new Proxy(new Fluechtig(), { get: () => () => Promise.reject(new Error('voll')), getPrototypeOf: () => Object.prototype });
	const lager = new Lager(kaputt);
	expect(await Promise.all([lager.liste(), lager.offene()])).toEqual([[], []]);
	expect(await lager.schreiben('n.md', 'neu', 'alt', { inhalt: 'alt', hash: 'h' })).toBe('n.md');
	expect(lager.dauerhaft).toBe(false);
	expect(await lager.lesen('n.md')).toMatchObject({ server: { hash: 'h' }, lokal: 'neu' });
});

test('Geteiltes am Ende einer Notiz verträgt sich mit Änderungen von anderswo', async () => {
	const g = geraet();
	await g.abgleich.spiegeln();
	expect(await g.lager.umschreiben('fehlt.md', (t) => t)).toBe(false);
	expect(await g.lager.umschreiben('n.md', (t) => `${t}\n\nneu\n`)).toBe(true);
	await ablage.speichern('n.md', mit(0, 'fremd').join('\n'), (await ablage.lesen('n.md')).hash);
	await g.abgleich.senden();
	expect(await dort('n.md')).toBe(`${mit(0, 'fremd').join('\n')}\n\nneu\n`);
});

test('Fotos gehen vor den Notizen hinaus, ein kaputtes hält die Notizen nicht auf', async () => {
	const lager = new Lager(new Fluechtig());
	const lauf: string[] = [];
	let fehler: Error | null = null;
	const abgleich = new Abgleich(
		lager,
		{ lesen: async () => ({ inhalt: '', hash: 'h' }), speichern: async (pfad) => (lauf.push(pfad), { pfad, hash: 'h', konflikt: false }), verzeichnis: async () => ({}), mehrereLesen: async () => [] },
		{
			wartet: async () => true,
			senden: async () => {
				lauf.push('fotos');
				if (fehler) throw fehler;
			}
		}
	);
	await lager.anlegen('a.md', 'a');
	fehler = new ApiFehler(0, 'weg');
	await expect(abgleich.senden()).rejects.toThrow('weg');
	expect(lauf).toEqual(['fotos']);
	fehler = new Error('Ein Foto ließ sich nicht übertragen');
	await expect(abgleich.senden()).rejects.toThrow('Ein Foto');
	expect(lauf).toEqual(['fotos', 'fotos', 'a.md']);
});

test('Verstummt der Speicher mittendrin, geht es mit dem zuletzt Gesehenen weiter', async () => {
	const g = geraet();
	const echt = new Fluechtig();
	let stumm = false;
	const speicher = new Proxy(echt, {
		get: (ziel, name) => {
			const wert = Reflect.get(ziel, name);
			return typeof wert !== 'function' ? wert : (...a: unknown[]) => (stumm ? Promise.reject(new Stumm('stumm')) : wert.apply(ziel, a));
		},
		getPrototypeOf: () => Object.prototype
	});
	const lager = new Lager(speicher);
	const ausfall = vi.fn();
	lager.beiAusfall = ausfall;
	await ablage.speichern('m.md', 'm', null);
	await g.abgleich.spiegeln();
	for (const e of await g.lager.alle()) await lager.vomServer([{ pfad: e.pfad, fassung: e.server, erwartet: undefined }]);
	const basis = (await lager.lesen('m.md'))!.server;
	await lager.schreiben('m.md', 'm1', 'm', basis);
	stumm = true;
	expect(await lager.schreiben('m.md', 'm2', 'm1', basis)).toBe('m.md');
	expect(ausfall).toHaveBeenCalledTimes(1);
	expect(await lager.liste()).toEqual(['m.md', 'n.md']);
	expect(await lager.lesen('m.md')).toMatchObject({ server: basis, lokal: 'm2', offen: 1 });
});

test('Die Frist beendet das Warten und räumt auf', async () => {
	const abbrechen = vi.fn();
	await expect(mitFrist(10, () => new Promise(() => {}), abbrechen)).rejects.toThrow(Stumm);
	expect(abbrechen).toHaveBeenCalledTimes(1);
	expect(await mitFrist(1000, async () => 'da', abbrechen)).toBe('da');
	expect(abbrechen).toHaveBeenCalledTimes(1);
});

test('Eine beschäftigte Seite gilt nicht als verstummter Speicher', async () => {
	const lauf = mitFrist(300, () => new Promise((ok) => setTimeout(ok, 120, 'da')), () => {});
	const bis = Date.now() + 500;
	while (Date.now() < bis);
	expect(await lauf).toBe('da');
});

test('Eine Notiz vom Gerät erscheint ohne Warten auf den Server, die neuere Fassung kommt nach', async () => {
	const g = geraet();
	await g.abgleich.spiegeln();
	await ablage.speichern('n.md', 'neuer', (await ablage.lesen('n.md')).hash);
	let weiter = () => {};
	vorAntwort = () => new Promise<void>((ok) => (weiter = ok));
	expect(textVon(await g.abgleich.zeigen('n.md', false))).toBe(ZEILEN.join('\n'));
	await vi.waitFor(() => expect(vorAntwort).toBeNull());
	weiter();
	await vi.waitFor(async () => expect(await g.text('n.md')).toBe('neuer'));
});

/** Speicher, der sich zum Schweigen bringen lässt. Er zählt wie der echte als ausfallend, nicht als Ersatz. */
function wackelig() {
	const echt = new Fluechtig();
	const lage = { stumm: false, echt };
	const speicher = new Proxy(echt, {
		get: (ziel, name) => {
			const wert = Reflect.get(ziel, name);
			return typeof wert !== 'function' ? wert : (...a: unknown[]) => (lage.stumm ? Promise.reject(new Stumm('stumm')) : wert.apply(ziel, a));
		},
		getPrototypeOf: () => Object.prototype
	});
	return { lage, speicher };
}

test('Kehrt der Speicher zurück, liegt dort kein alter Zwischenstand mehr', async () => {
	const { lage, speicher } = wackelig();
	const lager = new Lager(speicher);
	const f = await ablage.lesen('n.md');
	await lager.vomServer([{ pfad: 'n.md', fassung: f, erwartet: undefined }]);
	await lager.schreiben('n.md', 'halb', f.inhalt, f);
	lage.stumm = true;
	await lager.schreiben('n.md', 'halb und ganz', 'halb', f);
	expect(await lager.heilen()).toBe(false);
	await lager.bestaetigt('n.md', { inhalt: 'halb und ganz', hash: 'g' });
	expect(await lage.echt.lesen('n.md')).toMatchObject({ lokal: 'halb', offen: 1 });
	lage.stumm = false;
	const heilung = lager.heilen();
	const tippen = lager.schreiben('n.md', 'halb und ganz!', 'halb und ganz', { inhalt: 'halb und ganz', hash: 'g' });
	expect([await heilung, await tippen, lager.dauerhaft]).toEqual([true, 'n.md', true]);
	expect(await lage.echt.alle()).toEqual([{ pfad: 'n.md', server: { inhalt: 'halb und ganz', hash: 'g' }, lokal: 'halb und ganz!', gesendet: null, offen: 1 }]);
});

test('Nach der Rückkehr bleibt Ungesendetes aus anderen Tabs unangetastet', async () => {
	const { lage, speicher } = wackelig();
	const lager = new Lager(speicher);
	const f = await ablage.lesen('n.md');
	await lager.vomServer(['n.md', 'm.md'].map((pfad) => ({ pfad, fassung: f, erwartet: undefined })));
	lage.stumm = true;
	await lager.schreiben('n.md', 'hier', f.inhalt, f);
	for (const pfad of ['n.md', 'm.md']) await lage.echt.aendern([pfad], () => [{ pfad, server: f, lokal: 'anderer Tab', gesendet: null, offen: 1 }]);
	lage.stumm = false;
	expect(await lager.heilen()).toBe(true);
	const texte = (await lager.alle()).map((e) => [e.pfad.replace(/konflikt-.*/, 'konflikt'), e.lokal]);
	expect(texte).toEqual([['n.md', 'anderer Tab'], ['m.md', 'anderer Tab'], ['n.konflikt', 'hier']]);
});
