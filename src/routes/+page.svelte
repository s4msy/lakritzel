<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Abgleich } from '#lib/abgleich.ts';
	import { api, ApiFehler, ohneVerbindung } from '#lib/api.ts';
	import { type Aufgabe, type Aufgabennotiz, Aufgabensammlung } from '#lib/aufgaben.ts';
	import { baum, type Ordner, ordnerVon } from '#lib/baum.ts';
	import Aufgaben from '#lib/components/Aufgaben.svelte';
	import Farbschalter from '#lib/components/Farbschalter.svelte';
	import Fundliste from '#lib/components/Fundliste.svelte';
	import Neu from '#lib/components/Neu.svelte';
	import Laufname from '#lib/components/Laufname.svelte';
	import Schreibflaeche from '#lib/components/Schreibflaeche.svelte';
	import Symbol, { type Symbolname } from '#lib/components/Symbol.svelte';
	import Teilen from '#lib/components/Teilen.svelte';
	import Vorlagen from '#lib/components/Vorlagen.svelte';
	import Vorschlag from '#lib/components/Vorschlag.svelte';
	import Zeitmaschine from '#lib/components/Zeitmaschine.svelte';
	import { buch } from '#lib/buch.svelte.ts';
	import { ABLEGEN, ANSICHTEN, BILDLAGER, SCHMAL, type Ansicht } from '#lib/constants.ts';
	import { abhaken } from '#lib/haken.ts';
	import { aufgabenAusblenden, istPraesentation, praesentationSetzen } from '#lib/kopfbereich.ts';
	import { type Eintrag, type Nachricht, speicherprobe, textVon } from '#lib/lager.ts';
	import { pausen } from '#lib/frist.ts';
	import { pruefeNotizPfad } from '#lib/pfade.ts';
	import { spaeterSenden } from '#lib/spaeter.ts';
	import { type Fund, type Fundnotiz, imNamen, kopfzeilen, muster, type Stelle, Suche, suchwoerter } from '#lib/suche.ts';
	import { MINUTE, takte } from '#lib/takt.ts';
	import type { Bescheid, ExportStatus, Fassung, Serverstand } from '#lib/typen.ts';
	import { umgebung } from '#lib/umgebung.ts';
	import { Verweisnetz } from '#lib/verknuepfung.ts';
	import { zeitpunkt } from '#lib/zeit.ts';

	const lager = umgebung.neuesLager();
	const eingang = umgebung.neuerEingang();
	const abgleich = new Abgleich(lager, undefined, eingang);

	function gemerkteAnsicht(): Ansicht {
		const a = localStorage.getItem('ansicht') ?? '';
		// Für zwei Flächen nebeneinander ist ein Handy zu schmal.
		if (!Object.hasOwn(ANSICHTEN, a) || (a === 'beides' && matchMedia(SCHMAL).matches)) return 'kritzeln';
		return a as Ansicht;
	}

	function gemerkteOrdner(): string[] {
		try {
			const o: unknown = JSON.parse(localStorage.getItem('zugeklappt') ?? '[]');
			return Array.isArray(o) ? o.filter((p) => typeof p === 'string') : [];
		} catch {
			return [];
		}
	}

	const STARTBILD = 'startbild';

	/** Die Liste vom letzten Mal steht beim Öffnen sofort da, noch bevor der Speicher antwortet. */
	function gemerkteListe(): { namen: string[]; zahl: number; link: boolean } {
		try {
			const s = JSON.parse(localStorage.getItem(STARTBILD) ?? '');
			if (Array.isArray(s.namen) && s.namen.every((n: unknown) => typeof n === 'string')) return { namen: s.namen, zahl: Number(s.zahl) || 0, link: !!s.link };
		} catch {
			// noch keine da
		}
		return { namen: [], zahl: 0, link: false };
	}

	const startbild = gemerkteListe();
	let liste = $state<string[]>(startbild.namen);
	let filter = $state('');
	/** Zugeklappte Ordner der Notizliste, je Gerät gemerkt */
	let zugeklappt = $state<string[]>(gemerkteOrdner());
	let pfad = $state<string | null>(null);
	let text = $state('');
	/** Stand des Textes im Lager auf diesem Gerät */
	let gesichert = $state('');
	/** Serverfassung, auf der `gesichert` beruht */
	let basis: Fassung | null = null;
	/** Notizen, die der Server noch nicht hat */
	let offene = $state<string[]>([]);
	let offline = $state(umgebung.ohneNetz());
	let dauerhaft = $state(lager.dauerhaft);
	/** Steht fest, welche Notizen es gibt? Vorher ist eine leere Liste keine Auskunft. */
	let vollstaendig = $state(false);
	let sync = $state<Serverstand | null>(null);
	let pdf = $state<ExportStatus | null>(null);
	let pdfLaeuft = $state(false);
	let fehler = $state<string | null>(null);
	let abgemeldet = $state(false);
	let hinweis = $state<string | null>(null);
	let ansicht = $state<Ansicht>(gemerkteAnsicht());
	let leiste = $state(false);
	let dunkel = $state(false);

	let flaeche = $state<Schreibflaeche>();
	let vorlagen = $state<Vorlagen>();
	let teilen = $state<Teilen>();
	let vorschlag = $state<Vorschlag>();
	let zeitmaschine = $state<Zeitmaschine>();
	/** Aktionen der Notiz: auf breiten Schirmen eine Reihe Knöpfe, auf schmalen ein Menü */
	let mehr = $state<HTMLElement>();
	let listenfeld: HTMLElement;
	let dialog: HTMLDialogElement;
	let neudialog = $state<Neu>();
	let dialogArt = $state<'umbenennen' | 'loeschen'>('umbenennen');
	/** Notiz, die umbenannt oder gelöscht wird. Sie muss nicht die geöffnete sein. */
	let dialogPfad = $state('');
	let dialogName = $state('');
	let dialogFehler = $state<string | null>(null);

	const praesentation = $derived(istPraesentation(text));
	const schmutzig = $derived(pfad !== null && text !== gesichert);
	const uebertragen = $derived(!schmutzig && (pfad === null ? !offene.length : !offene.includes(pfad)));
	const stand = $derived(pdfLaeuft ? 'Exportiert …' : uebertragen ? 'Gespeichert' : offline && dauerhaft && !schmutzig ? 'Offline gesichert' : 'Ungespeichert');
	const suche = $derived(suchwoerter(filter));
	const treffer = $derived(suche.length ? liste.filter((p) => imNamen(p, suche)) : liste);
	const wurzel = $derived(baum(treffer));
	const syncText = $derived.by(() => {
		if (offline) return !offene.length ? 'Offline' : offene.length === 1 ? 'Offline, 1 Notiz wartet' : `Offline, ${offene.length} Notizen warten`;
		if (!sync) return '';
		if (sync.zustand === 'laeuft') return 'Gleicht ab …';
		if (sync.zustand === 'fehler') return 'Abgleich fehlgeschlagen';
		if (sync.zustand === 'offen') return 'Abgleich steht an';
		return sync.remote ? 'Mit Git abgeglichen' : 'Lokal in Git gesichert';
	});
	/** Geteilte Notizen, auf denen Vorschläge von Gästen warten */
	const vorschlaege = $derived(Object.entries(sync?.geteilt ?? {}).filter(([, n]) => n));
	let vertagt = $state('');
	const NUR_ONLINE = 'Geht erst wieder mit Netz';
	const name = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	const adresse = (p: string) => `/?notiz=${encodeURIComponent(p)}`;

	function melde(e: unknown) {
		offline = ohneVerbindung(e);
		// Ohne Netz ist das kein Fehler, solange der Text auf dem Gerät liegt.
		if (offline && dauerhaft) return;
		abgemeldet = e instanceof ApiFehler && e.status === 401;
		fehler = (e as Error).message;
	}

	/* ---------- Speichern: erst auf dem Gerät, dann auf dem Server ---------- */

	let sendeTimer: ReturnType<typeof setTimeout> | undefined;
	let sicherlauf: Promise<boolean> | null = null;

	function beiAenderung(neu: string) {
		text = neu;
		void sichern();
		baldSenden();
	}

	function baldSenden() {
		geschrieben = Date.now();
		takt?.eiliger();
		clearTimeout(sendeTimer);
		sendeTimer = setTimeout(speichern, umgebung.sendepause);
	}

	/** Legt den Text auf dem Gerät ab. Falsch, wenn selbst das nicht geht. */
	function sichern(): Promise<boolean> {
		if (sicherlauf) return sicherlauf;
		const lauf = (async () => {
			try {
				while (pfad !== null && text !== gesichert) {
					const [p, neu] = [pfad, text];
					const ziel = await lager.schreiben(p, neu, gesichert, basis);
					// Ist die Notiz unterdessen umgezogen, schreibt die nächste Runde unter dem neuen Namen.
					if (p !== pfad) continue;
					gesichert = neu;
					if (ziel !== p) {
						hinweis = `„${name(p)}“ ist noch in einem anderen Tab offen. Dein Text liegt jetzt in „${name(ziel)}“.`;
						await umsteigen(ziel);
					}
				}
				return true;
			} catch (e) {
				melde(e);
				return false;
			} finally {
				dauerhaft = lager.dauerhaft;
			}
		})();
		sicherlauf = lauf;
		// Erst nach der Zuweisung freigeben, auch wenn es nichts zu sichern gab.
		void lauf.finally(() => (sicherlauf = null));
		return lauf;
	}

	/** Sichert und sendet alles. Falsch, wenn danach noch etwas auf den Server wartet. */
	async function speichern(keepalive = false): Promise<boolean> {
		clearTimeout(sendeTimer);
		if (!(await sichern())) return false;
		if (!(await abgleich.wartet())) {
			offene = [];
			return true;
		}
		try {
			await abgleich.senden(keepalive === true);
			offline = false;
			fehler = null;
			return true;
		} catch (e) {
			melde(e);
			if (offline) void spaeterSenden();
			return false;
		} finally {
			offene = await lager.offene();
		}
	}

	async function abgleichen() {
		if (!(await speichern())) return;
		try {
			if (sync) sync = { ...sync, zustand: 'laeuft' };
			await uebernehmen(await api.abgleichen());
		} catch (e) {
			melde(e);
			if (sync?.zustand === 'laeuft') sync = { ...sync, zustand: 'offen' };
		}
	}

	/* ---------- Der Speicher des Geräts fällt aus ---------- */

	const AUSFALL = 'Der Speicher dieses Geräts antwortet gerade nicht. Deine Änderungen gehen direkt zum Server. Bleibt es dabei, schließ Lakritzel und öffne es neu, sobald alles gespeichert ist.';

	const NEUSTART = 'neustart';
	const geoeffnet = Date.now();
	const schlafe = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

	function melden(was: string) {
		const zeile = `${was}. ${((Date.now() - geoeffnet) / 1000).toFixed(1)} s nach dem Öffnen, ${liste.length} Notizen`;
		// Kommt die App gerade aus dem Hintergrund zurück, fehlt oft noch das Netz.
		void api.stoerung(zeile).catch(() => schlafe(15_000).then(() => api.stoerung(zeile)).catch(() => {}));
	}

	lager.beiRettung = (wie) => {
		lager.beiRettung = null;
		melden(`Browserspeicher schwieg ${wie}`);
	};

	/** Einer frisch geladenen Seite antwortet der Speicher meist wieder. Einmal darf sie das selbst tun, solange nichts zu verlieren ist. */
	function neuLaden(): boolean {
		if (Date.now() - geoeffnet > 20_000 || geschrieben || Date.now() - Number(sessionStorage.getItem(NEUSTART) ?? 0) < 5 * MINUTE) return false;
		sessionStorage.setItem(NEUSTART, String(Date.now()));
		location.reload();
		return true;
	}

	lager.beiAusfall = (grund) => {
		dauerhaft = false;
		melden(`Browserspeicher ausgefallen: ${grund.message}`);
		// Ab jetzt zählt der Server: alles von dort holen und Ungesendetes hinschicken.
		gespiegelt = null;
		vollstaendig = false;
		void nachsehen();
		void erholen(true);
	};

	/** Meist antwortet der Speicher kurz darauf wieder. Dann merkt niemand etwas davon. */
	async function erholen(gerade: boolean) {
		const start = Date.now();
		if (await lager.heilen()) {
			dauerhaft = lager.dauerhaft;
			if (hinweis === AUSFALL) hinweis = null;
			melden(`Browserspeicher antwortet wieder${gerade ? `, nach ${((Date.now() - start) / 1000).toFixed(1)} s` : ''}`);
			return;
		}
		if (!gerade || neuLaden()) return;
		hinweis = AUSFALL;
		void speicherprobe().then((p) => melden(`Speicherprobe: ${p}`));
		for (const pause of [3_000, 10_000]) {
			await schlafe(pause);
			if (!lager.dauerhaft) await erholen(false);
		}
	}

	/* ---------- Das Lager meldet sich, auch aus anderen Tabs ---------- */

	async function umsteigen(ziel: string) {
		pfad = ziel;
		pdf = null;
		basis = (await lager.lesen(ziel))?.server ?? null;
		await goto(adresse(ziel), { replace: true, reset: false });
	}

	async function beiNachricht(n: Nachricht) {
		offene = await lager.offene();
		void verweiseLesen(n.art === 'umgezogen' ? [n.von, n.nach] : n.pfade);
		if (n.art === 'umgezogen') {
			if (n.von !== pfad) return;
			hinweis = `„${name(n.von)}“ wurde anderswo geändert. Dein Text liegt jetzt in „${name(n.nach)}“, die andere Fassung ist unverändert.`;
			await umsteigen(n.nach);
			await auffrischen();
			return;
		}
		if (imText) sucheBald(500, true);
		aufgabenNachlesen(n.pfade);
		// Nach einem Ausfall füllt sich das Lager erst wieder. Bis dahin bleibt die bisherige Liste stehen.
		if (dauerhaft ? n.pfade.some((p) => !liste.includes(p)) : vollstaendig) liste = await lager.liste();
		if (pfad && n.pfade.includes(pfad)) await auffrischen();
	}

	/** Zeigt, was inzwischen im Lager steht, sofern hier niemand mitten im Tippen ist. */
	async function auffrischen() {
		const [p, vorher] = [pfad, gesichert];
		if (p === null) return;
		const e = await lager.lesen(p);
		if (!e || p !== pfad || gesichert !== vorher || schmutzig || sicherlauf) return;
		if (basis?.hash !== e.server?.hash) pdf = null;
		basis = e.server;
		const neu = textVon(e);
		if (neu === text) return;
		text = gesichert = neu;
		flaeche?.aktualisieren(neu);
	}

	/* ---------- Notiz öffnen ---------- */

	let ladelauf = 0;

	async function oeffnen(neu: string | null) {
		const lauf = ++ladelauf;
		if (neu === pfad) {
			aufgabenseite = zuAufgaben();
			return;
		}
		if (!(await sichern())) {
			if (pfad) await goto(adresse(pfad), { replace: true });
			return;
		}
		void speichern();
		if (lauf !== ladelauf) return;
		if (neu === null) {
			pfad = null;
			aufgabenseite = zuAufgaben();
			return;
		}
		try {
			const e = await abgleich.zeigen(neu, offline);
			// Bis hierhin kann in der alten Notiz noch etwas dazugekommen sein.
			if (lauf !== ladelauf || !(await sichern())) return;
			pfad = neu;
			aufgabenseite = false;
			text = gesichert = textVon(e);
			basis = e.server;
			pdf = null;
			leiste = false;
			await tick();
			flaeche?.laden(text);
			void springen();
			void exportStand();
			// Was sich während des Ladens getan hat
			void auffrischen();
		} catch (e) {
			if (lauf !== ladelauf) return;
			melde(e);
			fehler = (e as Error).message;
			pfad = null;
			aufgabenseite = false;
		}
	}

	$effect(() => {
		const neu = page.url.searchParams.get('notiz');
		void Promise.resolve().then(() => oeffnen(neu));
	});

	beforeNavigate((n) => {
		if (n.willUnload && (schmutzig || (!dauerhaft && offene.length))) n.cancel();
	});

	/* ---------- Ordner der Notizliste ---------- */

	function klappen(ordner: string) {
		const vorhanden = new Set(liste.flatMap(ordnerVon));
		const neu = zugeklappt.includes(ordner) ? zugeklappt.filter((o) => o !== ordner) : [...zugeklappt, ordner];
		// Ordner, die es nicht mehr gibt, braucht sich niemand zu merken.
		zugeklappt = neu.filter((o) => vorhanden.has(o));
		localStorage.setItem('zugeklappt', JSON.stringify(zugeklappt));
	}

	// Eine geöffnete Notiz soll in der Liste zu sehen sein. Danach darf ihr Ordner wieder zu.
	$effect(() => {
		const eltern = pfad === null ? [] : ordnerVon(pfad);
		untrack(() => {
			if (!eltern.some((o) => zugeklappt.includes(o))) return;
			zugeklappt = zugeklappt.filter((o) => !eltern.includes(o));
			localStorage.setItem('zugeklappt', JSON.stringify(zugeklappt));
		});
	});

	/* ---------- Suche im Text der Notizen ---------- */

	/** Einzelne Buchstaben stehen in jeder Notiz. */
	const imText = $derived(suche.join('').length > 1);
	/** `null`: noch nicht gesucht */
	let funde = $state.raw<Fundnotiz[] | null>(null);
	let volltext: Suche | null = null;
	let suchtimer: ReturnType<typeof setTimeout> | undefined;
	let suchlauf = 0;
	/** Hierhin geht es, sobald die Notiz geladen ist. */
	let sprung: { pfad: string; zeile: number; muster: RegExp } | null = null;

	/** Alle Notizen liegen im Lager, gesucht wird deshalb auf dem Gerät. Das geht auch ohne Netz. */
	async function suchen(neuLesen: boolean) {
		const lauf = ++suchlauf;
		if (!volltext || neuLesen) {
			const alle = await lager.alle();
			if (lauf !== suchlauf) return;
			(volltext ??= new Suche()).setze(alle);
		}
		funde = volltext.finde(suche);
	}

	function sucheBald(warten: number, neuLesen = false) {
		clearTimeout(suchtimer);
		suchtimer = setTimeout(() => suchen(neuLesen).catch(melde), warten);
	}

	$effect(() => {
		void suche;
		if (imText) return sucheBald(120);
		clearTimeout(suchtimer);
		suchlauf++;
		funde = volltext = sprung = null;
		untrack(() => flaeche)?.finde(null);
	});

	const zurStelle = (p: string, stelle: Stelle, e: MouseEvent) => zurZeile(p, stelle.zeile, suche, e);

	async function zurZeile(p: string, zeile: number, woerter: string[], e: MouseEvent) {
		// In einem neuen Tab geht die Notiz ganz normal auf.
		if (e.ctrlKey || e.metaKey || e.shiftKey) return;
		sprung = { pfad: p, zeile, muster: muster(woerter) };
		leiste = false;
		if (p !== pfad) return;
		e.preventDefault();
		await springen();
	}

	async function springen() {
		const s = sprung;
		sprung = null;
		if (s?.pfad !== pfad || !s) return flaeche?.finde(null);
		// Das Blatt richtet sich erst nach dem Laden ein.
		await tick();
		await new Promise(requestAnimationFrame);
		if (s.pfad !== pfad) return;
		const fund: Fund = { muster: s.muster, zeile: s.zeile, kopf: s.zeile < kopfzeilen(text) };
		flaeche?.finde(fund);
	}

	/* ---------- Aufgaben aus allen Notizen ---------- */

	const AUFGABEN = '/?aufgaben';
	const zuAufgaben = () => page.url.searchParams.has('aufgaben');
	/** Folgt der Adresse erst, wenn die geöffnete Notiz gesichert oder die nächste geladen ist. */
	let aufgabenseite = $state(false);
	let aufgaben = $state.raw<Aufgabennotiz[]>([]);
	const offeneIn = (n: Aufgabennotiz) => n.aufgaben.filter((a) => !a.erledigt).length;
	/** Sind alle Notizen durchgesehen? Bis dahin gelten Zahl und Link vom letzten Mal. */
	let durchgesehen = $state(false);
	const aufgabenzahl = $derived(durchgesehen ? aufgaben.reduce((n, a) => n + (a.ausgeblendet ? 0 : offeneIn(a)), 0) : startbild.zahl);
	/** Auch wenn alles Offene ausgeblendet ist, muss der Weg zum Einblenden bleiben. */
	const aufgabenlink = $derived(aufgabenseite || (durchgesehen ? aufgaben.some(offeneIn) : startbild.link));
	const aufgabenstelle = { oben: 0 };
	const sammlung = new Aufgabensammlung();
	const geaendert = new Set<string>();
	let lesetimer: ReturnType<typeof setTimeout> | undefined;
	let ersterBlick: Promise<void> = Promise.resolve();

	/** Erst die Liste, dann in Ruhe die Aufgaben. Damit dabei nichts rutscht, steht deren Eintrag schon vom letzten Mal da. */
	async function ersteAnzeige() {
		const [alle, namen] = await Promise.all([lager.alle(), lager.liste()]);
		if (namen.length) liste = namen;
		const pause = pausen();
		for (const e of alle) {
			sammlung.aendere(e.pfad, e);
			verweiseMerken([[e.pfad, e]]);
			await pause();
		}
		aufgaben = sammlung.liste();
		durchgesehen = alle.length > 0;
	}

	$effect(() => {
		if (!durchgesehen || !(vollstaendig || dauerhaft)) return;
		const bild = JSON.stringify({ namen: liste, zahl: aufgabenzahl, link: aufgaben.some(offeneIn) });
		try {
			localStorage.setItem(STARTBILD, bild);
		} catch {
			// Speicher voll, dann erscheint die Liste beim nächsten Mal eben etwas später
		}
	});

	function aufgabenNachlesen(pfade: string[]) {
		for (const p of pfade) geaendert.add(p);
		clearTimeout(lesetimer);
		lesetimer = setTimeout(async () => {
			await ersterBlick;
			const jetzt = [...geaendert];
			geaendert.clear();
			const pause = pausen();
			for (const p of jetzt) {
				sammlung.aendere(p, await lager.lesen(p));
				await pause();
			}
			aufgaben = sammlung.liste();
			durchgesehen = true;
		}, 250);
	}

	async function aufgabeHaken(p: string, a: Aufgabe, an: boolean): Promise<boolean> {
		const da = await notizUmschreiben(p, (t) => abhaken(t, a, an));
		if (da === false) hinweis = `„${a.text}“ steht so nicht mehr in der Notiz „${name(p)}“. Die Liste ist jetzt auf dem neuesten Stand.`;
		return da === true;
	}

	/** Ändert eine Notiz aus der Übersicht heraus. Falsch: Die Änderung passt nicht mehr. `null`: Es ging schief und ist gemeldet. */
	async function notizUmschreiben(p: string, wie: (text: string) => string | null): Promise<boolean | null> {
		try {
			const da = await lager.umschreiben(p, wie);
			sammlung.aendere(p, await lager.lesen(p));
			aufgaben = sammlung.liste();
			if (da) baldSenden();
			return da;
		} catch (e) {
			melde(e);
			return null;
		} finally {
			dauerhaft = lager.dauerhaft;
		}
	}

	/* ---------- Links zwischen Notizen ---------- */

	const netz = new Verweisnetz();
	/** Zählt mit, wenn sich an den Links etwas geändert hat. */
	let netzstand = $state(0);
	const erwaehntIn = (p: string | null) => (void netzstand, p === null ? [] : netz.erwaehnungen(p));
	const erwaehnt = $derived(erwaehntIn(pfad));

	function verweiseMerken(alle: [pfad: string, e: Eintrag | undefined][]) {
		if (alle.filter(([p, e]) => netz.merke(p, e ? textVon(e) : null)).length) netzstand++;
	}

	async function verweiseLesen(pfade: string[]) {
		await ersterBlick;
		verweiseMerken(await Promise.all(pfade.map(async (p): Promise<[string, Eintrag | undefined]> => [p, await lager.lesen(p)])));
	}

	/* ---------- Stand des Servers ---------- */

	let gespiegelt: string | null = null;

	async function uebernehmen(neu: Serverstand) {
		sync = neu;
		if (neu.stand === gespiegelt) return;
		await abgleich.spiegeln();
		gespiegelt = neu.stand;
		liste = await lager.liste();
		vollstaendig = true;
		const p = pfad;
		if (p === null || schmutzig || liste.includes(p)) return;
		hinweis = `„${name(p)}“ wurde auf einem anderen Gerät gelöscht oder umbenannt.`;
		await goto('/', { replace: true });
	}

	async function exportStand() {
		const p = pfad;
		if (p === null || offline || umgebung.app) return;
		const s = await api.exportStatus(p).catch(() => null);
		if (p === pfad) pdf = s;
	}

	let geschrieben = 0;
	let takt: ReturnType<typeof takte> | undefined;

	/** Nur solange sich etwas tut, fragt der Tab oft nach. Beim Zurückkehren in den Tab kommt ohnehin alles sofort. */
	const abstand = () =>
		offline || Date.now() - geschrieben < MINUTE / 2 || sync?.zustand === 'offen' || sync?.zustand === 'laeuft' || pdf?.zustand === 'laeuft' ? 8_000 : MINUTE;

	async function nachsehen() {
		if (document.hidden) return;
		if (hinweis === AUSFALL) void erholen(false);
		try {
			const neu = await api.status();
			// Nach einer Funkpause kann sich auf dem Server auch ohne neuen Commit etwas getan haben.
			if (offline) gespiegelt = null;
			if (abgemeldet) fehler = null;
			offline = abgemeldet = false;
			if ((await abgleich.wartet()) && !(await speichern())) return;
			await uebernehmen(neu);
			if (pdf?.zustand === 'laeuft' && !pdfLaeuft) await exportStand();
		} catch (e) {
			melde(e);
		}
	}

	onMount(() => {
		const dunkles = matchMedia('(prefers-color-scheme: dark)');
		const farbe = () => {
			const t = document.documentElement.dataset.theme;
			dunkel = t ? t === 'dark' : dunkles.matches;
		};
		farbe();
		dunkles.addEventListener('change', farbe);
		ersterBlick = ersteAnzeige().catch(melde);
		void lager.offene().then((o) => (offene = o));
		const taub = lager.hoeren((n) => void beiNachricht(n));
		// Geteilt, aber noch nicht abgelegt, etwa weil erst eine Anmeldung nötig war
		const ablegen = async () => {
			const { sendungen } = await eingang.geteilte().catch(() => ({ sendungen: [] }));
			if (sendungen.length) await goto(ABLEGEN);
		};
		if (!page.url.searchParams.has('notiz')) void ablegen();
		// In der App stehen die Dateien schon bereit. Was andere Geräte geändert haben, kommt gleich danach.
		void nachsehen().then(() => (umgebung.app ? abgleichen() : undefined));
		void navigator.serviceWorker?.ready.then((sw) => sw.active?.postMessage('seiten'));
		const verbunden = () => void nachsehen();
		const getrennt = () => {
			offline = umgebung.ohneNetz();
			takt?.eiliger();
		};
		addEventListener('online', verbunden);
		addEventListener('offline', getrennt);
		takt = takte(nachsehen, abstand);
		const sicht = () => {
			if (!document.hidden) return void abgleichen();
			// Beim Wegwischen am Handy bleibt oft keine Zeit für einen normalen Aufruf.
			if (schmutzig || offene.length) void speichern(true);
		};
		document.addEventListener('visibilitychange', sicht);
		return () => {
			taub();
			clearTimeout(suchtimer);
			clearTimeout(lesetimer);
			takt?.halt();
			removeEventListener('online', verbunden);
			removeEventListener('offline', getrennt);
			document.removeEventListener('visibilitychange', sicht);
			dunkles.removeEventListener('change', farbe);
		};
	});

	function ansichtWaehlen(neu: Ansicht) {
		ansicht = neu;
		localStorage.setItem('ansicht', neu);
	}

	function farbwechsel() {
		dunkel = !dunkel;
		const t = dunkel ? 'dark' : 'light';
		document.documentElement.dataset.theme = t;
		localStorage.setItem('theme', t);
	}

	/* ---------- Export ---------- */

	async function exportieren(format: 'pdf' | 'tex') {
		if (!pfad) return;
		const p = pfad;
		// Das Fenster muss direkt beim Klick aufgehen, sonst blockt es der Browser.
		const fenster = format === 'pdf' ? window.open('', '_blank') : null;
		if (fenster) fenster.document.body.textContent = 'Das PDF wird gesetzt …';
		pdfLaeuft = true;
		try {
			if (!(await speichern())) {
				fenster?.close();
				if (offline) hinweis = 'Exportieren geht erst wieder mit Netz.';
				return;
			}
			await api.exportBauen(p, format);
			const url = api.exportUrl(p, format);
			if (fenster) fenster.location.href = url;
			else location.href = url;
			await exportStand();
			if (pdf?.meldung) hinweis = `Exportiert, aber mit Hinweisen:\n${pdf.meldung}`;
		} catch (e) {
			fenster?.close();
			melde(e);
			await exportStand();
		} finally {
			pdfLaeuft = false;
		}
	}

	function textUebernehmen(neu: string) {
		if (neu === text) return;
		flaeche?.aktualisieren(neu);
		beiAenderung(neu);
	}

	/** Macht die Notiz zur Präsentation oder wieder zur gewöhnlichen Notiz. */
	const praesentationWechseln = () => textUebernehmen(praesentationSetzen(text, !praesentation));

	async function praesentieren(ziel: 'praesentation' | 'praesentation/druck') {
		const p = pfad!;
		if (umgebung.app) return void ((await speichern()) && (await goto(`/${ziel}?notiz=${encodeURIComponent(p)}`)));
		// Wie beim PDF: Das Fenster muss direkt beim Klick aufgehen.
		const fenster = window.open('', '_blank');
		// Der Vortrag liest aus demselben Lager. Nur wenn das nicht hält, muss der Text erst zum Server.
		if (!(dauerhaft ? await sichern() : await speichern())) return fenster?.close();
		const url = `/${ziel}?notiz=${encodeURIComponent(p)}`;
		if (fenster) fenster.location.href = url;
		else location.href = url;
	}

	/* ---------- Teilen mit Gästen ---------- */

	async function teilenOeffnen(p: string) {
		if (p === pfad) await speichern();
		const e = await lager.lesen(p);
		await teilen?.oeffnen(p, !!e && istPraesentation(textVon(e)));
	}

	/** Zeigt den Vorschlag, bei mehreren die Auswahl. */
	async function vorschlagAnsehen(p: string) {
		try {
			const alle = (await api.freigaben(p)).flatMap((f) => f.gaeste.filter((g) => g.offen).map((g) => [f.id, g.nr] as const));
			if (alle.length === 1) await vorschlag?.oeffnen(...alle[0]);
			else await teilenOeffnen(p);
		} catch (e) {
			melde(e);
		}
	}

	async function serverNeuLesen() {
		try {
			gespiegelt = null;
			await uebernehmen(await api.status());
		} catch (e) {
			melde(e);
		}
	}

	async function entschieden(art: Bescheid['art'], wer: string) {
		await serverNeuLesen();
		hinweis = art === 'angenommen' ? `Die Änderungen von ${wer} stehen jetzt in der Notiz.` : `Die Änderungen von ${wer} sind abgelehnt. Deine Notiz ist unverändert.`;
	}

	/* ---------- Frühere Fassungen und Papierkorb ---------- */

	function fassungEinsetzen(p: string, alt: string, zeit: string) {
		if (p !== pfad) throw new Error('Diese Notiz ist nicht mehr geöffnet.');
		textUebernehmen(alt);
		hinweis = `Fassung zurückgeholt (${zeitpunkt(zeit)}). Dein Text von eben steht jetzt selbst unter „Fassungen“.`;
	}

	async function notizZurueck(p: string) {
		await abgleich.lesen(p);
		liste = await lager.liste();
		await goto(adresse(p));
		hinweis = `„${name(p)}“ ist wieder da.`;
	}

	/* ---------- Anlegen, umbenennen, löschen ---------- */

	const neueNotiz = () => neudialog?.oeffnen(pfad?.includes('/') ? pfad.slice(0, pfad.lastIndexOf('/') + 1) : '');

	function dialogOeffnen(art: typeof dialogArt, ziel: string) {
		dialogArt = art;
		dialogPfad = ziel;
		dialogFehler = null;
		dialogName = ziel.replace(/\.md$/i, '');
		dialog.showModal();
	}

	async function dialogAusfuehren(e: SubmitEvent) {
		e.preventDefault();
		dialogFehler = null;
		try {
			if (dialogArt === 'loeschen') await loeschen(dialogPfad);
			else {
				const ziel = pruefeNotizPfad(`${dialogName.trim().replace(/\.md$/i, '')}.md`);
				if (ziel !== dialogPfad) await umbenennen(dialogPfad, ziel);
			}
			dialog.close();
		} catch (e) {
			dialogFehler = (e as Error).message;
		}
	}

	async function anlegen(ziel: string, inhalt: string) {
		if (await lager.lesen(ziel)) throw new Error('Diese Notiz gibt es schon');
		let versucht: string | null = null;
		if (!offline) {
			try {
				await api.speichern(ziel, inhalt, null);
			} catch (e) {
				if (!ohneVerbindung(e)) throw e;
				melde(e);
				versucht = inhalt;
			}
		}
		if (offline) {
			await lager.anlegen(ziel, inhalt, versucht);
			void spaeterSenden();
		} else await abgleich.lesen(ziel);
		liste = await lager.liste();
		await goto(adresse(ziel));
	}

	/** Bringt alles auf den Server. Hat sich die Notiz dabei verändert, soll niemand blind weitermachen. */
	async function vorherSenden(p: string, was: string) {
		await sichern();
		const vorher = await lager.lesen(p);
		if (!(await speichern())) throw new Error(`${was} geht erst, wenn alle Änderungen auf dem Server sind.`);
		const nachher = await lager.lesen(p);
		if (!vorher || !nachher || textVon(vorher) !== textVon(nachher)) {
			throw new Error('Diese Notiz wurde gerade anderswo geändert. Sieh sie dir bitte erst an.');
		}
	}

	async function umbenennen(alt: string, ziel: string) {
		await vorherSenden(alt, 'Umbenennen');
		const r = await api.umbenennen(alt, ziel);
		// Beim Umzug in einen anderen Ordner passt der Server die Wege zu den Bildern an.
		const e = await abgleich.lesen(r.pfad);
		const offen = alt === pfad;
		if (offen) {
			pfad = r.pfad;
			pdf = null;
			basis = e.server;
			const neu = textVon(e);
			if (neu !== text) {
				text = gesichert = neu;
				await tick();
				flaeche?.aktualisieren(neu);
			}
		}
		await lager.entfernen(alt);
		liste = await lager.liste();
		if (offen) await goto(adresse(r.pfad), { replace: true });
		// Links in anderen Notizen hat der Server angepasst.
		await serverNeuLesen();
	}

	async function loeschen(alt: string) {
		await vorherSenden(alt, 'Löschen');
		await api.loeschen(alt);
		const offen = alt === pfad;
		if (offen) pfad = null;
		await lager.entfernen(alt);
		liste = await lager.liste();
		if (offen) await goto('/', { replace: true });
		// Den Knopf, von dem aus gelöscht wurde, gibt es nicht mehr.
		dialog.addEventListener('close', () => listenfeld.focus({ preventScroll: true }), { once: true });
	}

	/** Beim Abmelden bleibt nichts auf dem Gerät zurück. */
	async function abmelden(e: SubmitEvent) {
		e.preventDefault();
		const formular = e.currentTarget as HTMLFormElement;
		if (!(await speichern()) || offline) {
			hinweis = offene.length
				? 'Abmelden löscht die Notizen von diesem Gerät. Einige sind noch nicht auf dem Server, versuch es mit Netz noch einmal.'
				: 'Abmelden geht erst wieder mit Netz.';
			leiste = false;
			return;
		}
		await lager.leeren();
		await eingang.leeren().catch(() => {});
		for (const k of ['ablegen', 'ablegen-art']) localStorage.removeItem(k);
		durchgesehen = false;
		for (const k of ['zugeklappt', STARTBILD]) localStorage.removeItem(k);
		buch.vergessen();
		await globalThis.caches?.delete(BILDLAGER);
		formular.submit();
	}

	async function konflikteGelesen() {
		sync = await api.quittieren().catch(() => sync);
	}
