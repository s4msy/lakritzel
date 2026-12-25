<script lang="ts" module>
	import { textfunde } from '#lib/vergleich.ts';

	/** Der neue Text in Stücken, Gelöschtes steht an seiner alten Stelle. */
	function stuecke(neu: string, alt: string) {
		const aus: { art: 'gleich' | 'neu' | 'weg'; text: string }[] = [];
		let stelle = 0;
		for (const f of textfunde(neu, { basis: alt, vorher: null })) {
			aus.push({ art: 'gleich', text: neu.slice(stelle, f.von) });
			aus.push(f.art === 'weg' ? { art: 'weg', text: f.text } : { art: 'neu', text: neu.slice(f.von, f.bis) });
			stelle = f.bis;
		}
		return [...aus, { art: 'gleich' as const, text: neu.slice(stelle) }].filter((s) => s.text);
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { api } from '#lib/api.ts';
	import { KOPF } from '#lib/markdown.ts';
	import type { Bescheid, Vorschlag } from '#lib/typen.ts';
	import type { Vergleich } from '#lib/vergleich.ts';
	import { zeitpunkt } from '#lib/zeit.ts';
	import Kritzeln from './Kritzeln.svelte';

	let {
		dunkel,
		vorher,
		beiEntscheidung
	}: {
		dunkel: boolean;
		/** Bringt eigene Änderungen auf den Server, damit der Vorschlag zum aktuellen Text passt. */
		vorher: () => Promise<boolean>;
		beiEntscheidung: (art: Bescheid['art'], name: string) => void | Promise<void>;
	} = $props();

	let dialog: HTMLDialogElement;
	let blatt = $state<Kritzeln>();
	let ort = { id: '', nr: 0 };
	let v = $state.raw<Vorschlag | null>(null);
	let erledigt = $state(false);
	let quelltext = $state(false);
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);

	const vergleich = $derived<Vergleich | null>(v && { basis: v.alt.inhalt, vorher: null });
	const kopf = (text: string) => KOPF.exec(text)?.[0] ?? '';
	const kopfNeu = $derived(!!v && kopf(v.alt.inhalt) !== kopf(v.neu.inhalt));

	export async function oeffnen(id: string, nr: number) {
		ort = { id, nr };
		v = null;
		fehler = null;
		erledigt = quelltext = false;
		if (!dialog.open) dialog.showModal();
		await laden();
	}

	async function laden() {
		laeuft = true;
		try {
			if (!(await vorher())) throw new Error('Erst müssen deine eigenen Änderungen auf dem Server sein. Versuch es gleich noch einmal.');
			v = await api.vorschlag(ort.id, ort.nr);
			erledigt = !v;
			await tick();
			if (v) blatt?.laden(v.neu.inhalt);
		} catch (e) {
			fehler = (e as Error).message;
		} finally {
			laeuft = false;
		}
	}

	async function entscheiden(art: Bescheid['art']) {
		if (!v) return;
		const { name } = v;
		fehler = null;
		laeuft = true;
		try {
			await api.vorschlagEntscheiden(ort.id, ort.nr, art, v);
			dialog.close();
			await beiEntscheidung(art, name);
		} catch (e) {
			// Während des Lesens kam etwas dazu: den neuen Stand gleich zeigen.
			const meldung = (e as Error).message;
			await laden();
			fehler ??= meldung;
		} finally {
			laeuft = false;
		}
	}
</script>

{#snippet text(alt: string, neu: string)}
	<pre>{#each stuecke(neu, alt) as s, i (i)}{#if s.art === 'gleich'}{s.text}{:else if s.art === 'weg'}<del class="vgl-weg">{s.text}</del>{:else}<ins class="vgl-neu">{s.text}</ins>{/if}{/each}</pre>
{/snippet}

<dialog bind:this={dialog} aria-labelledby="vorschlagtitel">
	<header>
		<h2 id="vorschlagtitel">{v ? `Änderungen von ${v.name}` : erledigt ? 'Nichts mehr offen' : 'Änderungen werden geladen …'}</h2>
		{#if v}
			<p>Gesendet {zeitpunkt(v.gesendet)}. <span class="vgl-neu">Neues</span> und <span class="vgl-weg">Entferntes</span> gegenüber deiner Fassung.</p>
			<label><input type="checkbox" bind:checked={quelltext} /> Als Markdown zeigen</label>
		{/if}
	</header>
	{#if fehler}<p class="hinweis fehler" role="alert">{fehler}</p>{/if}
	{#if v?.ueberschneidung}
		<p class="hinweis">Ihr habt beide dieselbe Stelle geändert. Dort steht hier die Fassung des Gastes, deine ist als entfernt markiert.</p>
	{/if}
	{#if v?.dateien.length}
		<p class="hinweis">Der Vorschlag bindet Dateien aus deinem Repo ein, die der Gast danach sehen könnte: {v.dateien.join(', ')}</p>
	{/if}
	<div class="inhalt">
		{#if erledigt}<p class="hinweis">Diese Änderungen stehen schon in deiner Notiz.</p>{/if}
		{#if v && !quelltext && kopfNeu}
			<section class="kopfbereich" aria-label="Änderungen im Kopfbereich">
				<h3>Kopfbereich</h3>
				{@render text(kopf(v.alt.inhalt), kopf(v.neu.inhalt))}
			</section>
		{/if}
		{#if v}
			<div class="blatt" hidden={quelltext}><Kritzeln bind:this={blatt} pfad={v.pfad} {dunkel} nurLesen {vergleich} /></div>
			{#if quelltext}{@render text(v.alt.inhalt, v.neu.inhalt)}{/if}
		{/if}
	</div>
	<footer>
		<button onclick={() => dialog.close()}>{v ? 'Später' : 'Schließen'}</button>
		{#if v}
			<button disabled={laeuft} onclick={() => entscheiden('abgelehnt')}>Ablehnen</button>
			<button class="haupt" disabled={laeuft} onclick={() => entscheiden('angenommen')}>Annehmen</button>
		{/if}
	</footer>
</dialog>

<style>
	dialog[open] {
		display: flex;
		flex-direction: column;
	}
	dialog {
		width: min(56rem, calc(100vw - 1rem));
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
		align-items: baseline;
		gap: var(--space-1) var(--space-4);
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--color-border);
	}
	h2 {
		flex: 1 0 100%;
		margin: 0;
		font-size: 1.25rem;
		overflow-wrap: anywhere;
	}
	header p {
		margin: 0 auto 0 0;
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
	.inhalt {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
	}
	.inhalt .blatt {
		height: 100%;
	}
	.inhalt .kopfbereich + .blatt {
		height: auto;
	}
	h3 {
		margin: var(--space-3) var(--space-4) 0;
		font-size: 1rem;
		color: var(--color-muted);
	}
	.kopfbereich {
		border-bottom: 1px solid var(--color-border);
	}
	pre {
		margin: 0;
		padding: var(--space-3) var(--space-4);
		font: 0.95rem/1.6 'Atkinson Hyperlegible Mono Variable', monospace;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	footer {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--color-border);
	}
</style>
