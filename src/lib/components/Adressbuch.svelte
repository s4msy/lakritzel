<script lang="ts">
	import { ANREDE, GRUSS, nameVon } from '#lib/adressen.ts';
	import { ohneVerbindung } from '#lib/api.ts';
	import { buch } from '#lib/buch.svelte.ts';
	import type { Absender, Adresse } from '#lib/typen.ts';

	const id = $props.id();
	let dialog: HTMLDialogElement;
	let filter = $state('');
	/** Was gerade im Formular steht. `null`: die Liste ist zu sehen. */
	let form = $state<{ art: 'absender'; a: Absender } | { art: 'adresse'; a: Adresse } | null>(null);
	/** Eintrag, bei dem noch die Bestätigung zum Löschen fehlt */
	let weg = $state('');
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);

	const absender = $derived(buch.daten.absender);
	const treffer = $derived(buch.daten.adressen.filter((a) => a.anschrift.toLowerCase().includes(filter.trim().toLowerCase())));

	export async function oeffnen(ziel?: 'absender') {
		filter = weg = '';
		fehler = null;
		form = null;
		if (ziel) absenderAendern();
		dialog.showModal();
	}

	function absenderAendern() {
		form = { art: 'absender', a: { name: '', anschrift: '', telefon: '', email: '', ort: '', gruss: '', ...buch.daten.absender } };
	}

	async function tue(was: () => Promise<void>) {
		laeuft = true;
		fehler = null;
		try {
			await was();
			return true;
		} catch (e) {
			fehler = ohneVerbindung(e) ? 'Das Adressbuch lässt sich erst wieder mit Netz ändern.' : (e as Error).message;
			return false;
		} finally {
			laeuft = false;
		}
	}

	async function speichern(e: SubmitEvent) {
		e.preventDefault();
		const f = $state.snapshot(form);
		if (!f) return;
		const ok = await tue(() => (f.art === 'absender' ? buch.absender(f.a) : f.a.id ? buch.aendern(f.a) : buch.dazu(f.a)));
		if (ok) form = null;
	}
</script>

<dialog bind:this={dialog} aria-labelledby={id}>
	{#if form}
		<form onsubmit={speichern}>
			<h2 {id}>{form.art === 'absender' ? 'Dein Absender' : form.a.id ? 'Adresse ändern' : 'Neue Adresse'}</h2>
			{#if form.art === 'absender'}
				<label for="{id}-name">Name</label>
				<input id="{id}-name" bind:value={form.a.name} required autocomplete="name" />
				<label for="{id}-weg">Anschrift ohne Namen</label>
				<textarea id="{id}-weg" rows="2" bind:value={form.a.anschrift} placeholder={'Straße 1\n12345 Ort'} autocomplete="street-address"></textarea>
				<div class="paar">
					<div><label for="{id}-tel">Telefon</label><input id="{id}-tel" type="tel" bind:value={form.a.telefon} autocomplete="tel" /></div>
					<div><label for="{id}-mail">E-Mail</label><input id="{id}-mail" type="email" bind:value={form.a.email} autocomplete="email" /></div>
					<div><label for="{id}-ort">Ort vor dem Datum</label><input id="{id}-ort" bind:value={form.a.ort} autocomplete="off" /></div>
					<div><label for="{id}-gruss">Gruß</label><input id="{id}-gruss" bind:value={form.a.gruss} placeholder={GRUSS} autocomplete="off" /></div>
				</div>
			{:else}
				<label for="{id}-an">Name und Anschrift, wie auf dem Umschlag</label>
				<textarea id="{id}-an" rows="4" bind:value={form.a.anschrift} placeholder={'Firma Müller\nStraße 1\n12345 Ort'} required autocomplete="off"></textarea>
				<label for="{id}-anrede">Anrede</label>
				<input id="{id}-anrede" bind:value={form.a.anrede} placeholder={ANREDE} autocomplete="off" />
			{/if}
			{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
			<div class="knoepfe">
				<button type="button" onclick={() => ((form = null), (fehler = null))}>Zurück</button>
				<button class="haupt" disabled={laeuft}>Speichern</button>
			</div>
		</form>
	{:else}
		<h2 {id}>Adressbuch</h2>
		<section>
			<h3>Dein Absender</h3>
			<div class="eintrag">
				<p>{absender ? [absender.name, absender.anschrift].filter(Boolean).join('\n') : 'Noch nicht eingetragen.'}</p>
				<button type="button" onclick={absenderAendern}>{absender ? 'Ändern' : 'Eintragen'}</button>
			</div>
		</section>
		<section>
			<div class="kopf">
				<h3>Empfänger</h3>
				<button type="button" onclick={() => (form = { art: 'adresse', a: { id: '', anschrift: '', anrede: '' } })}>Neue Adresse</button>
			</div>
			{#if buch.daten.adressen.length > 6}
				<input type="search" bind:value={filter} placeholder="Adressen durchsuchen" aria-label="Adressen durchsuchen" />
			{/if}
			<ul>
				{#each treffer as a (a.id)}
					<li class="eintrag">
						<p>{a.anschrift}{#if a.anrede}<small>{a.anrede}</small>{/if}</p>
						{#if weg === a.id}
							<button type="button" onclick={() => (weg = '')}>Behalten</button>
							<button type="button" class="fehler" disabled={laeuft} onclick={() => tue(() => buch.loeschen(a.id))}>Wirklich löschen</button>
						{:else}
							<button type="button" aria-label="„{nameVon(a)}“ ändern" onclick={() => (form = { art: 'adresse', a: { ...a } })}>Ändern</button>
							<button type="button" aria-label="„{nameVon(a)}“ löschen" onclick={() => (weg = a.id)}>Löschen</button>
						{/if}
					</li>
				{:else}
					<li class="leer">{buch.daten.adressen.length ? 'Nichts gefunden.' : 'Noch keine Adressen.'}</li>
				{/each}
			</ul>
		</section>
		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<div class="knoepfe"><button type="button" class="haupt" onclick={() => dialog.close()}>Fertig</button></div>
	{/if}
</dialog>

<style>
	dialog {
		width: min(34rem, calc(100vw - 1.5rem));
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
	h3 {
		margin: 0;
		font-size: 1rem;
	}
	section {
		margin-top: var(--space-4);
	}
	.kopf {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: var(--space-2);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.eintrag {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
		padding: var(--space-3) 0;
		border-bottom: 1px solid var(--color-border);
	}
	.eintrag p {
		flex: 1 1 8rem;
		margin: 0;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.leer {
		padding: var(--space-3) 0;
		color: var(--color-muted);
	}
	label {
		display: block;
		margin: var(--space-3) 0 var(--space-1);
	}
	textarea {
		display: block;
		width: 100%;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-muted);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: inherit;
		font: inherit;
	}
	.paar {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(12rem, 100%), 1fr));
		column-gap: var(--space-4);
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
