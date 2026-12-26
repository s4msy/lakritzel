<script lang="ts">
	import type { Fundnotiz, Stelle } from '#lib/suche.ts';
	import Laufname from './Laufname.svelte';

	/** Notizen mit Treffern im Text. Jede Stelle führt direkt dorthin. */
	let {
		funde,
		pfad,
		adresse,
		beiStelle
	}: {
		funde: Fundnotiz[];
		/** Die geöffnete Notiz */
		pfad: string | null;
		adresse: (pfad: string) => string;
		beiStelle: (pfad: string, stelle: Stelle, e: MouseEvent) => void;
	} = $props();

	const HOECHSTENS = 50;
	const name = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	const ordner = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
</script>

<ul>
	{#each funde.slice(0, HOECHSTENS) as f (f.pfad)}
		<li>
			<div class={['notiz', { offen: f.pfad === pfad }]}>
				<Laufname text={name(f.pfad)} />
				{#if ordner(f.pfad)}<span class="ordner">{ordner(f.pfad)}</span>{/if}
			</div>
			{#each f.stellen as s, i (i)}
				<a href={adresse(f.pfad)} onclick={(e) => beiStelle(f.pfad, s, e)}>{#each s.teile as t, j (j)}{#if t.treffer}<mark class="fund">{t.text}</mark>{:else}{t.text}{/if}{/each}</a>
			{/each}
			{#if f.weitere}<span class="weitere">und {f.weitere} weitere {f.weitere === 1 ? 'Stelle' : 'Stellen'}</span>{/if}
		</li>
	{/each}
</ul>
{#if funde.length > HOECHSTENS}<p>Noch {funde.length - HOECHSTENS} Notizen mehr. Mit einem weiteren Wort wird die Liste kürzer.</p>{/if}

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		padding-block: var(--space-2);
	}
	li + li {
		border-top: 1px solid var(--color-border);
	}
	.notiz {
		padding-inline: var(--space-2);
		font-weight: 700;
	}
	.offen {
		color: var(--color-primary);
	}
	.ordner,
	.weitere,
	p {
		color: var(--color-muted);
		font-size: 0.875rem;
		font-weight: 400;
	}
	.ordner {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.weitere,
	p {
		padding-inline: var(--space-2);
	}
	a {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
		padding: var(--space-1) var(--space-2);
		border-radius: var(--radius);
		color: inherit;
		font-size: 0.9375rem;
		line-height: 1.4;
		overflow-wrap: anywhere;
		text-decoration: none;
	}
	a:hover {
		background: var(--color-bg);
	}
	@media (hover: none), (max-width: 800px) {
		a {
			padding-block: var(--space-2);
		}
	}
</style>
