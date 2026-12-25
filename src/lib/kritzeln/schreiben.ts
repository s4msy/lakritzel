import type { Mark, Node } from 'prosemirror-model';
import { stoert } from '#lib/ausrichtung.ts';
import { bloecke as alsKnoten, inline as alsInline, md, type Herkunft } from './lesen.ts';
import { schema } from './schema.ts';

/* ---------- Text mit Auszeichnungen ---------- */

/** Ein Zeichen oder ein Knoten mitten im Text. */
interface Einheit {
	c: string;
	node?: Node;
	marken: Mark[];
}

const hat = (e: Einheit | undefined, name: string) => !!e?.marken.some((m) => m.type.name === name);
const leerraum = (e: Einheit | undefined) => !!e && (e.node ? e.node.type.name === 'umbruch' : /\s/.test(e.c));

function einheiten(node: Node, einzeilig: boolean): Einheit[] {
	const alle: Einheit[] = [];
	node.forEach((kind) => {
		const marken = [...kind.marks];
		if (kind.isText) {
			for (const c of kind.text!) alle.push({ c: c === '\n' && (einzeilig || hat({ c, marken }, 'codestueck')) ? ' ' : c, marken });
		} else if (kind.type.name === 'umbruch' && einzeilig) alle.push({ c: ' ', marken });
		else alle.push({ c: '', node: kind, marken });
	});
	while (leerraum(alle[0])) alle.shift();
	while (leerraum(alle.at(-1))) alle.pop();
	// Leerzeichen am Zeilenrand haben in Markdown eine eigene Bedeutung.
	const zeilenende = (e: Einheit | undefined) => !!e && (e.c === '\n' || e.node?.type.name === 'umbruch');
	const aus: Einheit[] = [];
	alle.forEach((e, i) => {
		if (/[ \t]/.test(e.c)) {
			let n = i;
			while (/^[ \t]$/.test(alle[n]?.c ?? '')) n++;
			if (zeilenende(alle[n]) || zeilenende(aus.at(-1))) return;
		}
		if (e.c === '\n' && zeilenende(aus.at(-1))) return;
		aus.push(e);
	});
	return aus;
}

/** `**fett **` ist kein gültiges Markdown, also rutschen Ränder aus der Auszeichnung heraus. */
function raenderLoesen(alle: Einheit[], rand: (e: Einheit) => boolean): Einheit[] {
	const aus = alle.map((e) => ({ ...e }));
	for (const name of ['fett', 'kursiv', 'durchgestrichen']) {
		const loese = (von: number, bis: number) => {
			const ohne = (i: number) => (aus[i].marken = aus[i].marken.filter((m) => m.type.name !== name));
			while (von < bis && rand(aus[von])) ohne(von++);
			while (bis > von && rand(aus[bis - 1])) ohne(--bis);
		};
		for (let i = 0; i < aus.length; i++) {
			if (!hat(aus[i], name)) continue;
			let j = i;
			while (hat(aus[j], name)) j++;
			loese(i, j);
			i = j;
		}
	}
	return aus;
}

/** Vergleichsform: gleich heißt, dass der Leser dasselbe sieht. */
function abdruck(alle: Einheit[]): string {
	const marke = (m: Mark) => {
		if (m.type.name !== 'verweis') return m.type.name;
		return m.attrs.auto && !m.attrs.auto.startsWith('<') ? '' : `${m.attrs.ziel}|${m.attrs.titel}`;
	};
	return JSON.stringify(
		alle.map((e) => [
			e.node ? [e.node.type.name, e.node.attrs] : e.c,
			leerraum(e) && !hat(e, 'codestueck') ? '' : e.marken.map(marke).filter(Boolean).sort().join()
		])
	);
}

