import { json } from '@sveltejs/kit';
import { AdressbuchFehler } from './adressbuch.ts';
import { Belegt, NichtGefunden } from './ablage.ts';
import { ExportFehler } from './export.ts';
import { PfadFehler } from './pfade.ts';
import { VorlagenFehler } from './vorlagen.ts';

/** Übersetzt die bekannten Fehler der Ablage in Statuscodes mit lesbarer Meldung. */
export async function antwort(aufgabe: () => Promise<Response | object>): Promise<Response> {
	try {
		const r = await aufgabe();
		return r instanceof Response ? r : json(r);
	} catch (e) {
		const status =
			e instanceof PfadFehler ? 400
			: e instanceof NichtGefunden ? 404
			: e instanceof Belegt ? 409
			: e instanceof ExportFehler || e instanceof VorlagenFehler || e instanceof AdressbuchFehler ? 422
			: 0;
		if (!status) throw e;
		return json({ meldung: (e as Error).message }, { status });
	}
}
