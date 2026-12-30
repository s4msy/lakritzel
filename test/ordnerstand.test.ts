import { mkdtemp, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { Ordnerstand } from '#lib/server/ordnerstand.ts';

test('Zugeklappte Ordner bleiben über einen Neustart, Unbrauchbares ändert nichts', async () => {
	const ordner = path.join(await mkdtemp(path.join(tmpdir(), 'ordner-')), 'ansicht');
	const stand = new Ordnerstand(ordner);
	expect(await stand.lesen()).toBeNull();
	await Promise.all([stand.merken({ zu: ['A'], geraet: 'x' }), stand.merken({ zu: ['A', 'B/c'], geraet: 'y', mehr: 1 })]);
	for (const v of [undefined, null, 'A', { zu: ['A'] }, { zu: [1], geraet: 'x' }, { zu: ['x'.repeat(1001)], geraet: 'x' }]) expect(await stand.merken(v)).toBe(false);
	expect(await new Ordnerstand(ordner).lesen()).toEqual({ zu: ['A', 'B/c'], geraet: 'y' });
	const datei = path.join(ordner, 'zugeklappt.json');
	expect((await stat(datei)).mode & 0o777).toBe(0o600);
	await writeFile(datei, '[');
	expect(await stand.lesen()).toBeNull();
});
