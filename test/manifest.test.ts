import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ABLEGEN } from '#lib/constants.ts';

const lies = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('Android bekommt fürs Teilen nur MIME-Typen, Dateiendungen kann es nicht zuordnen', () => {
	const pfad = /rel="manifest" href="([^"]+)"/.exec(lies('src/app.html'))![1];
	const { share_target: ziel } = JSON.parse(lies(`static${pfad}`));
	expect(ziel.action).toBe(ABLEGEN);
	for (const { accept } of ziel.params.files) for (const typ of accept) expect(typ).toMatch(/^[a-z]+\/[\w*.+-]+$/);
});