</script>

{#snippet aktion(symbol: Symbolname, label: string, titel: string | undefined, tu: () => void, aus = false)}
	<button
		disabled={aus}
		title={titel}
		onclick={() => {
			mehr?.hidePopover();
			tu();
		}}
	>
		<Symbol name={symbol} />{label}
	</button>
{/snippet}

{#snippet inhalt(o: Ordner)}
	{#if o.notizen.length}
		<ul>
			{#each o.notizen as p (p)}
				<li>
					<a href={adresse(p)} aria-current={p === pfad ? 'page' : undefined} onclick={() => (leiste = false)}><Laufname text={name(p)} /></a>
					{const geteilt = $derived(sync?.geteilt[p])}
					{#if !umgebung.app}<button class={['teilen', { geteilt: geteilt !== undefined }]} onclick={() => teilenOeffnen(p)} disabled={offline} aria-label="„{name(p)}“ teilen{geteilt ? `, ${geteilt} offen` : geteilt === 0 ? ', ist geteilt' : ''}" title={offline ? NUR_ONLINE : geteilt === undefined ? 'Teilen' : 'Geteilt'}><Symbol name="teilen" />{#if geteilt}<span class="zahl">{geteilt}</span>{/if}</button>{/if}
					<button onclick={() => dialogOeffnen('umbenennen', p)} disabled={offline} aria-label="„{name(p)}“ umbenennen" title={offline ? NUR_ONLINE : 'Umbenennen'}><Symbol name="stift" /></button>
					<button onclick={() => dialogOeffnen('loeschen', p)} disabled={offline} aria-label="„{name(p)}“ löschen" title={offline ? NUR_ONLINE : 'Löschen'}><Symbol name="eimer" /></button>
				</li>
			{/each}
		</ul>
	{/if}
	{#each o.unter as u (u.pfad)}
		<!-- Beim Suchen sind alle Treffer zu sehen, egal was zugeklappt ist. -->
		{const offen = $derived(!!suche.length || !zugeklappt.includes(u.pfad))}
		<h2 class={{ aktiv: !offen && pfad?.startsWith(`${u.pfad}/`) }}>
			<button aria-expanded={offen} disabled={!!suche.length} onclick={() => klappen(u.pfad)}><Symbol name="klappen" /><Laufname text={u.name} /></button>
		</h2>
		{#if offen}<div class="unter">{@render inhalt(u)}</div>{/if}
	{/each}
{/snippet}

<!-- Beim Drehen des Handys kann aus dem Menü eine Knopfreihe werden. -->
<svelte:window onresize={() => mehr?.hidePopover()} />

<svelte:head><title>{pfad ? `${name(pfad)} · Lakritzel` : aufgabenseite ? 'Offene Aufgaben · Lakritzel' : 'Lakritzel'}</title></svelte:head>

<div class={['app', { leiste }]}>
	<nav aria-label="Notizen">
		<div class="navkopf">
			<input type="search" placeholder="Notizen durchsuchen" aria-label="Notizen durchsuchen" bind:value={filter} />
			<button class="haupt" onclick={neueNotiz}>Neu</button>
		</div>
		{#if aufgabenlink}
			<a class="aufgaben" href={AUFGABEN} aria-current={aufgabenseite ? 'page' : undefined} onclick={() => (leiste = false)}><Symbol name="aufgaben" />Offene Aufgaben<span>{aufgabenzahl}</span></a>
		{/if}
		<p class="ansage" role="status">{funde ? (new Set([...treffer, ...funde.map((f) => f.pfad)]).size || 'Keine') + ' Notizen gefunden' : ''}</p>
		<div class="liste" bind:this={listenfeld} tabindex="-1">
			{#if treffer.length}
				{#if funde?.length}<h2 class="art">Im Namen</h2>{/if}
				{@render inhalt(wurzel)}
			{:else if !suche.length}
				<p class="leer">{vollstaendig || (offline && dauerhaft) ? 'Noch keine Notizen.' : offline ? 'Ohne Netz sind deine Notizen gerade nicht zu erreichen.' : 'Notizen werden geladen …'}</p>
			
			{:else if !imText || funde?.length === 0}<p class="leer">Nichts gefunden.</p>{/if}
			{#if funde?.length}
				<h2 class="art">Im Text</h2>
				<Fundliste {funde} {pfad} {adresse} beiStelle={zurStelle} />
			{/if}
		</div>
		<div class="navfuss">
			<button class="sync" onclick={abgleichen} disabled={sync?.zustand === 'laeuft' && !offline} title="Jetzt abgleichen">
				<span class="punkt {offline ? '' : sync?.zustand}"></span>{syncText || 'Abgleichen'}
			</button>
			<Farbschalter {dunkel} beiWechsel={farbwechsel} />
			{#if umgebung.app}
				<a class="knopf verbindung" href="/einrichten">Verbindung</a>
			{:else}
			<button class="papierkorb" onclick={() => zeitmaschine?.papierkorb()} disabled={offline} aria-label="Papierkorb" title={offline ? NUR_ONLINE : 'Papierkorb'}><Symbol name="eimer" /></button>
			<a class="knopf schild" href="/sicherheit" aria-label="Sicherheit" title="Anmeldung absichern"><Symbol name="schild" /></a>
			<form method="POST" action="/logout" onsubmit={abmelden}><button>Abmelden</button></form>
			{/if}
		</div>
	</nav>
	{#if leiste}<button class="schleier" aria-label="Liste schließen" onclick={() => (leiste = false)}></button>{/if}

	<main>
		<header>
			<button class="menue" aria-label="Notizen" aria-expanded={leiste} onclick={() => (leiste = !leiste)}><Symbol name="menue" />{#if !pfad && !aufgabenseite}Notizen{/if}</button>
			{#if pfad}
				<div class="titel">
					<h1 title={pfad}>{name(pfad)}</h1>
					<span class="stand" aria-live="polite">{stand}</span>
				</div>
				<div class="gruppe" role="group" aria-label="Ansicht">
					{#each Object.entries(ANSICHTEN) as [wert, label] (wert)}
						<button class={wert} aria-label={label} title={label} aria-pressed={ansicht === wert} onclick={() => ansichtWaehlen(wert as Ansicht)}>
							<Symbol name={wert as Ansicht} /><span>{label}</span>
						</button>
					{/each}
				</div>
				{#if !umgebung.app || praesentation}<button class="mehr" popovertarget="aktionen" aria-label="Präsentieren und exportieren"><Symbol name="mehr" /></button>{/if}
				<div class="aktionen" id="aktionen" popover bind:this={mehr}>
					{#if praesentation}
						{@render aktion('praesentieren', 'Präsentieren', 'Als Folien in einem neuen Tab zeigen', () => praesentieren('praesentation'))}
						{#if !umgebung.app}{@render aktion('drucken', 'Folien-PDF', 'Folien über den Browser als PDF speichern', () => praesentieren('praesentation/druck'))}{/if}
					{/if}
					{#if !umgebung.app}
					{@render aktion('vorlage', 'Vorlage', offline ? NUR_ONLINE : 'Vorlage und Schrift wählen', () => vorlagen?.oeffnen(text), offline)}
					{@render aktion(
						'pdf',
						pdfLaeuft || pdf?.zustand === 'laeuft' ? 'PDF …' : pdf?.zustand === 'fertig' ? 'PDF ✓' : 'PDF',
						offline ? NUR_ONLINE : pdf?.zustand === 'fertig' ? 'Das PDF ist aktuell' : 'PDF erzeugen und öffnen',
						() => exportieren('pdf'),
						pdfLaeuft || offline
					)}
					{@render aktion('tex', 'TeX', offline ? NUR_ONLINE : undefined, () => exportieren('tex'), pdfLaeuft || offline)}
					{@render aktion('fassungen', 'Fassungen', offline ? NUR_ONLINE : 'Frühere Fassungen ansehen und zurückholen', () => zeitmaschine?.fassungen(pfad!, () => text), offline)}
					{#if offline}<p>Fassungen, Vorlage, PDF und TeX gehen erst wieder mit Netz.</p>{/if}
					{/if}
				</div>
			{:else if aufgabenseite}
				<div class="titel">
					<h1>Offene Aufgaben</h1>
					<span class="stand" aria-live="polite">{stand}</span>
				</div>
			{/if}
		</header>

		{#if fehler}
			<div class="meldung fehler" role="alert">
				<p>{fehler}{#if !dauerhaft && !uebertragen} Dein Text ist noch nicht gespeichert, lass diesen Tab offen.{/if}</p>
				{#if abgemeldet}<a href="/login" target="_blank">Im neuen Tab anmelden</a>
				{:else}<button onclick={() => (fehler = null)}>Schließen</button>{/if}
			</div>
		{/if}
		{#if sync?.zustand === 'fehler'}
			<div class="meldung fehler" role="alert">
				<p>Abgleich mit Git fehlgeschlagen. Deine Notizen sind lokal gesichert.{'\n'}{sync.fehler}</p>
				<button onclick={abgleichen}>Nochmal versuchen</button>
			</div>
		{/if}
		{#if vorschlaege.length && vertagt !== JSON.stringify(vorschlaege)}
			<div class="meldung" role="status">
				<p>
					Gäste schlagen Änderungen vor:
					{#each vorschlaege as [p] (p)}<button onclick={() => vorschlagAnsehen(p)}>{name(p)} ansehen</button>{' '}{/each}
				</p>
				<button onclick={() => (vertagt = JSON.stringify(vorschlaege))}>Später</button>
			</div>
		{/if}
		{#if sync?.konflikte.length}
			<div class="meldung" role="status">
				<p>
					Zwei Fassungen kollidierten. Deine liegt als Kopie daneben:
					{#each sync.konflikte as k (k)}<a href={adresse(k)}>{name(k)}</a>{' '}{/each}
				</p>
				<button onclick={konflikteGelesen}>Verstanden</button>
			</div>
		{/if}
		{#if hinweis}
			<div class="meldung" role="status"><p>{hinweis}</p><button onclick={() => (hinweis = null)}>Schließen</button></div>
		{/if}

		{#if pfad}
			<Schreibflaeche bind:this={flaeche} {pfad} {dunkel} {ansicht} notizen={liste} {praesentation} beiPraesentation={praesentationWechseln} beiVorlage={offline || umgebung.app ? undefined : () => vorlagen?.oeffnen(text)} {beiAenderung} beiSpeichern={abgleichen} />
			{#if erwaehnt.length}
				<p class="erwaehnt">Erwähnt in: {#each erwaehnt as p, i (p)}{i ? ', ' : ''}<a href={adresse(p)} title={p.replace(/\.md$/i, '')}>{name(p)}</a>{/each}</p>
			{/if}
		{:else if aufgabenseite}
			<Aufgaben notizen={aufgaben} stelle={aufgabenstelle} {adresse} beiHaken={aufgabeHaken} beiAusblenden={async (p, aus) => void (await notizUmschreiben(p, (t) => aufgabenAusblenden(t, aus)))} beiSprung={(p, a, e) => zurZeile(p, a.zeile, [a.text], e)} />
		{:else}
			<div class="start">
				<h1>Lakritzel</h1>
				<p>Wähle links eine Notiz oder leg eine neue an.</p>
				<button class="haupt" onclick={neueNotiz}>Neue Notiz</button>
			</div>
		{/if}
	</main>
</div>

<Neu bind:this={neudialog} {lager} {offline} beiAnlegen={anlegen} />
<Vorlagen bind:this={vorlagen} beiUebernahme={textUebernehmen} />
<Teilen bind:this={teilen} beiAenderung={serverNeuLesen} beiVorschlag={(id, nr) => vorschlag?.oeffnen(id, nr)} />
<Vorschlag bind:this={vorschlag} {dunkel} vorher={speichern} beiEntscheidung={entschieden} />
<Zeitmaschine bind:this={zeitmaschine} {dunkel} vorher={speichern} beiFassung={fassungEinsetzen} beiNotiz={notizZurueck} />

<dialog bind:this={dialog} aria-labelledby="dialogtitel">
	<form onsubmit={dialogAusfuehren}>
		<h2 id="dialogtitel">
			{dialogArt === 'umbenennen' ? 'Notiz umbenennen' : 'Notiz löschen?'}
		</h2>
		{#if dialogArt === 'loeschen'}
			<p>„{dialogPfad.replace(/\.md$/i, '')}“ verschwindet aus der Liste. Bilder, die nur hier vorkommen, werden mitgelöscht. {#if sync?.geteilt[dialogPfad] !== undefined}Freigabelinks enden damit. {/if}{umgebung.app ? 'In Git bleibt alles erhalten.' : 'Aus dem Papierkorb unten in der Liste holst du alles wieder zurück.'}</p>
			{const verweisen = $derived(erwaehntIn(dialogPfad))}
			{#if verweisen.length}<p>Links hierher stehen noch in: {verweisen.map(name).join(', ')}.</p>{/if}
		{:else}
			<label for="dialogname">Name, mit / für Ordner</label>
			<input id="dialogname" bind:value={dialogName} placeholder="Ordner/Name" required autocomplete="off" />
		{/if}
		{#if dialogFehler}<p class="fehler" role="alert">{dialogFehler}</p>{/if}
		<div class="knoepfe">
			<button type="button" onclick={() => dialog.close()}>Abbrechen</button>
			<button class="haupt">{dialogArt === 'umbenennen' ? 'Umbenennen' : 'Löschen'}</button>
		</div>
	</form>
</dialog>

<style>
	.app {
		display: grid;
		grid-template-columns: 17rem minmax(0, 1fr);
		height: 100dvh;
	}
	nav {
		display: flex;
		flex-direction: column;
		min-height: 0;
		background: var(--color-surface);
		border-right: 1px solid var(--color-border);
	}
	.verbindung {
		display: inline-flex;
		align-items: center;
		color: inherit;
		text-decoration: none;
	}
	.papierkorb,
	.schild {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.5rem;
		padding: 0;
		color: inherit;
	}
	.navkopf,
	.navfuss {
		display: flex;
		gap: var(--space-2);
		padding: var(--space-3);
	}
	.navkopf input {
		min-width: 0;
		min-height: 2.5rem;
	}
	.navfuss {
		flex-wrap: wrap;
		border-top: 1px solid var(--color-border);
	}
	.aufgaben {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin: 0 var(--space-3) var(--space-2);
		padding: var(--space-2);
		border-radius: var(--radius);
		color: inherit;
		text-decoration: none;
	}
	.aufgaben:is(:hover, [aria-current]) {
		background: var(--color-bg);
	}
	.aufgaben[aria-current] {
		color: var(--color-primary);
		font-weight: 700;
	}
	.aufgaben span {
		margin-left: auto;
		color: var(--color-muted);
		font-variant-numeric: tabular-nums;
	}
	.navfuss form {
		display: contents;
	}
	.sync {
		flex: 1 0 100%;
		text-align: left;
	}
	.punkt {
		display: inline-block;
		width: 0.6rem;
		height: 0.6rem;
		margin-right: var(--space-2);
		border-radius: 50%;
		background: var(--color-muted);
	}
	.punkt.aktuell {
		background: var(--color-code);
	}
	.punkt.fehler {
		background: var(--color-danger);
	}
	.liste {
		flex: 1;
		overflow-y: auto;
		padding: 0 var(--space-3) var(--space-4);
	}
	.liste h2 {
		margin: var(--space-1) 0 0;
		font-size: 0.9rem;
		color: var(--color-muted);
	}
	.liste h2.art {
		padding: var(--space-2) var(--space-2) 0;
	}
	/* Nur für Vorleseprogramme */
	.ansage {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: 0;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.liste h2.aktiv {
		color: var(--color-primary);
	}
	.liste h2 button {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		width: 100%;
		padding: var(--space-1) var(--space-2) var(--space-1) 0;
		border-color: transparent;
		background: none;
		text-align: left;
	}
	.liste h2 button:hover:not(:disabled) {
		border-color: transparent;
		background: var(--color-bg);
	}
	.liste h2 button:disabled {
		opacity: 1;
	}
	.liste h2 :global(svg) {
		transition: transform 0.12s;
	}
	.liste h2 [aria-expanded='true'] :global(svg) {
		transform: rotate(90deg);
	}
	/* Der Strich führt vom Pfeil des Ordners nach unten. */
	.unter {
		margin-left: 0.6rem;
		padding-left: var(--space-1);
		border-left: 1px solid var(--color-border);
	}
	.liste ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.liste:focus {
		outline: none;
	}
	.liste li {
		display: flex;
		align-items: center;
		border-radius: var(--radius);
	}
	.liste li:is(:hover, :has([aria-current])) {
		background: var(--color-bg);
	}
	.liste a {
		flex: 1;
		min-width: 0;
		padding: var(--space-2);
		border-radius: var(--radius);
		color: inherit;
		text-decoration: none;
	}
	.liste a[aria-current] {
		color: var(--color-primary);
		font-weight: 700;
	}
	.liste li button {
		display: grid;
		place-items: center;
		flex: none;
		width: 2rem;
		min-height: 2rem;
		padding: 0;
		border-color: transparent;
		background: none;
		color: var(--color-muted);
	}
	.liste li button:hover:not(:disabled) {
		border-color: transparent;
		color: var(--color-primary);
	}
	.liste li button:last-child:hover:not(:disabled) {
		color: var(--color-danger);
	}
	.liste .teilen {
		position: relative;
	}
	.liste .geteilt {
		color: var(--color-link);
	}
	.zahl {
		position: absolute;
		top: 0;
		right: 0;
		min-width: 1.1rem;
		border-radius: 1rem;
		background: var(--color-primary);
		color: var(--color-on-primary);
		font-size: 0.75rem;
		font-weight: 700;
		line-height: 1.1rem;
	}
	/* Mit der Maus reicht es, wenn die Knöpfe an der Zeile erscheinen, um die es geht. Sonst gehört ihr Platz dem Namen. */
	@media (hover: hover) and (min-width: 801px) {
		.liste li:not(:hover, :has(:focus-visible)) button:not(.geteilt) {
			width: 0;
			border-width: 0;
			overflow: hidden;
			opacity: 0;
		}
	}
	@media (hover: none), (max-width: 800px) {
		.liste li button {
			width: 2.75rem;
			min-height: 2.75rem;
		}
		.liste h2 button {
			min-height: 2.75rem;
		}
	}
	.leer {
		color: var(--color-muted);
		padding: var(--space-2);
	}
	main {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		padding: var(--space-3);
		border-bottom: 1px solid var(--color-border);
	}
	h1 {
		margin: 0;
		font-size: 1.15rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.titel {
		display: flex;
		align-items: baseline;
		gap: var(--space-3);
		min-width: 0;
		margin-right: auto;
	}
	.stand {
		flex: none;
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.menue,
	.mehr,
	.schleier {
		display: none;
	}
	.gruppe {
		display: flex;
	}
	@media not ((max-width: 800px) or ((max-width: 960px) and (max-height: 500px) and (pointer: coarse))) {
		/* Hebt auf, was der Browser einem geschlossenen Popover mitgibt. */
		.aktionen {
			display: flex;
			position: static;
			gap: var(--space-2);
			margin: 0;
			padding: 0;
			border: 0;
			overflow: visible;
			background: none;
			color: inherit;
		}
		.aktionen p,
		header :is(.gruppe, .aktionen) :global(svg) {
			display: none;
		}
	}
	.gruppe button {
		border-radius: 0;
		margin-left: -1px;
	}
	.gruppe button:first-child {
		border-radius: var(--radius) 0 0 var(--radius);
	}
	.gruppe button:last-child {
		border-radius: 0 var(--radius) var(--radius) 0;
	}
	.gruppe [aria-pressed='true'] {
		background: var(--color-surface);
		color: var(--color-primary);
		font-weight: 700;
	}
	.meldung {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-3);
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-border);
	}
	.meldung p {
		margin: 0;
		max-height: 9rem;
		overflow: auto;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.meldung a {
		color: var(--color-link);
	}
	.erwaehnt {
		flex: none;
		max-height: 5rem;
		margin: 0;
		padding: var(--space-2) var(--space-3);
		overflow: auto;
		border-top: 1px solid var(--color-border);
		color: var(--color-muted);
		overflow-wrap: anywhere;
	}
	.erwaehnt a {
		color: var(--color-link);
	}
	.start {
		margin: auto;
		padding: var(--space-4);
		text-align: center;
	}
	.start h1 {
		font-size: 2.2rem;
		color: var(--color-primary);
	}
	dialog {
		width: min(26rem, calc(100vw - 2rem));
		padding: var(--space-5);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: var(--color-text);
	}
	dialog::backdrop,
	.schleier {
		background: rgb(30 20 10 / 0.45);
	}
	dialog h2 {
		margin: 0 0 var(--space-4);
		font-size: 1.3rem;
	}
	.knoepfe {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-4);
	}
	@media (max-width: 800px), (max-width: 960px) and (max-height: 500px) and (pointer: coarse) {
		.app {
			grid-template-columns: minmax(0, 1fr);
		}
		nav {
			position: fixed;
			inset: 0 auto 0 0;
			z-index: 2;
			width: min(20rem, 85vw);
			visibility: hidden;
			transform: translateX(-100%);
			transition: transform 0.18s, visibility 0.18s;
		}
		.leiste nav {
			visibility: visible;
			transform: none;
		}
		.schleier {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 1;
			border: 0;
			border-radius: 0;
		}
		header {
			flex-wrap: nowrap;
			gap: var(--space-2);
			padding: var(--space-2);
		}
		.menue,
		.mehr,
		.gruppe button {
			display: flex;
			align-items: center;
			justify-content: center;
			gap: var(--space-2);
			flex: none;
			min-width: 2.75rem;
			min-height: 2.75rem;
			padding: 0 var(--space-2);
		}
		.menue,
		.mehr {
			border-color: transparent;
		}
		.titel {
			flex: 1;
			flex-direction: column;
			align-items: stretch;
			gap: 0;
			line-height: 1.3;
		}
		.stand {
			font-size: 0.875rem;
		}
		.gruppe .beides,
		.gruppe span {
			display: none;
		}
		.aktionen {
			inset: 3.75rem var(--space-2) auto auto;
			width: 14rem;
			margin: 0;
			padding: var(--space-1);
			border: 1px solid var(--color-border);
			border-radius: var(--radius);
			background: var(--color-bg);
			color: inherit;
			box-shadow: 0 6px 20px rgb(30 20 10 / 0.25);
		}
		.aktionen button {
			display: flex;
			align-items: center;
			gap: var(--space-3);
			width: 100%;
			min-height: 2.75rem;
			border-color: transparent;
		}
		.aktionen p {
			margin: 0;
			padding: var(--space-2) var(--space-3);
			color: var(--color-muted);
			font-size: 0.9rem;
		}
	}
	/* Quer ist die Höhe knapp, dafür passt mehr nebeneinander. */
	@media (max-width: 960px) and (max-height: 500px) and (pointer: coarse) {
		nav {
			width: 26rem;
		}
		.navkopf,
		.navfuss {
			padding: var(--space-2) var(--space-3);
		}
		.navfuss {
			flex-wrap: nowrap;
		}
		.sync {
			flex: 1;
			min-width: 0;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		header {
			padding-block: var(--space-1);
		}
		.titel {
			flex-direction: row;
			align-items: baseline;
			gap: var(--space-3);
		}
		h1 {
			flex: 0 1 auto;
		}
		.aktionen {
			top: 3.25rem;
			max-height: calc(100dvh - 3.75rem);
		}
	}
	/* So niedrig ist es nur mit offener Bildschirmtastatur. Der Platz gehört dann dem Text. */
	@media (max-width: 960px) and (max-height: 260px) and (pointer: coarse) {
		header,
		.erwaehnt {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		nav,
		.liste h2 :global(svg) {
			transition: none;
		}
	}
</style>
