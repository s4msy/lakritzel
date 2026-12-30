<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { ApiFehler } from '#lib/api.ts';
	import { geraetename, passkeyAnlegen, passkeysMoeglich } from '#lib/passkey.ts';
	import { datum, zeitpunkt } from '#lib/zeit.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let moeglich = $state(true);
	let name = $state('');
	let laeuft = $state(false);
	let passkeyfehler = $state<string | null>(null);
	let kopiert = $state(false);
	/** Knopf, der noch einmal bestätigt werden muss */
	let sicher = $state<string | null>(null);

	const codetext = $derived(form?.codes?.join('\n') ?? '');

	onMount(() => {
		moeglich = passkeysMoeglich();
		name = geraetename();
	});

	async function anlegen(e: SubmitEvent) {
		e.preventDefault();
		passkeyfehler = null;
		laeuft = true;
		try {
			if (await passkeyAnlegen(name)) await invalidateAll();
		} catch (f) {
			if (f instanceof ApiFehler && [401, 403].includes(f.status)) return void goto('/login?erneut');
			passkeyfehler = (f as Error).message;
		} finally {
			laeuft = false;
		}
	}

	/** Erster Klick fragt nach, zweiter führt aus. */
	const nachfragen = (was: string) => (e: MouseEvent) => {
		if (sicher === was) return;
		e.preventDefault();
		sicher = was;
	};

	const absenden = () => {
		kopiert = false;
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			sicher = null;
		};
	};

	async function kopieren(was: string) {
		try {
			await navigator.clipboard.writeText(was);
			kopiert = true;
		} catch {
			// Ohne HTTPS gibt es keine Zwischenablage, die Codes lassen sich auch markieren.
		}
	}

	function herunterladen() {
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([`Lakritzel, Notfallcodes vom ${datum(new Date().toISOString())}\nJeder gilt einmal.\n\n${codetext}\n`], { type: 'text/plain' }));
		a.download = 'lakritzel-notfallcodes.txt';
		a.click();
		URL.revokeObjectURL(a.href);
	}
</script>

