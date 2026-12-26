<script lang="ts">
	import { untrack } from 'svelte';
	import { KOPF } from '#lib/markdown.ts';
	import { stuecke, type Vergleich } from '#lib/vergleich.ts';
	import Kritzeln from './Kritzeln.svelte';

	let {
		pfad,
		dunkel,
		alt,
		neu,
		quelltext,
		dateien
	}: {
		pfad: string;
		dunkel: boolean;
		/** Womit verglichen wird. `null` zeigt nur den Text. */
		alt: string | null;
		neu: string;
		/** Als Markdown statt wie im Kritzeln */
		quelltext: boolean;
		dateien?: string;
	} = $props();

	let blatt = $state<Kritzeln>();

	const vergleich = $derived<Vergleich | null>(alt === null ? null : { basis: alt, vorher: null });
	const kopf = (text: string) => KOPF.exec(text)?.[0] ?? '';
	const kopfNeu = $derived(alt !== null && kopf(alt) !== kopf(neu));

	$effect(() => {
		const [b, text] = [blatt, neu];
		untrack(() => b?.laden(text));
	});
</script>

{#snippet text(alt: string, neu: string)}
	<pre>{#each stuecke(neu, alt) as s, i (i)}{#if s.art === 'gleich'}{s.text}{:else if s.art === 'weg'}<del class="vgl-weg">{s.text}</del>{:else}<ins class="vgl-neu">{s.text}</ins>{/if}{/each}</pre>
{/snippet}

{#if !quelltext && kopfNeu}
	<section class="kopfbereich" aria-label="Änderungen im Kopfbereich">
		<h3>Kopfbereich</h3>
		{@render text(kopf(alt!), kopf(neu))}
	</section>
{/if}
<div class="flaeche" hidden={quelltext}><Kritzeln bind:this={blatt} {pfad} {dunkel} {dateien} nurLesen {vergleich} /></div>
{#if quelltext}{@render text(alt ?? neu, neu)}{/if}

<style>
	.flaeche {
		height: 100%;
	}
	.kopfbereich + .flaeche {
		height: auto;
	}
	h3 {
		margin: var(--space-3) var(--space-4) 0;
		font-size: 1rem;
		color: var(--color-muted);
	}
	.kopfbereich {
		border-bottom: 1px solid var(--color-border);
	}
	pre {
		margin: 0;
		padding: var(--space-3) var(--space-4);
		font: 0.95rem/1.6 'Atkinson Hyperlegible Mono Variable', monospace;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
