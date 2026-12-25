import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { takte } from '#lib/takt.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('Der Abstand passt sich an, Eiliges zieht vor, aber Tippen schiebt nichts hinaus', async () => {
	let ms = 60_000;
	let laeufe = 0;
	const t = takte(async () => void laeufe++, () => ms);
	await vi.advanceTimersByTimeAsync(59_000);
	expect(laeufe).toBe(0);
	await vi.advanceTimersByTimeAsync(1_000);
	expect(laeufe).toBe(1);
	ms = 8_000;
	for (let i = 0; i < 10; i++) {
		t.eiliger();
		await vi.advanceTimersByTimeAsync(1_000);
	}
	expect(laeufe).toBe(2);
	t.halt();
	await vi.advanceTimersByTimeAsync(100_000);
	expect(laeufe).toBe(2);
});
