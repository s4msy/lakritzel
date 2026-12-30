<script lang="ts">
	import { goto, invalidate } from '$app/navigation';
	import { buch } from '#lib/buch.svelte.ts';
	import { abgleichen, buchHochladen, vergessen } from '../../lib/api.ts';
	import { fortschritt, KernFehler, ruf } from '../../lib/bruecke.ts';

	let { data } = $props();
	const da = $derived(data.verbindung);

	let adresse = $state('');
	let token = $state('');
	let laeuft = $state(false);
	let schritt = $state('');
	let fehler = $state<string | null>(null);
	let hinweis = $state<string | null>(null);
	let dialog = $state<HTMLDialogElement>();
	let trennfehler = $state<string | null>(null);

	let code = $state('');
	let serverfehler = $state<string | null>(null);

	async function serverVerbinden(e: SubmitEvent) {
		e.preventDefault();
		laeuft = true;
		serverfehler = null;
		try {
			await ruf('serverVerbinden', { code });
			code = '';
			await invalidate('app:verbindung');
			await buchHochladen();
			await buch.laden();
			void abgleichen();
		} catch (e) {
			serverfehler = (e as Error).message;
		} finally {
			laeuft = false;
		}
	}

	async function serverTrennen() {
		await ruf('serverTrennen');
		await invalidate('app:verbindung');
		void abgleichen();
	}

	const github = $derived(/^(https?:\/\/)?(www\.)?github\.com(\/|$)/i.test(da.adresse ?? adresse.trim()));

	async function verbinden(e: SubmitEvent) {
		e.preventDefault();
		laeuft = true;
		fehler = hinweis = null;
		schritt = 'Verbindung wird geprüft';
		const taub = fortschritt((t) => (schritt = t));
		try {
			await ruf('einrichten', { adresse: da.adresse ?? adresse, token });
			token = '';
			if (da.eingerichtet) {
				hinweis = 'Das neue Token funktioniert.';
				void abgleichen();
			} else {
				await invalidate('app:verbindung');
				// Wer zuerst etwas geteilt und dann eingerichtet hat, legt es jetzt ab.
				const { sendungen } = await ruf<{ sendungen: unknown[] }>('geteilt');
				await goto(sendungen.length ? '/ablegen' : '/', { replace: true });
			}
		} catch (e) {
			fehler = e instanceof KernFehler && e.art === 'netz' ? `${e.message} Stimmt die Adresse, und hast du Netz?` : (e as Error).message;
		} finally {
			taub();
			schritt = '';
			laeuft = false;
		}
	}

	async function trennen(e: SubmitEvent) {
		e.preventDefault();
		laeuft = true;
		trennfehler = null;
		try {
			await abgleichen();
			if ((await ruf<{ ungesendet: boolean }>('ungesendet')).ungesendet) {
				throw new Error('Einige Änderungen sind noch nicht auf dem Git-Server und gingen verloren. Versuch es mit Netz und gültigem Token noch einmal.');
			}
			await ruf('trennen');
			vergessen();
			buch.vergessen();
			for (const k of ['startbild', 'zugeklappt']) localStorage.removeItem(k);
			dialog?.close();
			await invalidate('app:verbindung');
		} catch (e) {
			trennfehler = (e as Error).message;
		} finally {
			laeuft = false;
		}
	}
</script>

<svelte:head><title>Verbindung · Lakritzel</title></svelte:head>

