import { SENDEN } from './constants.ts';

/** Bittet den Browser, bei der nächsten Verbindung selbst zu senden, und den Speicher nicht aufzuräumen. */
export async function spaeterSenden() {
	void navigator.storage?.persist?.().catch(() => {});
	const sw = (await navigator.serviceWorker?.getRegistration()) as
		| (ServiceWorkerRegistration & { sync?: { register(name: string): Promise<void> } })
		| undefined;
	await sw?.sync?.register(SENDEN).catch(() => {});
}
