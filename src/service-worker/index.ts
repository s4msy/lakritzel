import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';
import { Abgleich } from '#lib/abgleich.ts';
import { ohneVerbindung } from '#lib/api.ts';
import { BILDLAGER, SENDEN } from '#lib/constants.ts';
import { Lager } from '#lib/lager.ts';

/** Programm dieser Fassung: Seiten, Skripte, Schriften, Symbole */
const PROGRAMM = `lakritzel-programm-${version}`;
const SEITEN = ['/', '/praesentation', '/praesentation/druck', '/praesentation/sprecher'];
/** So lange darf eine Seite brauchen, bevor die gespeicherte erscheint. */
const GEDULD = 3_000;

const ordentlich = (p: string) => (p.startsWith('/') ? p : `/${p}`);
const feste = immutable.map((d) => ordentlich(d.path));
const uebrige = assets.map((d) => ordentlich(d.path));

async function programmLaden() {
	const c = await caches.open(PROGRAMM);
	// Die älteren Schriftformate braucht kein Browser, der auch Service Worker kann.
	const noetig = feste.filter((p) => !/\.(?:woff|ttf)$/.test(p));
	await Promise.all([
		// Der Name enthält einen Hash: Was eine frühere Fassung schon geladen hat, gilt weiter.
		...noetig.map(async (p) => {
			const da = await caches.match(p);
			if (da) await c.put(p, da);
			else await c.add(p);
		}),
		...uebrige.map((p) => c.add(new Request(p, { cache: 'no-cache' })))
	]);
}

/**
 * Hebt die Seiten für unterwegs auf. Das geht erst nach der Anmeldung und nur, wenn der Server noch dieselbe
 * Fassung ausliefert, denn sonst fehlten der Seite ohne Netz ihre Skripte.
 */
async function seitenLaden() {
	const bekannt = new Set(feste);
	const seiten = await Promise.all(SEITEN.map((s) => fetch(s, { cache: 'no-store', redirect: 'manual' })));
	for (const r of seiten) {
		if (!r.ok) return;
		const teile = (await r.clone().text()).match(/_app\/immutable\/[\w./-]+/g) ?? [];
		if (!teile.length || teile.some((t) => !bekannt.has(`/${t}`))) return;
	}
	const c = await caches.open(PROGRAMM);
	await Promise.all(seiten.map((r, i) => c.put(SEITEN[i], r)));
	// Erst jetzt ist die neue Fassung ohne Netz startklar und die alte entbehrlich.
	if (self.registration.waiting || self.registration.installing) return;
	for (const name of await caches.keys()) {
		if (name.startsWith('lakritzel-programm-') && name !== PROGRAMM) await caches.delete(name);
	}
}

const ausLager = async (p: string) => (await (await caches.open(PROGRAMM)).match(p)) ?? caches.match(p);

async function seite(anfrage: Request, pfad: string): Promise<Response> {
	const netz = fetch(anfrage);
	const spaet = new Promise<null>((ok) => setTimeout(ok, GEDULD, null));
	const r = await Promise.race([netz.catch(() => null), spaet]);
	if (r && ![502, 503, 504].includes(r.status)) return r;
	return (await ausLager(pfad)) ?? netz;
}

/** Bilder: frisch vom Server, sonst so, wie sie zuletzt zu sehen waren. */
async function bild(anfrage: Request): Promise<Response> {
	const c = await caches.open(BILDLAGER);
	const da = await c.match(anfrage.url);
	try {
		const r = await fetch(anfrage, da ? { signal: AbortSignal.timeout(GEDULD) } : {});
		if (r.ok) await c.put(anfrage.url, r.clone()).catch(() => {});
		return da && [401, 502, 503, 504].includes(r.status) ? da : r;
	} catch (e) {
		if (da) return da;
		throw e;
	}
}

self.addEventListener('install', (e) => {
	e.waitUntil(programmLaden().then(() => seitenLaden().catch(() => {})));
});

self.addEventListener('activate', (e) => {
	e.waitUntil(self.clients.claim());
});

self.addEventListener('message', (e) => {
	if (e.data === 'seiten') e.waitUntil(seitenLaden().catch(() => {}));
});

self.addEventListener('fetch', (e) => {
	const { request } = e;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== self.location.origin) return;
	const { pathname } = url;
	if (request.mode === 'navigate') {
		if (SEITEN.includes(pathname)) e.respondWith(seite(request, pathname));
	} else if (pathname.startsWith('/files/')) {
		e.respondWith(bild(request));
	} else if (feste.includes(pathname) || pathname.startsWith('/_app/immutable/') || uebrige.includes(pathname)) {
		e.respondWith(ausLager(pathname).then((da) => da ?? fetch(request)));
	}
});

/** Android ruft das auf, sobald wieder Netz da ist, auch wenn Lakritzel geschlossen ist. */
self.addEventListener('sync', ((e: ExtendableEvent & { tag: string }) => {
	if (e.tag !== SENDEN) return;
	const lager = new Lager();
	e.waitUntil(
		new Abgleich(lager).senden().catch((f) => {
			// Nur ohne Verbindung lohnt ein neuer Versuch, alles andere zeigt die App beim nächsten Öffnen.
			if (ohneVerbindung(f)) throw f;
		})
	);
}) as EventListener);
