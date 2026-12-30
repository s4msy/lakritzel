import { gleicheAnschrift, nameVon } from '#lib/adressen.ts';
import { BILDORDNER, VERWEISE } from '#lib/constants.ts';
import { enthalten } from '#lib/enthalten.ts';
import { genannt } from '#lib/genannt.ts';
import { hakenVereinen } from '#lib/haken.ts';
import { bildname, pruefeNotizPfad } from '#lib/pfade.ts';
import { MINUTE } from '#lib/takt.ts';
import type { Adressbuch, Fassung, Serverstand, SpeicherErgebnis } from '#lib/typen.ts';
import { ordnerVon, verweiseAnpassen, wegeAnpassen } from '#lib/verknuepfung.ts';
import { ApiFehler, type api as Original } from '../../../src/lib/api.ts';
import { gitAbgleich } from './abgleich.ts';
import { KernFehler, ruf as kernruf } from './bruecke.ts';

export { ApiFehler, ohneVerbindung } from '../../../src/lib/api.ts';

/** So lange nach der letzten Änderung folgen Commit und Push. */
const SAMMELN = 20_000;
/** So oft wird nachgesehen, ob andere Geräte etwas geändert haben. */
const NACHSEHEN = 5 * MINUTE;

const STATUS = { fehlt: 404, belegt: 409, ungueltig: 400, zugang: 400, netz: 400, sonst: 500 };

async function ruf<T = object>(methode: string, daten?: object): Promise<T> {
	try {
		return await kernruf<T>(methode, daten);
	} catch (e) {
		// Status 0 hieße für die Oberfläche „offline“. Die Dateien liegen aber immer hier.
		throw e instanceof KernFehler ? new ApiFehler(STATUS[e.art] ?? 500, e.message) : e;
	}
}

/* ---------- Abgleich mit Git ---------- */

let stand: Serverstand = { zustand: 'offen', remote: true, stand: '', letzter: null, fehler: null, konflikte: [], geteilt: {} };
let zuletzt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let lauf: Promise<Serverstand> | null = null;
/** Zählt Änderungen. Kam während eines Laufs eine dazu, ist danach noch etwas offen. */
let aenderungen = 0;

const kopf = async () => (await ruf<{ kopf: string }>('stand')).kopf;

function geaendert() {
	aenderungen++;
	clearTimeout(timer);
	timer = setTimeout(() => void abgleichen(), SAMMELN);
	if (stand.zustand === 'aktuell') stand = { ...stand, zustand: 'offen' };
}

/** Wirft nie, der Ausgang steht im Stand. */
export function abgleichen(): Promise<Serverstand> {
	clearTimeout(timer);
	return (lauf ??= (async () => {
		const vorher = aenderungen;
		stand = { ...stand, zustand: 'laeuft' };
		zuletzt = Date.now();
		try {
			const { kopien } = await gitAbgleich(kernruf);
			const konflikte = [...new Set([...stand.konflikte, ...kopien.filter((k) => /\.md$/i.test(k))])].slice(-20);
			stand = { ...stand, zustand: 'aktuell', fehler: null, letzter: new Date().toISOString(), konflikte };
		} catch (e) {
			// Ohne Netz ist nichts kaputt, es wartet nur.
			const wartet = e instanceof KernFehler && e.art === 'netz';
			stand = { ...stand, zustand: wartet ? 'offen' : 'fehler', fehler: wartet ? null : (e as Error).message };
		}
		stand = { ...stand, stand: await kopf().catch(() => stand.stand) };
		if (vorher !== aenderungen) geaendert();
		return stand;
	})().finally(() => (lauf = null)));
}

/** Vor dem Wegwischen der App noch schnell abliefern, was wartet. */
export const wegwischen = () => void (stand.zustand === 'offen' && abgleichen());

/** Nach dem Trennen beginnt alles von vorn. */
export function vergessen() {
	clearTimeout(timer);
	stand = { ...stand, zustand: 'offen', stand: '', letzter: null, fehler: null, konflikte: [] };
	zuletzt = 0;
}

