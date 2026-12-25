<script lang="ts">
	import { onMount } from 'svelte';
	import { mitPasskeyAnmelden, passkeysMoeglich } from '#lib/passkey.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let moeglich = $state(false);
	let laeuft = $state(false);
	let notfall = $state(false);
	let passkeyfehler = $state<string | null>(null);

	const fehler = $derived(passkeyfehler ?? form?.fehler);
	const zusatz = $derived(data.erneut ? '&erneut' : '');

	onMount(() => void (moeglich = passkeysMoeglich()));

	async function mitPasskey() {
		passkeyfehler = null;
		laeuft = true;
		try {
			// Neu laden statt weiterblättern: Der Service Worker und alle Daten gehören jetzt zur neuen Sitzung.
			if (await mitPasskeyAnmelden()) return location.assign(data.erneut ? '/sicherheit' : '/');
		} catch (e) {
			passkeyfehler = (e as Error).message;
		}
		laeuft = false;
	}
</script>

<svelte:head><title>{data.erneut ? 'Bestätigen' : 'Anmelden'} · Lakritzel</title></svelte:head>

<main>
	<h1>Lakritzel</h1>
	{#if data.erneut}<p class="erneut">Bevor du die Anmeldung änderst: Bitte bestätige, dass du es bist.</p>{/if}

	{#if form?.code}
		<form method="POST" action="?/code{zusatz}">
			{#key notfall}
				<label for="code">{notfall ? 'Notfallcode' : 'Code aus deiner Authenticator-App'}</label>
				<!-- svelte-ignore a11y_autofocus -->
				<input
					id="code"
					name="code"
					inputmode={notfall ? 'text' : 'numeric'}
					autocomplete={notfall ? 'off' : 'one-time-code'}
					autocapitalize="off"
					spellcheck="false"
					maxlength={notfall ? 20 : 7}
					required
					autofocus
				/>
			{/key}
			{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
			<button class="haupt">{data.erneut ? 'Bestätigen' : 'Anmelden'}</button>
			<button type="button" class="leise" onclick={() => (notfall = !notfall)}>
				{notfall ? 'Doch den Code aus der App nehmen' : 'Kein Zugriff auf die App? Notfallcode nehmen'}
			</button>
		</form>
	{:else}
		{#if data.passkeys && moeglich}
			<button class="haupt passkey" disabled={laeuft} onclick={mitPasskey}>Mit Passkey {data.erneut ? 'bestätigen' : 'anmelden'}</button>
			<p class="oder"><span>oder</span></p>
		{/if}
		<form method="POST" action="?/passwort{zusatz}">
			<label for="passwort">Passwort</label>
			<!-- svelte-ignore a11y_autofocus -->
			<input id="passwort" name="passwort" type="password" autocomplete="current-password" required autofocus={!data.passkeys} />
			{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
			<button class={{ haupt: !(data.passkeys && moeglich) }}>{data.erneut ? 'Bestätigen' : 'Anmelden'}</button>
		</form>
	{/if}
	{#if data.erneut}<p class="zurueck"><a href="/">Zurück zu den Notizen</a></p>{/if}
</main>

<style>
	main {
		max-width: 22rem;
		margin: 18vh auto 0;
		padding: var(--space-4);
	}
	h1 {
		margin: 0 0 var(--space-5);
		font-size: 2.2rem;
		color: var(--color-primary);
	}
	form {
		display: grid;
		gap: var(--space-2);
	}
	p {
		margin: 0;
	}
	form button {
		margin-top: var(--space-3);
	}
	.erneut {
		margin-bottom: var(--space-5);
	}
	.passkey {
		width: 100%;
		min-height: 3rem;
	}
	.oder {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		margin: var(--space-4) 0;
		color: var(--color-muted);
	}
	.oder::before,
	.oder::after {
		content: '';
		flex: 1;
		border-top: 1px solid var(--color-border);
	}
	.leise {
		margin-top: 0;
		border: 0;
		background: none;
		color: var(--color-link);
		text-decoration: underline;
		white-space: normal;
	}
	.zurueck {
		margin-top: var(--space-5);
	}
	a {
		color: var(--color-link);
	}
</style>
