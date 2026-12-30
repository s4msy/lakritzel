import { gleicheAnschrift, nameVon } from '#lib/adressen.ts';
import { BILDORDNER, VERWEISE } from '#lib/constants.ts';
import { enthalten } from '#lib/enthalten.ts';
import { genannt } from '#lib/genannt.ts';
import { hakenVereinen } from '#lib/haken.ts';
import { bilderVon, bildUmbenennen, type Eintrag, fassungenVon, geloeschteVon } from '#lib/historie.ts';
import { alsUrl, bildname, pruefeNotizPfad } from '#lib/pfade.ts';
import { MINUTE } from '#lib/takt.ts';
import type { Adressbuch, Altfassung, Bescheid, ExportStatus, Fassung, Freigabe, Serverstand, SpeicherErgebnis, Vorlage, Vorschlag } from '#lib/typen.ts';
import { ordnerVon, verweiseAnpassen, wegeAnpassen } from '#lib/verknuepfung.ts';
import { ApiFehler, type api as Original } from '../../../src/lib/api.ts';
import { gitAbgleich } from './abgleich.ts';
import { dateiOeffnen, KernFehler, ruf as kernruf } from './bruecke.ts';
import { server } from './verbunden.ts';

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
			// Zieht der Server gleich nach, stimmen dort auch die Links für Gäste.
			void gaesteAnsehen('POST');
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
	historie = { kopf: '', log: [] };
	stand = { ...stand, zustand: 'offen', stand: '', letzter: null, fehler: null, konflikte: [] };
	zuletzt = 0;
}

