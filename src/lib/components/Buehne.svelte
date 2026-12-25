<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { dunkelheit } from '#lib/dunkel.svelte.ts';
	import type { Vortrag } from '#lib/vortrag.svelte.ts';
	import Folie from './Folie.svelte';

	let {
		v,
		titel,
		zurueck,
		anker = '',
		sprecher
	}: {
		v: Vortrag;
		titel: string;
		/** Adresse der Notiz. Fehlt sie, gibt es nur die Folien. */
		zurueck?: string;
		/** Steht in der Adresse hinter # vor der Nummer der Folie */
		anker?: string;
		/** Öffnet die Sprecheransicht */
		sprecher?: () => void;
	} = $props();

	const farbe = dunkelheit();

	let uebersicht = $state(false);
	let wach = $state(true);
	let vollbild = $state(false);
	let kacheln = $state<HTMLElement>();

	onMount(() => v.starten());

	$effect(() => {
		if (!v.geladen) return;
		const ziel = `${page.url.pathname}${page.url.search}#${anker}${v.i + 1}`;
		untrack(() => replaceState(ziel, {}));
	});

	/* Bedienleiste und Mauszeiger verschwinden, wenn sich nichts bewegt. */
	let ruhe: ReturnType<typeof setTimeout> | undefined;
	function geweckt() {
		wach = true;
		clearTimeout(ruhe);
		ruhe = setTimeout(() => (wach = false), 2500);
	}

	/* Der Bildschirm soll während des Vortrags nicht ausgehen. */
	onMount(() => {
		geweckt();
		const halten = () => {
			if (!document.hidden) navigator.wakeLock?.request('screen').catch(() => {});
		};
		halten();
		document.addEventListener('visibilitychange', halten);
		return () => {
			clearTimeout(ruhe);
			document.removeEventListener('visibilitychange', halten);
		};
	});

	function vollbildwechsel() {
		if (document.fullscreenElement) void document.exitFullscreen();
		else document.documentElement.requestFullscreen?.().catch(() => {});
	}

	function uebersichtwechsel() {
		uebersicht = !uebersicht;
		if (uebersicht) requestAnimationFrame(() => kacheln?.querySelector<HTMLElement>('[aria-current]')?.focus());
	}

	function taste(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === 'o' || (e.key === 'Escape' && uebersicht)) return uebersichtwechsel();
		if (uebersicht) return;
		if (e.key === 'f') vollbildwechsel();
		else if (e.key === 's' && sprecher) sprecher();
		else v.taste(e);
	}

	/* Tippen links blättert zurück, sonst weiter. Wischen geht auch. */
	let beginn: { x: number; y: number } | null = null;
	function los(e: PointerEvent) {
		const ziel = beginn;
		beginn = null;
		if (!ziel || e.button !== 0 || (e.target as Element).closest('a, button')) return;
		const [dx, dy] = [e.clientX - ziel.x, e.clientY - ziel.y];
		if (Math.hypot(dx, dy) < 10) {
			if (e.clientX < innerWidth / 4) v.zurueck();
			else v.vor();
		} else if (e.pointerType === 'touch' && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
			if (dx > 0) v.zurueck();
			else v.vor();
		}
	}

	/** Nach einem Mausklick soll die Leertaste wieder blättern statt den Knopf zu drücken. */
	const loslassen = (e: MouseEvent) => {
		if (e.detail) (document.activeElement as HTMLElement | null)?.blur();
	};
</script>

<svelte:head><title>{titel} · Präsentation</title></svelte:head>
<svelte:window onkeydown={taste} onpointermove={geweckt} onpointerdown={geweckt} />
<svelte:document onfullscreenchange={() => (vollbild = !!document.fullscreenElement)} />

