import { createHash } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { jwtVerify, SignJWT } from 'jose';
import { ADMIN_PASSWORD_HASH, SESSION_SECRET } from '$app/env/private';
import { bremse, Gebremst } from './bremse.ts';
import { schloss } from './schloss.ts';

const COOKIE = 'sitzung';
const TAGE = 30;
const schluessel = new TextEncoder().encode(SESSION_SECRET);
/** Ein neues Passwort macht alle alten Sitzungen ungültig. */
const fingerabdruck = createHash('sha256').update(ADMIN_PASSWORD_HASH).digest('hex').slice(0, 16);
const nacheinander = schloss();

/** So viele Absender dürfen zugleich auf die Prüfung warten, jede kostet Rechenzeit. */
const MAX_WARTEND = 10;
let wartend = 0;

/** Wirft `Gebremst`, wenn dieser Absender zu oft danebenlag. */
export function pruefePasswort(passwort: string, absender: string): Promise<boolean> {
	return bremse.versuche(absender, 'Passwort', async () => {
		if (wartend >= MAX_WARTEND) throw new Gebremst('Gerade melden sich zu viele gleichzeitig an. Versuch es gleich noch einmal.');
		wartend++;
		try {
			return await nacheinander(() => bcrypt.compare(passwort, ADMIN_PASSWORD_HASH));
		} finally {
			wartend--;
		}
	});
}

export async function anmelden(cookies: Cookies, sicher: boolean) {
	const token = await new SignJWT({ pw: fingerabdruck })
		.setProtectedHeader({ alg: 'HS256' })
		.setIssuedAt()
		.setExpirationTime(`${TAGE}d`)
		.sign(schluessel);
	cookies.set(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: sicher, maxAge: TAGE * 86_400 });
}

export function abmelden(cookies: Cookies) {
	cookies.delete(COOKIE, { path: '/' });
}

export async function istAngemeldet(cookies: Cookies): Promise<boolean> {
	const token = cookies.get(COOKIE);
	if (!token) return false;
	try {
		const { payload } = await jwtVerify(token, schluessel, { algorithms: ['HS256'] });
		return payload.pw === fingerabdruck;
	} catch {
		return false;
	}
}