async function status(): Promise<Serverstand> {
	if (!stand.stand) stand = { ...stand, stand: await kopf() };
	if (server.adresse && Date.now() - gefragt > GAESTE) void gaesteAnsehen('GET');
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

/** Legt ein Bild im Repo ab. Der Pfad kann eine Nummer bekommen, wenn dort schon ein anderes liegt. */
export async function bildAblegen(wunsch: string, bild: Blob): Promise<string> {
	const url = await new Promise<string>((ok, fehler) => {
		const leser = new FileReader();
		leser.onload = () => ok(leser.result as string);
		leser.onerror = () => fehler(leser.error);
		leser.readAsDataURL(bild);
	});
	const { pfad } = await ruf<{ pfad: string }>('bild', { pfad: wunsch, daten: url.slice(url.indexOf(',') + 1) });
	geaendert();
	return pfad;
}

async function bildHochladen(bild: File): Promise<{ pfad: string }> {
	if (bild.type !== 'image/png' && bild.type !== 'image/jpeg') throw new ApiFehler(400, 'Nur PNG und JPG lassen sich ablegen');
	return { pfad: await bildAblegen(`${BILDORDNER}/${bildname(bild.name)}.${bild.type === 'image/png' ? 'png' : 'jpg'}`, bild) };
}

/* ---------- Frühere Fassungen und Papierkorb, Gegenstück zu src/lib/server/ablage.ts ---------- */

/** So heißt Lakritzel in seinen eigenen Commits (Ablage.java, ICH). */
const ICH = 'Lakritzel <lakritzel@localhost>';

let historie: { kopf: string; log: Eintrag[] } = { kopf: '', log: [] };

/** Die Historie samt allem, was bis eben geschrieben wurde */
async function log(): Promise<Eintrag[]> {
	const neu = await ruf<{ kopf: string; log: Eintrag[] | null }>('historie', { bekannt: historie.kopf || null });
	if (neu.log) historie = { kopf: neu.kopf, log: neu.log };
	return historie.log;
}

/** Name, unter dem Git einen Text ablegt */
async function blobHash(text: string): Promise<string> {
	const daten = new TextEncoder().encode(text);
	const kopf = new TextEncoder().encode(`blob ${daten.length}\0`);
	const alles = new Uint8Array(kopf.length + daten.length);
	alles.set(kopf);
	alles.set(daten, kopf.length);
	return [...new Uint8Array(await crypto.subtle.digest('SHA-1', alles))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function fassungen(pfad: string): Promise<Altfassung[]> {
	const alle = await log();
	return fassungenVon(alle, pfad, await blobHash((await lesen(pfad)).inhalt), ICH);
}

async function geloeschte(): Promise<Altfassung[]> {
	const alle = await log();
	return geloeschteVon(alle, Object.keys(await verzeichnis()), ICH).filter((f) => {
		try {
			return pruefeNotizPfad(f.pfad) === f.pfad;
		} catch {
			return false;
		}
	});
}

/** Die Wege zu den Bildern passen zum heutigen Ort. */
async function alteFassung(pfad: string, f: Altfassung): Promise<{ inhalt: string }> {
	const { inhalt } = await ruf<{ inhalt: string }>('alteNotiz', { commit: f.commit, pfad: f.pfad });
	return { inhalt: wegeAnpassen(inhalt, f.pfad, pfad) };
}

/** Legt fehlende Bilder einer früheren Fassung wieder ab. Liefert den Text, in dem ihre Namen stimmen. */
async function bilderHolen(pfad: string, commit: string, inhalt: string): Promise<string> {
	const { pfade } = await ruf<{ pfade: string[] }>('alteDateien', { commit, ordner: BILDORDNER });
	let text = inhalt;
	for (const [name, datei] of bilderVon(pfad, inhalt, new Set(pfade))) {
		const jetzt = (await ruf<{ pfad: string }>('altesBild', { commit, pfad: datei })).pfad;
		// Unter dem Namen liegt inzwischen ein anderes Bild.
		if (jetzt !== datei) text = bildUmbenennen(text, name, name.replace(/[^/]*$/, jetzt.slice(jetzt.lastIndexOf('/') + 1)));
	}
	return text;
}

/** Der jetzige Stand kommt in die Historie, die Bilder kommen zurück. Den Text setzt der Editor ein. */
async function fassungHolen(pfad: string, f: Altfassung): Promise<{ inhalt: string }> {
	const { inhalt } = await alteFassung(pfad, f);
	await ruf('festhalten');
	const text = await bilderHolen(pfad, f.commit, inhalt);
	geaendert();
	return { inhalt: text };
}

async function wiederherstellen(f: Altfassung): Promise<{ pfad: string }> {
	const { pfad, commit } = f;
	if (pfad in (await verzeichnis())) throw new ApiFehler(409, 'Unter diesem Namen gibt es schon wieder eine Notiz');
	const { inhalt } = await alteFassung(pfad, f);
	await ruf('festhalten');
	const { da } = await schreiben(pfad, await bilderHolen(pfad, commit, inhalt), null);
	if (da) throw new ApiFehler(409, 'Unter diesem Namen gibt es schon wieder eine Notiz');
	await ruf('festhalten', { betreff: `Zurückgeholt: ${pfad}` });
	geaendert();
	return { pfad };
}

/* ---------- Eigener Lakritzel-Server, wenn einer verbunden ist ---------- */

/** So oft wird gefragt, ob Gäste etwas vorschlagen. */
const GAESTE = MINUTE;
let gefragt = 0;

async function rufServer<T = object>(methode: string, pfad: string, daten?: unknown): Promise<T> {
	const r = await ruf<{ status: number; json: boolean; daten: T & { meldung?: string } }>('server', { methode, pfad, daten });
	if (r.status < 300 && r.json) return r.daten;
	// 401 hieße für die Oberfläche: neu anmelden. Das gibt es in der App nicht.
	throw new ApiFehler(r.status === 401 || r.status < 400 ? 400 : r.status, r.daten?.meldung ?? 'Der Lakritzel-Server hat unerwartet geantwortet.');
}

/** Merkt sich, was die Gäste tun, und holt, was der Server geändert hat. Fehlt der Server gerade, bleibt es beim letzten Stand. */
async function gaesteAnsehen(methode: 'GET' | 'POST') {
	if (!server.adresse) return void (stand = { ...stand, geteilt: {} });
	gefragt = Date.now();
	const dort = await rufServer<Serverstand>(methode, methode === 'GET' ? '/api/status' : '/api/sync').catch(() => null);
	if (dort) stand = { ...stand, geteilt: dort.geteilt };
}

/** Der Server kennt nur, was in Git steht. Vor PDF und Teilen muss die Notiz deshalb erst dorthin. */
async function zumServer(pfad?: string) {
	const hier = await abgleichen();
	if (hier.zustand !== 'aktuell') throw new ApiFehler(500, hier.fehler ?? 'Dafür brauchst du Netz: Die Notiz muss erst zum Git-Server.');
	const dort = await rufServer<Serverstand>('POST', '/api/sync');
	stand = { ...stand, geteilt: dort.geteilt };
	if (dort.zustand === 'fehler') throw new ApiFehler(500, `Der Lakritzel-Server kann nicht mit Git abgleichen.\n${dort.fehler}`);
	if (pfad === undefined) return;
	const da = await rufServer<Fassung>('GET', `/api/note/${alsUrl(pfad)}`).catch((e) => {
		if (e instanceof ApiFehler && e.status === 404) return null;
		throw e;
	});
	if (da?.hash !== (await lesen(pfad)).hash) throw new ApiFehler(500, 'Auf dem Lakritzel-Server steht diese Notiz nicht im selben Stand. Benutzt er dasselbe Git-Repo?');
}

/** Ergebnis des letzten Exports. Es gilt, solange sich der Text nicht ändert. */
let exportiert: { pfad: string; hash: string; status: ExportStatus } | null = null;

async function exportBauen(pfad: string, format: 'pdf' | 'tex') {
	await zumServer(pfad);
	const { hash } = await lesen(pfad);
	const url = `/api/export/${alsUrl(pfad)}`;
	const name = pfad.slice(pfad.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	try {
		// Gesetzt wird beim Abholen. Das dauert ein paar Sekunden.
		await dateiOeffnen(`${url}?format=${format}`, name, format);
	} catch (e) {
		throw e instanceof KernFehler ? new ApiFehler(500, e.message) : e;
	}
	exportiert = { pfad, hash, status: await rufServer<ExportStatus>('GET', url) };
}

async function exportStatus(pfad: string): Promise<ExportStatus> {
	const gilt = exportiert?.pfad === pfad && exportiert.hash === (await lesen(pfad)).hash;
	return gilt ? exportiert!.status : { zustand: 'fehlt', meldung: null };
}

async function vorschlagEntscheiden(id: string, nr: number, art: Bescheid['art'], v: Vorschlag) {
	await rufServer('POST', `/api/shares/${id}/guests/${nr}`, { art, alt: v.alt.hash, neu: v.neu.hash });
	// Der Server hat den Text geändert. Er muss über Git hierher.
	await zumServer();
	await abgleichen();
	return {};
}

/* ---------- Adressbuch ---------- */

/** Ohne Server liegt es nur auf diesem Gerät. Das Fach füllt buch.svelte.ts mit dem, was die Aufrufe hier zurückgeben. */
function lokalesBuch(): Adressbuch {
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

/** Mit Server gilt dessen Adressbuch. Die gemerkte Schrift bleibt Sache des Geräts. */
async function buchRuf(methode: string, pfad: string, daten: unknown, hier: (d: Adressbuch) => Adressbuch): Promise<Adressbuch> {
	const d = lokalesBuch();
	if (!server.adresse) return hier(d);
	const dort = await rufServer<Adressbuch>(methode, `/api/addresses${pfad}`, daten);
	return { ...dort, schrift: d.schrift ?? dort.schrift };
}

/** Bringt nach dem Verbinden auf den Server, was hier schon im Adressbuch steht. */
export async function buchHochladen() {
	const d = lokalesBuch();
	const dort = await rufServer<Adressbuch>('GET', '/api/addresses');
	if (d.absender && !dort.absender) await rufServer('PUT', '/api/addresses', d.absender);
	for (const { id: _, ...a } of d.adressen) await rufServer('POST', '/api/addresses', a);
}

/** Was hier fehlt, bietet die Oberfläche in der App nicht an. */
export const api = {
	verzeichnis,
	mehrereLesen,
	lesen,
	speichern,
	umbenennen,
	loeschen,
	bildHochladen,
	fassungen,
	alteFassung,
	fassungHolen,
	alteDateien: (commit) => `/alt/${commit}/`,
	geloeschte,
	wiederherstellen,
	status,
	abgleichen,
	quittieren: async () => (stand = { ...stand, konflikte: [] }),
	stoerung: async (meldung) => {
		console.warn(meldung);
		return {};
	},
	ordnerLesen: async () => {
		const { zu } = await ruf<{ zu: string[] | null }>('ordner');
		return zu && { zu, geraet: '' };
	},
	ordnerMerken: ({ zu }) => ruf('ordnerMerken', { zu }),
	// Ohne Netz gilt das zuletzt geholte.
	adressbuch: () => buchRuf('GET', '', undefined, (d) => d).catch(lokalesBuch),
	absenderSpeichern: (absender) => buchRuf('PUT', '', absender, (d) => ({ ...d, absender: Object.values(absender).some(Boolean) ? absender : null })),
	schriftMerken: async (schrift) => ({ ...lokalesBuch(), schrift }),
	adresseNeu: (neu) =>
		buchRuf('POST', '', neu, (d) => {
			const da = d.adressen.find((a) => gleicheAnschrift(a.anschrift, neu.anschrift));
			if (da) return { ...d, adressen: d.adressen.map((a) => (a === da ? { ...a, anrede: neu.anrede || a.anrede } : a)) };
			return sortiert({ ...d, adressen: [...d.adressen, { id: crypto.randomUUID(), ...neu }] });
		}),
	adresseAendern: ({ id, ...a }) => buchRuf('PUT', `/${id}`, a, (d) => sortiert({ ...d, adressen: d.adressen.map((x) => (x.id === id ? { id, ...a } : x)) })),
	adresseLoeschen: (id) => buchRuf('DELETE', `/${id}`, undefined, (d) => ({ ...d, adressen: d.adressen.filter((a) => a.id !== id) })),
	vorlagen: () => rufServer<Vorlage[]>('GET', '/api/templates'),
	vorschau: (id) => `/server/api/templates/${id}/preview`,
	exportStatus,
	exportBauen,
	freigaben: (pfad) => rufServer<Freigabe[]>('GET', `/api/shares?note=${encodeURIComponent(pfad)}`),
	freigeben: async (pfad, recht, tage) => {
		await zumServer(pfad);
		return rufServer<Freigabe[]>('POST', '/api/shares', { pfad, recht, tage });
	},
	freigabeBeenden: (id) => rufServer('DELETE', `/api/shares/${id}`),
	vorschlag: async (id, nr) => {
		await zumServer();
		return rufServer<Vorschlag | null>('GET', `/api/shares/${id}/guests/${nr}`);
	},
	vorschlagEntscheiden
} satisfies Partial<typeof Original>;
