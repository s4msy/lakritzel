import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** RFC 6238 mit den Werten, die jede Authenticator-App kennt: SHA-1, 6 Ziffern, 30 Sekunden */
const SEKUNDEN = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(b: Uint8Array): string {
	const bits = [...b].map((x) => x.toString(2).padStart(8, '0')).join('');
	return (bits.match(/.{1,5}/g) ?? []).map((t) => ALPHABET[parseInt(t.padEnd(5, '0'), 2)]).join('');
}

function ausBase32(s: string): Buffer {
	const bits = [...s].map((z) => ALPHABET.indexOf(z).toString(2).padStart(5, '0')).join('');
	return Buffer.from((bits.match(/.{8}/g) ?? []).map((t) => parseInt(t, 2)));
}

export const neuesGeheimnis = () => base32(randomBytes(20));

export const schrittVon = (ms: number) => Math.floor(ms / 1000 / SEKUNDEN);

export function code(geheimnis: string, schritt: number): string {
	const zaehler = Buffer.alloc(8);
	zaehler.writeBigUInt64BE(BigInt(schritt));
	const h = createHmac('sha1', ausBase32(geheimnis)).update(zaehler).digest();
	const ab = h[19] & 15;
	return String((h.readUInt32BE(ab) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/**
 * Liefert den Zeitschritt, zu dem der Code gehört, sonst null. Uhren dürfen einen Schritt abweichen.
 * Ein Code gilt nur einmal: Schritte bis einschließlich `letzter` zählen nicht mehr.
 */
export function pruefeTotp(geheimnis: string, eingabe: string, letzter: number, jetzt = Date.now()): number | null {
	if (!/^\d{6}$/.test(eingabe)) return null;
	const mitte = schrittVon(jetzt);
	for (const s of [mitte, mitte - 1, mitte + 1]) {
		if (s > letzter && timingSafeEqual(Buffer.from(code(geheimnis, s)), Buffer.from(eingabe))) return s;
	}
	return null;
}

export const totpAdresse = (geheimnis: string, konto: string) =>
	`otpauth://totp/Lakritzel:${encodeURIComponent(konto)}?secret=${geheimnis}&issuer=Lakritzel`;
