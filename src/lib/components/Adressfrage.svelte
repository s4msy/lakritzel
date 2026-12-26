<script lang="ts">
	import { nameVon, type Merkvorschlag } from '#lib/adressen.ts';
	import { buch } from '#lib/buch.svelte.ts';

	const id = $props.id();
	let dialog: HTMLDialogElement;
	let vorschlaege = $state<{ v: Merkvorschlag; an: boolean }[]>([]);
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);

	const allein = $derived(vorschlaege.length === 1 ? vorschlaege[0].v : null);

	/** Fragt, ob eingegebene Angaben ins Adressbuch sollen. Ohne Vorschläge passiert nichts. */
	export function fragen(neue: Merkvorschlag[]) {
		if (!neue.length) return;
		vorschlaege = neue.map((v) => ({ v, an: true }));
		fehler = null;
		dialog.showModal();
	}

	const titel = (v: Merkvorschlag) =>
		v.art === 'absender' ? (buch.daten.absender ? 'Als neuen Absender merken' : 'Als deinen Absender merken')
		: v.art === 'geaendert' ? `Adresse von „${nameVon(v.adresse)}“ ändern`
		: 'Empfänger aufnehmen';
	const inhalt = (v: Merkvorschlag) => (v.art === 'absender' ? `${v.absender.name}\n${v.absender.anschrift}` : v.adresse.anschrift);

	async function speichern(e: SubmitEvent) {
		e.preventDefault();
		laeuft = true;
		fehler = null;
		try {
			while (vorschlaege.length) {
				if (vorschlaege[0].an) await buch.merken(vorschlaege[0].v);
				vorschlaege.shift();
			}
			dialog.close();
		} catch (e) {
			fehler = (e as Error).message;
		} finally {
			laeuft = false;
		}
	}
</script>

<dialog bind:this={dialog} aria-labelledby={id}>
	<form onsubmit={speichern}>
		<h2 {id}>{allein?.art === 'geaendert' ? 'Auch im Adressbuch ändern?' : 'Ins Adressbuch übernehmen?'}</h2>
		{#each vorschlaege as p, i (p.v)}
			{#if allein}
				<p>{allein.art === 'neu' ? 'Beim nächsten Brief wählst du diese Adresse einfach aus.' : allein.art === 'absender' ? 'Neue Briefe beginnen dann mit diesem Absender.' : 'Bisher steht dort eine andere Anschrift.'}</p>
			{:else}
				<label class="haken"><input type="checkbox" bind:checked={vorschlaege[i].an} />{titel(p.v)}</label>
			{/if}
			<p class="adresse">{inhalt(p.v)}</p>
		{/each}
		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<div class="knoepfe">
			<button type="button" onclick={() => dialog.close()}>Nein</button>
			<button class="haupt" disabled={laeuft || !vorschlaege.some((p) => p.an)}>{allein?.art === 'geaendert' ? 'Ja, ändern' : 'Ja, übernehmen'}</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		width: min(26rem, calc(100vw - 2rem));
		max-height: calc(100dvh - 1.5rem);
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
		margin: 0 0 var(--space-3);
		font-size: 1.3rem;
	}
	.haken {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 2.75rem;
	}
	.haken input {
		width: 1.25rem;
		height: 1.25rem;
		accent-color: var(--color-primary);
	}
	.adresse {
		margin: 0 0 var(--space-3);
		padding: var(--space-3);
		border-radius: var(--radius);
		background: var(--color-surface);
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.knoepfe {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-4);
	}
</style>
