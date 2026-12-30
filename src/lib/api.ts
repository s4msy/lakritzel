import type {
	AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON
} from '@simplewebauthn/browser';
import { alsUrl } from './pfade.ts';
import type { Folie } from './folien.ts';
import type {
	Absender, Adressbuch, Adresse, Altfassung, Bescheid, ExportStatus, Fassung, Freigabe, Gastnotiz, GastSync, GastSyncErgebnis, Klappstand, Recht, Serverstand, SpeicherErgebnis, Vorlage, Vorschlag
} from './typen.ts';

export class ApiFehler extends Error {
	constructor(
		readonly status: number,
		meldung: string
	) {
		super(meldung);
	}
}

/** Keine Verbindung, oder nur ein Proxy antwortet, weil Lakritzel selbst nicht läuft. */
export const ohneVerbindung = (e: unknown) => e instanceof ApiFehler && [0, 502, 503, 504].includes(e.status);

interface Rufoptionen {
	/** Soll den Aufruf zu Ende bringen, auch wenn die Seite verschwindet. */
	keepalive?: boolean;
	/** Am Rand des Funklochs hängt ein Aufruf sonst minutenlang. */
	frist?: number;
	/** Die Antwort ist eine Datei und wird nicht gebraucht. */
	datei?: boolean;
	kopf?: Record<string, string>;
}

/** Mehr nimmt der Browser bei keepalive nicht an. */
const KEEPALIVE_MAX = 60_000;

async function ruf<T>(url: string, methode = 'GET', daten?: unknown, o: Rufoptionen = {}): Promise<T> {
	const formular = daten instanceof FormData;
	const body = daten === undefined ? undefined : formular ? daten : JSON.stringify(daten);
	const klein = typeof body === 'string' && new TextEncoder().encode(body).length < KEEPALIVE_MAX;
	try {
		const r = await fetch(url, {
			method: methode,
			keepalive: !!o.keepalive && klein,
			headers: { ...o.kopf, ...(daten === undefined || formular ? {} : { 'Content-Type': 'application/json' }) },
			body,
			signal: o.frist ? AbortSignal.timeout(o.frist) : undefined
		});
		if (r.ok) {
			if (o.datei) return undefined as T;
			// Anmeldeseiten in Hotels und Zügen antworten mit HTML.
			if (!r.headers.get('Content-Type')?.includes('json')) throw new Error('Unerwartete Antwort');
			return await r.json();
		}
		const d = await r.json().catch(() => null);
		throw new ApiFehler(r.status, d?.meldung ?? d?.message ?? `Fehler ${r.status}`);
	} catch (e) {
		if (e instanceof ApiFehler) throw e;
		throw new ApiFehler(0, 'Der Server ist nicht erreichbar.');
	}
}

const note = (pfad: string) => `/api/note/${alsUrl(pfad)}`;