async function status(): Promise<Serverstand> {
	if (!stand.stand) stand = { ...stand, stand: await kopf() };
	if (!lauf && zuletzt && Date.now() - zuletzt > NACHSEHEN) void abgleichen();
	return stand;
}

/* ---------- Notizen ---------- */

const lesen = async (pfad: string): Promise<Fassung> => {
	const { inhalt, hash } = await ruf<Fassung>('lesen', { pfad });
	return { inhalt, hash };
};

const schreiben = (pfad: string, inhalt: string, erwartet: string | null) =>
	ruf<{ hash: string; da: Fassung | null }>('schreiben', { pfad, inhalt, erwartet });

/** Gegenstück zu Ablage.speichern auf dem Server. Der Abgleich kann die Datei geändert haben, während jemand schrieb. */
async function speichern(pfad: string, inhalt: string, basis: string | null, basisInhalt?: string): Promise<SpeicherErgebnis> {
	const p = pruefeNotizPfad(pfad);
	const { hash, da } = await schreiben(p, inhalt, basis);
	geaendert();
	if (!da) return { pfad: p, hash, konflikt: false };
	if (basis === null) throw new ApiFehler(409, 'Diese Notiz gibt es schon');
	for (let dort: Fassung = da; ; ) {
		if (basisInhalt !== undefined) {
			const { text } = await ruf<{ text: string | null }>('verschmelzen', { da: dort.inhalt, basis: basisInhalt, neu: inhalt });
			const beides = text ?? hakenVereinen(dort.inhalt, basisInhalt, inhalt);
			if (beides !== null) {
				const r = await schreiben(p, beides, dort.hash);
				if (!r.da) return { pfad: p, hash, konflikt: false, zusammengefuehrt: { inhalt: beides, hash: r.hash } };
				dort = r.da;
				continue;
			}
		}
		// Eine Kopie ist nur nötig, wenn sonst Text verloren ginge.
		if (enthalten(inhalt, dort.inhalt)) return { pfad: p, hash, konflikt: false, zusammengefuehrt: { inhalt: dort.inhalt, hash: dort.hash } };
		const kopie = (await ruf<{ pfad: string }>('kopie', { pfad: p, inhalt })).pfad;
		stand = { ...stand, konflikte: [...new Set([...stand.konflikte, kopie])].slice(-20) };
		return { pfad: kopie, hash, konflikt: true };
	}
}

async function mehrereLesen(pfade: string[]) {
	return (await ruf<{ notizen: (Fassung & { pfad: string })[] }>('mehrereLesen', { pfade })).notizen;
}

const verzeichnis = async () => (await ruf<{ hashes: Record<string, string> }>('verzeichnis')).hashes;

async function umbenennen(von: string, nach: string): Promise<{ pfad: string }> {
	const [alt, neu] = [pruefeNotizPfad(von), pruefeNotizPfad(nach)];
	await ruf('umbenennen', { pfad: alt, nach: neu });
	// Links in anderen Notizen sollen weiter hierher führen.
	for (const { pfad: p, inhalt, hash } of await mehrereLesen(Object.keys(await verzeichnis()))) {
		const angepasst = p === neu ? wegeAnpassen(inhalt, alt, neu) : verweiseAnpassen(inhalt, p, p, alt, neu);
		if (angepasst !== inhalt) await schreiben(p, angepasst, hash);
	}
	await ruf('festhalten', { betreff: `${VERWEISE}${neu}` });
	stand = { ...stand, konflikte: stand.konflikte.filter((k) => k !== alt) };
	geaendert();
	return { pfad: neu };
}

