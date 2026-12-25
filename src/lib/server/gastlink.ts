import type { Cookies } from '@sveltejs/kit';
import { NichtGefunden } from './ablage.ts';

/**
 * Das Token eines Freigabelinks steht in der Adresse nur hinter `#`. Diesen Teil schickt kein Browser mit,
 * also landet es in keinem Protokoll. Beim Server kommt es im Kopf der Anfrage an, bei Bildern als Cookie.
 */
export function tokenAus(request: Request): string {
	const token = request.headers.get('X-Link') ?? '';
	if (!/^[\w-]{20,64}$/.test(token)) throw new NichtGefunden('Der Link ist unvollständig. Bitte öffne ihn noch einmal aus der Nachricht, in der du ihn bekommen hast.');
	return token;
}

const PFAD = '/api/guest/files';
const name = (id: string) => `link_${id}`;

/** Ein `<img>` kann keinen Kopf mitschicken. Der Name des Cookies enthält nur die Kennung des Links, sie ist nicht geheim. */
export function bilderErlauben(cookies: Cookies, url: URL, id: string, token: string) {
	if (cookies.get(name(id)) === token) return;
	cookies.set(name(id), token, { path: `${PFAD}/${id}`, httpOnly: true, sameSite: 'strict', secure: url.protocol === 'https:', maxAge: 30 * 86_400 });
}

export const bildToken = (cookies: Cookies, id: string) => cookies.get(name(id)) ?? '';

export const bildpfad = (id: string) => `${PFAD}/${id}/`;