export const api = {
	passkeyAufgabe: () => ruf<PublicKeyCredentialRequestOptionsJSON>('/login/passkey'),
	passkeyAnmelden: (antwort: AuthenticationResponseJSON) => ruf<{ name: string }>('/login/passkey', 'POST', antwort),
	passkeyNeu: () => ruf<PublicKeyCredentialCreationOptionsJSON>('/api/passkeys', 'POST'),
	passkeySpeichern: (name: string, antwort: RegistrationResponseJSON) => ruf<{ ok: true }>('/api/passkeys', 'PUT', { name, antwort }),
	verzeichnis: () => ruf<Record<string, string>>('/api/notes/hashes', 'GET', undefined, { frist: 30_000 }),
	mehrereLesen: (pfade: string[]) =>
		ruf<(Fassung & { pfad: string })[]>('/api/notes', 'POST', { pfade }, { frist: 60_000 }),
	lesen: (pfad: string, frist = 20_000) => ruf<Fassung>(note(pfad), 'GET', undefined, { frist }),
	speichern: (pfad: string, inhalt: string, basis: string | null, basisInhalt?: string, keepalive = false) =>
		ruf<SpeicherErgebnis>(note(pfad), 'PUT', { inhalt, basis, basisInhalt }, { keepalive, frist: 30_000 }),
	umbenennen: (pfad: string, nach: string) => ruf<{ pfad: string }>(note(pfad), 'PATCH', { nach }),
	loeschen: (pfad: string) => ruf<object>(note(pfad), 'DELETE'),
	fassungen: (pfad: string) => ruf<Altfassung[]>(`/api/history/${alsUrl(pfad)}`),
	alteFassung: (pfad: string, f: Altfassung) =>
		ruf<{ inhalt: string }>(`/api/versions/${f.commit}/note/${alsUrl(pfad)}?as=${encodeURIComponent(f.pfad)}`),
	/** Bringt die Bilder zurück und liefert den Text, der in die Notiz gehört. */
	fassungHolen: (pfad: string, f: Altfassung) =>
		ruf<{ inhalt: string }>(`/api/versions/${f.commit}/note/${alsUrl(pfad)}?as=${encodeURIComponent(f.pfad)}`, 'POST'),
	alteDateien: (commit: string) => `/api/versions/${commit}/files/`,
	geloeschte: () => ruf<Altfassung[]>('/api/trash'),
	wiederherstellen: ({ pfad, commit }: Altfassung) => ruf<{ pfad: string }>('/api/trash', 'POST', { pfad, commit }),
	status: () => ruf<Serverstand>('/api/status', 'GET', undefined, { frist: 8_000 }),
	quittieren: () => ruf<Serverstand>('/api/status', 'DELETE'),
	/** Schreibt eine Störung aus dem Browser ins Protokoll des Servers. */
	stoerung: (meldung: string) => ruf<object>('/api/report', 'POST', { meldung }, { frist: 8_000, keepalive: true }),
	abgleichen: () => ruf<Serverstand>('/api/sync', 'POST'),
	vorlagen: () => ruf<Vorlage[]>('/api/templates'),
	vorschau: (id: string) => `/api/templates/${id}/preview`,
	vorlageAusGit: (url: string) => ruf<{ id: string }>('/api/templates', 'POST', { url }),
	vorlageAusZip: (zip: File) => {
		const daten = new FormData();
		daten.set('zip', zip);
		return ruf<{ id: string }>('/api/templates', 'POST', daten);
	},
	vorlageEntfernen: (id: string) => ruf<object>(`/api/templates/${id}`, 'DELETE'),
	bildHochladen: (bild: File, frist?: number) => {
		const daten = new FormData();
		daten.set('bild', bild);
		return ruf<{ pfad: string }>('/api/images', 'POST', daten, { frist });
	},
	exportStatus: (pfad: string) => ruf<ExportStatus>(`/api/export/${alsUrl(pfad)}`),
	exportUrl: (pfad: string, format: 'pdf' | 'tex') => `/api/export/${alsUrl(pfad)}?format=${format}`,
	exportBauen: (pfad: string, format: 'pdf' | 'tex') => ruf<void>(`/api/export/${alsUrl(pfad)}?format=${format}`, 'GET', undefined, { datei: true }),
	/** Zugeklappte Ordner der Notizliste. `null`: noch nie gemerkt */
	ordnerLesen: async () => (await ruf<{ stand: Klappstand | null }>('/api/folders', 'GET', undefined, { frist: 8_000 })).stand,
	ordnerMerken: (k: Klappstand) => ruf<object>('/api/folders', 'PUT', k, { keepalive: true, frist: 8_000 }),
	adressbuch: () => ruf<Adressbuch>('/api/addresses', 'GET', undefined, { frist: 8_000 }),
	absenderSpeichern: (a: Absender) => ruf<Adressbuch>('/api/addresses', 'PUT', a),
	schriftMerken: (schrift: string | null) => ruf<Adressbuch>('/api/addresses', 'PATCH', { schrift }),
	adresseNeu: (a: Omit<Adresse, 'id'>) => ruf<Adressbuch>('/api/addresses', 'POST', a),
	adresseAendern: ({ id, ...a }: Adresse) => ruf<Adressbuch>(`/api/addresses/${id}`, 'PUT', a),
	adresseLoeschen: (id: string) => ruf<Adressbuch>(`/api/addresses/${id}`, 'DELETE'),
	freigaben: (pfad: string) => ruf<Freigabe[]>(`/api/shares?note=${encodeURIComponent(pfad)}`),
	freigeben: (pfad: string, recht: Recht, tage: number | null) => ruf<Freigabe[]>('/api/shares', 'POST', { pfad, recht, tage }),
	freigabeBeenden: (id: string) => ruf<object>(`/api/shares/${id}`, 'DELETE'),
	vorschlag: (id: string, nr: number) => ruf<Vorschlag | null>(`/api/shares/${id}/guests/${nr}`),
	vorschlagEntscheiden: (id: string, nr: number, art: Bescheid['art'], v: Vorschlag) =>
		ruf<object>(`/api/shares/${id}/guests/${nr}`, 'POST', { art, alt: v.alt.hash, neu: v.neu.hash })
};

/** Das Token gehört in den Kopf, nie in die Adresse. Adressen stehen in Protokollen. */
const link = (token: string) => ({ 'X-Link': token });

/** Was ein Gast mit seinem Link darf */
export const gastApi = {
	/** Hierfür gilt ein Cookie, das `ansehen` und `folien` mitbringen. */
	dateien: (id: string) => `/api/guest/files/${id}/`,
	ansehen: (token: string, schluessel: string, bekannt = '') =>
		ruf<Gastnotiz>(`/api/guest?hash=${bekannt}`, 'GET', undefined, { kopf: { ...link(token), 'X-Gast': schluessel }, frist: 20_000 }),
	folien: (token: string, bekannt = '') =>
		ruf<{ titel: string; recht: Recht; hash: string; folien?: Folie[] }>(`/api/guest/slides?hash=${bekannt}`, 'GET', undefined, { kopf: link(token), frist: 20_000 }),
	abgleichen: (token: string, daten: GastSync) => ruf<GastSyncErgebnis>('/api/guest', 'POST', daten, { kopf: link(token), frist: 60_000 })
};