<main>
	<header>
		<img src="/icon.svg" alt="" width="56" height="56" />
		<h1>{da.eingerichtet ? 'Verbindung' : 'Lakritzel'}</h1>
	</header>

	{#if da.eingerichtet}
		<p>Deine Notizen liegen auf diesem Gerät und in diesem Git-Repo:</p>
		<p class="repo">{da.adresse}</p>
	{:else}
		<p>Deine Notizen liegen in einem privaten Git-Repo, das dir gehört. Trag ein, wo es ist. Es darf auch noch leer sein.</p>
	{/if}

	<form onsubmit={verbinden}>
		{#if !da.eingerichtet}
			<label for="adresse">Adresse des Repos</label>
			<input id="adresse" type="text" inputmode="url" bind:value={adresse} placeholder="https://git.example.org/anna/notizen" required autocomplete="off" autocapitalize="none" spellcheck="false" disabled={laeuft} />
		{/if}
		<label for="token">{da.eingerichtet ? 'Neues Token' : 'Token'}</label>
		<input id="token" type="password" bind:value={token} required autocomplete="off" autocapitalize="none" spellcheck="false" disabled={laeuft} aria-describedby="tokenhilfe" />
		<p class="klein" id="tokenhilfe">
			{#if github}
				GitHub: <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Token anlegen</a>, nur für dieses eine Repo, mit „Contents: Read and write“.
			{:else}
				Forgejo: Einstellungen, Anwendungen, dort ein Token mit Lese- und Schreibrecht für „repository“ anlegen. Bei GitHub ein „Fine-grained token“ mit „Contents: Read and write“.
			{/if}
			Es wird verschlüsselt gespeichert und nur an diesen Server geschickt.
		</p>
		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<p class="klein" role="status">{laeuft && schritt ? `${schritt} …` : (hinweis ?? '')}</p>
		<div class="knoepfe">
			{#if da.eingerichtet}<a class="knopf" href="/">Zurück</a>{/if}
			<button class="haupt" disabled={laeuft}>{da.eingerichtet ? 'Token ersetzen' : 'Verbinden'}</button>
		</div>
	</form>

	{#if da.eingerichtet}
		<section>
			<h2>Lakritzel-Server</h2>
			{#if da.server}
				<p>PDF, Vorlagen, Gäste und Adressbuch laufen über deinen Server:</p>
				<p class="repo">{da.server}</p>
				<p>Beim Trennen bleiben Notizen und Freigabelinks erhalten. Den Zugang dieser App kannst du auch auf dem Server unter „Sicherheit“ sperren.</p>
				<button onclick={serverTrennen} disabled={laeuft}>Server trennen</button>
			{:else}
				<p>Betreibst du einen eigenen Lakritzel-Server mit demselben Git-Repo? Dann kann die App auch PDFs erzeugen und Notizen mit Gästen teilen. Ohne ihn geht alles andere trotzdem.</p>
				<form onsubmit={serverVerbinden}>
					<label for="code">Verbindungscode</label>
					<input id="code" type="password" bind:value={code} required autocomplete="off" autocapitalize="none" spellcheck="false" disabled={laeuft} aria-describedby="codehilfe" />
					<p class="klein" id="codehilfe">Öffne deinen Lakritzel-Server im Browser, tippe unten in der Notizliste auf das Schild und dort auf „App verbinden“.</p>
					{#if serverfehler}<p class="fehler" role="alert">{serverfehler}</p>{/if}
					<div class="knoepfe"><button disabled={laeuft}>Server verbinden</button></div>
				</form>
			{/if}
			{#if da.server && serverfehler}<p class="fehler" role="alert">{serverfehler}</p>{/if}
		</section>
		<section>
			<h2>Gerät trennen</h2>
			<p>Entfernt Notizen, Zugänge und Adressbuch von diesem Gerät. Im Git-Repo bleiben deine Notizen erhalten.</p>
			<button onclick={() => ((trennfehler = null), dialog?.showModal())} disabled={laeuft}>Trennen …</button>
		</section>
	{/if}
</main>

<dialog bind:this={dialog} aria-labelledby="trenntitel">
	<form onsubmit={trennen}>
		<h2 id="trenntitel">Gerät trennen?</h2>
		<p>Vorher wird noch einmal abgeglichen. {#if !da.server}Das Adressbuch liegt nur auf diesem Gerät und ist danach weg.{/if}</p>
		{#if trennfehler}<p class="fehler" role="alert">{trennfehler}</p>{/if}
		<div class="knoepfe">
			<button type="button" onclick={() => dialog?.close()} disabled={laeuft}>Abbrechen</button>
			<button class="haupt" disabled={laeuft}>{laeuft ? 'Gleicht ab …' : 'Trennen'}</button>
		</div>
	</form>
</dialog>

<style>
	main {
		max-width: 34rem;
		margin: 0 auto;
		padding: var(--space-5) var(--space-4);
	}
	header {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}
	h1 {
		margin: 0;
	}
	label {
		display: block;
		margin: var(--space-4) 0 var(--space-1);
		font-weight: 700;
	}
	.klein {
		min-height: 1.4em;
		margin: var(--space-2) 0;
		font-size: 0.9rem;
		color: var(--color-muted);
	}
	a:not(.knopf) {
		color: var(--color-link);
	}
	.repo {
		padding: var(--space-3);
		border-radius: var(--radius);
		background: var(--color-surface);
		overflow-wrap: anywhere;
	}
	.knoepfe {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-4);
	}
	.knopf {
		display: inline-flex;
		align-items: center;
		color: inherit;
		text-decoration: none;
	}
	section {
		margin-top: var(--space-5);
		border-top: 1px solid var(--color-border);
	}
	dialog {
		max-width: 28rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: var(--color-text);
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.45);
	}
	dialog h2 {
		margin-top: 0;
	}
</style>
