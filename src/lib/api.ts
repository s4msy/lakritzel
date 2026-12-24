import { alsUrl } from './pfade.ts';
import type { ExportStatus, Fassung, SpeicherErgebnis, SyncStatus, Vorlage } from './typen.ts';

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
			headers: daten === undefined || formular ? {} : { 'Content-Type': 'application/json' },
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
	verzeichnis: () => ruf<Record<string, string>>('/api/notes/hashes', 'GET', undefined, { frist: 30_000 }),
	mehrereLesen: (pfade: string[]) =>
		ruf<(Fassung & { pfad: string })[]>('/api/notes', 'POST', { pfade }, { frist: 60_000 }),
	lesen: (pfad: string, frist = 20_000) => ruf<Fassung>(note(pfad), 'GET', undefined, { frist }),
	speichern: (pfad: string, inhalt: string, basis: string | null, basisInhalt?: string, keepalive = false) =>
		ruf<SpeicherErgebnis>(note(pfad), 'PUT', { inhalt, basis, basisInhalt }, { keepalive, frist: 30_000 }),
	umbenennen: (pfad: string, nach: string) => ruf<{ pfad: string }>(note(pfad), 'PATCH', { nach }),
	loeschen: (pfad: string) => ruf<object>(note(pfad), 'DELETE'),
	status: () => ruf<SyncStatus>('/api/status', 'GET', undefined, { frist: 8_000 }),
	quittieren: () => ruf<SyncStatus>('/api/status', 'DELETE'),
	abgleichen: () => ruf<SyncStatus>('/api/sync', 'POST'),
	vorlagen: () => ruf<Vorlage[]>('/api/templates'),
	vorlageAusGit: (url: string) => ruf<{ id: string }>('/api/templates', 'POST', { url }),
	vorlageAusZip: (zip: File) => {
		const daten = new FormData();
		daten.set('zip', zip);
		return ruf<{ id: string }>('/api/templates', 'POST', daten);
	},
	vorlageEntfernen: (id: string) => ruf<object>(`/api/templates/${id}`, 'DELETE'),
	bildHochladen: (bild: File) => {
		const daten = new FormData();
		daten.set('bild', bild);
		return ruf<{ pfad: string }>('/api/images', 'POST', daten);
	},
	exportStatus: (pfad: string) => ruf<ExportStatus>(`/api/export/${alsUrl(pfad)}`),
	exportUrl: (pfad: string, format: 'pdf' | 'tex') => `/api/export/${alsUrl(pfad)}?format=${format}`,
	exportBauen: (pfad: string, format: 'pdf' | 'tex') => ruf<void>(`/api/export/${alsUrl(pfad)}?format=${format}`, 'GET', undefined, { datei: true })
};
