<script lang="ts">
	import 'katex/dist/katex.min.css';
	import { onMount } from 'svelte';
	import { befehl, lage, type Auftrag, type Lage } from '#lib/kritzeln/befehle.ts';
	import { Kritzelblatt } from '#lib/kritzeln/editor.ts';
	import { ANGABEN, feldwerte } from '#lib/kopfbereich.ts';
	import type { Vergleich } from '#lib/vergleich.ts';

	let {
		pfad,
		dunkel,
		dateien = '/files/',
		nurLesen = false,
		vergleich = null,
		beiAenderung,
		beiLage,
		beiSpeichern,
		beiVerweis,
		beiBearbeiten,
		beiOeffnen,
		beiFokus,
		beiScroll,
		beiBildern,
		beiAngaben
	}: {
		pfad: string;
		dunkel: boolean;
		dateien?: string;
		nurLesen?: boolean;
		vergleich?: Vergleich | null;
		beiAenderung?: (text: string) => void;
		beiLage?: (l: Lage) => void;
		beiSpeichern?: () => void;
		beiVerweis?: () => void;
		beiBearbeiten?: () => void;
		beiOeffnen?: (ziel: { url: string; notiz: boolean }) => void;
		beiFokus?: () => void;
		beiScroll?: (zeile: number) => void;
		beiBildern?: (bilder: File[]) => void;
		beiAngaben?: () => void;
	} = $props();

	let halter: HTMLDivElement;
	let blatt: Kritzelblatt | undefined;
	let titel = $state('');
	let zeile = $state('');

	function kopfLesen(text: string) {
		const werte = feldwerte(text, ANGABEN);
		titel = String(werte?.title ?? '');
		zeile = [werte?.author, werte?.date].filter(Boolean).join(', ');
	}

	onMount(() => {
		blatt = new Kritzelblatt(
			halter,
			{ pfad: () => pfad, dunkel: () => dunkel, dateien: () => dateien },
			{
				beiAenderung: (t) => beiAenderung?.(t),
				beiLage: (s) => beiLage?.(lage(s)),
				beiSpeichern: () => beiSpeichern?.(),
				beiVerweis: () => beiVerweis?.(),
				beiBearbeiten: () => beiBearbeiten?.(),
				beiOeffnen: (z) => beiOeffnen?.(z),
				beiFokus: () => beiFokus?.(),
				beiBildern: (b) => beiBildern?.(b)
			},
			nurLesen
		);
		return () => blatt?.view.destroy();
	});

	$effect(() => {
		void dunkel;
		blatt?.neuZeichnen();
	});

	$effect(() => blatt?.vergleichen(vergleich));

	export function laden(text: string) {
		kopfLesen(text);
		blatt?.laden(text);
		if (blatt) beiLage?.(lage(blatt.view.state));
		halter.scrollTo(0, 0);
	}

	export function aktualisieren(text: string) {
		kopfLesen(text);
		blatt?.aktualisieren(text);
	}

	export const fokus = () => blatt?.view.focus();

	export function fuehreAus(a: Auftrag) {
		if (!blatt) return;
		const { view } = blatt;
		befehl(a)(view.state, view.dispatch, view);
		view.focus();
	}

	/** Rollt die Quellzeile an den oberen Rand. */
	export function zeige(zeile: number) {
		if (!halter?.offsetParent || !blatt) return;
		if (zeile <= 0) halter.scrollTo(0, 0);
		else halter.scrollTop += blatt.hoehe(zeile) - halter.getBoundingClientRect().top;
	}

	function gerollt() {
		if (!halter.offsetParent || !blatt) return;
		beiScroll?.(halter.scrollTop <= 0 ? 0 : blatt.zeile(halter.getBoundingClientRect().top));
	}
</script>

