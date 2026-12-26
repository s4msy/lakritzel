<script lang="ts">
	import { tick } from 'svelte';
	import { api } from '#lib/api.ts';
	import { abschnitte } from '#lib/fassungen.ts';
	import type { Altfassung } from '#lib/typen.ts';
	import { zeitpunkt } from '#lib/zeit.ts';
	import Unterschied from './Unterschied.svelte';

	let {
		dunkel,
		vorher,
		beiFassung,
		beiNotiz
	}: {
		dunkel: boolean;
		/** Bringt eigene Änderungen auf den Server, damit auch das Letzte in der Liste steht. */
		vorher: () => Promise<boolean>;
		/** Setzt den Text einer früheren Fassung in die Notiz ein. */
		beiFassung: (pfad: string, text: string, zeit: string) => void | Promise<void>;
		/** Eine gelöschte Notiz ist wieder da. */
		beiNotiz: (pfad: string) => void | Promise<void>;
	} = $props();

	/** So viele Zeilen zeigt die Liste auf einmal. */
	const PORTION = 40;
	/** Länger wartet die neue Fassung nicht auf ihre Bilder und Diagramme. */
	const GEDULD = 1500;

	interface Blatt {
		fassung: Altfassung;
		text: string;
	}

	let dialog: HTMLDialogElement;
	/** Notiz, um deren Fassungen es geht. `null`: Papierkorb */
	let pfad = $state<string | null>(null);
	/** Text der Notiz beim Öffnen */
	let heute = $state('');
	let liste = $state.raw<Altfassung[] | null>(null);
	let wahl = $state.raw<Altfassung | null>(null);
	/** Vorn liegt, was zu sehen ist. Dahinter wird die nächste Fassung fertig, erst dann löst sie die alte ab. */
	let stapel = $state.raw<Blatt[]>([]);
	let halter = $state<HTMLElement>();
	let wechsel = 0;
	let filter = $state('');
	let anzahl = $state(PORTION);
	let unterschiede = $state(true);
	let quelltext = $state(false);
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);

	const name = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	const ordner = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
	const suche = $derived(filter.trim().toLocaleLowerCase('de'));
	const zeilen = $derived(
		pfad === null
			? (liste ?? []).filter((f) => f.pfad.toLocaleLowerCase('de').includes(suche)).map((letzte) => ({ letzte, zwischen: [] }))
			: abschnitte(liste ?? [])
	);

	export const fassungen = (notiz: string, jetzt: () => string) => oeffnen(notiz, jetzt);
	export const papierkorb = () => oeffnen(null, () => '');

	async function oeffnen(notiz: string | null, jetzt: () => string) {
		pfad = notiz;
		heute = filter = '';
		liste = wahl = null;
		stapel = [];
		wechsel++;
		anzahl = PORTION;
		quelltext = false;
		unterschiede = true;
		if (!dialog.open) dialog.showModal();
		let erste: Altfassung | undefined;
		await tue(async () => {
			if (!(await vorher())) throw new Error('Erst müssen deine eigenen Änderungen auf dem Server sein. Versuch es gleich noch einmal.');
			const neu = notiz === null ? await api.geloeschte() : await api.fassungen(notiz);
			if (notiz !== pfad) return;
			heute = jetzt();
			liste = neu;
			erste = neu[0];
		});
		if (erste) await zeige(erste);
	}

	async function tue(was: () => Promise<void>) {
		fehler = null;
		laeuft = true;
		try {
			await was();
		} catch (e) {
			fehler = (e as Error).message;
		} finally {
			laeuft = false;
		}
	}

	/** Wartet, bis Bilder und Diagramme stehen. */
	async function fertig(e: HTMLElement) {
		const bilder = [...e.querySelectorAll('img')];
		for (const b of bilder) b.loading = 'eager';
		const ende = performance.now() + GEDULD;
		// Diagramme beginnen erst im nächsten Bild zu zeichnen.
		do await new Promise(requestAnimationFrame);
		while (
			performance.now() < ende &&
			(bilder.some((b) => b.getAttribute('src') && !b.complete) || e.querySelector('.mermaid-quelle:not(.gezeichnet, .fehlerhaft)'))
		);
	}

	async function zeige(f: Altfassung) {
		const lauf = ++wechsel;
		wahl = f;
		fehler = null;
		stapel = stapel.slice(0, 1);
		const [vorn] = stapel;
		if (vorn?.fassung === f) return;
		try {
			const { inhalt } = await api.alteFassung(pfad ?? f.pfad, f);
			if (lauf !== wechsel) return;
			const neu = { fassung: f, text: inhalt };
			stapel = vorn ? [vorn, neu] : [neu];
			await tick();
			const hinten = halter?.lastElementChild;
			if (!vorn || !(hinten instanceof HTMLElement)) return;
			await fertig(hinten);
			if (lauf !== wechsel) return;
			// Bei derselben Notiz bleibt der Blick auf derselben Stelle.
			if (pfad !== null) hinten.scrollTop = halter!.firstElementChild!.scrollTop;
			stapel = [neu];
		} catch (e) {
			if (lauf !== wechsel) return;
			fehler = (e as Error).message;
			wahl = vorn?.fassung ?? null;
		}
	}

	const zurueckholen = () =>
		tue(async () => {
			const f = wahl!;
			if (pfad === null) {
				await api.wiederherstellen(f);
				await beiNotiz(f.pfad);
			} else {
				const { inhalt } = await api.fassungHolen(pfad, f);
				await beiFassung(pfad, inhalt, f.zeit);
			}
			dialog.close();
		});
