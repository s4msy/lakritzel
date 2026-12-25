import { expect, test } from 'vitest';
import { baum, ordnerVon } from '#lib/baum.ts';

test('Ordner eines Pfads von außen nach innen', () => {
	expect(ordnerVon('a.md')).toEqual([]);
	expect(ordnerVon('a/b/c.md')).toEqual(['a', 'a/b']);
});

test('Unterordner hängen unter ihrem Ordner, auch wenn der selbst keine Notiz hat', () => {
	expect(baum(['los.md', 'b/x.md', 'a/tief/y.md', 'a/z.md'])).toEqual({
		pfad: '',
		name: '',
		notizen: ['los.md'],
		unter: [
			{ pfad: 'a', name: 'a', notizen: ['a/z.md'], unter: [{ pfad: 'a/tief', name: 'tief', notizen: ['a/tief/y.md'], unter: [] }] },
			{ pfad: 'b', name: 'b', notizen: ['b/x.md'], unter: [] }
		]
	});
});

test('Gleichnamige Unterordner bleiben getrennt', () => {
	const w = baum(['a/x/1.md', 'b/x/2.md']);
	expect(w.unter.map((o) => o.unter[0].pfad)).toEqual(['a/x', 'b/x']);
});
