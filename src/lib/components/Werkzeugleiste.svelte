<script lang="ts">
	import type { Ausrichtung } from '#lib/ausrichtung.ts';
	import type { Auftrag, Lage, Stil } from '#lib/kritzeln/befehle.ts';
	import type { Dialogart } from '#lib/kritzeln/dialog.ts';
	import { ZOOMWAHL, type Zoom, type Zoomwahl } from '#lib/zoom.svelte.ts';

	let {
		lage,
		beiAuftrag,
		beiDialog,
		praesentation,
		bilder = true,
		zoom = null,
		beiPraesentation,
		beiAngaben
	}: {
		/** Fehlt, solange im Markdown-Text gearbeitet wird. */
		lage: Lage | null;
		beiAuftrag: (a: Auftrag) => void;
		beiDialog: (art: Dialogart) => void;
		praesentation: boolean;
		/** Lassen sich Bilder hochladen? */
		bilder?: boolean;
		/** Fehlt, wenn gerade kein Blatt zu sehen ist. */
		zoom?: Zoom | null;
		beiPraesentation: () => void;
		beiAngaben: () => void;
	} = $props();

	interface Knopf {
		name: string;
		tasten?: string;
		hinweis?: string;
		symbol: string;
		an?: boolean;
		aus?: boolean;
		tu: () => void;
	}

	const mac = /Mac|iPhone|iPad/.test(navigator.platform);
	const strg = (t: string) => (mac ? `⌘${t}` : `Strg+${t}`);
	const auftrag = (a: Auftrag) => () => beiAuftrag(a);

	const AUSRICHTUNGEN: [Ausrichtung, string, string][] = [
		['left', 'Linksbündig', 'M3 5h18M3 10h11M3 15h18M3 20h11'],
		['center', 'Zentriert', 'M3 5h18M6.5 10h11M3 15h18M6.5 20h11'],
		['right', 'Rechtsbündig', 'M3 5h18M10 10h11M3 15h18M10 20h11']
	];

	const gruppen = $derived<{ name: string; knoepfe: Knopf[] }[]>([
		{
			name: 'Zeichen',
			knoepfe: [
				{ name: 'Fett', tasten: strg('B'), symbol: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z', an: lage?.zeichen.fett, tu: auftrag({ art: 'zeichen', wert: 'fett' }) },
				{ name: 'Kursiv', tasten: strg('I'), symbol: 'M10 5h8M6 19h8M14 5l-4 14', an: lage?.zeichen.kursiv, tu: auftrag({ art: 'zeichen', wert: 'kursiv' }) },
				{ name: 'Durchgestrichen', symbol: 'M4 12h16M16.5 7.5C16 5.8 14.3 5 12 5 9.5 5 7.5 6 7.5 8.300c0 1 .4 1.7 1 2.200M7 16c.5 2 2.3 3 5 3 2.8 0 4.8-1.2 4.8-3.5 0-.6-.1-1-.4-1.5', an: lage?.zeichen.durchgestrichen, tu: auftrag({ art: 'zeichen', wert: 'durchgestrichen' }) },
				{ name: 'Code im Text', tasten: strg('E'), symbol: 'm8 7-5 5 5 5M16 7l5 5-5 5', an: lage?.zeichen.codestueck, tu: auftrag({ art: 'zeichen', wert: 'codestueck' }) }
			]
		},
		{
			name: 'Ausrichtung',
			knoepfe: AUSRICHTUNGEN.map(([wert, name, symbol]) => ({
				name,
				hinweis: lage && !lage.ausrichtung ? `${name}: gilt für Absätze, Überschriften und Tabellenspalten, nicht für Titel und Listen` : undefined,
				symbol,
				an: lage?.ausrichtung === wert,
				aus: !!lage && !lage.ausrichtung,
				tu: auftrag({ art: 'ausrichtung', wert })
			}))
		},
		{
			name: 'Listen',
			knoepfe: [
				{ name: 'Aufzählung', symbol: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01', an: lage?.liste === 'punkte', tu: auftrag({ art: 'liste', wert: 'punkte' }) },
				{ name: 'Nummerierte Liste', symbol: 'M10 6h11M10 12h11M10 18h11M3.5 5 5 4v5M3.5 15.500c.3-1.3 2.7-1.3 2.7.2 0 1.2-2.7 2-2.7 3.800h2.9', an: lage?.liste === 'zahlen', tu: auftrag({ art: 'liste', wert: 'zahlen' }) },
				{ name: 'Aufgabenliste', symbol: 'M3 5h5v5H3zM12 7.500h9M3 14h5v5H3zM12 16.500h9M4.2 16.500l1 1 1.6-2', an: lage?.liste === 'aufgaben', tu: auftrag({ art: 'liste', wert: 'aufgaben' }) },
				...(lage?.liste
					? [
							{ name: 'Ausrücken', tasten: 'Umschalt+Tab', symbol: 'M3 5h18M11 10h10M11 14h10M3 19h18M7 9l-3 3 3 3', tu: auftrag({ art: 'ausruecken' }) },
							{ name: 'Einrücken', tasten: 'Tab', symbol: 'M3 5h18M11 10h10M11 14h10M3 19h18M4 9l3 3-3 3', tu: auftrag({ art: 'einruecken' }) }
						]
					: []),
				{ name: 'Zitat', symbol: 'M4 5v14M9 7h11M9 12h11M9 17h7', an: lage?.zitat, tu: auftrag({ art: 'zitat' }) }
			]
		},
		{
			name: 'Einfügen',
			knoepfe: [
				{ name: 'Link', tasten: strg('K'), symbol: 'M10 14a4 4 0 0 0 5.7 0l3.5-3.500a4 4 0 0 0-5.7-5.700L12 6.300M14 10a4 4 0 0 0-5.7 0l-3.5 3.500a4 4 0 0 0 5.7 5.700l1.5-1.5', an: !!lage?.verweis, tu: () => beiDialog('verweis') },
				...(bilder ? [{ name: 'Bild hochladen', symbol: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9h.01', tu: () => beiDialog('bild') }] : []),
				{ name: 'Tabelle', symbol: 'M3 5h18v14H3zM3 10h18M3 14.500h18M9 5v14M15 5v14', aus: lage?.tabelle, tu: () => beiDialog('tabelle') },
				{ name: 'Formel', symbol: 'M18 5H6l6 7-6 7h12', tu: () => beiDialog('formel') },
				{ name: 'Diagramm', symbol: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4', tu: () => beiDialog('diagramm') },
				{ name: 'Fußnote', symbol: 'M3 7h9M3 12h9M3 17h15M16 5l2-1v6', tu: auftrag({ art: 'fussnote' }) },
				{ name: 'Trennlinie, beim Präsentieren neue Folie', symbol: 'M3 12h18M7 6h10M7 18h10', tu: auftrag({ art: 'linie' }) }
			]
		}
	]);

	const verlauf = $derived<Knopf[]>([
		{ name: 'Rückgängig', tasten: strg('Z'), symbol: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', aus: lage ? !lage.zurueck : false, tu: auftrag({ art: 'zurueck' }) },
		{ name: 'Wiederholen', tasten: strg('Y'), symbol: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', aus: lage ? !lage.vor : false, tu: auftrag({ art: 'vor' }) }
	]);

	const STILE: [Stil, string][] = [
		['text', 'Text'], ['h1', 'Überschrift 1'], ['h2', 'Überschrift 2'], ['h3', 'Überschrift 3'], ['h4', 'Überschrift 4'], ['code', 'Codeblock']
	];
</script>

{#snippet knopf(k: Knopf)}
	<button
		type="button"
		aria-label={k.name}
		title={k.hinweis ?? (k.tasten ? `${k.name} (${k.tasten})` : k.name)}
		aria-pressed={k.an}
		disabled={k.aus}
		onmousedown={(e) => e.preventDefault()}
		onclick={k.tu}
	>
		<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<path d={k.symbol} />
		</svg>
	</button>
{/snippet}

<div class="huelle">
	<div class="leiste" role="toolbar" aria-label="Formatierung">
		<div class="gruppe">{#each verlauf as k (k.name)}{@render knopf(k)}{/each}</div>
		<select
			aria-label="Absatzformat"
			value={lage?.stil ?? ''}
			disabled={lage?.tabelle}
			onchange={(e) => {
				const wert = e.currentTarget.value as Stil;
				// Ohne bekannte Lage bleibt die Auswahl leer, damit jede Wahl wieder zählt.
				e.currentTarget.value = lage?.stil ?? '';
				beiAuftrag({ art: 'stil', wert });
			}}
		>
			<option value="" disabled hidden>Format</option>
			{#each STILE as [wert, name] (wert)}<option value={wert}>{name}</option>{/each}
			{#if lage?.stil === 'h5' || lage?.stil === 'h6'}<option value={lage.stil}>Überschrift {lage.stil[1]}</option>{/if}
		</select>
		{#each gruppen as g (g.name)}
			<div class="gruppe" role="group" aria-label={g.name}>{#each g.knoepfe as k (k.name)}{@render knopf(k)}{/each}</div>
		{/each}
		<div class="gruppe" role="group" aria-label="Notiz">
			{@render knopf({ name: 'Titel und Autor', symbol: 'M4 4h16v16H4zM8 9h8M8 13h5M8 16h3', tu: beiAngaben })}
			<button
				type="button"
				class="breit"
				aria-label="Präsentation"
				aria-pressed={praesentation}
				title={praesentation ? 'Wieder zur gewöhnlichen Notiz machen' : 'Diese Notiz als Präsentation verwenden'}
				onmousedown={(e) => e.preventDefault()}
				onclick={beiPraesentation}
			>
				<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M3 4h18M4 4v11h16V4M12 15v3M8 21l4-3 4 3" />
				</svg>
				<span>Präsentation</span>
			</button>
		</div>
		{#if zoom}
			<select class="zoom" aria-label="Zoom" title="Größe des Blatts, gerade {Math.round(zoom.faktor * 100)} %" value={zoom.wahl} onchange={(e) => zoom.waehle(e.currentTarget.value as Zoomwahl)}>
				{#each ZOOMWAHL as [wert, name] (wert)}<option value={wert}>{name}</option>{/each}
			</select>
		{/if}
	</div>
</div>

<style>
	.huelle {
		flex: none;
		container: leiste / inline-size;
	}
	.leiste {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-2);
		padding: var(--space-1) var(--space-2);
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-border);
	}
	.gruppe {
		display: flex;
		gap: 2px;
	}
	.gruppe + .gruppe {
		padding-left: var(--space-2);
		border-left: 1px solid var(--color-border);
	}
	button {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.25rem;
		min-height: 2.25rem;
		padding: 0;
		border-color: transparent;
		background: transparent;
	}
	.breit {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: auto;
		padding: 0 var(--space-2);
	}
	button:hover:not(:disabled) {
		border-color: var(--color-border);
		background: var(--color-bg);
	}
	button[aria-pressed='true'] {
		border-color: var(--color-primary);
		background: var(--color-bg);
		color: var(--color-primary);
	}
	select {
		flex: none;
		min-height: 2.25rem;
		padding: 0 var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: inherit;
		font: inherit;
	}
	select.zoom {
		margin-left: auto;
		padding: 0 var(--space-1);
	}
	:is(button, select):focus-visible {
		outline-offset: -1px;
	}
	/* Damit alles in eine Zeile passt */
	@container leiste (max-width: 1290px) {
		button {
			width: 2.1rem;
		}
		.breit span {
			display: none;
		}
	}
	@media (max-width: 800px), (max-width: 960px) and (max-height: 500px) and (pointer: coarse) {
		.leiste {
			flex-wrap: nowrap;
			overflow-x: auto;
			gap: var(--space-2);
			padding: var(--space-1) var(--space-2);
		}
		button {
			width: 2.6rem;
			min-height: 2.6rem;
		}
		.breit {
			width: auto;
		}
		.gruppe + .gruppe {
			padding-left: var(--space-2);
		}
	}
</style>
