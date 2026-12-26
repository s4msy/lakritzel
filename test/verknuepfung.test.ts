import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { verweisZu } from '#lib/kritzeln/dialog.ts';
import { lesen } from '#lib/kritzeln/lesen.ts';
import { Ablage } from '#lib/server/ablage.ts';
import { klartext } from '#lib/suche.ts';
import { notizlink, notizZiel, verlinkteNotizen, Verweisnetz, verweiseAnpassen, vorschlaege } from '#lib/verknuepfung.ts';

const NAMEN = ['Angebot Müller.md', 'Büro/50 % [neu] #1?.md', 'a/b/c.md', 'Termin: Montag.md', 'x (1).md', 'x) (.md', 'a*b_c_`d`.md', '<b> & $1$.md', 'v1.2.md'];

test('Links sind gewöhnliches Markdown und führen zur richtigen Notiz', () => {
	expect(notizlink('Heizung.md', 'Angebot Müller.md')).toBe('[Angebot Müller](<Angebot Müller.md>)');
	expect(notizlink('Haus/Heizung.md', 'Büro/Plan.md')).toBe('[Plan](../Büro/Plan.md)');
	for (const von of ['Start.md', 'Büro/x.md', 'a/b/y.md']) {
		for (const nach of NAMEN) {
			const md = `Siehe ${notizlink(von, nach)}, bitte.`;
			expect([...verlinkteNotizen(md, von)], md).toEqual([nach]);
			// Der Editor muss denselben Link sehen wie die Auswertung.
			const [, link] = lesen(md).doc.firstChild!.children;
			expect(link.text, md).toBe(nach.replace(/^.*\//, '').replace(/\.md$/, ''));
			expect(notizZiel(von, link.marks[0].attrs.ziel), md).toBe(nach);
		}
	}
});

test('Code, Bilder und fremde Adressen sind keine Verweise auf Notizen', () => {
	const text = `---
quelle: "[x](kopf.txt)"
---
[a](a.md) und [\`b\`](b.md#teil "Titel") und [![](i.png)](c.md) und [zwei
Zeilen](d.md)

\`[x](nein1.md)\` ![x](nein2.md) \\[x](nein3.md) [x](https://e.org/nein4.md) [x](nein 5.md) [x](nein6.pdf)

\`\`\`md
[x](nein7.md)
\`\`\`

> ~~~
> [x](nein8.md)
> ~~~
> [e](e.md)

[Ref][r]

[r]: <f g.md>
`;
	expect([...verlinkteNotizen(text, 'o/n.md')]).toEqual(['o/a.md', 'o/b.md', 'o/c.md', 'o/d.md', 'o/e.md', 'o/f g.md']);
});

test('Umbenennen zieht Ziel und Namen mit, eigener Text bleibt', () => {
	const text = '[Alt](Alt.md), [das hier](<Alt.md> "T"), [Alt](Alt.md#a), `[Alt](Alt.md)`, [Alt](o/Alt.md)\n\n[r]: Alt.md\n';
	expect(verweiseAnpassen(text, 'n.md', 'n.md', 'Alt.md', 'o/Ganz Neu.md')).toBe(
		'[Ganz Neu](<o/Ganz Neu.md>), [das hier](<o/Ganz Neu.md> "T"), [Ganz Neu](<o/Ganz Neu.md#a>), `[Alt](Alt.md)`, [Alt](o/Alt.md)\n\n[r]: <o/Ganz Neu.md>\n'
	);
	// Die umgezogene Notiz selbst: Ihre Links gehen jetzt von woanders aus.
	expect(verweiseAnpassen('[a](a.md) [ich](n.md) [w](/w.md) [p](a.pdf)', 'n.md', 'tief/m.md')).toBe('[a](../a.md) [ich](m.md) [w](/w.md) [p](a.pdf)');
	expect(verweiseAnpassen('[a](a.md)', 'n.md', 'm.md')).toBe('[a](a.md)');
	expect(verweisZu('a/n.md', 'a/m.md')).toBe('m.md');
});

test('Das Netz kennt Erwähnungen und merkt, wann sich etwas ändert', () => {
	const netz = new Verweisnetz();
	expect(netz.merke('Heizung.md', '[A](A.md) [Heizung](Heizung.md)')).toBe(true);
	expect(netz.merke('b/Bad.md', '[A](../A.md)')).toBe(true);
	expect(netz.merke('A.md', 'nichts')).toBe(false);
	expect(netz.erwaehnungen('A.md')).toEqual(['b/Bad.md', 'Heizung.md']);
	expect(netz.erwaehnungen('Heizung.md')).toEqual([]);
	expect(netz.merke('Heizung.md', 'mehr Text [A](A.md) [Heizung](Heizung.md)')).toBe(false);
	expect(netz.merke('Heizung.md', '')).toBe(true);
	expect(netz.merke('b/Bad.md', null)).toBe(true);
	expect(netz.erwaehnungen('A.md')).toEqual([]);
});

test('Die Auswahl sucht im Namen und im Ordner', () => {
	const alle = ['Büro/Angebot Müller.md', 'Heizung.md', 'Müller.md', 'Müller/Adresse.md'];
	expect(vorschlaege(alle, 'Heizung.md', '')).toEqual(alle.filter((p) => p !== 'Heizung.md'));
	expect(vorschlaege(alle, 'Heizung.md', 'mül')).toEqual(['Müller.md', 'Büro/Angebot Müller.md', 'Müller/Adresse.md']);
	expect(vorschlaege(alle, 'Heizung.md', 'müller ang')).toEqual(['Büro/Angebot Müller.md']);
	expect(vorschlaege(alle, 'Heizung.md', 'xyz')).toEqual([]);
});

test('Suchtreffer zeigen bei Links zwischen Notizen nur den Text', () => {
	expect(klartext('Siehe [Angebot Müller](<Angebot Müller.md>) und [W](https://w.de)')).toBe('Siehe Angebot Müller und W (https://w.de)');
});

test('Umbenennen auf dem Server passt andere Notizen an, ohne neue Fassungen zu erzeugen', async () => {
	const basis = mkdtempSync(path.join(tmpdir(), 'verweise-'));
	const a = new Ablage({ ordner: path.join(basis, 'a'), remote: '', branch: 'main', benutzer: '', token: '', autorName: 'a', autorEmail: 'a@test' });
	await a.starten();
	await a.speichern('Angebot.md', '![](images/x.png) [Heizung](Heizung.md)', null);
	await a.speichern('Heizung.md', 'Siehe [Angebot](Angebot.md)', null);
	await a.umbenennen('Angebot.md', 'Büro/Angebot Müller.md');
	expect((await a.lesen('Heizung.md')).inhalt).toBe('Siehe [Angebot Müller](<Büro/Angebot Müller.md>)');
	expect((await a.lesen('Büro/Angebot Müller.md')).inhalt).toBe('![](../images/x.png) [Heizung](../Heizung.md)');
	expect(await a.fassungen('Heizung.md')).toEqual([]);
	expect(await a.fassungen('Büro/Angebot Müller.md')).toEqual([]);
	expect(execFileSync('git', ['status', '--porcelain'], { cwd: a.ordner }).toString()).toBe('');
});

test('Seltsame Texte halten die Auswertung nicht auf', () => {
	const start = performance.now();
	for (const s of ['[', '[a](', '`', '[[a]', '[a](<', '\\', '[r]: ', '(', '[]('].map((t) => t.repeat(100_000 / t.length))) verlinkteNotizen(`${s} .md`, 'n.md');
	expect(performance.now() - start).toBeLessThan(3000);
});
