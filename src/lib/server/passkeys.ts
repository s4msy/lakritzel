import {
	generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
	type AuthenticationResponseJSON, type RegistrationResponseJSON
} from '@simplewebauthn/server';
import type { Cookies } from '@sveltejs/kit';
import { ausweis, ausweisLesen } from './auth.ts';
import { zugang } from './dienste.ts';

const COOKIE = 'passkey';
const MINUTEN = 5;
type Zweck = 'passkey-anmelden' | 'passkey-neu';

/** Schon eingelöste Aufgaben samt Ablauf. Eine abgefangene Antwort lässt sich so nicht noch einmal einreichen. */
const eingeloest = new Map<string, number>();

/** Die Aufgabe steckt signiert im Cookie. So können Fremde den Server nicht mit offenen Vorgängen füllen. */
async function merken(cookies: Cookies, zweck: Zweck, aufgabe: string, sicher: boolean) {
	cookies.set(COOKIE, await ausweis(zweck, `${MINUTEN}m`, { aufgabe }), {
		path: '/', httpOnly: true, sameSite: 'strict', secure: sicher, maxAge: MINUTEN * 60
	});
}

async function einloesen(cookies: Cookies, zweck: Zweck): Promise<string | null> {
	const a = await ausweisLesen(cookies.get(COOKIE), zweck);
	cookies.delete(COOKIE, { path: '/' });
	const jetzt = Date.now();
	for (const [k, bis] of eingeloest) if (bis < jetzt) eingeloest.delete(k);
	if (typeof a?.aufgabe !== 'string' || eingeloest.has(a.aufgabe)) return null;
	return a.aufgabe;
}

const verbraucht = (aufgabe: string) => void eingeloest.set(aufgabe, Date.now() + MINUTEN * 60_000);

export async function anmeldenBeginnen(cookies: Cookies, url: URL) {
	const o = await generateAuthenticationOptions({ rpID: url.hostname, userVerification: 'required' });
	await merken(cookies, 'passkey-anmelden', o.challenge, url.protocol === 'https:');
	return o;
}

/** Liefert den Namen des Passkeys, sonst null. */
export async function anmeldenPruefen(cookies: Cookies, url: URL, antwort: AuthenticationResponseJSON): Promise<string | null> {
	const aufgabe = await einloesen(cookies, 'passkey-anmelden');
	const p = zugang.passkeys.find((x) => x.id === antwort?.id);
	if (!aufgabe || !p) return null;
	try {
		const { verified, authenticationInfo } = await verifyAuthenticationResponse({
			response: antwort,
			expectedChallenge: aufgabe,
			expectedOrigin: url.origin,
			expectedRPID: url.hostname,
			credential: { id: p.id, publicKey: new Uint8Array(Buffer.from(p.schluessel, 'base64url')), counter: p.zaehler }
		});
		if (!verified || eingeloest.has(aufgabe)) return null;
		verbraucht(aufgabe);
		await zugang.passkeyBenutzt(p.id, authenticationInfo.newCounter);
		return p.name;
	} catch (e) {
		console.warn('Passkey abgelehnt:', (e as Error).message);
		return null;
	}
}

export async function neuBeginnen(cookies: Cookies, url: URL) {
	const o = await generateRegistrationOptions({
		rpName: 'Lakritzel',
		rpID: url.hostname,
		userName: 'Lakritzel',
		userID: new Uint8Array(Buffer.from(zugang.benutzer, 'base64url')),
		excludeCredentials: zugang.passkeys.map((p) => ({ id: p.id, transports: p.transports })),
		// Der Passkey ersetzt Passwort und Code. Deshalb muss das Gerät Finger, Gesicht oder PIN prüfen.
		authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
	});
	await merken(cookies, 'passkey-neu', o.challenge, url.protocol === 'https:');
	return o;
}

export async function neuPruefen(cookies: Cookies, url: URL, name: string, antwort: RegistrationResponseJSON): Promise<boolean> {
	const aufgabe = await einloesen(cookies, 'passkey-neu');
	if (!aufgabe) return false;
	try {
		const { verified, registrationInfo } = await verifyRegistrationResponse({
			response: antwort,
			expectedChallenge: aufgabe,
			expectedOrigin: url.origin,
			expectedRPID: url.hostname
		});
		if (!verified) return false;
		verbraucht(aufgabe);
		const { credential } = registrationInfo;
		await zugang.passkeyDazu({
			id: credential.id,
			name,
			angelegt: new Date().toISOString(),
			zuletzt: null,
			schluessel: Buffer.from(credential.publicKey).toString('base64url'),
			zaehler: credential.counter,
			transports: credential.transports
		});
		return true;
	} catch (e) {
		console.warn('Passkey nicht angelegt:', (e as Error).message);
		return false;
	}
}