{#snippet heikel(aktion: string, text: string, frage: string, id = '')}
	{const was = $derived(aktion + id)}
	<form method="POST" action="?/{aktion}" {@attach enhance(absenden)}>
		{#if id}<input type="hidden" name="id" value={id} />{/if}
		<button class={{ warnung: sicher === was }} onclick={nachfragen(was)}>{sicher === was ? frage : text}</button>
	</form>
{/snippet}

<svelte:head><title>Sicherheit · Lakritzel</title></svelte:head>

<main>
	<p><a href="/">← Zu den Notizen</a></p>
	<h1>Sicherheit</h1>
	<div role="status">{#if form?.meldung}<p class="meldung">{form.meldung}</p>{/if}</div>

	<section aria-labelledby="passkeys">
		<h2 id="passkeys">Passkeys</h2>
		<p>Anmelden mit Finger, Gesicht oder PIN statt mit dem Passwort. Lege am besten auf jedem Gerät einen an.</p>
		{#if data.passkeys.length}
			<ul>
				{#each data.passkeys as p (p.id)}
					<li>
						<span class="wer">
							<strong>{p.name}</strong>
							<small>angelegt {datum(p.angelegt)}, {p.zuletzt ? `zuletzt benutzt ${zeitpunkt(p.zuletzt)}` : 'noch nicht benutzt'}</small>
						</span>
						{@render heikel('passkeyWeg', 'Entfernen', 'Wirklich entfernen?', p.id)}
					</li>
				{/each}
			</ul>
		{/if}
		{#if moeglich}
			<form class="reihe" onsubmit={anlegen}>
				<label>Name des Geräts<input bind:value={name} maxlength="60" required /></label>
				<button class={{ haupt: !data.passkeys.length }} disabled={laeuft}>Passkey anlegen</button>
			</form>
		{:else}
			<p class="klein">Dieser Browser kann hier keine Passkeys. Sie brauchen HTTPS.</p>
		{/if}
		{#if passkeyfehler}<p class="fehler" role="alert">{passkeyfehler}</p>{/if}
	</section>

	<section aria-labelledby="app">
		<h2 id="app">Code zum Passwort</h2>
		{#if form?.codes}
			<div class="kasten">
				<h3>Deine Notfallcodes</h3>
				<p>Damit kommst du hinein, wenn das Handy weg ist. Jeder gilt einmal. Sie erscheinen nur jetzt, also bewahre sie außerhalb des Handys auf.</p>
				<ol class="codes">{#each form.codes as c (c)}<li>{c}</li>{/each}</ol>
				<div class="reihe">
					<button class="haupt" onclick={herunterladen}>Herunterladen</button>
					<button onclick={() => kopieren(codetext)}>{kopiert ? 'Kopiert ✓' : 'Kopieren'}</button>
				</div>
			</div>
		{/if}
		{#if form?.einrichtung}
			<div class="kasten">
				<p>1. Scanne das Bild mit deiner Authenticator-App. Bist du gerade am Handy, <a href={form.einrichtung.adresse}>öffne sie direkt</a>.</p>
				<!-- eslint-disable-next-line svelte/no-at-html-tags, vom eigenen Server erzeugt -->
				<div class="qr" role="img" aria-label="QR-Code für die Authenticator-App">{@html form.einrichtung.qr}</div>
				<p class="klein">Oder von Hand eintippen: <code>{form.einrichtung.geheimnis}</code></p>
				<form method="POST" action="?/totpBestaetigen" class="reihe" {@attach enhance(absenden)}>
					<label>2. Code aus der App<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required /></label>
					<button class="haupt">Einschalten</button>
				</form>
			</div>
		{:else if data.totpSeit}
			<p>Eingeschaltet seit {datum(data.totpSeit)}. Nach dem Passwort fragt Lakritzel nach einem Code aus deiner Authenticator-App.</p>
			<p class={{ fehler: data.notfallcodes < 3 }}>Noch {data.notfallcodes} von 10 Notfallcodes übrig.</p>
			<div class="reihe">
				{@render heikel('notfallcodesNeu', 'Neue Notfallcodes', 'Alte ungültig machen?')}
				<form method="POST" action="?/totpBeginnen" {@attach enhance(absenden)}><button>Neues Handy einrichten</button></form>
				{@render heikel('totpAus', 'Ausschalten', 'Wirklich ausschalten?')}
			</div>
		{:else}
			<p>Nach dem Passwort fragt Lakritzel dann zusätzlich nach einem Code aus einer Authenticator-App. Passkeys brauchen keinen Code.</p>
			{#if data.passkeys.length}<p>Ohne diesen Schritt genügt weiterhin auch das Passwort allein.</p>{/if}
			<form method="POST" action="?/totpBeginnen" {@attach enhance(absenden)}><button class="haupt">Einrichten</button></form>
		{/if}
		{#if form?.fehler}<p class="fehler" role="alert">{form.fehler}</p>{/if}
	</section>

	<section aria-labelledby="apps">
		<h2 id="apps">Android-App</h2>
		<p>Die App gleicht deine Notizen selbst mit Git ab. Für PDF, Vorlagen, Gäste und das Adressbuch kann sie diesen Server mitbenutzen.</p>
		{#if form?.appcode}
			<div class="kasten">
				<p>Füge diesen Verbindungscode in der App unter „Verbindung“ ein. Er erscheint nur jetzt und gilt wie ein Schlüssel.</p>
				<p><code>{form.appcode}</code></p>
				<button class="haupt" onclick={() => kopieren(form.appcode)}>{kopiert ? 'Kopiert ✓' : 'Kopieren'}</button>
			</div>
		{/if}
		{#if data.apps.length}
			<ul>
				{#each data.apps as a (a.id)}
					<li>
						<span class="wer">
							<strong>{a.name}</strong>
							<small>angelegt {datum(a.angelegt)}, {a.zuletzt ? `zuletzt benutzt ${datum(a.zuletzt)}` : 'noch nicht benutzt'}</small>
						</span>
						{@render heikel('appWeg', 'Trennen', 'Wirklich trennen?', a.id)}
					</li>
				{/each}
			</ul>
		{/if}
		<form method="POST" action="?/appDazu" class="reihe" {@attach enhance(absenden)}>
			<label>Name des Handys<input name="name" maxlength="60" placeholder="Android-App" /></label>
			<button>App verbinden</button>
		</form>
	</section>

	<section aria-labelledby="geraete">
		<h2 id="geraete">Gerät verloren?</h2>
		<p>Entferne oben seinen Passkey und seine App und melde dann alle anderen Geräte ab. War deine Authenticator-App darauf, richte sie oben neu ein. Notizen, die auf dem Gerät gespeichert sind, löscht das nicht.</p>
		{@render heikel('andereAbmelden', 'Alle anderen Geräte abmelden', 'Wirklich abmelden?')}
	</section>
</main>

<style>
	main {
		max-width: 40rem;
		margin: 0 auto;
		padding: var(--space-4) var(--space-4) 4rem;
	}
	h1 {
		margin: var(--space-3) 0 var(--space-4);
		color: var(--color-primary);
	}
	h2 {
		margin: 0 0 var(--space-2);
		font-size: 1.3rem;
	}
	h3 {
		margin: 0;
	}
	p {
		margin: 0 0 var(--space-3);
	}
	a {
		color: var(--color-link);
	}
	section {
		padding: var(--space-5) 0;
		border-top: 1px solid var(--color-border);
	}
	.meldung,
	.kasten {
		margin-bottom: var(--space-4);
		padding: var(--space-4);
		border-radius: var(--radius);
		background: var(--color-surface);
	}
	ul {
		list-style: none;
		margin: 0 0 var(--space-4);
		padding: 0;
	}
	ul li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) 0;
		border-bottom: 1px solid var(--color-border);
	}
	.wer {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.klein {
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.reihe {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: var(--space-3);
	}
	.reihe button {
		min-height: 2.75rem;
	}
	.reihe + .fehler {
		margin-top: var(--space-3);
	}
	label {
		flex: 1 1 12rem;
		max-width: 20rem;
	}
	.warnung {
		border-color: var(--color-danger);
		color: var(--color-danger);
	}
	.qr {
		width: min(15rem, 100%);
		margin-bottom: var(--space-3);
		/* Scanner brauchen dunkel auf hell, auch bei dunkler Oberfläche. */
		background: #fff;
	}
	.qr :global(svg) {
		display: block;
	}
	code,
	.codes {
		font-family: 'Atkinson Hyperlegible Mono Variable', monospace;
		overflow-wrap: anywhere;
	}
	.codes {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
		gap: var(--space-2);
		margin: 0 0 var(--space-4);
		padding: 0;
		list-style: none;
		font-size: 1.1rem;
	}
</style>
