<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
		import { gastApi } from '#lib/api.ts';
	import Farbschalter from '#lib/components/Farbschalter.svelte';
	import Kritzeln from '#lib/components/Kritzeln.svelte';
	import Schreibflaeche from '#lib/components/Schreibflaeche.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Verlauf from '#lib/components/Verlauf.svelte';
	import { ANSICHTEN, SCHMAL, type Ansicht } from '#lib/constants.ts';
	import { dunkelheit } from '#lib/dunkel.svelte.ts';
	import { Gastnotiz } from '#lib/gastnotiz.svelte.ts';
	import { istPraesentation, praesentationSetzen } from '#lib/kopfbereich.ts';
	import { MINUTE, takte } from '#lib/takt.ts';
	import { datum, zeitpunkt } from '#lib/zeit.ts';

	const token = location.hash.slice(1);
	const g = new Gastnotiz(token, (text) => (flaeche ?? blatt)?.aktualisieren(text));
	const farbe = dunkelheit();

	let flaeche = $state<Schreibflaeche>();
	let blatt = $state<Kritzeln>();
	let ansicht = $state<Ansicht>('kritzeln');
	let zeigen = $state(false);
	/** Am Handy: Ist die linke Spalte ausgeklappt? */
	let leiste = $state(false);
	let bereit = $state(false);
	let hinweis = $state<string | null>(null);
	let dialog: HTMLDialogElement;
	let namensfeld = $state('');
	let dannSync = $state(false);

	const schreibt = $derived(g.recht === 'schreiben');
	const folien = $derived(istPraesentation(g.text));
	const pfad = $derived(`${g.titel}.md`);
	const stand = $derived(
		!schreibt ? 'Nur lesen'
		: g.laeuft ? 'Sync läuft …'
		: g.ungesendet ? 'Noch nicht gesendet'
		: g.wartet ? 'Gesendet, wartet auf Annahme'
		: g.neues ? 'Es gibt eine neuere Fassung'
		: 'Aktuell'
	);

	onMount(() => {
		void (async () => {
			await g.laden();
			if (g.recht === 'praesentieren') return goto(`/teilen/praesentation#${token}`, { replace: true });
			if (!g.recht || g.besetzt) return;
			bereit = true;
			await tick();
			(flaeche ?? blatt)?.laden(g.text);
		})();
		const takt = takte(() => g.nachsehen(), () => (Date.now() - g.neuesUm < MINUTE * 5 ? MINUTE / 4 : MINUTE));
		const sicht = () => (document.hidden ? g.merken() : void g.nachsehen());
		document.addEventListener('visibilitychange', sicht);
		addEventListener('pagehide', g.merken);
		return () => {
			takt.halt();
			document.removeEventListener('visibilitychange', sicht);
			removeEventListener('pagehide', g.merken);
			g.merken();
		};
	});

	beforeNavigate((n) => {
		if (n.willUnload && !g.dauerhaft && g.ungesendet) n.cancel();
	});

	function sync() {
		if (g.namenlos) return nameFragen(true);
		void g.sync();
	}

	function nameFragen(danach = false) {
		dannSync = danach;
		namensfeld = g.name;
		dialog.showModal();
	}

	function nameSetzen(e: SubmitEvent) {
		e.preventDefault();
		g.name = namensfeld.trim();
		if (!g.name) return;
		g.merken();
		dialog.close();
		if (dannSync) void g.sync();
	}

	/** Lädt einen Text als Datei herunter. */
	function sichern(text: string) {
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
		a.download = `${g.titel || 'Notiz'} (meine Fassung).md`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
	}

	function oeffne({ url, notiz }: { url: string; notiz: boolean }) {
		if (notiz) hinweis = 'Dieser Link führt zu einer Notiz, die nicht geteilt ist.';
		else window.open(url, '_blank', 'noopener,noreferrer');
	}
</script>

