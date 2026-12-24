<script lang="ts">
	import 'katex/dist/katex.min.css';
	import { rendern } from '#lib/markdown.ts';

	let { text, pfad, dunkel }: { text: string; pfad: string; dunkel: boolean } = $props();

	let halter: HTMLDivElement;
	let nummer = 0;
	const bilder = new Map<string, string>();
	const html = $derived(rendern(text, pfad));

	$effect(() => {
		void html;
		void zeichne(dunkel);
	});

	/** Mermaid wird erst geladen, wenn eine Notiz ein Diagramm enthält. */
	async function zeichne(dunkel: boolean) {
		const quellen = [...halter.querySelectorAll<HTMLElement>('pre.mermaid-quelle')];
		if (!quellen.length) return;
		const { default: mermaid } = await import('mermaid');
		mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dunkel ? 'dark' : 'neutral', fontFamily: 'inherit' });
		for (const pre of quellen) {
			if (!pre.isConnected) return;
			const quelle = (pre.dataset.quelle ??= pre.textContent ?? '');
			const id = `${dunkel}\0${quelle}`;
			try {
				if (!bilder.has(id)) bilder.set(id, (await mermaid.render(`mermaid-${++nummer}`, quelle)).svg);
				pre.innerHTML = bilder.get(id)!;
				pre.classList.add('gezeichnet');
			} catch (e) {
				document.getElementById(`dmermaid-${nummer}`)?.remove();
				pre.title = `Diagramm fehlerhaft: ${(e as Error).message}`;
				pre.classList.add('fehlerhaft');
			}
		}
	}

	/** Rollt zum Block, der die Quellzeile enthält. */
	export function zeige(zeile: number) {
		if (!halter?.offsetParent) return;
		const rahmen = halter.parentElement!;
		if (zeile <= 0) return rahmen.scrollTo(0, 0);
		let ziel: HTMLElement | undefined;
		for (const el of halter.querySelectorAll<HTMLElement>('[data-zeile]')) {
			if (Number(el.dataset.zeile) > zeile) break;
			ziel = el;
		}
		if (ziel) rahmen.scrollTop += ziel.getBoundingClientRect().top - rahmen.getBoundingClientRect().top - 16;
	}
</script>

<div class="blatt" lang="de" bind:this={halter}>
	{#key html}
		<!-- Sicher: markdown-it läuft mit html: false -->
		{@html html}
	{/key}
</div>

<style>
	.blatt {
		max-width: 44rem;
		margin: 0 auto;
		padding: var(--space-5) var(--space-4) 30vh;
		font-size: 1.0625rem;
		line-height: 1.65;
		overflow-wrap: anywhere;
	}
	.blatt :global(:first-child) {
		margin-top: 0;
	}
	.blatt :global(.dokumenttitel) {
		font-size: 2rem;
		font-weight: 700;
		line-height: 1.2;
	}
	.blatt :global(:is(h1, h2, h3, h4)) {
		line-height: 1.25;
		margin: 1.8em 0 0.5em;
		text-wrap: balance;
	}
	.blatt :global(h1) {
		font-size: 1.9rem;
	}
	.blatt :global(h2) {
		font-size: 1.45rem;
	}
	.blatt :global(h3) {
		font-size: 1.2rem;
	}
	.blatt :global(a) {
		color: var(--color-link);
	}
	.blatt :global(img),
	.blatt :global(.gezeichnet svg) {
		max-width: 100%;
		height: auto;
	}
	.blatt :global(:is(code, pre)) {
		font-family: 'Atkinson Hyperlegible Mono Variable', monospace;
		font-size: 0.94em;
	}
	.blatt :global(:not(pre) > code) {
		background: var(--color-surface);
		border-radius: 3px;
		padding: 0.1em 0.3em;
	}
	.blatt :global(pre) {
		background: var(--color-surface);
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius);
		overflow-x: auto;
		overflow-wrap: normal;
	}
	.blatt :global(pre.gezeichnet) {
		background: none;
		padding: 0;
		text-align: center;
	}
	.blatt :global(pre.fehlerhaft) {
		outline: 1px solid var(--color-danger);
	}
	.blatt :global(blockquote) {
		margin-inline: 0;
		padding-left: var(--space-4);
		border-left: 3px solid var(--color-border);
		color: var(--color-muted);
	}
	.blatt :global(table) {
		display: block;
		overflow-x: auto;
		border-collapse: collapse;
	}
	.blatt :global(:is(th, td)) {
		padding: 0.35em 0.8em;
		border-bottom: 1px solid var(--color-border);
		text-align: left;
	}
	.blatt :global(li.aufgabe) {
		list-style: none;
		margin-left: -1.4em;
	}
	.blatt :global(.katex-display) {
		overflow-x: auto;
		overflow-y: hidden;
		padding: 0.2em 0;
	}
	.blatt :global(hr) {
		border: 0;
		border-top: 1px solid var(--color-border);
		margin: 2em 0;
	}
</style>
