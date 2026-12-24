/** Führt Aufgaben streng nacheinander aus. */
export function schloss() {
	let ende: Promise<unknown> = Promise.resolve();
	return <T>(aufgabe: () => Promise<T>): Promise<T> => {
		const lauf = ende.then(aufgabe, aufgabe);
		ende = lauf.catch(() => {});
		return lauf;
	};
}
