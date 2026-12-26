<script lang="ts">
	import { finde, kurz } from '#lib/adressen.ts';
	import { buch } from '#lib/buch.svelte.ts';
	import type { Adresse } from '#lib/typen.ts';

	let { anschrift, beiWahl, beiBuch }: { anschrift: string; beiWahl: (a: Adresse) => void; beiBuch: () => void } = $props();

	const id = $props.id();
	const adressen = $derived(buch.daten.adressen);
	const passt = $derived(finde(buch.daten, anschrift)?.id ?? '');
</script>

<!-- Füllt das Feld für den Empfänger aus dem Adressbuch. -->
<div class="wahl">
	{#if adressen.length}
		<select
			{id}
			aria-label="Empfänger aus dem Adressbuch"
			value={passt}
			onchange={(e) => {
				const a = adressen.find((x) => x.id === e.currentTarget.value);
				if (a) beiWahl(a);
			}}
		>
			<option value="" disabled>Aus dem Adressbuch …</option>
			{#each adressen as a (a.id)}<option value={a.id}>{kurz(a)}</option>{/each}
		</select>
	{/if}
	<button type="button" onclick={beiBuch}>Adressbuch</button>
</div>

<style>
	.wahl {
		display: flex;
		gap: var(--space-2);
	}
	select {
		flex: 1;
		min-width: 0;
		min-height: 2.75rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--color-muted);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: inherit;
		font: inherit;
	}
</style>
