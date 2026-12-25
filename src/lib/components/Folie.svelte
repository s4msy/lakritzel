<script lang="ts">
	import 'katex/dist/katex.min.css';
	import { untrack } from 'svelte';
	import { zeichneDiagramme } from '#lib/diagramme.ts';
	import type { Folie } from '#lib/folien.ts';

	let {
		folie,
		dunkel,
		schritt = Infinity,
		nummer
	}: { folie: Folie; dunkel: boolean; schritt?: number; nummer?: string } = $props();

	let inhalt: HTMLDivElement;
	let breite = $state(0);
	let hoehe = $state(0);
	const masstab = $derived(Math.min(breite / 1280, hoehe / 720));

	/** Helle oder dunkle Schrift, passend zur eigenen Hintergrundfarbe. */
	const schrift = $derived.by(() => {
		if (folie.bild) return 'dark';
		if (!folie.farbe) return null;
		const stift = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
		stift.fillStyle = folie.farbe;
		stift.fillRect(0, 0, 1, 1);
		const [r, g, b] = [...stift.getImageData(0, 0, 1, 1).data].map((w) => (w / 255) ** 2.2);
		return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.25 ? 'dark' : 'light';
	});
	const grund = $derived(
		folie.bild
			? `linear-gradient(rgb(20 14 8 / 0.5), rgb(20 14 8 / 0.5)), url("${folie.bild}") center / cover`
			: (folie.farbe ?? 'var(--color-bg)')
	);

	/** Verkleinert die Schrift, bis alles auf die Folie passt. */
	function einpassen() {
		if (!inhalt) return;
		let groesse = 1;
		const passt = () => {
			inhalt.style.setProperty('--groesse', String(groesse));
			// Breiter Code, breite Tabellen und Formeln schrumpfen für sich, der übrige Text bleibt groß.
			for (const el of inhalt.querySelectorAll<HTMLElement>('pre, table, .katex-display')) {
				el.style.fontSize = '';
				const voll = parseFloat(getComputedStyle(el).fontSize);
				for (let f = 0.95; f > 0.4 && el.scrollWidth > el.clientWidth + 1; f -= 0.05) el.style.fontSize = `${voll * f}px`;
			}
			return inhalt.scrollHeight <= inhalt.clientHeight + 1;
		};
		while (!passt() && groesse > 0.36) groesse -= 0.04;
	}

	$effect(() => {
		void folie.html;
		const d = schrift ? schrift === 'dark' : dunkel;
		untrack(() => {
			einpassen();
			void zeichneDiagramme(inhalt, d).then(einpassen);
			void document.fonts.ready.then(einpassen);
		});
	});

	$effect(() => {
		void folie.html;
		inhalt.querySelectorAll('.fragment').forEach((el, n) => el.classList.toggle('verdeckt', n >= schritt));
	});
</script>