/** Hochgeladene Bilder, die der Text nennt, neben der Notiz oder ab der obersten Ebene gesucht */
export function bilderIn(pfad: string, inhalt: string): string[] {
	const alle = new Set<string>();
	for (const [name] of genannt(inhalt)) {
		if (/^[a-z][a-z0-9+.-]*:|^[/#]/i.test(name)) continue;
		for (const heim of [ordnerVon(pfad), '']) {
			const weg: string[] = [];
			for (const t of `${heim}/${name}`.split('/')) {
				if (t === '..') weg.pop();
				else if (t && t !== '.') weg.push(t);
			}
			const p = weg.join('/');
			if (p.startsWith(`${BILDORDNER}/`) && /\.(?:png|jpe?g)$/i.test(p)) alle.add(p);
		}
	}
	return [...alle];
}

async function loeschen(pfad: string): Promise<object> {
	const { inhalt } = await lesen(pfad);
	await ruf('loeschen', { pfad, bilder: bilderIn(pfad, inhalt) });
	stand = { ...stand, konflikte: stand.konflikte.filter((k) => k !== pfad) };
	geaendert();
	return {};
}

async function bildHochladen(bild: File): Promise<{ pfad: string }> {
	if (bild.type !== 'image/png' && bild.type !== 'image/jpeg') throw new ApiFehler(400, 'Nur PNG und JPG lassen sich ablegen');
	const url = await new Promise<string>((ok, fehler) => {
		const leser = new FileReader();
		leser.onload = () => ok(leser.result as string);
		leser.onerror = () => fehler(leser.error);
		leser.readAsDataURL(bild);
	});
	const pfad = `${BILDORDNER}/${bildname(bild.name)}.${bild.type === 'image/png' ? 'png' : 'jpg'}`;
	const r = await ruf<{ pfad: string }>('bild', { pfad, daten: url.slice(url.indexOf(',') + 1) });
	geaendert();
	return r;
}

/* ---------- Adressbuch ---------- */

/** Es liegt nur auf diesem Gerät. Das Fach füllt buch.svelte.ts mit dem, was die Aufrufe hier zurückgeben. */
function adressbuch(): Adressbuch {
	try {
		const d = JSON.parse(localStorage.getItem('adressbuch') ?? '');
		if (Array.isArray(d.adressen)) return { absender: d.absender ?? null, adressen: d.adressen, schrift: d.schrift ?? null };
	} catch {
		// noch leer
	}
	return { absender: null, adressen: [], schrift: null };
}

const sortiert = (d: Adressbuch): Adressbuch => ({
	...d,
	adressen: [...d.adressen].sort((a, b) => nameVon(a).localeCompare(nameVon(b), 'de', { numeric: true }))
});

/** Was hier fehlt, gibt es ohne Server nicht. Die Oberfläche bietet es in der App nicht an. */
export const api = {
	verzeichnis,
	mehrereLesen,
	lesen,
	speichern,
	umbenennen,
	loeschen,
	bildHochladen,
	status,
	abgleichen,
	quittieren: async () => (stand = { ...stand, konflikte: [] }),
	stoerung: async (meldung) => {
		console.warn(meldung);
		return {};
	},
	adressbuch: async () => adressbuch(),
	absenderSpeichern: async (absender) => ({ ...adressbuch(), absender: Object.values(absender).some(Boolean) ? absender : null }),
	schriftMerken: async (schrift) => ({ ...adressbuch(), schrift }),
	adresseNeu: async (neu) => {
		const d = adressbuch();
		const da = d.adressen.find((a) => gleicheAnschrift(a.anschrift, neu.anschrift));
		if (da) return { ...d, adressen: d.adressen.map((a) => (a === da ? { ...a, anrede: neu.anrede || a.anrede } : a)) };
		return sortiert({ ...d, adressen: [...d.adressen, { id: crypto.randomUUID(), ...neu }] });
	},
	adresseAendern: async (neu) => {
		const d = adressbuch();
		return sortiert({ ...d, adressen: d.adressen.map((a) => (a.id === neu.id ? neu : a)) });
	},
	adresseLoeschen: async (id) => {
		const d = adressbuch();
		return { ...d, adressen: d.adressen.filter((a) => a.id !== id) };
	}
} satisfies Partial<typeof Original>;
