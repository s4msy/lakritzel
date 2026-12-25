<script lang="ts">
	import type { Verlaufseintrag } from '#lib/typen.ts';
	import { zeitpunkt } from '#lib/zeit.ts';

	let { eintraege }: { eintraege: Verlaufseintrag[] } = $props();

	const STAND = { offen: 'wartet', angenommen: '✓ angenommen', abgelehnt: '✕ abgelehnt', erledigt: 'erledigt' };
</script>

{#snippet stuecke(e: Verlaufseintrag, kurz: boolean)}
	{#each kurz ? e.auszug.filter((s) => s.art !== 'gleich' && s.text.trim()) : e.auszug as s, i (i)}
		{#if s.art === 'gleich'}{s.text}{:else if s.art === 'weg'}<del class="vgl-weg">{s.text}</del>{:else}<ins class="vgl-neu">{s.text}</ins>{/if}
	{/each}
{/snippet}

<section aria-label="Verlauf">
	<h2>Deine letzten Änderungen</h2>
	<ul>
		{#each eintraege as e (e.zeit)}
			<li>
				<details>
					<summary>
						<span class="oben">
							<time datetime={e.zeit}>{zeitpunkt(e.zeit)}</time>
							<span class={['stand', e.stand]}>{STAND[e.stand]}</span>
						</span>
						<span class="kurz">{@render stuecke(e, true)}</span>
					</summary>
					<div class="ganz">{@render stuecke(e, false)}</div>
				</details>
			</li>
		{/each}
	</ul>
</section>

<style>
	section {
		margin-top: var(--space-4);
	}
	h2 {
		margin: 0 var(--space-2) var(--space-2);
		font-size: 0.9rem;
		color: var(--color-muted);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		border-bottom: 1px solid var(--color-border);
		font-size: 0.9rem;
	}
	summary {
		display: block;
		padding: var(--space-2);
		border-radius: var(--radius);
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover {
		background: var(--color-bg);
	}
	.oben {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 var(--space-2);
		color: var(--color-muted);
	}
	.angenommen {
		color: var(--color-code);
	}
	.abgelehnt {
		color: var(--color-danger);
	}
	.kurz {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.kurz :global(:is(ins, del)) {
		white-space: nowrap;
	}
	/* Aufgeklappt steht dasselbe darunter ausführlich. */
	[open] .kurz {
		display: none;
	}
	.ganz {
		max-height: 16rem;
		overflow-y: auto;
		padding: 0 var(--space-2) var(--space-2);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
