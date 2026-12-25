import { startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser';
import { api } from './api.ts';

/** Ohne HTTPS und in sehr alten Browsern gibt es keine Passkeys. */
export const passkeysMoeglich = () => typeof PublicKeyCredential === 'function';

/** Null: Der Dialog wurde geschlossen oder ist abgelaufen. Das ist kein Fehler. */
async function ohneAbbruch<T>(was: Promise<T>): Promise<T | null> {
	try {
		return await was;
	} catch (e) {
		if (e instanceof WebAuthnError && e.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') {
			throw new Error('Auf diesem Gerät gibt es schon einen Passkey für Lakritzel.', { cause: e });
		}
		const name = (e as Error).name;
		if (name === 'NotAllowedError' || name === 'AbortError') return null;
		throw new Error('Das Gerät hat den Passkey abgelehnt.', { cause: e });
	}
}

/** Meldet an. Falsch: abgebrochen. */
export async function mitPasskeyAnmelden(): Promise<boolean> {
	const antwort = await ohneAbbruch(startAuthentication({ optionsJSON: await api.passkeyAufgabe() }));
	if (!antwort) return false;
	await api.passkeyAnmelden(antwort);
	return true;
}

/** Legt einen Passkey an. Falsch: abgebrochen. */
export async function passkeyAnlegen(name: string): Promise<boolean> {
	const antwort = await ohneAbbruch(startRegistration({ optionsJSON: await api.passkeyNeu() }));
	if (!antwort) return false;
	await api.passkeySpeichern(name, antwort);
	return true;
}

/** Vorschlag für den Namen, damit man das Gerät in der Liste wiederfindet. */
export function geraetename(): string {
	const ua = navigator.userAgent;
	if (/iPhone/.test(ua)) return 'iPhone';
	if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
	if (/Android/.test(ua)) return 'Android';
	if (/Macintosh/.test(ua)) return 'Mac';
	if (/Windows/.test(ua)) return 'Windows';
	return /Linux/.test(ua) ? 'Linux' : '';
}
