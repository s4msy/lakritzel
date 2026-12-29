<script lang="ts">
	import { ANREDE, empfaengerMerken } from '#lib/adressen.ts';
	import { buch } from '#lib/buch.svelte.ts';
	import { type Lager, textVon } from '#lib/lager.ts';
	import { pruefeNotizPfad } from '#lib/pfade.ts';
	import { fuellen, istBrief, istVorlage, type Textvorlage, textvorlagen, VORLAGENORDNER } from '#lib/textvorlagen.ts';
	import type { Adresse } from '#lib/typen.ts';
	import Adressbuch from './Adressbuch.svelte';
	import Adressfrage from './Adressfrage.svelte';
	import Adresswahl from './Adresswahl.svelte';

	let { lager, offline, beiAnlegen }: { lager: Lager; offline: boolean; beiAnlegen: (pfad: string, inhalt: string) => Promise<void> } = $props();

	let dialog: HTMLDialogElement;
	let adressbuch: Adressbuch;
	let frage: Adressfrage;
	let auswahl = $state.raw<Textvorlage[]>(textvorlagen([]));
	let gewaehlt = $state(0);
	let name = $state('');
	let empfaenger = $state('');
	let anrede = $state('');
	/** Eintrag im Adressbuch, aus dem der Empfänger stammt */
	let herkunft: string | null = null;
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);

	const vorlage = $derived(auswahl[gewaehlt]);
	const brief = $derived(istBrief(vorlage) && !istVorlage(name));

	/** Fragt nach Name und Vorlage der neuen Notiz. `ordner` steht schon im Namensfeld. */
	export async function oeffnen(ordner: string) {
		name = ordner;
		gewaehlt = 0;
		empfaenger = anrede = '';
		herkunft = fehler = null;
		dialog.showModal();
		try {
			const [alle] = await Promise.all([lager.alle(), buch.laden()]);
			const bisher = vorlage.name;
			auswahl = textvorlagen(alle.map((e) => ({ pfad: e.pfad, text: textVon(e) })));
			gewaehlt = Math.max(0, auswahl.findIndex((v) => v.name === bisher));
		} catch (e) {
			fehler = (e as Error).message;
		}
	}

	function waehle(a: Adresse) {
		empfaenger = a.anschrift;
		anrede = a.anrede;
		herkunft = a.id;
	}

	async function anlegen(e: SubmitEvent) {
		e.preventDefault();
		fehler = null;
		laeuft = true;
		try {
			const pfad = pruefeNotizPfad(`${name.trim().replace(/\.md$/i, '')}.md`);
			const angaben = brief ? { empfaenger, anrede: anrede.trim() === ANREDE ? '' : anrede } : {};
			const merken = brief && !offline ? empfaengerMerken(buch.daten, empfaenger, anrede, herkunft) : [];
			await beiAnlegen(pfad, fuellen(vorlage, { pfad, absender: buch.daten.absender, schrift: buch.daten.schrift, ...angaben }));
			dialog.close();
			frage.fragen(merken);
		} catch (e) {
			fehler = (e as Error).message;
		} finally {
			laeuft = false;
		}
	}
</script>

<dialog bind:this={dialog} aria-labelledby="neutitel">
	<form onsubmit={anlegen}>
		<h2 id="neutitel">Neue Notiz</h2>
		<label for="neuname">Name, mit / für Ordner</label>
		<input id="neuname" bind:value={name} placeholder="Ordner/Name" required autocomplete="off" />
		<fieldset>
			<legend>Vorlage</legend>
			{#each auswahl as v, i (v.name)}
				<label class="art"><input type="radio" name="textvorlage" value={i} bind:group={gewaehlt} />{v.name}</label>
			{/each}
		</fieldset>

		{#if brief}
			<label for="neuempfaenger">Empfänger mit Anschrift</label>
			<Adresswahl anschrift={empfaenger} beiWahl={waehle} beiBuch={() => adressbuch.oeffnen()} />
			<textarea id="neuempfaenger" rows="4" bind:value={empfaenger} placeholder={'Firma Müller\nStraße 1\n12345 Ort'} autocomplete="off"></textarea>
			<label for="neuanrede">Anrede</label>
			<input id="neuanrede" bind:value={anrede} placeholder={ANREDE} autocomplete="off" />
			<p class="klein">
				{#if buch.daten.absender}
					Absender: {buch.daten.absender.name}. Der Name der Notiz wird zum Betreff.
				{:else}
					Trag einmal deinen Absender ein, dann steht er in jedem neuen Brief.
					<button type="button" disabled={offline} onclick={() => adressbuch.oeffnen('absender')}>Absender eintragen</button>
				{/if}
			</p>
		{:else if istVorlage(name) && vorlage.text.includes('{{')}
			<p class="klein">Diese Notiz wird selbst zur Vorlage. Platzhalter wie {'{{datum}}'} bleiben deshalb stehen.</p>
		{:else}
			<p class="klein">Notizen im Ordner „{VORLAGENORDNER}“ erscheinen hier als eigene Vorlagen.</p>
		{/if}

		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<div class="knoepfe">
			<button type="button" onclick={() => dialog.close()}>Abbrechen</button>
			<button class="haupt" disabled={laeuft}>Anlegen</button>
		</div>
	</form>
</dialog>
<Adressbuch bind:this={adressbuch} />
<Adressfrage bind:this={frage} />

<style>
	dialog {
		width: min(30rem, calc(100vw - 1.5rem));
		max-height: calc(100dvh - 1.5rem);
		padding: var(--space-5) var(--space-5) 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: var(--color-text);
	}
	dialog::backdrop {
		background: rgb(30 20 10 / 0.45);
	}
	h2 {
		margin: 0;
		font-size: 1.3rem;
	}
	form > label {
		display: block;
		margin: var(--space-4) 0 var(--space-1);
	}
	legend {
		margin-bottom: var(--space-1);
		padding: 0;
	}
	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: var(--space-4) 0 0;
		padding: 0;
		border: 0;
	}
	.art {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		padding: 0 var(--space-4);
		border: 2px solid var(--color-border);
		border-radius: var(--radius);
		overflow-wrap: anywhere;
		cursor: pointer;
	}
	.art input {
		position: absolute;
		width: 1px;
		min-height: 0;
		height: 1px;
		opacity: 0;
	}
	.art:has(:checked) {
		border-color: var(--color-primary);
		background: var(--color-surface);
		font-weight: 700;
	}
	.art:has(:focus-visible) {
		outline: 3px solid var(--color-link);
		outline-offset: 2px;
	}
	textarea {
		display: block;
		width: 100%;
		margin-top: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-muted);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: inherit;
		font: inherit;
	}
	.klein {
		margin: var(--space-3) 0 0;
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.klein button {
		display: block;
		margin-top: var(--space-2);
		color: var(--color-text);
	}
	.knoepfe {
		position: sticky;
		bottom: 0;
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		padding: var(--space-4) 0;
		background: var(--color-bg);
	}
	@media (max-width: 800px) {
		dialog {
			padding: var(--space-4) var(--space-4) 0;
		}
	}
</style>
