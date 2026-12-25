/** Ein Ordner der Notizliste. Die oberste Ebene hat einen leeren Pfad. */
export interface Ordner {
	pfad: string;
	name: string;
	notizen: string[];
	unter: Ordner[];
}

/** Alle Ordner, in denen der Pfad liegt, von außen nach innen: `a/b/c.md` ergibt `a` und `a/b`. */
export function ordnerVon(pfad: string): string[] {
	const teile = pfad.split('/').slice(0, -1);
	return teile.map((_, i) => teile.slice(0, i + 1).join('/'));
}

/** Baut aus den Pfaden der Notizen den Ordnerbaum. Die Reihenfolge der Notizen bleibt. */
export function baum(pfade: string[]): Ordner {
	const wurzel: Ordner = { pfad: '', name: '', notizen: [], unter: [] };
	const alle = new Map([['', wurzel]]);
	for (const p of pfade) {
		let ordner = wurzel;
		for (const o of ordnerVon(p)) {
			let naechster = alle.get(o);
			if (!naechster) {
				naechster = { pfad: o, name: o.slice(o.lastIndexOf('/') + 1), notizen: [], unter: [] };
				alle.set(o, naechster);
				ordner.unter.push(naechster);
			}
			ordner = naechster;
		}
		ordner.notizen.push(p);
	}
	for (const o of alle.values()) o.unter.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
	return wurzel;
}
