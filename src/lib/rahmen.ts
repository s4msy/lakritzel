/**
 * Chrome auf Android verliert manchmal alle Speicheranfragen einer Seite, während andere Seiten bedient werden.
 * Ein leerer Rahmen hat seinen eigenen Zugang zu denselben Daten.
 */
export function speicherImRahmen(): IDBFactory {
	const rahmen = document.createElement('iframe');
	rahmen.hidden = true;
	document.documentElement.append(rahmen);
	return (rahmen.contentWindow as (Window & typeof globalThis) | null)?.indexedDB ?? indexedDB;
}
