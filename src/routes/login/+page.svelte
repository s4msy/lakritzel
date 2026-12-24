<script lang="ts">
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();
</script>

<svelte:head><title>Anmelden · Lakritzel</title></svelte:head>

<main>
	<h1>Lakritzel</h1>
	<form method="POST">
		<label for="passwort">Passwort</label>
		<!-- svelte-ignore a11y_autofocus -->
		<input id="passwort" name="passwort" type="password" autocomplete="current-password" required autofocus />
		{#if form?.fehler}<p class="fehler" role="alert">{form.fehler}</p>{/if}
		<button class="haupt">Anmelden</button>
	</form>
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
	button {
		margin-top: var(--space-3);
	}
</style>
