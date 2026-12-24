<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Abgleich } from '#lib/abgleich.ts';
	import { api, ApiFehler, ohneVerbindung } from '#lib/api.ts';
	import Schreibflaeche from '#lib/components/Schreibflaeche.svelte';
	import Symbol, { type Symbolname } from '#lib/components/Symbol.svelte';
	import Vorlagen from '#lib/components/Vorlagen.svelte';
	import { ANSICHTEN, BILDLAGER, SCHMAL, SENDEN, type Ansicht } from '#lib/constants.ts';
	import { istPraesentation, praesentationSetzen } from '#lib/kopfbereich.ts';
	import { Lager, type Nachricht, textVon } from '#lib/lager.ts';
	import { pruefeNotizPfad } from '#lib/pfade.ts';
	import type { ExportStatus, Fassung, SyncStatus } from '#lib/typen.ts';

	/** So lange nach dem letzten Tastendruck geht der Text zum Server. Auf dem Gerät liegt er sofort. */
	const SENDEPAUSE = 1200;

	const lager = new Lager();
	const abgleich = new Abgleich(lager);

	function gemerkteAnsicht(): Ansicht {
		const a = localStorage.getItem('ansicht') ?? '';
		// Für zwei Flächen nebeneinander ist ein Handy zu schmal.
		if (!Object.hasOwn(ANSICHTEN, a) || (a === 'beides' && matchMedia(SCHMAL).matches)) return 'kritzeln';
		return a as Ansicht;
	}

	let liste = $state<string[]>([]);
	let filter = $state('');
	let pfad = $state<string | null>(null);
	let text = $state('');
	/** Stand des Textes im Lager auf diesem Gerät */
	let gesichert = $state('');
	/** Serverfassung, auf der `gesichert` beruht */
	let basis: Fassung | null = null;
	/** Notizen, die der Server noch nicht hat */
	let offene = $state<string[]>([]);
	let offline = $state(!navigator.onLine);
	let dauerhaft = $state(lager.dauerhaft);
	let sync = $state<SyncStatus | null>(null);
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
	/** Aktionen der Notiz: auf breiten Schirmen eine Reihe Knöpfe, auf schmalen ein Menü */
	let mehr = $state<HTMLElement>();
	let listenfeld: HTMLElement;
	let dialog: HTMLDialogElement;
	let dialogArt = $state<'neu' | 'umbenennen' | 'loeschen'>('neu');
	/** Notiz, die umbenannt oder gelöscht wird. Sie muss nicht die geöffnete sein. */
	let dialogPfad = $state('');
	let dialogName = $state('');
	let dialogFehler = $state<string | null>(null);

	const praesentation = $derived(istPraesentation(text));
	const schmutzig = $derived(pfad !== null && text !== gesichert);
	const uebertragen = $derived(!schmutzig && (pfad === null || !offene.includes(pfad)));
	const stand = $derived(pdfLaeuft ? 'Exportiert …' : uebertragen ? 'Gespeichert' : offline && dauerhaft && !schmutzig ? 'Offline gesichert' : 'Ungespeichert');
	const gruppen = $derived.by(() => {
		const f = filter.trim().toLocaleLowerCase('de');
		const g = new Map<string, string[]>([['', []]]);
		for (const p of liste) {
			if (f && !p.toLocaleLowerCase('de').includes(f)) continue;
			const ordner = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
			g.set(ordner, [...(g.get(ordner) ?? []), p]);
		}
		return [...g].filter(([, e]) => e.length);
	});
	const syncText = $derived.by(() => {
		if (offline) return !offene.length ? 'Offline' : offene.length === 1 ? 'Offline, 1 Notiz wartet' : `Offline, ${offene.length} Notizen warten`;
		if (!sync) return '';
		if (sync.zustand === 'laeuft') return 'Gleicht ab …';
		if (sync.zustand === 'fehler') return 'Abgleich fehlgeschlagen';
		if (sync.zustand === 'offen') return 'Abgleich steht an';
		return sync.remote ? 'Mit Git abgeglichen' : 'Lokal in Git gesichert';
	});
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
		clearTimeout(sendeTimer);
		sendeTimer = setTimeout(speichern, SENDEPAUSE);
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
		if (!(await lager.offene()).length) {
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

	/** Bittet den Browser, bei der nächsten Verbindung selbst zu senden, und den Speicher nicht aufzuräumen. */
	async function spaeterSenden() {
		void navigator.storage?.persist?.().catch(() => {});
		const sw = (await navigator.serviceWorker?.getRegistration()) as
			| (ServiceWorkerRegistration & { sync?: { register(name: string): Promise<void> } })
			| undefined;
		await sw?.sync?.register(SENDEN).catch(() => {});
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

	/* ---------- Das Lager meldet sich, auch aus anderen Tabs ---------- */

	async function umsteigen(ziel: string) {
		pfad = ziel;
		pdf = null;
		basis = (await lager.lesen(ziel))?.server ?? null;
		await goto(adresse(ziel), { replace: true, reset: false });
	}

	async function beiNachricht(n: Nachricht) {
		offene = await lager.offene();
		if (n.art === 'umgezogen') {
			if (n.von !== pfad) return;
			hinweis = `„${name(n.von)}“ wurde anderswo geändert. Dein Text liegt jetzt in „${name(n.nach)}“, die andere Fassung ist unverändert.`;
			await umsteigen(n.nach);
			await auffrischen();
			return;
		}
		if (n.pfade.some((p) => !liste.includes(p)) || !dauerhaft) liste = await lager.liste();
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
		if (neu === pfad) return;
		const lauf = ++ladelauf;
		if (!(await sichern())) {
			if (pfad) await goto(adresse(pfad), { replace: true });
			return;
		}
		void speichern();
		if (lauf !== ladelauf) return;
		if (neu === null) {
			pfad = null;
			return;
		}
		try {
			const e = await abgleich.lesen(neu, offline);
			// Bis hierhin kann in der alten Notiz noch etwas dazugekommen sein.
			if (lauf !== ladelauf || !(await sichern())) return;
			pfad = neu;
			text = gesichert = textVon(e);
			basis = e.server;
			pdf = null;
			leiste = false;
			await tick();
			flaeche?.laden(text);
			void exportStand();
			// Was sich während des Ladens getan hat
			void auffrischen();
		} catch (e) {
			if (lauf !== ladelauf) return;
			melde(e);
			fehler = (e as Error).message;
			pfad = null;
		}
	}

	$effect(() => {
		const neu = page.url.searchParams.get('notiz');
		void Promise.resolve().then(() => oeffnen(neu));
	});

	beforeNavigate((n) => {
		if (n.willUnload && (schmutzig || (!dauerhaft && offene.length))) n.cancel();
	});

	/* ---------- Stand des Servers ---------- */

	let gespiegelt: string | null = null;

	async function uebernehmen(neu: SyncStatus) {
		sync = neu;
		if (neu.stand === gespiegelt) return;
		await abgleich.spiegeln();
		gespiegelt = neu.stand;
		liste = await lager.liste();
		const p = pfad;
		if (p === null || schmutzig || liste.includes(p)) return;
		hinweis = `„${name(p)}“ wurde auf einem anderen Gerät gelöscht oder umbenannt.`;
		await goto('/', { replace: true });
	}

	async function exportStand() {
		const p = pfad;
		if (p === null || offline) return;
		const s = await api.exportStatus(p).catch(() => null);
		if (p === pfad) pdf = s;
	}

	async function nachsehen() {
		if (document.hidden) return;
		try {
			const neu = await api.status();
			// Nach einer Funkpause kann sich auf dem Server auch ohne neuen Commit etwas getan haben.
			if (offline) gespiegelt = null;
			if (abgemeldet) fehler = null;
			offline = abgemeldet = false;
			if ((await lager.offene()).length && !(await speichern())) return;
			await uebernehmen(neu);
			if (pdf?.zustand !== 'fertig' && !pdfLaeuft) await exportStand();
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
		void lager.liste().then((l) => (liste = l));
		void lager.offene().then((o) => (offene = o));
		const taub = lager.hoeren((n) => void beiNachricht(n));
		void nachsehen();
		void navigator.serviceWorker?.ready.then((sw) => sw.active?.postMessage('seiten'));
		const verbunden = () => void nachsehen();
		const getrennt = () => (offline = true);
		addEventListener('online', verbunden);
		addEventListener('offline', getrennt);
		const takt = setInterval(nachsehen, 8000);
		const sicht = () => {
			if (!document.hidden) return void abgleichen();
			// Beim Wegwischen am Handy bleibt oft keine Zeit für einen normalen Aufruf.
			if (schmutzig || offene.length) void speichern(true);
		};
		document.addEventListener('visibilitychange', sicht);
		return () => {
			taub();
			clearInterval(takt);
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
		// Wie beim PDF: Das Fenster muss direkt beim Klick aufgehen.
		const fenster = window.open('', '_blank');
		// Der Vortrag liest aus demselben Lager. Nur wenn das nicht hält, muss der Text erst zum Server.
		if (!(dauerhaft ? await sichern() : await speichern())) return fenster?.close();
		const url = `/${ziel}?notiz=${encodeURIComponent(p)}`;
		if (fenster) fenster.location.href = url;
		else location.href = url;
	}

	/* ---------- Anlegen, umbenennen, löschen ---------- */

	function dialogOeffnen(art: typeof dialogArt, ziel = '') {
		dialogArt = art;
		dialogPfad = ziel;
		dialogFehler = null;
		const ordner = pfad?.includes('/') ? pfad.slice(0, pfad.lastIndexOf('/') + 1) : '';
		dialogName = art === 'neu' ? ordner : ziel.replace(/\.md$/i, '');
		dialog.showModal();
	}

	async function dialogAusfuehren(e: SubmitEvent) {
		e.preventDefault();
		dialogFehler = null;
		try {
			if (dialogArt === 'loeschen') await loeschen(dialogPfad);
			else {
				const ziel = pruefeNotizPfad(`${dialogName.trim().replace(/\.md$/i, '')}.md`);
				if (dialogArt === 'neu') await anlegen(ziel);
				else if (ziel !== dialogPfad) await umbenennen(dialogPfad, ziel);
			}
			dialog.close();
		} catch (e) {
			dialogFehler = (e as Error).message;
		}
	}

	async function anlegen(ziel: string) {
		const inhalt = `# ${name(ziel)}\n\n`;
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
		sync = await api.status();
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

<!-- Beim Drehen des Handys kann aus dem Menü eine Knopfreihe werden. -->
<svelte:window onresize={() => mehr?.hidePopover()} />

<svelte:head><title>{pfad ? `${name(pfad)} · Lakritzel` : 'Lakritzel'}</title></svelte:head>

<div class={['app', { leiste }]}>
	<nav aria-label="Notizen">
		<div class="navkopf">
			<input type="search" placeholder="Notiz suchen" aria-label="Notiz suchen" bind:value={filter} />
			<button class="haupt" onclick={() => dialogOeffnen('neu')}>Neu</button>
		</div>
		<div class="liste" bind:this={listenfeld} tabindex="-1">
			{#each gruppen as [ordner, eintraege] (ordner)}
				{#if ordner}<h2>{ordner}</h2>{/if}
				<ul>
					{#each eintraege as p (p)}
						<li>
							<a href={adresse(p)} aria-current={p === pfad ? 'page' : undefined} onclick={() => (leiste = false)}>{name(p)}</a>
							<button onclick={() => dialogOeffnen('umbenennen', p)} disabled={offline} aria-label="„{name(p)}“ umbenennen" title={offline ? NUR_ONLINE : 'Umbenennen'}><Symbol name="stift" /></button>
							<button onclick={() => dialogOeffnen('loeschen', p)} disabled={offline} aria-label="„{name(p)}“ löschen" title={offline ? NUR_ONLINE : 'Löschen'}><Symbol name="eimer" /></button>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="leer">{filter ? 'Keine Notiz mit diesem Namen.' : 'Noch keine Notizen.'}</p>
			{/each}
		</div>
		<div class="navfuss">
			<button class="sync" onclick={abgleichen} disabled={sync?.zustand === 'laeuft' && !offline} title="Jetzt abgleichen">
				<span class="punkt {offline ? '' : sync?.zustand}"></span>{syncText || 'Abgleichen'}
			</button>
			<button class="farbe" onclick={farbwechsel} aria-label={dunkel ? 'Zu hellem Design wechseln' : 'Zu dunklem Design wechseln'} title={dunkel ? 'Dunkles Design ist an' : 'Helles Design ist an'}>
				<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					{#if dunkel}
						<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
					{:else}
						<circle cx="12" cy="12" r="4.2" />
						<path d="M12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
					{/if}
				</svg>
			</button>
			<form method="POST" action="/logout" onsubmit={abmelden}><button>Abmelden</button></form>
		</div>
	</nav>
	{#if leiste}<button class="schleier" aria-label="Liste schließen" onclick={() => (leiste = false)}></button>{/if}

	<main>
		<header>
			<button class="menue" aria-label="Notizen" aria-expanded={leiste} onclick={() => (leiste = !leiste)}><Symbol name="menue" />{#if !pfad}Notizen{/if}</button>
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
				<button class="mehr" popovertarget="aktionen" aria-label="Präsentieren und exportieren"><Symbol name="mehr" /></button>
				<div class="aktionen" id="aktionen" popover bind:this={mehr}>
					{#if praesentation}
						{@render aktion('praesentieren', 'Präsentieren', 'Als Folien in einem neuen Tab zeigen', () => praesentieren('praesentation'))}
						{@render aktion('drucken', 'Folien-PDF', 'Folien über den Browser als PDF speichern', () => praesentieren('praesentation/druck'))}
					{/if}
					{@render aktion('vorlage', 'Vorlage', offline ? NUR_ONLINE : 'Aussehen des PDFs wählen', () => vorlagen?.oeffnen(text), offline)}
					{@render aktion(
						'pdf',
						pdfLaeuft || pdf?.zustand === 'laeuft' ? 'PDF …' : pdf?.zustand === 'fertig' ? 'PDF ✓' : 'PDF',
						offline ? NUR_ONLINE : pdf?.zustand === 'fertig' ? 'Das PDF ist aktuell' : 'PDF erzeugen und öffnen',
						() => exportieren('pdf'),
						pdfLaeuft || offline
					)}
					{@render aktion('tex', 'TeX', offline ? NUR_ONLINE : undefined, () => exportieren('tex'), pdfLaeuft || offline)}
					{#if offline}<p>Vorlage, PDF und TeX gehen erst wieder mit Netz.</p>{/if}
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
			<Schreibflaeche bind:this={flaeche} {pfad} {dunkel} {ansicht} notizen={liste} {praesentation} beiPraesentation={praesentationWechseln} {beiAenderung} beiSpeichern={abgleichen} />
		{:else}
			<div class="start">
				<h1>Lakritzel</h1>
				<p>Wähle links eine Notiz oder leg eine neue an.</p>
				<button class="haupt" onclick={() => dialogOeffnen('neu')}>Neue Notiz</button>
			</div>
		{/if}
	</main>
</div>

<Vorlagen bind:this={vorlagen} beiUebernahme={textUebernehmen} />

<dialog bind:this={dialog} aria-labelledby="dialogtitel">
	<form onsubmit={dialogAusfuehren}>
		<h2 id="dialogtitel">
			{dialogArt === 'neu' ? 'Neue Notiz' : dialogArt === 'umbenennen' ? 'Notiz umbenennen' : 'Notiz löschen?'}
		</h2>
		{#if dialogArt === 'loeschen'}
			<p>„{dialogPfad.replace(/\.md$/i, '')}“ verschwindet aus der Liste. Bilder, die nur hier vorkommen, werden mitgelöscht. In der Git-Historie bleibt alles erhalten.</p>
		{:else}
			<label for="dialogname">Name, mit / für Ordner</label>
			<input id="dialogname" bind:value={dialogName} placeholder="Ordner/Name" required autocomplete="off" />
		{/if}
		{#if dialogFehler}<p class="fehler" role="alert">{dialogFehler}</p>{/if}
		<div class="knoepfe">
			<button type="button" onclick={() => dialog.close()}>Abbrechen</button>
			<button class="haupt">{dialogArt === 'neu' ? 'Anlegen' : dialogArt === 'umbenennen' ? 'Umbenennen' : 'Löschen'}</button>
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
	.navfuss form {
		display: contents;
	}
	.sync {
		flex: 1 0 100%;
		text-align: left;
	}
	.farbe {
		display: inline-grid;
		place-items: center;
		width: 2.5rem;
		padding: 0;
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
		margin: var(--space-4) var(--space-2) var(--space-1);
		font-size: 0.875rem;
		color: var(--color-muted);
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
		overflow-wrap: anywhere;
	}
	.liste a[aria-current] {
		color: var(--color-primary);
		font-weight: 700;
	}
	.liste button {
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
	.liste button:hover:not(:disabled) {
		border-color: transparent;
		color: var(--color-primary);
	}
	.liste button:last-child:hover:not(:disabled) {
		color: var(--color-danger);
	}
	/* Mit der Maus reicht es, wenn die Knöpfe an der Zeile erscheinen, um die es geht. */
	@media (hover: hover) and (min-width: 801px) {
		.liste li:not(:hover, :focus-within, :has([aria-current])) button {
			opacity: 0;
		}
	}
	@media (hover: none), (max-width: 800px) {
		.liste button {
			width: 2.75rem;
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
		header {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		nav {
			transition: none;
		}
	}
</style>
