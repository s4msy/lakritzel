import { alsUrl } from './markdown.ts';
import type { ExportStatus, SpeicherErgebnis, SyncStatus, Vorlage } from './typen.ts';

export class ApiFehler extends Error {
	constructor(
		readonly status: number,
		meldung: string
	) {
		super(meldung);
	}
}

async function ruf<T>(url: string, methode = 'GET', daten?: unknown, keepalive = false): Promise<T> {
	let r: Response;
	try {
		r = await fetch(url, {
			method: methode,
			keepalive,
			headers: daten === undefined || daten instanceof FormData ? {} : { 'Content-Type': 'application/json' },
			body: daten === undefined ? undefined : daten instanceof FormData ? daten : JSON.stringify(daten)
		});
	} catch {
		throw new ApiFehler(0, 'Der Server ist nicht erreichbar.');
	}
	if (r.ok && r.headers.get('Content-Type')?.includes('json')) return r.json();
	if (r.ok) return undefined as T;
	const d = await r.json().catch(() => null);
	throw new ApiFehler(r.status, d?.meldung ?? d?.message ?? `Fehler ${r.status}`);
}

const note = (pfad: string) => `/api/note/${alsUrl(pfad)}`;

export const api = {
	liste: () => ruf<string[]>('/api/notes'),
	lesen: (pfad: string) => ruf<{ inhalt: string; hash: string }>(note(pfad)),
	speichern: (pfad: string, inhalt: string, basis: string | null, keepalive = false) =>
		ruf<SpeicherErgebnis>(note(pfad), 'PUT', { inhalt, basis }, keepalive),
	umbenennen: (pfad: string, nach: string) => ruf<{ pfad: string }>(note(pfad), 'PATCH', { nach }),
	loeschen: (pfad: string) => ruf<object>(note(pfad), 'DELETE'),
	status: () => ruf<SyncStatus>('/api/status'),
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
	exportBauen: (pfad: string, format: 'pdf' | 'tex') => ruf<void>(`/api/export/${alsUrl(pfad)}?format=${format}`)
};