{#if v.fehler || (v.geladen && !v.folien.length)}
	<main class="leer">
		<p role={v.fehler ? 'alert' : undefined}>{v.fehler ?? 'In dieser Notiz steht noch nichts, was sich zeigen lässt.'}</p>
		{#if zurueck}<a href={zurueck}>Zurück zur Notiz</a>{/if}
	</main>
{:else if uebersicht}
	<main class="kacheln" bind:this={kacheln}>
		{#each v.folien as folie, n (n)}
			<button
				class="kachel"
				aria-label="Folie {n + 1}"
				aria-current={n === v.i ? 'true' : undefined}
				onclick={() => {
					v.gehe(n);
					uebersicht = false;
				}}
			>
				<span class="bild" inert><Folie {folie} dunkel={farbe.an} /></span>
				<span>{n + 1}</span>
			</button>
		{/each}
	</main>
{:else}
	<!-- Zusätzlich zur Tastatur, die am Fenster hängt -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<main
		class={['buehne', { still: !wach }]}
		aria-label="Folie {v.i + 1} von {v.folien.length}"
		onpointerdown={(e) => (beginn = { x: e.clientX, y: e.clientY })}
		onpointercancel={() => (beginn = null)}
		onpointerup={los}
	>
		{#each v.folien as folie, n (n)}
			<!-- Die Nachbarn liegen schon bereit, damit beim Blättern nichts nachlädt. -->
			{#if Math.abs(n - v.i) <= 1}
				<div class={['lage', { aktiv: n === v.i }]} aria-hidden={n !== v.i}>
					<Folie {folie} dunkel={farbe.an} schritt={n === v.i ? v.schritt : 0} nummer="{n + 1} / {v.folien.length}" />
				</div>
			{/if}
		{/each}
		{#if v.schwarz}<div class="schwarz"></div>{/if}
	</main>
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
	<div class={['bedienung', { still: !wach }]} role="toolbar" tabindex="-1" aria-label="Präsentation" onclick={loslassen}>
		{#if zurueck}<a class="knopf" href={zurueck}>Beenden</a>{/if}
		<button onclick={() => v.zurueck()} disabled={v.i === 0 && v.schritt === 0}>Zurück</button>
		<button onclick={() => v.vor()} disabled={!v.naechste && v.schritt >= (v.folie?.schritte ?? 0)}>Weiter</button>
		<button onclick={uebersichtwechsel} title="Taste O">Übersicht</button>
		{#if sprecher}<button onclick={sprecher} title="Taste S">Sprecheransicht</button>{/if}
		<button onclick={vollbildwechsel} title="Taste F">{vollbild ? 'Vollbild aus' : 'Vollbild'}</button>
	</div>
{/if}

<style>
	.buehne {
		position: fixed;
		inset: 0;
		overflow: hidden;
		touch-action: pan-y pinch-zoom;
		user-select: none;
	}
	.buehne.still {
		cursor: none;
	}
	.lage {
		position: absolute;
		inset: 0;
		visibility: hidden;
	}
	.lage.aktiv {
		visibility: visible;
	}
	.schwarz {
		position: absolute;
		inset: 0;
		background: #000;
	}
	.bedienung {
		position: fixed;
		inset: auto 0 var(--space-4);
		width: fit-content;
		max-width: calc(100vw - 2 * var(--space-3));
		margin: 0 auto;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--space-2);
		padding: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-surface);
		transition: opacity 0.2s;
	}
	.bedienung.still:not(:focus-within) {
		opacity: 0;
		pointer-events: none;
	}
	.knopf {
		display: inline-flex;
		align-items: center;
		color: inherit;
		text-decoration: none;
	}
	.kacheln {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(17rem, 100%), 1fr));
		gap: var(--space-4);
		padding: var(--space-4);
	}
	.kachel {
		display: grid;
		gap: var(--space-1);
		height: auto;
		padding: var(--space-2);
		background: var(--color-surface);
	}
	.kachel[aria-current] {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 2px var(--color-primary);
	}
	.bild {
		display: block;
		aspect-ratio: 16 / 9;
		text-align: left;
		white-space: normal;
	}
	.leer {
		margin: 30vh auto 0;
		padding: var(--space-4);
		text-align: center;
	}
	.leer a {
		color: var(--color-link);
	}
	@media (prefers-reduced-motion: reduce) {
		.bedienung {
			transition: none;
		}
	}
</style>