<div class="halter" bind:this={halter} onscroll={gerollt}>
	{#if titel || zeile}
		<button type="button" class="kopf" title={nurLesen ? undefined : 'Titel und Autor ändern'} disabled={nurLesen} onclick={beiAngaben}>
			{#if titel}<span class="dokumenttitel">{titel}</span>{/if}
			{#if zeile}<span class="zeile">{zeile}</span>{/if}
		</button>
	{/if}
</div>

<style>
	.halter {
		height: 100%;
		overflow-y: auto;
	}
	.halter :global(.blatt) {
		max-width: 44rem;
		margin: 0 auto;
		padding: var(--space-5) var(--space-4) 30vh;
		font-size: 1.0625rem;
		line-height: 1.65;
		overflow-wrap: anywhere;
	}
	.halter :global(.blatt :first-child) {
		margin-top: 0;
	}
	.kopf {
		display: block;
		width: min(42rem, 100% - 2 * var(--space-4));
		margin: var(--space-5) auto 0;
		padding: 0;
		border-color: transparent;
		text-align: left;
		white-space: normal;
		overflow-wrap: anywhere;
		cursor: pointer;
	}
	.kopf:disabled {
		opacity: 1;
		cursor: default;
	}
	.kopf span {
		display: block;
	}
	.zeile {
		color: var(--color-muted);
	}
	.dokumenttitel {
		font-size: 2rem;
		font-weight: 700;
		line-height: 1.2;
	}
	.halter :global(.blatt :is(h1, h2, h3, h4)) {
		line-height: 1.25;
		margin: 1.8em 0 0.5em;
		text-wrap: balance;
	}
	.halter :global(.blatt h1) {
		font-size: 1.9rem;
	}
	.halter :global(.blatt h2) {
		font-size: 1.45rem;
	}
	.halter :global(.blatt h3) {
		font-size: 1.2rem;
	}
	.halter :global(.blatt a) {
		color: var(--color-link);
	}
	.halter :global(.blatt img),
	.halter :global(.blatt .mermaid-quelle svg) {
		max-width: 100%;
		height: auto;
	}
	.halter :global(.blatt :is(code, pre)) {
		font-family: 'Atkinson Hyperlegible Mono Variable', monospace;
		font-size: 0.94em;
	}
	.halter :global(.blatt :not(pre) > code) {
		background: var(--color-surface);
		border-radius: 3px;
		padding: 0.1em 0.3em;
	}
	.halter :global(.blatt pre) {
		background: var(--color-surface);
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius);
		overflow-x: auto;
		overflow-wrap: normal;
	}
	.halter :global(.blatt pre.gezeichnet) {
		background: none;
		padding: 0;
		text-align: center;
	}
	.halter :global(.blatt pre.fehlerhaft) {
		outline: 1px solid var(--color-danger);
	}
	.halter :global(.blatt blockquote) {
		margin-inline: 0;
		padding-left: var(--space-4);
		border-left: 3px solid var(--color-border);
		color: var(--color-muted);
	}
	.halter :global(.blatt table) {
		border-collapse: collapse;
	}
	.halter :global(.blatt :is(th, td)) {
		position: relative;
		min-width: 3em;
		padding: 0.35em 0.8em;
		border: 1px solid var(--color-border);
		text-align: left;
		vertical-align: top;
	}
	.halter :global(.blatt th) {
		background: var(--color-surface);
	}
	.halter :global(.blatt :is(th, td) p) {
		margin: 0;
	}
	.halter :global(.blatt .tableWrapper) {
		overflow-x: auto;
	}
	.halter :global(.blatt li.aufgabe) {
		display: flex;
		gap: 0.6em;
		list-style: none;
		margin-left: -1.6em;
	}
	.halter :global(.blatt li.aufgabe > input) {
		flex: none;
		width: 1.1em;
		height: 1.1em;
		margin: 0.27em 0 0;
		accent-color: var(--color-primary);
	}
	.halter :global(.blatt li.aufgabe > div) {
		flex: 1;
		min-width: 0;
	}
	.halter :global(.blatt li > p),
	.halter :global(.blatt li > div > p) {
		margin: 0.2em 0;
	}
	.halter :global(.blatt .katex-display) {
		overflow-x: auto;
		overflow-y: hidden;
		padding: 0.2em 0;
	}
	.halter :global(.blatt hr) {
		border: 0;
		border-top: 1px solid var(--color-border);
		margin: 2em 0;
	}
	.halter :global(.ProseMirror) {
		position: relative;
		min-height: 100%;
		outline: none;
		white-space: break-spaces;
		caret-color: var(--color-primary);
		font-variant-ligatures: none;
	}
	.halter :global(.ProseMirror .weich) {
		white-space: normal;
	}
	.halter :global(.ProseMirror pre) {
		white-space: pre;
	}
	.halter :global(.ProseMirror .leer::before) {
		content: attr(data-hinweis);
		float: left;
		height: 0;
		color: var(--color-muted);
		pointer-events: none;
	}
	.halter :global(.ProseMirror ::selection) {
		background: var(--color-selection);
	}
	.halter :global(.ProseMirror .ProseMirror-selectednode) {
		outline: 3px solid var(--color-link);
		outline-offset: 2px;
		border-radius: 3px;
	}
	.halter :global(.ProseMirror .selectedCell) {
		background: var(--color-selection);
	}
	.halter :global(.ProseMirror :is(.formel, .befehl, sup, .quellblock)) {
		cursor: pointer;
		white-space: normal;
	}
	.halter :global(.ProseMirror .befehl) {
		padding: 0 0.3em;
		border: 1px solid var(--color-border);
		border-radius: 3px;
		color: var(--color-muted);
		font-size: 0.85em;
	}
	.halter :global(.ProseMirror .quellblock) {
		margin: 1em 0;
	}
	.halter :global(.ProseMirror .quellblock.roh pre) {
		color: var(--color-muted);
		font-size: 0.85em;
		white-space: pre-wrap;
	}
	.halter :global(.ProseMirror .fussnotentext) {
		font-size: 0.92em;
	}
	.halter :global(.ProseMirror .fussnotentext::before) {
		content: attr(data-fussnotentext) '\00a0';
		color: var(--color-link);
		font-size: 0.8em;
		vertical-align: super;
	}
	.halter :global(.ProseMirror sup) {
		color: var(--color-link);
		line-height: 0;
	}
	.halter :global(.vgl-block) {
		box-shadow: -0.5rem 0 0 -0.3rem var(--color-code);
	}
	.halter :global(.vgl-weg) {
		user-select: none;
	}
	.halter :global(div.vgl-weg) {
		margin: 0.8em 0;
	}
	.halter :global(.vgl-ziel) {
		color: var(--color-muted);
		font-size: 0.9em;
	}
	.halter :global(.einfuegemarke) {
		background: var(--color-primary);
	}
	.halter :global(.ProseMirror-gapcursor) {
		display: none;
		position: absolute;
		pointer-events: none;
	}
	.halter :global(.ProseMirror-gapcursor::after) {
		content: '';
		display: block;
		position: absolute;
		top: -2px;
		width: 20px;
		border-top: 2px solid var(--color-primary);
	}
	.halter :global(.ProseMirror-focused .ProseMirror-gapcursor) {
		display: block;
	}
</style>
