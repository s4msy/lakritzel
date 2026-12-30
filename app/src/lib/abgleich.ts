import { enthalten } from '#lib/enthalten.ts';
import { hakenVereinen } from '#lib/haken.ts';
import type { ruf as Ruf } from './bruecke.ts';

export interface Konflikt {
	pfad: string;
	/** Falsch bei Bildern und anderem, was kein Text ist. Dann fehlen auch die Fassungen. */
	text: boolean;
	basis: string | null;
	/** Null: hier gelöscht */
	eigen: string | null;
	/** Null: auf dem Server gelöscht */
	fremd: string | null;
}

/** `inhalt` geht vor. Fehlt er, gilt die eigene oder die fremde Datei. `kopie` hebt die eigene daneben auf. */
export interface Loesung {
	pfad: string;
	inhalt?: string;
	eigen?: boolean;
	kopie?: boolean;
}

interface Stand {
	kopf: string;
	fremd: string;
	konflikte: Konflikt[];
	kopien: string[];
}

/** Dieselben Regeln wie auf dem Server: Eine Kopie gibt es nur, wenn sonst Text verloren ginge. */
export function loese({ pfad, basis, eigen, fremd }: Konflikt): Loesung {
	if (eigen === null || fremd === null) return { pfad, kopie: true };
	const beides = basis === null ? null : hakenVereinen(fremd, basis, eigen);
	if (beides !== null) return { pfad, inhalt: beides };
	const eigeneGenuegt = enthalten(fremd, eigen);
	const fremdeGenuegt = enthalten(eigen, fremd);
	if (eigeneGenuegt && !fremdeGenuegt) return { pfad, eigen: true };
	return { pfad, kopie: !eigeneGenuegt && !fremdeGenuegt };
}

/** Commit, Holen, Zusammenführen, Senden. Liefert den neuen Commit und die Kopien, die dabei entstanden. */
export async function gitAbgleich(ruf: typeof Ruf): Promise<{ kopf: string; kopien: string[] }> {
	const kopien: string[] = [];
	for (let versuch = 1; ; versuch++) {
		let s = await ruf<Stand>('holen');
		// Schreibt jemand gerade weiter, kommt eine neue Frage zurück statt eines Ergebnisses.
		for (let n = 0; s.konflikte.length; n++) {
			if (n >= 5) throw new Error('Während des Abgleichs wurde weitergeschrieben. Der nächste Versuch folgt von selbst.');
			s = await ruf<Stand>('zusammenfuehren', { kopf: s.kopf, fremd: s.fremd, loesungen: s.konflikte.map(loese) });
		}
		kopien.push(...s.kopien);
		if ((await ruf<{ angenommen: boolean }>('senden')).angenommen) return { kopf: s.kopf, kopien };
		if (versuch >= 3) throw new Error('Ein anderes Gerät schreibt gerade in dasselbe Repo. Der nächste Versuch folgt von selbst.');
	}
}
