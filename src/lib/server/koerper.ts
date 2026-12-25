/** Die Anfrage ist größer als erlaubt. */
export class ZuGross extends Error {}

/** Liest den Text einer Anfrage und hört auf, sobald er zu groß wird. Für alles, was ohne Anmeldung erreichbar ist. */
export async function lies(request: Request, max: number): Promise<string> {
	if (Number(request.headers.get('Content-Length')) > max) throw new ZuGross('Das ist zu viel auf einmal');
	if (!request.body) return '';
	const teile: Uint8Array[] = [];
	let groesse = 0;
	const leser = request.body.getReader();
	for (;;) {
		const { done, value } = await leser.read();
		if (done) return Buffer.concat(teile).toString('utf8');
		if ((groesse += value.length) > max) {
			await leser.cancel().catch(() => {});
			throw new ZuGross('Das ist zu viel auf einmal');
		}
		teile.push(value);
	}
}
