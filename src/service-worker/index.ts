import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';
import { Abgleich } from '#lib/abgleich.ts';
import { ohneVerbindung } from '#lib/api.ts';
import { ABLEGEN, BILDLAGER, SENDEN } from '#lib/constants.ts';
import { Eingang } from '#lib/eingang.ts';
import { Lager } from '#lib/lager.ts';

/** Programm dieser Fassung: Seiten, Skripte, Schriften, Symbole */
const PROGRAMM = `lakritzel-programm-${version}`;
const SEITEN = ['/', ABLEGEN, '/praesentation', '/praesentation/druck', '/praesentation/sprecher'];
/** So lange darf ein Bild brauchen, bevor das gespeicherte erscheint. */
const GEDULD = 3_000;
/** Bei der Seite selbst zählt jeder Moment. Kommt sie später, ist eine neue Fassung eben beim nächsten Öffnen da. */
const SEITENGEDULD = 600;

const eingang = new Eingang();

const ordentlich = (p: string) => (p.startsWith('/') ? p : `/${p}`);
const feste = immutable.map((d) => ordentlich(d.path));
/** Schriften fürs Blatt. Zusammen sind sie groß, deshalb kommt jede erst aufs Gerät, wenn eine Notiz sie zeigt. */
const fuersBlatt = (p: string) => /\/blatt-[^/]+\.woff2$/.test(p);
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
			else if (!fuersBlatt(p)) await c.add(p);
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
	const spaet = new Promise<null>((ok) => setTimeout(ok, SEITENGEDULD, null));
	const r = await Promise.race([netz.catch(() => null), spaet]);
	if (r && ![502, 503, 504].includes(r.status)) return r;
	return (await ausLager(pfad)) ?? netz;
}

async function blattschrift(anfrage: Request, pfad: string): Promise<Response> {
	const da = await ausLager(pfad);
	if (da) return da;
	const r = await fetch(anfrage);
	if (r.ok) await (await caches.open(PROGRAMM)).put(pfad, r.clone()).catch(() => {});
	return r;
}

/** Ein geteiltes Foto, das der Server noch nicht hat */
const vorgemerktes = async (pfad: string) => eingang.bild(decodeURIComponent(pfad.slice('/files/'.length)));

/** Bilder: frisch vom Server, sonst so, wie sie zuletzt zu sehen waren. */
async function bild(anfrage: Request): Promise<Response> {
	const vorgemerkt = await vorgemerktes(new URL(anfrage.url).pathname).catch(() => null);
	if (vorgemerkt) return new Response(vorgemerkt, { headers: { 'Cache-Control': 'no-store' } });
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

/** Eine andere App teilt etwas. Es liegt sofort auf dem Gerät, wohin es soll, fragt danach die Seite. */
async function geteiltes(anfrage: Request): Promise<Response> {
	try {
		const f = await anfrage.formData();
		const text = (name: string) => {
			const w = f.get(name);
			return typeof w === 'string' ? w : '';
		};
		const s = { titel: text('titel'), text: text('text'), url: text('url'), bilder: f.getAll('bilder').filter((b) => b instanceof File && b.size > 0) as File[] };
		if (s.titel || s.text || s.url || s.bilder.length) await eingang.annehmen(s);
		return Response.redirect(ABLEGEN, 303);
	} catch (e) {
		console.error('Geteiltes ließ sich nicht annehmen:', e);
		return Response.redirect(`${ABLEGEN}?fehler`, 303);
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
	if (url.origin !== self.location.origin) return;
	const { pathname } = url;
	if (request.method === 'POST' && request.mode === 'navigate' && pathname === ABLEGEN) return e.respondWith(geteiltes(request));
	if (request.method !== 'GET') return;
	if (request.mode === 'navigate') {
		if (SEITEN.includes(pathname)) e.respondWith(seite(request, pathname));
	} else if (pathname.endsWith('.webmanifest')) {
		// Beim Installieren zählt, was der Server jetzt sagt. Sonst entstünde die App nach einem Update aus dem alten Manifest.
		e.respondWith(fetch(request).catch(async () => (await ausLager(pathname)) ?? Response.error()));
	} else if (pathname.startsWith('/files/')) {
		e.respondWith(bild(request));
	} else if (fuersBlatt(pathname)) {
		e.respondWith(blattschrift(request, pathname));
	} else if (feste.includes(pathname) || pathname.startsWith('/_app/immutable/') || uebrige.includes(pathname)) {
		e.respondWith(ausLager(pathname).then((da) => da ?? fetch(request)));
	}
});

/** Android ruft das auf, sobald wieder Netz da ist, auch wenn Lakritzel geschlossen ist. */
self.addEventListener('sync', ((e: ExtendableEvent & { tag: string }) => {
	if (e.tag !== SENDEN) return;
	const lager = new Lager();
	e.waitUntil(
		new Abgleich(lager)
			.senden()
			.catch((f) => {
				// Nur ohne Verbindung lohnt ein neuer Versuch, alles andere zeigt die App beim nächsten Öffnen.
				if (ohneVerbindung(f)) throw f;
			})
			.then(() => {
				// Ob noch etwas wartet, war nicht zu erkennen. Der Browser soll es später noch einmal versuchen.
				if (!lager.dauerhaft) throw new Error('Der Speicher des Browsers ist ausgefallen');
			})
	);
}) as EventListener);
