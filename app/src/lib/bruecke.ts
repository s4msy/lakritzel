import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface Kern {
	ruf(o: { methode: string; daten: object }): Promise<unknown>;
	farbe(o: { dunkel: boolean }): Promise<void>;
	addListener(ereignis: 'fortschritt', bei: (d: { text: string }) => void): Promise<PluginListenerHandle>;
}

export type Art = 'netz' | 'zugang' | 'fehlt' | 'belegt' | 'ungueltig' | 'sonst';

/** Fehler aus dem Git-Kern. Die Meldung ist für Menschen gemacht. */
export class KernFehler extends Error {
	constructor(
		readonly art: Art,
		meldung: string
	) {
		super(meldung);
	}
}

const kern = registerPlugin<Kern>('Kern');

/** Ruft den Git-Kern auf (android/kern, Rufe.java). Am Rechner übernimmt die Werkbank dessen Rolle. */
export async function ruf<T = object>(methode: string, daten: object = {}): Promise<T> {
	if (Capacitor.isNativePlatform()) {
		try {
			return (await kern.ruf({ methode, daten })) as T;
		} catch (e) {
			throw new KernFehler(((e as { code?: Art }).code ?? 'sonst'), (e as Error).message);
		}
	}
	const r = await fetch(`/kern/${methode}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(daten) });
	const d = await r.json();
	if (!r.ok) throw new KernFehler(d.art, d.meldung);
	return d;
}

/** Hört zu, wie weit das erste Holen ist. Gibt die Aufräumfunktion zurück. */
export function fortschritt(bei: (text: string) => void): () => void {
	if (!Capacitor.isNativePlatform()) return () => {};
	const griff = kern.addListener('fortschritt', ({ text }) => bei(text));
	return () => void griff.then((g) => g.remove());
}

/** Färbt die Leisten von Android passend zur App. */
export function leistenFaerben(dunkel: boolean) {
	if (Capacitor.isNativePlatform()) void kern.farbe({ dunkel }).catch(() => {});
}
