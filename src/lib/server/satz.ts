import { request } from 'node:http';
import type { Auftrag, Satz } from '../../../satz/server.ts';

const MAX_ANTWORT = 300 * 1024 * 1024;

export class SatzFehler extends Error {}

/** Gibt einen Auftrag an den Satzdienst. Ohne ihn gibt es keinen Export, die App setzt nie selbst. */
export function setze(socketPath: string, auftrag: Auftrag): Promise<Satz> {
	return new Promise((ok, fehler) => {
		const daten = Buffer.from(JSON.stringify(auftrag));
		const anfrage = request(
			{ socketPath, method: 'POST', path: '/', headers: { 'Content-Type': 'application/json', 'Content-Length': daten.length }, timeout: 300_000 },
			async (antwort) => {
				try {
					const teile: Buffer[] = [];
					let groesse = 0;
					for await (const t of antwort as AsyncIterable<Buffer>) {
						if ((groesse += t.length) > MAX_ANTWORT) throw new Error('Das PDF ist zu groß');
						teile.push(t);
					}
					const inhalt = JSON.parse(Buffer.concat(teile).toString());
					if (antwort.statusCode !== 200) throw new Error(inhalt.meldung ?? 'Der Satzdienst meldet einen Fehler');
					// Die Gegenseite führt fremdes TeX aus, also nichts ungeprüft übernehmen.
					const text = (v: unknown) => (typeof v === 'string' ? v : null);
					const liste = (v: unknown): any[] => (Array.isArray(v) ? v : []);
					ok({
						tex: text(inhalt.tex),
						pdf: text(inhalt.pdf),
						log: text(inhalt.log) ?? '',
						diagramme: liste(inhalt.diagramme).filter((d) => /^diagramme\/[\w-]+\.pdf$/.test(d?.pfad) && text(d.inhalt) !== null),
						hinweise: liste(inhalt.hinweise).filter((h) => text(h) !== null)
					});
				} catch (e) {
					anfrage.destroy();
					fehler(new SatzFehler((e as Error).message));
				}
			}
		);
		anfrage.on('timeout', () => anfrage.destroy(new Error('Zeitüberschreitung')));
		anfrage.on('error', (e: NodeJS.ErrnoException) =>
			fehler(new SatzFehler(
				e.code === 'ENOENT' || e.code === 'ECONNREFUSED'
					? 'Der LaTeX-Dienst läuft nicht. Der Export klappt wieder, sobald er gestartet ist.'
					: `Der LaTeX-Dienst antwortet nicht: ${e.message}`
			))
		);
		anfrage.end(daten);
	});
}
