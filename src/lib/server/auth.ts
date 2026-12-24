import { createHash } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { jwtVerify, SignJWT } from 'jose';
import { ADMIN_PASSWORD_HASH, SESSION_SECRET } from '$app/env/private';
import { schloss } from './schloss.ts';

const COOKIE = 'sitzung';
const TAGE = 30;
const schluessel = new TextEncoder().encode(SESSION_SECRET);
/** Ein neues Passwort macht alle alten Sitzungen ungültig. */
const fingerabdruck = createHash('sha256').update(ADMIN_PASSWORD_HASH).digest('hex').slice(0, 16);
const nacheinander = schloss();

/** Versuche laufen einzeln und Fehlversuche dauern eine Sekunde. Das bremst Durchprobieren. */
export function pruefePasswort(passwort: string): Promise<boolean> {
	return nacheinander(async () => {
		const ok = await bcrypt.compare(passwort, ADMIN_PASSWORD_HASH);
		if (!ok) await new Promise((r) => setTimeout(r, 1000));
		return ok;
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