<div class="rahmen" bind:clientWidth={breite} bind:clientHeight={hoehe}>
	<div class="folie" lang="de" style:transform="translate({(breite - 1280 * masstab) / 2}px, {(hoehe - 720 * masstab) / 2}px) scale({masstab})" style:background={grund} style:color-scheme={schrift}>
		<div class={['inhalt', { titel: folie.titel, mittig: !/^(?:<div class="ausrichtung"[^>]*>\s*)?<h[1-6]/.test(folie.html) }]} bind:this={inhalt} onloadcapture={einpassen}>
			{#key folie.html}
				<div class="satz">
					<!-- Sicher: markdown-it läuft mit html: false -->
					{@html folie.html}
				</div>
			{/key}
		</div>
		{#if nummer}<span class="nummer">{nummer}</span>{/if}
	</div>
</div>

<style>
	.rahmen {
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
	}
	.folie {
		position: absolute;
		top: 0;
		left: 0;
		transform-origin: 0 0;
		width: 1280px;
		height: 720px;
		color: var(--color-text);
		print-color-adjust: exact;
		-webkit-print-color-adjust: exact;
	}
	.inhalt {
		position: absolute;
		inset: 56px 80px 60px;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		font-size: calc(34px * var(--groesse, 1));
		line-height: 1.4;
		overflow-wrap: anywhere;
	}
	.satz {
		flex: none;
		width: 100%;
	}
	.mittig .satz,
	.titel .satz {
		margin-block: auto;
	}
	.titel {
		font-size: calc(38px * var(--groesse, 1));
	}
	.nummer {
		position: absolute;
		right: 32px;
		bottom: 20px;
		font-size: 20px;
		color: var(--color-muted);
		font-variant-numeric: tabular-nums;
	}
	.satz :global(.verdeckt) {
		visibility: hidden;
	}
	.satz :global(> :first-child),
	.satz :global(> .ausrichtung:first-child > :first-child) {
		margin-top: 0;
	}
	.satz :global(> :last-child),
	.satz :global(> .ausrichtung:last-child > :last-child) {
		margin-bottom: 0;
	}
	.satz :global(:is(h1, h2, h3, h4)) {
		margin: 0.9em 0 0.5em;
		line-height: 1.15;
		text-wrap: balance;
	}
	.satz :global(:is(h1, h2)) {
		color: var(--color-primary);
		font-size: 1.6em;
	}
	.satz :global(h3) {
		font-size: 1.2em;
	}
	.satz :global(h4) {
		font-size: 1em;
	}
	.titel :global(h1) {
		font-size: 2.3em;
	}
	.satz :global(:is(p, ul, ol, pre, table, blockquote)) {
		margin: 0.6em 0;
	}
	.satz :global(:is(ul, ol)) {
		padding-left: 1.3em;
	}
	.satz :global(li) {
		margin: 0.3em 0;
	}
	.satz :global(li > :is(p, ul, ol)) {
		margin: 0.2em 0;
	}
	.satz :global(li.aufgabe) {
		list-style: none;
		margin-left: -1.3em;
	}
	.satz :global(input[type='checkbox']) {
		width: 0.8em;
		height: 0.8em;
	}
	.satz :global(a) {
		color: var(--color-link);
	}
	.satz :global(img) {
		display: block;
		max-width: 100%;
		max-height: 13.5em;
		object-fit: contain;
		margin: 0 auto;
	}
	.satz :global(.ausrichtung[style*='left'] img) {
		margin-left: 0;
	}
	.satz :global(.ausrichtung[style*='right'] img) {
		margin-right: 0;
	}
	.satz :global(.ausrichtung :is(pre, table, ul, ol)) {
		text-align: left;
	}
	.satz :global(.gezeichnet svg) {
		width: auto;
		height: 11.5em;
		max-width: 100% !important;
	}
	.satz :global(:is(code, pre)) {
		font-family: 'Atkinson Hyperlegible Mono Variable', monospace;
		font-size: 0.85em;
	}
	.satz :global(pre code) {
		font-size: 1em;
	}
	.satz :global(:not(pre) > code) {
		background: var(--color-surface);
		border-radius: 0.2em;
		padding: 0.05em 0.25em;
	}
	.satz :global(pre) {
		background: var(--color-surface);
		padding: 0.7em 1em;
		border-radius: 0.3em;
		overflow: hidden;
		overflow-wrap: normal;
	}
	.satz :global(pre.gezeichnet) {
		background: none;
		padding: 0;
		text-align: center;
	}
	.satz :global(blockquote) {
		margin-inline: 0;
		padding-left: 1em;
		border-left: 0.15em solid var(--color-primary);
	}
	.satz :global(table) {
		display: block;
		overflow: hidden;
		border-collapse: collapse;
		font-size: 0.9em;
		overflow-wrap: normal;
	}
	.satz :global(:is(th, td)) {
		padding: 0.35em 0.8em;
		border-bottom: 2px solid var(--color-border);
		text-align: left;
	}
	.satz :global(.katex-display) {
		margin: 0.6em 0;
		overflow: hidden;
	}
	.satz :global(hr:not(.footnotes-sep)) {
		border: 0;
		border-top: 2px solid var(--color-border);
		margin: 1em 0;
	}
	.satz :global(.footnotes-sep) {
		display: none;
	}
	.satz :global(.footnotes) {
		margin-top: 1.2em;
		font-size: 0.6em;
		color: var(--color-muted);
	}
	.satz :global(.footnote-backref) {
		display: none;
	}
</style>