function codestueck(text: string): string {
	const laengste = Math.max(0, ...(text.match(/`+/g) ?? []).map((s) => s.length));
	const zaun = '`'.repeat(laengste + 1);
	const luft = /^`|`$|^ .*[^ ].* $/.test(text) ? ' ' : '';
	return zaun + luft + text + luft + zaun;
}

function ziel(adresse: string, titel: string): string {
	const a = !adresse || /[\s()<>]/.test(adresse) ? `<${adresse.replace(/[<>]/g, '\\$&')}>` : adresse;
	return titel ? `${a} "${titel.replace(/["\\]/g, '\\$&')}"` : a;
}

function atom(node: Node): string {
	const a = node.attrs;
	switch (node.type.name) {
		case 'umbruch': return '\\\n';
		case 'formel': return a.gross ? `$$${a.tex}$$` : `$${a.tex}$`;
		case 'bild': return `![${a.text.replace(/[[\]\\*_`]/g, '\\$&')}](${ziel(a.ziel, a.titel)})${a.zusatz}`;
		default: return a.quelle;
	}
}

interface Art {
	stern: '*' | '_';
	maskiert: string;
	satzzeichen?: boolean;
}

const SONDER = '*_`[]$~<&^:|{';
const ALLES = `${SONDER}\n`;
/** Vom sparsamsten Wortlaut zum vorsichtigsten. „\n“ steht für Zeichen am Zeilenanfang. */
const VERSUCHE: Art[] = [
	{ stern: '*', maskiert: '' },
	{ stern: '_', maskiert: '' },
	...[...ALLES].map((maskiert): Art => ({ stern: '*', maskiert })),
	{ stern: '*', maskiert: ALLES },
	{ stern: '_', maskiert: ALLES },
	{ stern: '*', maskiert: '', satzzeichen: true },
	{ stern: '_', maskiert: '', satzzeichen: true },
	{ stern: '*', maskiert: ALLES, satzzeichen: true }
];

function setze(alle: Einheit[], art: Art): string {
	const stuecke: { text: string; node?: Node; marken: Mark[] }[] = [];
	for (const e of alle) {
		const s = stuecke.at(-1);
		if (s && !e.node && !s.node && s.marken.length === e.marken.length && s.marken.every((m, i) => m.eq(e.marken[i]))) s.text += e.c;
		else stuecke.push({ text: e.c, node: e.node, marken: e.marken });
	}
	const traegt = (i: number, m: Mark) => !!stuecke[i]?.marken.some((x) => x.eq(m));
	const reichweite = (i: number, m: Mark) => {
		let j = i;
		while (traegt(j, m)) j++;
		return j;
	};
	const zeichen: Record<string, string> = { fett: '**', kursiv: art.stern, durchgestrichen: '~~' };
	let aus = '';
	let offen: Mark[] = [];
	const schliesse = (bis: number) => {
		while (offen.length > bis) {
			const m = offen.pop()!;
			aus += m.type.name === 'verweis' ? `](${ziel(m.attrs.ziel, m.attrs.titel)})` : zeichen[m.type.name];
		}
	};
	for (let i = 0; i < stuecke.length; i++) {
		const { text, node, marken } = stuecke[i];
		const gewollt = marken.filter((m) => m.type.name !== 'codestueck');
		let bleibt = 0;
		while (bleibt < offen.length && traegt(i, offen[bleibt])) bleibt++;
		schliesse(bleibt);
		const neu = gewollt.filter((m) => !offen.some((o) => o.eq(m))).sort((a, b) => reichweite(i, b) - reichweite(i, a));
		const auto = neu.find((m) => m.type.name === 'verweis' && m.attrs.auto);
		const wortlaut = auto?.attrs.auto as string | undefined;
		const nackt = !!wortlaut && !node && wortlaut.replace(/^<|>$/g, '') === text && reichweite(i, auto!) === i + 1;
		for (const m of neu) {
			if (nackt && m === auto) continue;
			aus += m.type.name === 'verweis' ? '[' : zeichen[m.type.name];
			offen.push(m);
		}
		if (nackt) aus += wortlaut;
		// Direkt hinter einer Adresse gälte der Backslash als Teil von ihr.
		else if (node?.type.name === 'umbruch' && /(?:https?:\/\/|www\.)\S+$/.test(aus)) aus += '  \n';
		else if (node) aus += atom(node);
		else if (marken.some((m) => m.type.name === 'codestueck')) aus += codestueck(text);
		else aus += text.replace(/[\\*_`[\]$~<&^:|{]/g, (c) => (c === '\\' || art.maskiert.includes(c) ? `\\${c}` : c));
	}
	schliesse(0);
	if (art.maskiert.includes('\n')) {
		aus = aus.replace(/^(\d+)(?=[.)])/gm, '$1\\').replace(/^(?=[-+>#=])/gm, '\\');
	}
	return aus;
}

type Umfeld = 'absatz' | 'ueberschrift' | 'zelle';

function gelesen(s: string, umfeld: Umfeld, umgebung: object): Node | null {
	// `:::` könnte erst zusammen mit anderen Absätzen etwas bedeuten.
	if (umfeld === 'absatz' && stoert(s)) return null;
	try {
		if (umfeld === 'zelle') {
			return schema.node('absatz', null, alsInline(md.parseInline(s, { ...umgebung })[0].children ?? []));
		}
		const knoten = alsKnoten(md.parse(umfeld === 'ueberschrift' ? `# ${s}` : s, { ...umgebung }));
		return knoten.length === 1 && knoten[0].type.name === umfeld ? knoten[0] : null;
	} catch {
		return null;
	}
}

/** Schreibt den Text eines Absatzes und liest ihn zur Probe zurück. */
function zeile(node: Node, umfeld: Umfeld, umgebung: object): string {
	const einzeilig = umfeld !== 'absatz';
	const soll = einheiten(node, einzeilig);
	if (!soll.length) return '';
	let letzter = '';
	for (const art of VERSUCHE) {
		let teile = raenderLoesen(soll, leerraum);
		if (art.satzzeichen) teile = raenderLoesen(teile, (e) => !e.node && /[\s\p{P}\p{S}]/u.test(e.c));
		letzter = setze(teile, art);
		const ist = gelesen(letzter, umfeld, umgebung);
		if (ist && abdruck(einheiten(ist, einzeilig)) === abdruck(teile)) return letzter;
	}
	return letzter;
}

/* ---------- Blöcke ---------- */

const ANDERE: Record<string, string> = { '-': '*', '*': '-', '+': '-', '.': ')', ')': '.' };

const einruecken = (s: string, erste: string, weitere: string) =>
	s.split('\n').map((z, i) => (i === 0 ? erste + z : z ? weitere + z : z)).join('\n');

const istListe = (n: Node | null | undefined) => !!n && n.type.spec.group?.includes('liste');
/** Leere Absätze kennt Markdown nicht, auch nicht zentriert. */
const leer = (n: Node): boolean =>
	n.type.name === 'ausrichtung' ? n.children.every(leer) : n.type.name === 'absatz' && !einheiten(n, false).length;

function zaun(inhalt: string, sprache: string): string {
	const laenge = Math.max(3, ...(inhalt.match(/^\s*`{3,}/gm) ?? []).map((s) => s.trim().length + 1));
	const z = '`'.repeat(laenge);
	return `${z}${sprache}\n${inhalt}${inhalt ? '\n' : ''}${z}`;
}

function tabelle(node: Node, umgebung: object): string {
	const zeilen: string[][] = [];
	const lage: (string | null)[] = [];
	node.forEach((reihe, _, r) => {
		const zellen: string[] = [];
		reihe.forEach((zelle) => {
			if (r === 0) lage.push(...Array(zelle.attrs.colspan).fill(zelle.attrs.ausrichtung));
			// Verbundene Zellen kennt Markdown nicht, der Rest bleibt leer.
			zellen.push(zeile(zelle.firstChild!, 'zelle', umgebung).replace(/\|/g, '\\|'), ...Array(zelle.attrs.colspan - 1).fill(''));
		});
		zeilen.push(zellen);
	});
	const breite = Math.max(...zeilen.map((z) => z.length));
	const reihe = (z: string[]) => `| ${Array.from({ length: breite }, (_, i) => z[i] ?? '').join(' | ')} |`;
	const strich: Record<string, string> = { left: ':---', center: ':---:', right: '---:' };
	const trenner = `| ${Array.from({ length: breite }, (_, i) => strich[lage[i] ?? ''] ?? '---').join(' | ')} |`;
	return [reihe(zeilen[0]), trenner, ...zeilen.slice(1).map(reihe)].join('\n');
}

function liste(node: Node, umgebung: object, marke: string): string {
	const punkte: string[] = [];
	node.forEach((punkt, _, i) => {
		const kopf = node.type.name === 'zahlenliste' ? `${node.attrs.start + i}${marke} ` : `${marke} `;
		const kasten = punkt.attrs.erledigt === null ? '' : punkt.attrs.erledigt ? '[x] ' : '[ ] ';
		const kinder: Node[] = [];
		punkt.forEach((k, _, n) => {
			if (n === 0 || !leer(k)) kinder.push(k);
		});
		const inhalt = reihe(kinder, umgebung, node.attrs.locker);
		punkte.push(einruecken(kasten + inhalt, kopf, ' '.repeat(kopf.length)).trimEnd());
	});
	return punkte.join(node.attrs.locker ? '\n\n' : '\n');
}

/** Zwei gleichartige Listen hintereinander würden beim Lesen zu einer. */
function marke(node: Node, davor: Node | null, davorMarke: string): string {
	const eigene = node.attrs.marke;
	return davor?.type === node.type && davorMarke === eigene ? ANDERE[eigene] : eigene;
}

function reihe(kinder: Node[], umgebung: object, locker = true): string {
	let aus = '';
	let davor: Node | null = null;
	let davorMarke = '';
	kinder.forEach((k, i) => {
		const eigene = istListe(k) ? marke(k, davor, davorMarke) : '';
		if (i) aus += !locker && davor!.type.name === 'absatz' && (istListe(k) || k.type.name === 'code') ? '\n' : '\n\n';
		aus += block(k, umgebung, eigene);
		davor = k;
		davorMarke = eigene;
	});
	return aus;
}

const gemerkt = new WeakMap<Node, string>();

function block(node: Node, umgebung: object, eigeneMarke = node.attrs.marke): string {
	const a = node.attrs;
	switch (node.type.name) {
		case 'absatz':
		case 'ueberschrift': {
			let s = gemerkt.get(node);
			if (s === undefined) gemerkt.set(node, (s = zeile(node, node.type.name as Umfeld, umgebung)));
			return a.stufe ? `${'#'.repeat(a.stufe)} ${s}`.trimEnd() : s;
		}
		case 'fussnotentext': return `[^${a.marke}]: ${zeile(node, 'absatz', umgebung).replace(/\n/g, '\n    ')}`.trimEnd();
		case 'zitat': {
			const kinder: Node[] = [];
			node.forEach((k) => void (leer(k) || kinder.push(k)));
			return reihe(kinder, umgebung).split('\n').map((z) => (z ? `> ${z}` : '>')).join('\n');
		}
		case 'ausrichtung': return `::: ${a.wert}\n${reihe(node.children.filter((k) => !leer(k)), umgebung)}\n:::`;
		case 'punktliste':
		case 'zahlenliste': return liste(node, umgebung, eigeneMarke);
		case 'code': return zaun(node.textContent, a.sprache);
		case 'linie': return a.marke;
		case 'table': return tabelle(node, umgebung);
		case 'quellblock':
			if (a.art === 'diagramm') return zaun(a.quelle, 'mermaid');
			return a.art === 'formel' ? `$$${a.quelle}$$` : a.quelle;
		default: throw new Error(`Kein Markdown für ${node.type.name}`);
	}
}

/* ---------- Ganze Datei ---------- */

/** Findet zu einem Block seinen Wortlaut in der geladenen Datei. */
export class Vorlage {
	#nummer = new WeakMap<Node, number>();
	#gleiche: Map<string, number[]> | null = null;
	readonly herkunft: Herkunft;

	constructor(herkunft: Herkunft, doc: Node) {
		this.herkunft = herkunft;
		// Das Dokument kann gleiche, aber ältere Knoten enthalten.
		herkunft.bloecke.forEach((_, i) => this.#nummer.set(doc.child(i), i));
	}

	/** -1: Der Block ist neu oder geändert. */
	finde(node: Node, erwartet: number): number {
		const bekannt = this.#nummer.get(node);
		if (bekannt !== undefined) return bekannt;
		if (!this.#gleiche) {
			this.#gleiche = new Map();
			this.herkunft.bloecke.forEach((b, i) => {
				const k = JSON.stringify(b.node);
				this.#gleiche!.set(k, [...(this.#gleiche!.get(k) ?? []), i]);
			});
		}
		const treffer = this.#gleiche.get(JSON.stringify(node)) ?? [];
		const nummer = treffer.includes(erwartet) ? erwartet : (treffer[0] ?? -1);
		this.#nummer.set(node, nummer);
		return nummer;
	}
}

const offenerZaun = (quelle: string) => {
	const auf = /^\s*(`{3,}|~{3,})/.exec(quelle)?.[1];
	return !!auf && !new RegExp(`\\n[ >]*${auf[0]}{${auf.length},}\\s*$`).test(quelle);
};

/** Markdown des Dokuments und die Zeile, in der jeder Block beginnt. */
export function schreiben(doc: Node, vorlage: Vorlage): { text: string; zeilen: number[] } {
	const { kopf, bloecke, umgebung } = vorlage.herkunft;
	const zeilen: number[] = [];
	let text = kopf;
	let platzDavor = -2;
	let davor: Node | null = null;
	let davorMarke = '';
	let zeile = (kopf.match(/\n/g) ?? []).length;
	const haenge = (s: string) => {
		text += s;
		zeile += (s.match(/\n/g) ?? []).length;
	};

	const nummern: number[] = [];
	doc.forEach((node) => nummern.push(vorlage.finde(node, (nummern.at(-1) ?? -1) + 1)));
	const vorhanden = new Set(nummern);

	doc.forEach((node, _, i) => {
		zeilen.push(zeile);
		const nummer = nummern[i];
		if (nummer < 0 && leer(node)) return;
		// Ein geänderter Block behält seinen Platz und damit die Abstände der Datei.
		let platz = nummer;
		if (nummer < 0) {
			const frei = davor ? platzDavor + 1 : 0;
			platz = !vorhanden.has(frei) && bloecke[frei]?.node.type === node.type ? frei : -2;
		}
		const folgt = platz >= 0 && platz === platzDavor + 1;
		if (davor) haenge(folgt ? bloecke[platzDavor].luecke : '\n\n');
		zeilen[zeilen.length - 1] = zeile;
		const eigene = !istListe(node) ? '' : folgt ? node.attrs.marke : marke(node, davor, davorMarke);
		const wortgleich =
			nummer >= 0 && (!eigene || eigene === node.attrs.marke) && !(i < doc.childCount - 1 && offenerZaun(bloecke[nummer].quelle));
		// Ein `---` ganz oben würde als Kopfbereich gelesen.
		if (!text && nummer !== 0 && node.type.name === 'linie') haenge('***');
		else haenge(wortgleich ? bloecke[nummer].quelle : block(node, umgebung, eigene));
		davor = node;
		davorMarke = eigene;
		platzDavor = platz;
	});
	if (davor) haenge(platzDavor >= 0 && platzDavor === bloecke.length - 1 ? bloecke[platzDavor].luecke : '\n');
	return { text, zeilen };
}
