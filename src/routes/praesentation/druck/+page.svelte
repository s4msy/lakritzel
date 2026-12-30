<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import Folie from '#lib/components/Folie.svelte';
	import { zeichneDiagramme } from '#lib/diagramme.ts';
	import { umgebung } from '#lib/umgebung.ts';
	import { ausNotiz, Vortrag } from '#lib/vortrag.svelte.ts';

	const pfad = page.url.searchParams.get('notiz') ?? '';
	const name = pfad.slice(pfad.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	const v = new Vortrag(pfad, ausNotiz(pfad));
	let halter = $state<HTMLElement>();
	let bereit = $state(false);

	let farbe: string | undefined;
	// In der App geht es im selben Fenster zurück zu den Notizen.
	onDestroy(() => {
		if (farbe) document.documentElement.dataset.theme = farbe;
		else delete document.documentElement.dataset.theme;
	});

	onMount(async () => {
		// Papier ist hell, egal wie die App gerade aussieht.
		farbe = document.documentElement.dataset.theme;
		document.documentElement.dataset.theme = 'light';
		await v.laden();
		await tick();
		if (!halter || !v.folien.length) return;
		await zeichneDiagramme(halter, false);
		await Promise.all([...halter.querySelectorAll('img')].map((b) => b.decode().catch(() => {})));
		await document.fonts.ready;
		await new Promise((r) => setTimeout(r, 300));
		bereit = true;
		await tick();
		umgebung.drucken(name);
	});
</script>

<svelte:head><title>{name} · Folien</title></svelte:head>

<div class="hinweis" role="status">
	{#if v.fehler}
		<p role="alert">{v.fehler}</p>
	{:else if v.geladen && !v.folien.length}
		<p>In dieser Notiz steht noch nichts, was sich zeigen lässt.</p>
	{:else}
		<p>{bereit ? 'Wähle im Druckfenster „Als PDF speichern“.' : 'Die Folien werden vorbereitet …'}</p>
		<button class="haupt" disabled={!bereit} onclick={() => umgebung.drucken(name)}>Drucken</button>
	{/if}
	{#if umgebung.app}<a class="knopf" href="/?notiz={encodeURIComponent(pfad)}">Zurück</a>{/if}
</div>
<main bind:this={halter} data-bereit={bereit}>
	{#each v.folien as folie, n (n)}
		<div class="seite"><Folie {folie} dunkel={false} nummer="{n + 1} / {v.folien.length}" /></div>
	{/each}
</main>

<style>
	@page {
		size: 1280px 720px;
		margin: 0;
	}
	.hinweis {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-3) var(--space-4);
	}
	.knopf {
		display: inline-flex;
		align-items: center;
		color: inherit;
		text-decoration: none;
	}
	.hinweis p {
		margin: 0;
	}
	.seite {
		width: 1280px;
		height: 720px;
		margin: 0 0 var(--space-4);
		outline: 1px solid var(--color-border);
	}
	@media print {
		.hinweis {
			display: none;
		}
		.seite {
			margin: 0;
			outline: 0;
			break-after: page;
			break-inside: avoid;
		}
		.seite:last-child {
			break-after: auto;
		}
	}
</style>
