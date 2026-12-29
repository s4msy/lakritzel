<script lang="ts">
	import 'katex/dist/katex.min.css';
	import type { EditorState } from 'prosemirror-state';
	import { onMount, tick } from 'svelte';
	import { befehl, lage, type Auftrag, type Lage } from '#lib/kritzeln/befehle.ts';
	import { Kritzelblatt } from '#lib/kritzeln/editor.ts';
	import { A4, papierVon, seiten } from '#lib/papier.ts';
	import type { Fund } from '#lib/suche.ts';
	import type { Vergleich } from '#lib/vergleich.ts';
	import { vorschlaege } from '#lib/verknuepfung.ts';
	import type { Zoom } from '#lib/zoom.svelte.ts';

	let {
		pfad,
		dunkel,
		dateien = '/files/',
		notizen = [],
		nurLesen = false,
		vergleich = null,
		zoom = null,
		beiAenderung,
		beiLage,
		beiSpeichern,
		beiVerweis,
		beiBearbeiten,
		beiOeffnen,
		beiFokus,
		beiScroll,
		beiBildern,
		beiAngaben,
		beiVorlage
	}: {
		pfad: string;
		dunkel: boolean;
		dateien?: string;
		/** Zur Auswahl beim Tippen von `[[` */
		notizen?: string[];
		nurLesen?: boolean;
		vergleich?: Vergleich | null;
		/** Fehlt, wenn der Text ohne Blatt fließen soll. */
		zoom?: Zoom | null;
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
		beiVorlage?: () => void;
	} = $props();

	let halter: HTMLDivElement;
	let blatt: Kritzelblatt | undefined;
	let schreibstelle: HTMLDivElement;
	let papier = $state.raw(papierVon(''));
	let inhalt = $state(0);

	const blattweise = $derived(!!zoom && zoom.wahl !== 'ohne');
	const brief = $derived(blattweise ? papier.brief : null);
	const mm = $derived(((zoom?.faktor ?? 1) * 96) / 25.4);
	const bogen = $derived(seiten(papier.mass, inhalt / mm));
	/** Folgt im PDF auf die Überschrift, solange sie Titel oder Betreff ist. Erscheint als CSS-Inhalt, damit es nicht in die Notiz gerät. */
	const nachTitel = $derived(!blattweise || !papier.titelzeile ? '' : brief ? brief.anrede : papier.zeilen.join('\n'));
	const alsCss = (s: string) => `"${s.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\a ')}"`;

	const melden = (s: EditorState) => beiLage?.(lage(s, papier.titelfest));

	onMount(() => {
		blatt = new Kritzelblatt(
			schreibstelle,
			{ pfad: () => pfad, dunkel: () => dunkel, dateien: () => dateien },
			{
				beiAenderung: (t) => {
					papier = papierVon(t);
					beiAenderung?.(t);
				},
				beiLage: melden,
				beiSpeichern: () => beiSpeichern?.(),
				beiVerweis: () => beiVerweis?.(),
				beiBearbeiten: () => beiBearbeiten?.(),
				beiOeffnen: (z) => beiOeffnen?.(z),
				beiFokus: () => beiFokus?.(),
				beiBildern: (b) => beiBildern?.(b),
				vorschlaege: (eingabe) => (nurLesen || !notizen.length ? null : vorschlaege(notizen, pfad, eingabe))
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

	// Beim Zoomen bleibt die Stelle im Text stehen.
	$effect.pre(() => {
		void [mm, blattweise];
		if (!blatt || !halter?.offsetParent) return;
		const stelle = obereZeile();
		void tick().then(() => zeige(stelle));
	});

	/** Ein Klick auf das leere Blatt unter dem Text schreibt am Ende weiter. */
	function daneben(e: PointerEvent) {
		if (!blattweise || nurLesen || !blatt || !(e.target instanceof Element)) return;
		if (blatt.view.dom.contains(e.target) || !e.target.closest('.bogen') || e.target.closest('button')) return;
		if (e.clientY < blatt.view.dom.getBoundingClientRect().bottom) return;
		e.preventDefault();
		blatt.ansEnde();
	}

	export function laden(text: string) {
		papier = papierVon(text);
		blatt?.laden(text);
		if (blatt) melden(blatt.view.state);
		halter.scrollTo(0, 0);
	}

	export function aktualisieren(text: string) {
		papier = papierVon(text);
		blatt?.aktualisieren(text);
		if (blatt) melden(blatt.view.state);
	}

	export const fokus = () => blatt?.view.focus();

	export function fuehreAus(a: Auftrag) {
		if (!blatt) return;
		const { view } = blatt;
		befehl(a, papier.titelfest)(view.state, view.dispatch, view);
		view.focus();
	}

	/** Rollt die Quellzeile an den oberen Rand. */
	export function zeige(zeile: number) {
		if (!halter?.offsetParent || !blatt) return;
		if (zeile <= 0) halter.scrollTo(0, 0);
		else halter.scrollTop += blatt.hoehe(zeile) - halter.getBoundingClientRect().top;
	}

	/** Hebt Suchtreffer hervor und rollt zu dem an der Quellzeile. Null hebt nichts mehr hervor. */
	export function finde(fund: Fund | null) {
		if (!blatt) return;
		if (!fund) return blatt.fundeWeg();
		const y = blatt.finden(fund.muster, fund.zeile);
		if (!halter.offsetParent) return;
		const oben = halter.getBoundingClientRect().top;
		const ziel = blatt.hoehe(fund.zeile);
		// Steht der Treffer im Kopfbereich oder in einer Formel, ist er hier nicht markiert. Dann zählt die Zeile.
		const nah = y !== null && Math.abs(y - ziel) < halter.clientHeight ? y : ziel;
		halter.scrollTop += (fund.kopf ? -halter.scrollTop : nah - oben - halter.clientHeight / 3);
	}

	const obereZeile = () => (halter.scrollTop <= 0 ? 0 : blatt!.zeile(halter.getBoundingClientRect().top));

	function gerollt() {
		if (!halter.offsetParent || !blatt) return;
		beiScroll?.(obereZeile());
	}
</script>

{#snippet zeilenweise(text: string[])}
	{#each text as z, i (i)}<span>{z}</span>{/each}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={['halter', { papier: blattweise, brief, titelzeile: papier.titelzeile, folgt: nachTitel }]}
	style:--z={zoom?.faktor}
	style:--oben={papier.mass.oben}
	style:--links={papier.mass.links}
	style:--rechts={papier.mass.rechts}
	style:--zeile={papier.mass.zeile}
	style:--schrift={papier.schrift}
	style:--ueberschrift={papier.ueberschrift}
	style:--nach-titel={nachTitel ? alsCss(nachTitel) : undefined}
	bind:this={halter}
	bind:clientWidth={null, (b) => zoom && (zoom.platz.breite = b ?? 0)}
	bind:clientHeight={null, (h) => zoom && (zoom.platz.hoehe = h ?? 0)}
	onscroll={gerollt}
	onpointerdown={daneben}
>
	<div class="bogen" style:height={blattweise ? `${bogen.hoehe * mm}px` : undefined}>
		{#if blattweise}
			{#each bogen.enden as ende (ende)}
				<div class="seitenende" style:top="{ende * mm}px" aria-hidden="true"><span>Seitenende (ungefähr)</span></div>
			{/each}
		{/if}
		<div class="satz" bind:clientHeight={inhalt}>
			{#if brief}
				{#each [105, A4.hoehe / 2, 210] as y (y)}<span class="marke" style:top="{y * mm}px"></span>{/each}
				<button type="button" class="briefkopf" title={beiVorlage && 'Angaben zum Brief ändern'} style:--hoch={Math.min(Math.max(brief.empfaenger.length - 6, 0) * 4.55, 12.7)} disabled={nurLesen || !beiVorlage} onclick={beiVorlage}>
					<span class={["absender", { fehlt: !brief.absender.length }]}>{@render zeilenweise(brief.absender.length ? brief.absender : ['Absender'])}</span>
					<span class="ruecksendung">{brief.ruecksendung}</span>
					<span class={["empfaenger", { fehlt: !brief.empfaenger.length }]}>{@render zeilenweise(brief.empfaenger.length ? brief.empfaenger : ['Empfänger mit Anschrift'])}</span>
					<span class="datum">{brief.datum}</span>
				</button>
				{#if !papier.titelzeile}
					{#if brief.betreff}<p class="betreff">{brief.betreff}</p>{/if}
					<p class="anrede">{brief.anrede}</p>
				{/if}
			{:else if papier.titel || (papier.zeilen.length && !nachTitel)}
				<button type="button" class="kopf" title={nurLesen ? undefined : 'Titel und Autor ändern'} disabled={nurLesen} onclick={beiAngaben}>
					{#if papier.titel}<span class="dokumenttitel">{papier.titel}</span>{/if}
					{#if papier.zeilen.length}<span class="zeile">{papier.zeilen.join(blattweise ? '\n' : ', ')}</span>{/if}
				</button>
			{/if}
			<div class="schreibstelle" bind:this={schreibstelle}></div>
			{#if brief}
				<button type="button" class="briefschluss" title={beiVorlage && 'Angaben zum Brief ändern'} disabled={nurLesen || !beiVorlage} onclick={beiVorlage}>
					<span>{brief.gruss}</span>
					<span class="name">{brief.name}</span>
					{#if brief.anlagen.length}<span class="anlagen">Anlagen: {brief.anlagen.join(', ')}</span>{/if}
				</button>
			{/if}
		</div>
	</div>
</div>

<style>
	.halter {
		height: 100%;
		overflow-y: auto;
	}
	.halter:not(.papier) :is(.bogen, .satz, .schreibstelle) {
		display: contents;
	}
	.halter :global(.blatt) {
		max-width: 44rem;
		margin: 0 auto;
		padding: var(--space-5) var(--space-4) 30vh;
		font-size: 1.0625rem;
		line-height: 1.65;
		overflow-wrap: anywhere;
	}
	.halter :global(:is(.blatt, .blatt :not(.ausrichtung)) > :first-child),
	.halter :global(.blatt > .ausrichtung:first-child > :first-child) {
		margin-top: 0;
	}
	/* Listen und Code bleiben auch im PDF links */
	.halter :global(.ausrichtung :is(pre, table, ul, ol)) {
		text-align: left;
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
	.halter :global(.blatt a[href$='.md' i]:not([href*=':'])) {
		cursor: pointer;
	}
	.halter :global(.notizwahl) {
		position: fixed;
		inset: auto;
		width: max-content;
		min-width: 14rem;
		max-width: min(26rem, calc(100vw - 16px));
		max-height: 17rem;
		margin: 0;
		padding: var(--space-1);
		overflow-y: auto;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: var(--color-text);
		box-shadow: 0 6px 20px rgb(30 20 10 / 0.25);
		font-size: 1rem;
		line-height: 1.35;
		cursor: default;
	}
	.halter :global(.notizwahl > *) {
		display: block;
		padding: var(--space-2) var(--space-3);
		border-radius: 4px;
		overflow-wrap: anywhere;
	}
	.halter :global(.notizwahl [role='option']) {
		cursor: pointer;
	}
	.halter :global(.notizwahl [role='option']:is(:hover, [aria-selected='true'])) {
		background: var(--color-surface);
	}
	.halter :global(.notizwahl [aria-selected='true'] .name) {
		color: var(--color-primary);
		font-weight: 700;
	}
	.halter :global(.notizwahl .ordner) {
		display: block;
		color: var(--color-muted);
		font-size: 0.875rem;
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

	/* ---------- Blatt: Maße wie im PDF, alles wächst mit --z ---------- */

	.papier {
		--absatz: 0.615em;
		--vor-kapitel: 1.64em;
		--nach-kapitel: 1.1em;
		overflow: auto;
		scrollbar-gutter: stable;
		padding: 20px;
		background: var(--color-unterlage);
	}
	.papier .bogen {
		--mm: calc(var(--z) * 1mm);
		position: relative;
		width: calc(210 * var(--mm));
		margin: 0 auto;
		padding: calc(var(--oben) * var(--mm)) calc(var(--rechts) * var(--mm)) 0 calc(var(--links) * var(--mm));
		background: var(--color-papier);
		box-shadow: 0 1px 3px rgb(30 20 10 / 0.3), 0 6px 20px rgb(30 20 10 / 0.15);
		font-family: var(--schrift, inherit);
		font-size: calc(var(--z) * 11pt);
		line-height: var(--zeile);
		cursor: text;
	}
	/* Eine leere Zeile Abstand zum Rand der Unterlage, auch wenn das Blatt breiter ist als das Fenster */
	.papier .bogen::after {
		content: '';
		position: absolute;
		top: 100%;
		left: 100%;
		width: 20px;
		height: 20px;
	}
	.satz {
		display: flow-root;
	}
	.seitenende {
		position: absolute;
		inset-inline: 0;
		border-top: 1px dashed var(--color-muted);
		pointer-events: none;
	}
	.seitenende span {
		position: absolute;
		right: 0.8em;
		bottom: 0.2em;
		color: var(--color-muted);
		font-size: 0.65em;
	}
	.papier :global(.blatt) {
		max-width: none;
		margin: 0;
		padding: 0;
		font-size: inherit;
		line-height: inherit;
	}
	.papier :global(.ProseMirror) {
		min-height: 0;
	}
	.papier :global(.blatt :is(p, ul, ol, blockquote, pre, table)),
	.papier :global(.blatt .tableWrapper),
	.papier :global(.blatt .quellblock) {
		margin-block: var(--absatz);
	}
	.papier :global(.blatt :is(li, th, td, blockquote) > :is(p, div, ul, ol)),
	.papier :global(.blatt li > div > :is(p, ul, ol)) {
		margin-block: 0;
	}
	.papier :global(.blatt .tableWrapper > table) {
		margin-block: 0;
	}
	.papier :global(.blatt :is(ul, ol)) {
		padding-left: 2em;
	}
	.papier :global(.blatt li.aufgabe) {
		margin-left: -1.6em;
	}
	.papier :global(.blatt li.aufgabe > input) {
		margin-top: 0.06em;
	}
	.papier :global(.blatt pre:not(.gezeichnet)) {
		padding: 0.6em 0.8em;
	}
	.papier :global(.blatt blockquote) {
		padding-left: 1em;
	}
	.papier :global(.blatt :is(h1, h2, h3, h4, h5, h6)) {
		margin: var(--vor-kapitel) 0 var(--nach-kapitel);
		font-family: var(--ueberschrift, inherit);
		font-size: 1em;
	}
	.papier :global(.blatt h1),
	.titelzeile.papier:not(.brief) :global(.blatt h2) {
		font-size: 1.31em;
	}
	.papier :global(.blatt h2),
	.titelzeile.papier:not(.brief) :global(.blatt h3) {
		font-size: 1.1em;
	}
	/* Bilder und Diagramme haben im PDF ihre natürliche Größe */
	.papier :global(.blatt img),
	.papier :global(.blatt .mermaid-quelle svg) {
		zoom: var(--z);
	}
	.papier :global(.blatt > :first-child),
	.papier :global(.blatt > .ausrichtung:first-child > :first-child) {
		margin-top: 0;
	}

	.papier .kopf {
		width: 100%;
		min-height: 0;
		margin: 3.3em 0 3.1em;
		border: 0;
		background: none;
		line-height: inherit;
		text-align: center;
	}
	.papier .dokumenttitel {
		font-family: var(--ueberschrift, inherit);
	}
	.papier .dokumenttitel,
	.titelzeile.papier:not(.brief) :global(.blatt > h1:first-child) {
		font-size: 1.9em;
		line-height: 1.2;
		text-align: center;
	}
	.titelzeile.papier:not(.brief) :global(.blatt > h1:first-child) {
		margin: 1.74em 0 3.95em;
	}
	.papier .zeile,
	.papier.folgt:not(.brief) :global(.blatt > h1:first-child::after) {
		display: block;
		margin-top: 0.7em;
		color: inherit;
		font-family: var(--schrift, inherit);
		font-size: calc(var(--z) * 14.35pt);
		font-weight: 400;
		line-height: 2;
		text-align: center;
		white-space: pre-line;
	}
	.papier.folgt:not(.brief) :global(.blatt > h1:first-child) {
		margin-bottom: 1.63em;
	}
	.papier.folgt :global(.blatt > h1:first-child::after) {
		content: var(--nach-titel);
	}

	/* ---------- Brief nach DIN 5008 ---------- */

	/* Eine Leerzeile um Absätze und Überschriften */
	.papier.brief {
		--absatz: 1.232em;
		--vor-kapitel: 1.232em;
		--nach-kapitel: 1.232em;
	}
	.marke {
		position: absolute;
		left: calc(3.5 * var(--mm));
		width: calc(3 * var(--mm));
		border-top: 1px solid var(--color-muted);
	}
	.briefkopf,
	.briefschluss {
		display: block;
		width: 100%;
		min-height: 0;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: none;
		text-align: left;
		line-height: inherit;
		white-space: normal;
	}
	:is(.briefkopf, .briefschluss):disabled {
		opacity: 1;
	}
	:is(.briefkopf, .briefschluss):hover:not(:disabled) {
		outline: 1px dashed var(--color-primary);
		outline-offset: 4px;
	}
	:is(.briefkopf, .briefschluss):focus-visible {
		outline: 3px solid var(--color-link);
	}
	.briefkopf {
		position: relative;
		height: calc(88.3 * var(--mm));
	}
	.briefkopf > span {
		position: absolute;
	}
	.briefkopf span span,
	.briefschluss span {
		display: block;
		overflow-wrap: anywhere;
	}
	.absender {
		top: calc(-18 * var(--mm));
		right: 0;
		max-width: 100%;
		text-align: right;
	}
	.ruecksendung {
		top: calc((33.4 - var(--hoch)) * var(--mm));
		max-width: calc(85 * var(--mm));
		overflow: hidden;
		border-bottom: 1px solid;
		font-size: 0.72em;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.empfaenger {
		top: calc((38.2 - var(--hoch)) * var(--mm));
		width: calc(85 * var(--mm));
		line-height: 1.173;
	}
	.datum {
		top: calc(74 * var(--mm));
		right: 0;
	}
	.fehlt {
		color: var(--color-muted);
		font-style: italic;
	}
	.betreff,
	.anrede {
		margin: 0;
	}
	.betreff,
	.papier.brief.titelzeile :global(.blatt > h1:first-child) {
		margin: 0;
		font-size: 1em;
		font-weight: 700;
		line-height: inherit;
	}
	.betreff + .anrede,
	.papier.brief.folgt :global(.blatt > h1:first-child::after) {
		display: block;
		margin-top: 2.45em;
		font-weight: 400;
	}
	.anrede,
	.papier.brief.titelzeile :global(.blatt > h1:first-child) {
		margin-bottom: 1.23em;
	}
	.briefschluss {
		margin-top: 1.23em;
	}
	.briefschluss .name {
		margin-top: 3.7em;
	}
	.briefschluss .anlagen {
		margin-top: 1.23em;
	}
</style>
