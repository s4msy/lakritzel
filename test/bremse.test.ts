import { expect, test } from 'vitest';
import { absenderGruppe, Bremse, Gebremst } from '#lib/server/bremse.ts';

const falsch = async () => false;
const richtig = async () => true;

function aufbau() {
	const zeilen: string[] = [];
	const uhr = { jetzt: 1_000_000 };
	return { zeilen, uhr, b: new Bremse(() => uhr.jetzt, (z) => zeilen.push(z)) };
}

test('Nach fünf Fehlversuchen muss nur dieser Absender warten', async () => {
	const { b, uhr, zeilen } = aufbau();
	for (let i = 0; i < 5; i++) expect(await b.versuche('1.2.3.4', 'Passwort', falsch)).toBe(false);
	await expect(b.versuche('1.2.3.4', 'Passwort', richtig)).rejects.toThrow('30 Sekunden');
	expect(await b.versuche('5.6.7.8', 'Passwort', richtig)).toBe(true);
	expect(zeilen).toHaveLength(5);
	expect(zeilen[4]).toBe('Anmeldung fehlgeschlagen (Passwort) von 1.2.3.4, Versuch 5, Pause 30 Sekunden');
	uhr.jetzt += 30_000;
	expect(await b.versuche('1.2.3.4', 'TOTP', falsch)).toBe(false);
	await expect(b.versuche('1.2.3.4', 'Passwort', richtig)).rejects.toThrow('60 Sekunden');
	uhr.jetzt += 60_000;
	expect(await b.versuche('1.2.3.4', 'Passwort', richtig)).toBe(true);
	expect(await b.versuche('1.2.3.4', 'Passwort', falsch)).toBe(false);
	expect(zeilen.at(-1)).toContain('Versuch 1');
});

test('Die Pause wächst höchstens auf 15 Minuten, gleichzeitige Versuche gehen nicht durch', async () => {
	const { b, uhr } = aufbau();
	for (let i = 0; i < 20; i++) {
		await b.versuche('a', 'Passwort', falsch);
		uhr.jetzt += 15 * 60_000;
	}
	expect(await b.versuche('a', 'Passwort', richtig)).toBe(true);
	const erster = b.versuche('b', 'Passwort', richtig);
	await expect(b.versuche('b', 'Passwort', richtig)).rejects.toThrow(Gebremst);
	expect(await erster).toBe(true);
});

test('IPv6 zählt je Anschluss, das Protokoll bleibt einzeilig', async () => {
	expect(absenderGruppe('2001:db8:0:1::5')).toBe(absenderGruppe('2001:0db8:0:1:aaaa:bbbb:cccc:dddd'));
	expect(absenderGruppe('2001:db8:0:1::5')).not.toBe(absenderGruppe('2001:db8:0:2::5'));
	expect(absenderGruppe('::ffff:1.2.3.4')).toBe('1.2.3.4');
	const { b, zeilen } = aufbau();
	await b.versuche('x\nAnmeldung von mir', 'Passwort', falsch);
	expect(zeilen[0]).not.toContain('\n');
});
