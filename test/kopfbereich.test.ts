import { expect, test } from 'vitest';
import { istPraesentation, praesentationSetzen } from '#lib/kopfbereich.ts';

const KOPF = '---\ntitle:   "Mein Titel"   # Kommentar\nslideOptions:\n    transition: slide\n    type: innen\n---\n# Text\n\n---\ntype: slide\n';

test('Schalten ändert nur die Zeile type', () => {
	expect(istPraesentation(KOPF)).toBe(false);
	const an = praesentationSetzen(KOPF, true);
	expect(an).toBe(KOPF.replace('---\n', '---\ntype: slide\n'));
	expect(istPraesentation(an)).toBe(true);
	expect(praesentationSetzen(an, true)).toBe(an);
	expect(praesentationSetzen(an, false)).toBe(KOPF);
});

test('Ohne Kopfbereich entsteht einer und verschwindet wieder', () => {
	for (const text of ['', '# A\n', 'A\n\n---\n\nB\n']) {
		const an = praesentationSetzen(text, true);
		expect(istPraesentation(an)).toBe(true);
		expect(praesentationSetzen(an, false)).toBe(text);
	}
});

test('Schreibweisen aus HedgeDoc', () => {
	expect(istPraesentation('---\ntype: slide\nslideOptions:\n  transition: slide\n---\n')).toBe(true);
	expect(istPraesentation('---\r\ntitle: x\r\ntype: "slide" # Folien\r\n---\r\n')).toBe(true);
	expect(praesentationSetzen('---\ntype: book\n---\nA', true)).toBe('---\ntype: slide\n---\nA');
	expect(istPraesentation('type: slide\n')).toBe(false);
});
