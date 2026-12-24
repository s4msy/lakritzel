<script lang="ts">
	import { ANGABEN, feldwerte, kopfSetzen, vorlageVon, type Feldwert } from '#lib/kopfbereich.ts';

	let { beiUebernahme }: { beiUebernahme: (text: string) => void } = $props();

	let dialog: HTMLDialogElement;
	let text = '';
	let werte = $state<Record<string, Feldwert> | null>({});

	/** Öffnet das Formular für den aktuellen Text der Notiz. */
	export function oeffnen(notiztext: string) {
		text = notiztext;
		werte = feldwerte(text, ANGABEN);
		dialog.showModal();
	}

	function uebernehmen(e: SubmitEvent) {
		e.preventDefault();
		dialog.close();
		if (werte) beiUebernahme(kopfSetzen(text, vorlageVon(text), ANGABEN, $state.snapshot(werte)));
	}
</script>

<dialog bind:this={dialog} aria-labelledby="angabentitel">
	<form onsubmit={uebernehmen}>
		<h2 id="angabentitel">Titel und Autor</h2>
		{#if werte}
			{#each ANGABEN as f (f.name)}
				<label for="angabe-{f.name}">{f.titel}</label>
				<input
					id="angabe-{f.name}"
					value={String(werte[f.name] ?? '')}
					oninput={(e) => (werte![f.name] = e.currentTarget.value)}
					aria-describedby={f.hinweis ? `hinweis-${f.name}` : undefined}
					autocomplete="off"
				/>
				{#if f.hinweis}<small id="hinweis-{f.name}">{f.hinweis}</small>{/if}
			{/each}
		{:else}
			<p class="fehler" role="alert">Der Kopfbereich dieser Notiz enthält einen Tippfehler. Bitte erst in der Ansicht „Markdown“ zwischen den beiden „---“ korrigieren.</p>
		{/if}
		<div class="knoepfe">
			<button type="button" onclick={() => dialog.close()}>Abbrechen</button>
			<button class="haupt" disabled={!werte}>Übernehmen</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		width: min(28rem, calc(100vw - 2rem));
		padding: var(--space-5);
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
	label {
		display: block;
		margin: var(--space-4) 0 var(--space-1);
	}
	small {
		color: var(--color-muted);
	}
	.knoepfe {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-5);
	}
</style>