</script>

{#snippet zeile(f: Altfassung)}
	<button class="zeile" aria-pressed={wahl === f} onclick={() => zeige(f)}>
		{#if pfad === null}
			<strong>{name(f.pfad)}</strong>
			<small>{#if ordner(f.pfad)}{ordner(f.pfad)}<br />{/if}gelöscht {zeitpunkt(f.zeit)}{#if f.autor}, {f.autor}{/if}</small>
		{:else}
			<time datetime={f.zeit}>{zeitpunkt(f.zeit)}</time>
			{#if f.autor}<small>{f.autor}</small>{/if}
			{#if f.pfad !== pfad}<small>hieß „{name(f.pfad)}“</small>{/if}
		{/if}
	</button>
{/snippet}

<dialog bind:this={dialog} aria-labelledby="zeitmaschinentitel">
	<header>
		<h2 id="zeitmaschinentitel">{pfad === null ? 'Papierkorb' : `Fassungen von „${name(pfad)}“`}</h2>
		{#if stapel.length}
			{#if pfad !== null}
				<label><input type="checkbox" bind:checked={unterschiede} /> Unterschiede zu heute</label>
			{/if}
			<label><input type="checkbox" bind:checked={quelltext} /> Als Markdown zeigen</label>
		{/if}
	</header>
	{#if fehler}<p class="hinweis fehler" role="alert">{fehler}</p>{/if}
	{#if pfad !== null && stapel.length}
		<p class="hinweis">
			{#if unterschiede}<span class="vgl-neu">Das</span> käme mit dieser Fassung zurück, <span class="vgl-weg">das</span> steht nur in der heutigen.
			{:else}So sah die Notiz damals aus.{/if}
		</p>
	{/if}
	{#if liste?.length}
		<div class="mitte">
			<nav aria-label={pfad === null ? 'Gelöschte Notizen' : 'Frühere Fassungen'}>
				{#if pfad === null && liste.length > 8}
					<input type="search" placeholder="Gelöschte Notiz suchen" aria-label="Gelöschte Notiz suchen" bind:value={filter} />
				{/if}
				<ul>
					{#each zeilen.slice(0, anzahl) as { letzte, zwischen } (`${letzte.commit} ${letzte.pfad}`)}
						<li>
							{@render zeile(letzte)}
							{#if zwischen.length}
								<details>
									<summary>{zwischen.length === 1 ? '1 Zwischenstand' : `${zwischen.length} Zwischenstände`}</summary>
									{#each zwischen as f (f.commit)}{@render zeile(f)}{/each}
								</details>
							{/if}
						</li>
					{:else}
						<li class="leer">Nichts mit diesem Namen.</li>
					{/each}
				</ul>
				{#if zeilen.length > anzahl}<button class="aeltere" onclick={() => (anzahl += PORTION)}>Ältere zeigen</button>{/if}
			</nav>
			<div class="inhalt" bind:this={halter}>
				{#each stapel as b, i (b)}
					<div class={['ebene', { wartet: i > 0 }]}>
						<Unterschied
							pfad={pfad ?? b.fassung.pfad}
							{dunkel}
							alt={pfad !== null && unterschiede ? heute : null}
							neu={b.text}
							{quelltext}
							dateien={api.alteDateien(b.fassung.commit)}
						/>
					</div>
				{/each}
			</div>
		</div>
	{:else}
		<p class="nichts">
			{#if liste === null}{fehler ? '' : 'Wird geladen …'}
			{:else if pfad === null}Der Papierkorb ist leer.
			{:else}Von dieser Notiz gibt es noch keine frühere Fassung.{/if}
		</p>
	{/if}
	<footer>
		<button onclick={() => dialog.close()}>Schließen</button>
		{#if liste?.length}
			<button class="haupt" disabled={laeuft || !stapel.length} onclick={zurueckholen}>{pfad === null ? 'Notiz zurückholen' : 'Fassung zurückholen'}</button>
		{/if}
	</footer>
</dialog>

<style>
	dialog[open] {
		display: flex;
		flex-direction: column;
	}
	dialog {
		width: min(72rem, calc(100vw - 1rem));
		max-width: none;
		height: calc(100dvh - 2rem);
		max-height: none;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: var(--color-text);
	}
	dialog::backdrop {
		background: rgb(30 20 10 / 0.45);
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-4);
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--color-border);
	}
	h2 {
		flex: 1 1 16rem;
		margin: 0;
		font-size: 1.25rem;
		overflow-wrap: anywhere;
	}
	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	label input {
		width: 1.1rem;
		height: 1.1rem;
		accent-color: var(--color-primary);
	}
	.hinweis {
		margin: 0;
		padding: var(--space-2) var(--space-4);
		background: var(--color-surface);
		overflow-wrap: anywhere;
	}
	.mitte {
		flex: 1;
		display: grid;
		grid-template-columns: 16rem minmax(0, 1fr);
		min-height: 0;
	}
	nav {
		min-height: 0;
		overflow-y: auto;
		padding: var(--space-2);
		border-right: 1px solid var(--color-border);
		background: var(--color-surface);
	}
	nav input {
		min-height: 2.5rem;
		margin-bottom: var(--space-2);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li + li {
		margin-top: var(--space-1);
	}
	.zeile {
		display: block;
		width: 100%;
		min-height: 2.75rem;
		padding: var(--space-2);
		border-color: transparent;
		background: none;
		text-align: left;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.zeile:hover {
		background: var(--color-bg);
	}
	.zeile[aria-pressed='true'] {
		border-color: var(--color-primary);
		background: var(--color-bg);
		color: var(--color-primary);
	}
	small {
		display: block;
		color: var(--color-muted);
		font-size: 0.875rem;
	}
	summary {
		padding: var(--space-2);
		border-radius: var(--radius);
		color: var(--color-muted);
		font-size: 0.875rem;
		cursor: pointer;
	}
	details .zeile {
		margin-left: var(--space-3);
		width: calc(100% - var(--space-3));
	}
	.aeltere {
		width: 100%;
		margin-top: var(--space-2);
	}
	.inhalt {
		position: relative;
		min-width: 0;
		min-height: 0;
	}
	.ebene {
		position: absolute;
		inset: 0;
		overflow-y: auto;
		scrollbar-gutter: stable;
	}
	.wartet {
		visibility: hidden;
	}
	.nichts,
	.leer {
		color: var(--color-muted);
	}
	.nichts {
		flex: 1;
		margin: 0;
		padding: var(--space-5) var(--space-4);
		text-align: center;
	}
	.leer {
		padding: var(--space-2);
	}
	footer {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--color-border);
	}
	/* Am Handy steht die Liste über dem Text, quer passt sie daneben. */
	@media (max-width: 800px) and (orientation: portrait) {
		.mitte {
			grid-template: fit-content(11.5rem) minmax(0, 1fr) / minmax(0, 1fr);
		}
		nav {
			border-right: 0;
			border-bottom: 1px solid var(--color-border);
		}
	}
	@media (max-width: 960px) and (max-height: 500px) {
		dialog {
			height: calc(100dvh - 0.5rem);
		}
		h2 {
			flex-basis: 10rem;
			font-size: 1.1rem;
		}
		header,
		footer {
			padding-block: var(--space-1);
		}
		.mitte {
			grid-template-columns: 13rem minmax(0, 1fr);
		}
	}
</style>
