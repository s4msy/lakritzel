<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api, ApiFehler } from '#lib/api.ts';
	import Schreibflaeche from '#lib/components/Schreibflaeche.svelte';
	import Vorlagen from '#lib/components/Vorlagen.svelte';
	import { ANSICHTEN, type Ansicht } from '#lib/constants.ts';
	import { istPraesentation, praesentationSetzen } from '#lib/kopfbereich.ts';
	import type { ExportStatus, SyncStatus } from '#lib/typen.ts';

	const SPEICHERPAUSE = 1200;

	function gemerkteAnsicht(): Ansicht {
		const a = localStorage.getItem('ansicht') ?? '';
		// Für zwei Flächen nebeneinander ist ein Handy zu schmal.
		if (!Object.hasOwn(ANSICHTEN, a) || (a === 'beides' && matchMedia('(max-width: 800px)').matches)) return 'kritzeln';
		return a as Ansicht;
	}

	let liste = $state<string[]>([]);
	let filter = $state('');
	let pfad = $state<string | null>(null);
	let text = $state('');
	let gespeichert = $state('');
	let basis = '';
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
	let dialog: HTMLDialogElement;
	let dialogArt = $state<'neu' | 'umbenennen' | 'loeschen'>('neu');
	let dialogName = $state('');
	let dialogFehler = $state<string | null>(null);

	const praesentation = $derived(istPraesentation(text));
	const schmutzig = $derived(pfad !== null && text !== gespeichert);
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
		if (!sync) return '';
		if (sync.zustand === 'laeuft') return 'Gleicht ab …';
		if (sync.zustand === 'fehler') return 'Abgleich fehlgeschlagen';
		if (sync.zustand === 'offen') return 'Abgleich steht an';
		return sync.remote ? 'Mit Git abgeglichen' : 'Lokal in Git gesichert';
	});
	const name = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	const adresse = (p: string) => `/?notiz=${encodeURIComponent(p)}`;

	function melde(e: unknown) {
		abgemeldet = e instanceof ApiFehler && e.status === 401;
		fehler = (e as Error).message;
	}

	/* ---------- Speichern ---------- */

	let speicherTimer: ReturnType<typeof setTimeout> | undefined;
	let speicherlauf: Promise<boolean> | null = null;

	function beiAenderung(neu: string) {
		text = neu;
		clearTimeout(speicherTimer);
		speicherTimer = setTimeout(speichern, SPEICHERPAUSE);
	}

	/** Speichert, bis nichts mehr offen ist. Falsch, wenn der Server nicht mitspielt. */
	function speichern(): Promise<boolean> {
		clearTimeout(speicherTimer);
		if (speicherlauf) return speicherlauf;
		const lauf = (async () => {
			try {
				while (pfad !== null && text !== gespeichert) {
					const stand = text;
					const r = await api.speichern(pfad, stand, basis);
					gespeichert = stand;
					basis = r.hash;
					pdf = null;
					if (r.konflikt) {
						hinweis = `„${name(pfad)}“ wurde anderswo geändert. Dein Text liegt jetzt in „${name(r.pfad)}“, die andere Fassung ist unverändert.`;
						pfad = r.pfad;
						liste = await api.liste();
						await goto(adresse(r.pfad), { replace: true, reset: false });
					}
				}
				fehler = null;
				return true;
			} catch (e) {
				melde(e);
				clearTimeout(speicherTimer);
				if (!(e instanceof ApiFehler && e.status === 401)) speicherTimer = setTimeout(speichern, 10_000);
				return false;
			}
		})();
		speicherlauf = lauf;
		// Erst nach der Zuweisung freigeben, auch wenn es nichts zu speichern gab.
		void lauf.finally(() => (speicherlauf = null));
		return lauf;
	}

	async function abgleichen() {
		if (!(await speichern())) return;
		try {
			if (sync) sync = { ...sync, zustand: 'laeuft' };
			await uebernehmen(await api.abgleichen());
		} catch (e) {
			melde(e);
		}
	}

	/* ---------- Notiz öffnen ---------- */

	let ladelauf = 0;

	async function oeffnen(neu: string | null) {
		if (neu === pfad) return;
		const lauf = ++ladelauf;
		if (!(await speichern())) {
			if (pfad) await goto(adresse(pfad), { replace: true });
			return;
		}
		if (lauf !== ladelauf) return;
		if (neu === null) {
			pfad = null;
			return;
		}
		try {
			const n = await api.lesen(neu);
			if (lauf !== ladelauf) return;
			pfad = neu;
			text = gespeichert = n.inhalt;
			basis = n.hash;
			pdf = null;
			leiste = false;
			await tick();
			flaeche?.laden(n.inhalt);
			void exportStand();
		} catch (e) {
			if (lauf !== ladelauf) return;
			melde(e);
			pfad = null;
		}
	}

	$effect(() => {
		const neu = page.url.searchParams.get('notiz');
		void Promise.resolve().then(() => oeffnen(neu));
	});

	beforeNavigate((n) => {
		if (n.willUnload && schmutzig) n.cancel();
	});

	/* ---------- Stand des Servers ---------- */

	async function uebernehmen(neu: SyncStatus) {
		const alt = sync?.stand;
		sync = neu;
		if (neu.stand === alt) return;
		liste = await api.liste();
		const p = pfad;
		if (p === null || schmutzig) return;
		if (!liste.includes(p)) {
			hinweis = `„${name(p)}“ wurde auf einem anderen Gerät gelöscht oder umbenannt.`;
			await goto('/', { replace: true });
			return;
		}
		const n = await api.lesen(p);
		if (p !== pfad || schmutzig || speicherlauf || n.hash === basis) return;
		basis = n.hash;
		text = gespeichert = n.inhalt;
		flaeche?.aktualisieren(n.inhalt);
	}

	async function exportStand() {
		const p = pfad;
		if (p === null) return;
		const s = await api.exportStatus(p).catch(() => null);
		if (p === pfad) pdf = s;
	}

	async function nachsehen() {
		if (document.hidden) return;
		try {
			await uebernehmen(await api.status());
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
		void nachsehen();
		const takt = setInterval(nachsehen, 8000);
		const sicht = () => {
			if (!document.hidden) return void abgleichen();
			// Beim Wegwischen am Handy bleibt oft keine Zeit für einen normalen Aufruf.
			if (schmutzig && !speicherlauf && text.length < 20_000) void speichernBeimGehen();
			else void speichern();
		};
		document.addEventListener('visibilitychange', sicht);
		return () => {
			clearInterval(takt);
			document.removeEventListener('visibilitychange', sicht);
			dunkles.removeEventListener('change', farbe);
		};
	});

	function speichernBeimGehen() {
		clearTimeout(speicherTimer);
		const [p, stand] = [pfad!, text];
		speicherlauf = api
			.speichern(p, stand, basis, true)
			.then((r) => {
				if (r.konflikt) {
					pfad = r.pfad;
					void goto(adresse(r.pfad), { replace: true });
				}
				gespeichert = stand;
				basis = r.hash;
				return true;
			})
			.catch((e) => (melde(e), false))
			.finally(() => (speicherlauf = null));
	}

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
		if (!(await speichern())) return fenster?.close();
		const url = `/${ziel}?notiz=${encodeURIComponent(p)}`;
		if (fenster) fenster.location.href = url;
		else location.href = url;
	}

	/* ---------- Anlegen, umbenennen, löschen ---------- */

	function dialogOeffnen(art: typeof dialogArt) {
		dialogArt = art;
		dialogFehler = null;
		const ordner = pfad?.includes('/') ? pfad.slice(0, pfad.lastIndexOf('/') + 1) : '';
		dialogName = art === 'neu' ? ordner : (pfad ?? '').replace(/\.md$/i, '');
		dialog.showModal();
	}

	async function dialogAusfuehren(e: SubmitEvent) {
		e.preventDefault();
		dialogFehler = null;
		const ziel = `${dialogName.trim().replace(/\.md$/i, '')}.md`;
		try {
			if (dialogArt === 'neu') {
				const r = await api.speichern(ziel, `# ${name(ziel)}\n\n`, null);
				liste = await api.liste();
				await goto(adresse(r.pfad));
			} else {
				if (dialogArt === 'umbenennen' && ziel === pfad) return dialog.close();
				if (!(await speichern())) return dialog.close();
				const alt = pfad!;
				if (dialogArt === 'umbenennen') {
					const r = await api.umbenennen(alt, ziel);
					pfad = r.pfad;
					pdf = null;
					// Beim Umzug in einen anderen Ordner passt der Server die Wege zu den Bildern an.
					const n = await api.lesen(r.pfad);
					if (n.hash !== basis) {
						basis = n.hash;
						text = gespeichert = n.inhalt;
						await tick();
						flaeche?.aktualisieren(n.inhalt);
					}
					sync = await api.status();
					liste = await api.liste();
					await goto(adresse(r.pfad), { replace: true });
				} else {
					await api.loeschen(alt);
					pfad = null;
					liste = await api.liste();
					await goto('/', { replace: true });
				}
			}
			dialog.close();
		} catch (e) {
			dialogFehler = (e as Error).message;
		}
	}

	async function konflikteGelesen() {
		sync = await api.quittieren().catch(() => sync);
	}