{#snippet werkzeuge()}
	<button class={['sync', { haupt: g.ungesendet || g.neues, laeuft: g.laeuft }]} onclick={sync} disabled={g.laeuft || g.beendet} title="Sendet deine Änderungen und holt den aktuellen Stand">
		<Symbol name="sync" /><span>Sync</span>
	</button>
	<button class="zeigen" aria-pressed={zeigen} aria-label="Änderungen hervorheben" title={zeigen ? 'Änderungen sind hervorgehoben' : 'Änderungen hervorheben'} onclick={() => (zeigen = !zeigen)}>
		<Symbol name="aenderungen" />
	</button>
{/snippet}

<svelte:head><title>{g.titel ? `${g.titel} · Lakritzel` : 'Lakritzel'}</title></svelte:head>

{#if !bereit}
	<main class="leer">
		{#if g.besetzt}
			<p role="alert">„{g.titel}“ ist schon in einem anderen Tab offen. Schreib dort weiter oder schließ ihn und lade diese Seite neu.</p>
		{:else if g.fehler}
			<p role="alert">{g.fehler}</p>
			{#if g.ungesendet || g.wartet}
				<p>Dein eigener Text liegt noch auf diesem Gerät.</p>
				<button class="haupt" onclick={() => sichern(g.text)}>Meine Fassung sichern</button>
			{/if}
			{#if !g.beendet}<button onclick={() => location.reload()}>Nochmal versuchen</button>{/if}
		{:else}
			<p>Die Notiz wird geladen …</p>
		{/if}
	</main>
{:else}
	<div class={['app', { leiste }]}>
		<nav aria-label="Geteilte Notiz">
			<h2>Mit dir geteilt</h2>
			<div class="zeile">
				<span class="name">{g.titel}</span>
				{#if schreibt}{@render werkzeuge()}{/if}
			</div>
			{#if g.verlauf.length}<Verlauf eintraege={g.verlauf} />{/if}
			<div class="navfuss">
				{#if schreibt && g.name}
					<p>Du schreibst als <strong>{g.name}</strong>. <button class="schlicht" onclick={() => nameFragen()}>Ändern</button></p>
				{/if}
				{#if g.bis}<p>Der Link gilt bis {datum(g.bis)}.</p>{/if}
				<Farbschalter dunkel={farbe.an} beiWechsel={farbe.wechseln} />
			</div>
		</nav>
		{#if leiste}<button class="schleier" aria-label="Spalte schließen" onclick={() => (leiste = false)}></button>{/if}
		<main>
			<header>
				<button class="menue" aria-label="Verlauf und Angaben zur Notiz" aria-expanded={leiste} onclick={() => (leiste = !leiste)}><Symbol name="menue" /></button>
				<div class="titel">
					<h1 title={g.titel}>{g.titel}</h1>
					<span class="stand" aria-live="polite">{stand}</span>
				</div>
				{#if schreibt}
					<div class="schmal">{@render werkzeuge()}</div>
					<div class="gruppe" role="group" aria-label="Ansicht">
						{#each Object.entries(ANSICHTEN) as [wert, label] (wert)}
							<button class={wert} aria-label={label} title={label} aria-pressed={ansicht === wert} onclick={() => (ansicht = wert as Ansicht)}>
								<Symbol name={wert as Ansicht} /><span>{label}</span>
							</button>
						{/each}
					</div>
				{/if}
				{#if folien}
					<a class="knopf praesentieren" href="/teilen/praesentation#{token}" target="_blank" aria-label="Präsentieren" title="Als Folien in einem neuen Tab zeigen">
						<Symbol name="praesentieren" /><span>Präsentieren</span>
					</a>
				{/if}
			</header>

			{#if g.fehler}
				<div class="meldung fehler" role="alert">
					<p>{g.fehler}{#if g.offline && schreibt} Dein Text bleibt auf diesem Gerät.{/if}</p>
					{#if g.beendet && schreibt}<button onclick={() => sichern(g.text)}>Meine Fassung sichern</button>
					{:else}<button onclick={() => (g.fehler = null)}>Schließen</button>{/if}
				</div>
			{/if}
			{#if !g.dauerhaft}
				<div class="meldung" role="status"><p>Dieser Browser speichert hier nichts. Drück auf Sync, bevor du den Tab schließt.</p></div>
			{/if}
			{#if g.bescheid}
				<div class="meldung" role="status">
					{#if g.bescheid.art === 'angenommen'}
						<p>✓ Deine Änderungen bis {zeitpunkt(g.bescheid.bis)} sind angenommen.</p>
					{:else}
						<p>Deine Änderungen bis {zeitpunkt(g.bescheid.bis)} wurden nicht übernommen.{#if g.wartet} Mit dem nächsten Sync verschwinden sie auch hier.{/if}</p>
						{#if g.sicherung !== null}<button onclick={() => sichern(g.sicherung!)}>Meine Fassung sichern</button>{/if}
					{/if}
					<button onclick={() => (g.bescheid = null)}>Schließen</button>
				</div>
			{/if}
			{#if g.ueberschneidung}
				<div class="meldung" role="status">
					<p>Ihr habt beide dieselbe Stelle geändert. Hier steht deine Fassung, entschieden wird beim Annehmen.</p>
					<button onclick={() => (g.ueberschneidung = false)}>Schließen</button>
				</div>
			{/if}
			{#if hinweis}
				<div class="meldung" role="status"><p>{hinweis}</p><button onclick={() => (hinweis = null)}>Schließen</button></div>
			{/if}
			{#if zeigen}
				<div class="meldung legende" role="status">
					{#if g.unterschiede}
						<p>
							<span class="vgl-neu">Von dir geändert</span> <span class="vgl-weg">Von dir entfernt</span>
							<span class="vgl-fremd">Neu vom Besitzer</span>
						</p>
					{:else}
						<p>Zurzeit gibt es keine Änderungen.</p>
					{/if}
				</div>
			{/if}

			{#if schreibt}
				<Schreibflaeche
					bind:this={flaeche}
					{pfad}
					dunkel={farbe.an}
					{ansicht}
					notizen={[]}
					gast={gastApi.dateien(g.id)}
					vergleich={zeigen ? g.vergleich : null}
					praesentation={folien}
					beiPraesentation={() => {
						const neu = praesentationSetzen(g.text, !folien);
						flaeche?.aktualisieren(neu);
						g.schreiben(neu);
					}}
					beiAenderung={(t) => g.schreiben(t)}
					beiSpeichern={sync}
				/>
			{:else}
				<div class="blatt"><Kritzeln bind:this={blatt} {pfad} dunkel={farbe.an} dateien={gastApi.dateien(g.id)} nurLesen beiOeffnen={oeffne} /></div>
			{/if}
		</main>
	</div>
{/if}

<!-- Ein anderer Link im selben Tab ändert nur den Teil hinter dem #, das lädt von allein nichts neu. -->
<svelte:window onhashchange={() => location.reload()} onkeydown={(e) => e.key === 'Escape' && (leiste = false)} onresize={() => ansicht === 'beides' && matchMedia(SCHMAL).matches && (ansicht = 'kritzeln')} />

<dialog bind:this={dialog} aria-labelledby="namenstitel">
	<form onsubmit={nameSetzen}>
		<h2 id="namenstitel">Wie heißt du?</h2>
		<label for="name">So steht es an deinen Änderungen, mit dem Zusatz „(Gast)“.</label>
		<input id="name" bind:value={namensfeld} maxlength="60" required autocomplete="name" />
		<div class="knoepfe">
			<button type="button" onclick={() => dialog.close()}>Abbrechen</button>
			<button class="haupt">{dannSync ? 'Weiter' : 'Übernehmen'}</button>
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
		padding: var(--space-3);
		overflow-y: auto;
		background: var(--color-surface);
		border-right: 1px solid var(--color-border);
	}
	nav h2 {
		margin: var(--space-2) var(--space-2) var(--space-3);
		font-size: 0.9rem;
		color: var(--color-muted);
	}
	.zeile {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-1);
		border-radius: var(--radius);
		background: var(--color-bg);
	}
	.name {
		flex: 1;
		min-width: 0;
		padding: var(--space-1);
		color: var(--color-primary);
		font-weight: 700;
		overflow-wrap: anywhere;
	}
	.sync,
	.zeigen {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
		flex: none;
		min-width: 2.25rem;
		min-height: 2.25rem;
		padding: 0 var(--space-2);
	}
	.zeigen[aria-pressed='true'],
	.gruppe [aria-pressed='true'] {
		background: var(--color-surface);
		color: var(--color-primary);
	}
	.zeigen[aria-pressed='true'] {
		border-color: var(--color-primary);
	}
	.laeuft :global(svg) {
		animation: drehen 1.2s linear infinite;
	}
	@keyframes drehen {
		to {
			transform: rotate(360deg);
		}
	}
	.navfuss {
		margin-top: auto;
		padding-top: var(--space-4);
		color: var(--color-muted);
		font-size: 0.95rem;
		overflow-wrap: anywhere;
	}
	.navfuss p {
		margin: 0 0 var(--space-3);
	}
	.schlicht {
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-link);
		text-decoration: underline;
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
		overflow: hidden;
		font-size: 1.15rem;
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
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.schmal,
	.menue,
	.schleier {
		display: none;
	}
	.gruppe {
		display: flex;
	}
	.gruppe button {
		margin-left: -1px;
		border-radius: 0;
	}
	.gruppe button:first-child {
		border-radius: var(--radius) 0 0 var(--radius);
	}
	.gruppe button:last-child {
		border-radius: 0 var(--radius) var(--radius) 0;
	}
	.gruppe [aria-pressed='true'] {
		font-weight: 700;
	}
	.praesentieren {
		display: inline-flex;
		align-items: center;
		color: inherit;
		text-decoration: none;
	}
	@media not ((max-width: 800px) or ((max-width: 960px) and (max-height: 500px) and (pointer: coarse))) {
		header :is(.gruppe, .praesentieren) :global(svg) {
			display: none;
		}
	}
	.meldung {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-3);
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-border);
	}
	.meldung p {
		flex: 1;
		margin: 0;
		overflow-wrap: anywhere;
	}
	.legende p {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-4);
	}
	.blatt {
		flex: 1;
		min-height: 0;
	}
	.leer {
		align-items: center;
		gap: var(--space-3);
		max-width: 34rem;
		margin: 25vh auto 0;
		padding: var(--space-4);
		text-align: center;
	}
	.leer p {
		margin: 0;
	}
	dialog {
		width: min(26rem, calc(100vw - 2rem));
		padding: var(--space-5);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: var(--color-text);
	}
	dialog::backdrop {
		background: rgb(30 20 10 / 0.45);
	}
	dialog h2 {
		margin: 0 0 var(--space-3);
		font-size: 1.3rem;
	}
	dialog input {
		margin-top: var(--space-2);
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
			background: rgb(30 20 10 / 0.45);
		}
		/* Sync und ± stehen hier schon in der Kopfzeile. */
		nav .zeile :is(.sync, .zeigen),
		.gruppe .beides,
		header span:not(.stand) {
			display: none;
		}
		header {
			flex-wrap: nowrap;
			gap: var(--space-2);
			padding: var(--space-2);
		}
		.titel {
			flex: 1;
			flex-direction: column;
			align-items: stretch;
			gap: 0;
			line-height: 1.3;
		}
		.schmal {
			display: flex;
			gap: var(--space-1);
		}
		header :is(button, .praesentieren) {
			display: flex;
			align-items: center;
			justify-content: center;
			flex: none;
			min-width: 2.75rem;
			min-height: 2.75rem;
			padding: 0 var(--space-2);
		}
		header .menue {
			min-width: 2.25rem;
			padding: 0;
			border-color: transparent;
		}
		header .gruppe .beides {
			display: none;
		}
		.meldung:not(.legende) {
			flex-wrap: wrap;
		}
		.meldung:not(.legende) p {
			flex: 1 0 12rem;
		}
	}
	@media (max-width: 960px) and (max-height: 260px) and (pointer: coarse) {
		header {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		nav {
			transition: none;
		}
		.laeuft :global(svg) {
			animation: none;
		}
	}
</style>
