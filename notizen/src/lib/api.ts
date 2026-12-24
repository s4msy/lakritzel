import { alsUrl } from './markdown.ts';
import type { ExportStatus, SpeicherErgebnis, SyncStatus } from './typen.ts';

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
			headers: daten === undefined ? {} : { 'Content-Type': 'application/json' },
			body: daten === undefined ? undefined : JSON.stringify(daten)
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
	exportStatus: (pfad: string) => ruf<ExportStatus>(`/api/export/${alsUrl(pfad)}`),
	exportUrl: (pfad: string, format: 'pdf' | 'tex') => `/api/export/${alsUrl(pfad)}?format=${format}`,
	exportBauen: (pfad: string, format: 'pdf' | 'tex') => ruf<void>(`/api/export/${alsUrl(pfad)}?format=${format}`)
};