</script>

<svelte:head><title>{pfad ? `${name(pfad)} · Lakritzel` : 'Lakritzel'}</title></svelte:head>

<div class={['app', { leiste }]}>
	<nav aria-label="Notizen">
		<div class="navkopf">
			<input type="search" placeholder="Notiz suchen" aria-label="Notiz suchen" bind:value={filter} />
			<button class="haupt" onclick={() => dialogOeffnen('neu')}>Neu</button>
		</div>
		<div class="liste">
			{#each gruppen as [ordner, eintraege] (ordner)}
				{#if ordner}<h2>{ordner}</h2>{/if}
				<ul>
					{#each eintraege as p (p)}
						<li><a href={adresse(p)} aria-current={p === pfad ? 'page' : undefined} onclick={() => (leiste = false)}>{name(p)}</a></li>
					{/each}
				</ul>
			{:else}
				<p class="leer">{filter ? 'Keine Notiz mit diesem Namen.' : 'Noch keine Notizen.'}</p>
			{/each}
		</div>
		<div class="navfuss">
			<button class="sync" onclick={abgleichen} disabled={sync?.zustand === 'laeuft'} title="Jetzt abgleichen">
				<span class="punkt {sync?.zustand}"></span>{syncText || 'Abgleichen'}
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
			<form method="POST" action="/logout"><button>Abmelden</button></form>
		</div>
	</nav>
	{#if leiste}<button class="schleier" aria-label="Liste schließen" onclick={() => (leiste = false)}></button>{/if}

	<main>
		<header>
			<button class="menue" aria-expanded={leiste} onclick={() => (leiste = !leiste)}>Notizen</button>
			{#if pfad}
				<h1 title={pfad}>{name(pfad)}</h1>
				<span class="stand" aria-live="polite">{schmutzig ? 'Ungespeichert' : 'Gespeichert'}</span>
				<div class="gruppe" role="group" aria-label="Ansicht">
					{#each Object.entries(ANSICHTEN) as [wert, label] (wert)}
						<button class={wert} aria-pressed={ansicht === wert} onclick={() => ansichtWaehlen(wert as Ansicht)}>{label}</button>
					{/each}
				</div>
				<div class="aktionen">
					{#if praesentation}
						<button onclick={() => praesentieren('praesentation')} title="Als Folien in einem neuen Tab zeigen">Präsentieren</button>
						<button onclick={() => praesentieren('praesentation/druck')} title="Folien über den Browser als PDF speichern">Folien-PDF</button>
					{/if}
					<button onclick={() => vorlagen?.oeffnen(text)} title="Aussehen des PDFs wählen">Vorlage</button>
					<button onclick={() => exportieren('pdf')} disabled={pdfLaeuft} title={pdf?.zustand === 'fertig' ? 'Das PDF ist aktuell' : 'PDF erzeugen und öffnen'}>
						{pdfLaeuft || pdf?.zustand === 'laeuft' ? 'PDF …' : pdf?.zustand === 'fertig' ? 'PDF ✓' : 'PDF'}
					</button>
					<button onclick={() => exportieren('tex')} disabled={pdfLaeuft}>TeX</button>
					<button onclick={() => dialogOeffnen('umbenennen')}>Umbenennen</button>
					<button onclick={() => dialogOeffnen('loeschen')}>Löschen</button>
				</div>
			{/if}
		</header>

		{#if fehler}
			<div class="meldung fehler" role="alert">
				<p>{fehler}{#if schmutzig} Dein Text ist noch nicht gespeichert, lass diesen Tab offen.{/if}</p>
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
			<p>„{pfad}“ verschwindet aus der Liste. Bilder, die nur hier vorkommen, werden mitgelöscht. In der Git-Historie bleibt alles erhalten.</p>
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
	.liste a {
		display: block;
		padding: var(--space-2);
		border-radius: var(--radius);
		color: inherit;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.liste a:hover {
		background: var(--color-bg);
	}
	.liste a[aria-current] {
		background: var(--color-bg);
		color: var(--color-primary);
		font-weight: 700;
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
	.stand {
		margin-right: auto;
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.menue,
	.schleier {
		display: none;
	}
	.gruppe,
	.aktionen {
		display: flex;
		gap: var(--space-2);
	}
	.gruppe {
		gap: 0;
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
	@media (max-width: 800px) {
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
		.menue {
			display: block;
		}
		header {
			padding: var(--space-2);
		}
		h1 {
			flex: 1;
			min-width: 0;
		}
		.stand {
			margin: 0;
		}
		.gruppe .beides {
			display: none;
		}
		.gruppe,
		.aktionen {
			overflow-x: auto;
		}
		.aktionen button,
		.gruppe button {
			padding: 0 var(--space-2);
			font-size: 0.95rem;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		nav {
			transition: none;
		}
	}
</style>
