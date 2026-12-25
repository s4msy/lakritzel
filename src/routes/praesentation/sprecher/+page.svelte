<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import Folie from '#lib/components/Folie.svelte';
	import { dunkelheit } from '#lib/dunkel.svelte.ts';
	import { ausNotiz, Vortrag } from '#lib/vortrag.svelte.ts';

	const pfad = page.url.searchParams.get('notiz') ?? '';
	const v = new Vortrag(pfad, ausNotiz(pfad));
	const farbe = dunkelheit();

	let start = $state(Date.now());
	let jetzt = $state(Date.now());

	onMount(() => v.starten());
	onMount(() => {
		const takt = setInterval(() => (jetzt = Date.now()), 500);
		return () => clearInterval(takt);
	});

	const zwei = (n: number) => String(n).padStart(2, '0');
	const dauer = $derived.by(() => {
		const s = Math.max(0, Math.floor((jetzt - start) / 1000));
		const h = Math.floor(s / 3600);
		return `${h ? `${h}:` : ''}${zwei(Math.floor(s / 60) % 60)}:${zwei(s % 60)}`;
	});
	const uhr = $derived(new Date(jetzt).toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' }));
</script>

<svelte:head><title>Sprecheransicht</title></svelte:head>
<svelte:window onkeydown={(e) => v.taste(e)} />

{#if v.fehler}
	<p class="leer" role="alert">{v.fehler}</p>
{:else if v.folie}
	<main>
		<header>
			<strong class="dauer">{dauer}</strong>
			<button onclick={() => (start = jetzt = Date.now())}>Zeit auf null</button>
			<span>{uhr} Uhr</span>
			<span class="stelle">Folie {v.i + 1} von {v.folien.length}</span>
			<button aria-pressed={v.schwarz} onclick={() => v.verdunkeln()}>{v.schwarz ? 'Bild zeigen' : 'Bild schwarz'}</button>
			<button onclick={() => v.zurueck()} disabled={v.i === 0 && v.schritt === 0}>Zurück</button>
			<button class="haupt" onclick={() => v.vor()} disabled={!v.naechste && v.schritt >= v.folie.schritte}>Weiter</button>
		</header>
		<section class="jetzt" aria-label="Aktuelle Folie">
			<div class={['bild', { schwarz: v.schwarz }]}><Folie folie={v.folie} dunkel={farbe.an} schritt={v.schritt} /></div>
		</section>
		<section class="danach" aria-label="Nächste Folie">
			<h2>Danach</h2>
			{#if v.naechste}
				<div class="bild"><Folie folie={v.naechste} dunkel={farbe.an} /></div>
			{:else}
				<p>Das war die letzte Folie.</p>
			{/if}
		</section>
		<section class="notizen" aria-label="Notizen">
			{#if v.folie.notizen}
				<!-- Sicher: markdown-it läuft mit html: false -->
				{@html v.folie.notizen}
			{:else}
				<p class="ohne">Keine Notizen zu dieser Folie.</p>
			{/if}
		</section>
	</main>
{/if}

<style>
	main {
		display: grid;
		grid-template: auto auto minmax(0, 1fr) / minmax(0, 3fr) minmax(0, 2fr);
		gap: var(--space-4);
		height: 100dvh;
		padding: var(--space-4);
	}
	header {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-4);
	}
	.dauer {
		font-size: 1.8rem;
		font-variant-numeric: tabular-nums;
	}
	.stelle {
		margin-left: auto;
	}
	.bild {
		aspect-ratio: 16 / 9;
		border: 1px solid var(--color-border);
	}
	.bild.schwarz {
		opacity: 0.3;
	}
	.jetzt {
		grid-row: 2 / 4;
	}
	h2 {
		margin: 0 0 var(--space-2);
		font-size: 1rem;
		color: var(--color-muted);
	}
	.notizen {
		overflow-y: auto;
		font-size: 1.35rem;
		line-height: 1.5;
		overflow-wrap: anywhere;
	}
	.notizen :global(:first-child) {
		margin-top: 0;
	}
	.notizen :global(a) {
		color: var(--color-link);
	}
	.ohne {
		color: var(--color-muted);
	}
	.leer {
		margin: 30vh auto 0;
		text-align: center;
	}
	@media (max-width: 800px) {
		main {
			display: block;
			height: auto;
		}
		section {
			margin-top: var(--space-4);
		}
	}
</style>
