import { createHash } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { jwtVerify, SignJWT, type JWTPayload } from 'jose';
import { ADMIN_PASSWORD_HASH, SESSION_SECRET } from '$app/env/private';
import { bremse, Gebremst } from './bremse.ts';
import { zugang } from './dienste.ts';
import { schloss } from './schloss.ts';

const COOKIE = 'sitzung';
const COOKIE_CODE = 'zwischenschritt';
const TAGE = 30;
const CODE_MINUTEN = 5;
const FRISCH_MINUTEN = 15;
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

type Zweck = 'sitzung' | 'code' | 'passkey-anmelden' | 'passkey-neu';

/** Signierter Ausweis für genau einen Zweck. Einer für den Zwischenschritt taugt nie als Sitzung. */
export const ausweis = (zweck: Zweck, dauer: string, inhalt: Record<string, string> = {}) =>
	new SignJWT({ ...inhalt, pw: fingerabdruck, stand: zugang.stand })
		.setProtectedHeader({ alg: 'HS256' })
		.setAudience(zweck)
		.setIssuedAt()
		.setExpirationTime(dauer)
		.sign(schluessel);

export async function ausweisLesen(token: string | undefined, zweck: Zweck): Promise<JWTPayload | null> {
	if (!token) return null;
	try {
		const { payload } = await jwtVerify(token, schluessel, { algorithms: ['HS256'], audience: zweck });
		return payload.pw === fingerabdruck && payload.stand === zugang.stand ? payload : null;
	} catch {
		return null;
	}
}

/** Ein Schlüssel wird erst hier an das heutige Passwort gebunden. */
export const apps = {
	liste: () => zugang.apps(fingerabdruck),
	dazu: (name: string) => zugang.appDazu(name, fingerabdruck)
};

/** Mehr darf die Android-App nicht. Notizen schreibt sie über Git, und an die Anmeldung kommt sie nie heran. */
const FUER_APPS: [methoden: string, pfad: RegExp][] = [
	['GET', /^\/api\/(?:status|note\/.+|export\/.+|templates|templates\/[^/]+\/preview)$/],
	['POST', /^\/api\/sync$/],
	['GET POST DELETE', /^\/api\/shares(?:\/.+)?$/],
	['GET POST PUT DELETE', /^\/api\/addresses(?:\/.+)?$/]
];

/** Weist sich hier eine Android-App aus? Null: Es ist keine. */
export function appAnfrage(request: Request, pfad: string): boolean | null {
	const schluessel = /^Bearer ([\w-]{43})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
	if (!schluessel) return null;
	return FUER_APPS.some(([m, p]) => m.split(' ').includes(request.method) && p.test(pfad)) && zugang.pruefeApp(schluessel, fingerabdruck);
}

export async function anmelden(cookies: Cookies, sicher: boolean) {
	cookies.delete(COOKIE_CODE, { path: '/login' });
	cookies.set(COOKIE, await ausweis('sitzung', `${TAGE}d`), {
		path: '/', httpOnly: true, sameSite: 'lax', secure: sicher, maxAge: TAGE * 86_400
	});
}

export function abmelden(cookies: Cookies) {
	cookies.delete(COOKIE, { path: '/' });
}

/** `frisch`: Die Anmeldung ist gerade erst passiert. Das verlangen Änderungen an der Anmeldung selbst. */
export async function sitzung(cookies: Cookies): Promise<{ angemeldet: boolean; frisch: boolean }> {
	const s = await ausweisLesen(cookies.get(COOKIE), 'sitzung');
	return { angemeldet: !!s, frisch: !!s?.iat && Date.now() / 1000 - s.iat < FRISCH_MINUTEN * 60 };
}

/** Das Passwort stimmt, es fehlt noch der Code. */
export async function zwischenschritt(cookies: Cookies, sicher: boolean) {
	cookies.set(COOKIE_CODE, await ausweis('code', `${CODE_MINUTEN}m`), {
		path: '/login', httpOnly: true, sameSite: 'strict', secure: sicher, maxAge: CODE_MINUTEN * 60
	});
}

export const imZwischenschritt = async (cookies: Cookies) => !!(await ausweisLesen(cookies.get(COOKIE_CODE), 'code'));
