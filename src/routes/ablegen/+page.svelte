<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { Abgleich } from '#lib/abgleich.ts';
	import { ApiFehler, ohneVerbindung } from '#lib/api.ts';
	import { aufbereiten } from '#lib/bild.ts';
	import { alsMarkdown, anhaengen, type Fundstueck, namensvorschlag, zerlegen } from '#lib/geteilt.ts';
	import { verweisZu } from '#lib/kritzeln/dialog.ts';
	import { pruefeNotizPfad } from '#lib/pfade.ts';
	import { spaeterSenden } from '#lib/spaeter.ts';
	import { imNamen, suchwoerter } from '#lib/suche.ts';
	import { umgebung } from '#lib/umgebung.ts';

	/** Mehr nimmt der Server nicht an. */
	const BILD_MAX = 20 * 1024 * 1024;

	interface Foto {
		datei: File;
		vorschau: string;
	}

	const lager = umgebung.neuesLager();
	const abgleich = new Abgleich(lager);
	const eingang = umgebung.neuerEingang();

	let schluessel: IDBValidKey[] = [];
	let texte = $state.raw<Fundstueck[]>([]);
	let fotos = $state.raw<Foto[]>([]);
	/** Noch nicht vorbereitete Fotos */
	let ausstehend = $state(0);
	let unlesbar = $state(0);
	let geladen = $state(false);

	let liste = $state.raw<string[]>([]);
	let art = $state<'neu' | 'vorhanden'>('neu');
	let name = $state('');
	let ziel = $state<string | null>(null);
	let filter = $state('');
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);
	let fertig = $state<{ pfad: string; stand: 'sendet' | 'da' | 'spaeter' | 'anmelden' | 'fehler' } | null>(null);

	const suche = $derived(suchwoerter(filter));
	// Das zuletzt benutzte Ziel steht oben, auch wenn es weit hinten im Alphabet liegt.
	const zuletzt = gemerktes();
	const auswahl = $derived(
		(suche.length ? liste.filter((p) => imNamen(p, suche)) : liste).toSorted((a, b) => Number(b === zuletzt) - Number(a === zuletzt))
	);
	const leer = $derived(!texte.length && !fotos.length && !ausstehend);
	const bereit = $derived(!laeuft && !ausstehend && !leer && (art === 'neu' ? !!name.trim() : ziel !== null));

	const ohneEndung = (p: string) => p.replace(/\.md$/i, '');
	const kurzname = (p: string) => ohneEndung(p.slice(p.lastIndexOf('/') + 1));
	const ordner = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
	const adresse = (p: string) => `/?notiz=${encodeURIComponent(p)}`;

	/** Die bestehende Notiz, in der zuletzt etwas landete. Wer einen Merkzettel führt, muss ihn nicht jedes Mal suchen. */
	function gemerktes(): string | null {
		return localStorage.getItem('ablegen');
	}

	async function laden() {
		if (page.url.searchParams.has('fehler')) fehler = 'Das Geteilte kam nicht an. Vielleicht ist der Speicher des Geräts voll.';
		const g = await eingang.geteilte();
		schluessel = g.schluessel;
		texte = g.sendungen.map(zerlegen).filter((f) => f.titel || f.text || f.url);
		const bilder = g.sendungen.flatMap((s) => s.bilder);
		ausstehend = bilder.length;
		liste = await lager.liste();
		if (zuletzt && liste.includes(zuletzt)) {
			ziel = zuletzt;
			if (localStorage.getItem('ablegen-art') !== 'neu') art = 'vorhanden';
		}
		vorschlagen();
		geladen = true;
		void auffrischen();
		// Nacheinander, denn mehrere große Fotos zugleich sprengen den Arbeitsspeicher des Handys.
		for (const b of bilder) {
			try {
				const datei = await aufbereiten(b);
				if (datei.size > BILD_MAX || !(await istPngOderJpg(datei))) throw new Error();
				fotos = [...fotos, { datei, vorschau: URL.createObjectURL(datei) }];
			} catch {
				unlesbar++;
			}
			ausstehend--;
		}
	}

	/** Manche Apps geben einen falschen Typ an. Der Server prüft den Inhalt. */
	async function istPngOderJpg(datei: File): Promise<boolean> {
		const b = new Uint8Array(await datei.slice(0, 4).arrayBuffer());
		return datei.type === 'image/png' ? b[0] === 0x89 && b[1] === 0x50 : b[0] === 0xff && b[1] === 0xd8;
	}

	let vorgeschlagen = '';

	function vorschlagen() {
		if (name !== vorgeschlagen) return;
		name = vorgeschlagen = namensvorschlag(texte[0], liste, new Date().toISOString().slice(0, 10));
	}

	/** Holt Notizen nach, die anderswo entstanden sind. Ohne Netz gilt, was auf dem Gerät liegt. */
	async function auffrischen() {
		await abgleich.spiegeln().catch(() => {});
		liste = await lager.liste();
		vorschlagen();
	}

	onMount(() => {
		laden().catch((e) => {
			fehler = (e as Error).message;
			geladen = true;
		});
		return () => fotos.forEach((f) => URL.revokeObjectURL(f.vorschau));
	});

	async function ablegen(e: SubmitEvent) {
		e.preventDefault();
		if (!bereit) return;
		laeuft = true;
		fehler = null;
		try {
			const p = art === 'neu' ? pruefeNotizPfad(`${ohneEndung(name.trim())}.md`) : ziel!;
			if (art === 'neu' && liste.some((l) => l.toLocaleLowerCase('de') === p.toLocaleLowerCase('de'))) {
				throw new Error('Diese Notiz gibt es schon. Wähle sie unter „Bestehende Notiz“ oder nimm einen anderen Namen.');
			}
			// Je frischer die Notiz, desto seltener treffen zwei Fassungen aufeinander.
			if (art === 'vorhanden') await abgleich.lesen(p).catch(() => {});
			const bilder: string[] = [];
			for (const f of fotos) bilder.push(`![](${verweisZu(p, await eingang.bildVormerken(f.datei))})`);
			const inhalt = [...texte.map(alsMarkdown), ...bilder].join('\n\n');
			const ok = art === 'neu' ? await lager.anlegen(p, anhaengen(`# ${kurzname(p)}`, inhalt)) : await lager.umschreiben(p, (t) => anhaengen(t, inhalt));
			if (!ok) throw new Error(art === 'neu' ? 'Diese Notiz gibt es schon.' : 'Diese Notiz gibt es nicht mehr.');
			// Der Speicher des Geräts fällt aus. Dann gilt es erst als abgelegt, wenn der Server es hat.
			if (!lager.dauerhaft) await abgleich.senden();
			await eingang.erledigt(schluessel);
			localStorage.setItem('ablegen-art', art);
			if (art === 'vorhanden') localStorage.setItem('ablegen', p);
			fertig = { pfad: p, stand: 'sendet' };
			void senden();
		} catch (e) {
			fehler = (e as Error).message;
		} finally {
			laeuft = false;
		}
	}

	async function senden() {
		// Vorsorglich, falls die App gleich wieder zugeht.
		await spaeterSenden();
		try {
			await abgleich.senden();
			fertig!.stand = 'da';
		} catch (e) {
			fertig!.stand = ohneVerbindung(e) ? 'spaeter' : e instanceof ApiFehler && e.status === 401 ? 'anmelden' : 'fehler';
			if (fertig!.stand === 'fehler') fehler = (e as Error).message;
		}
	}

	async function verwerfen() {
		await eingang.erledigt(schluessel);
		location.replace('/');
	}
</script>

<svelte:window ononline={() => fertig?.stand === 'spaeter' && senden()} />

<svelte:head><title>Ablegen · Lakritzel</title></svelte:head>

<main>
	{#if fertig}
		<h1>Abgelegt</h1>
		<p>Es steht jetzt in „{kurzname(fertig.pfad)}“.</p>
		<p class="klein" role="status">
			{#if fertig.stand === 'sendet'}Wird übertragen …
			{:else if fertig.stand === 'da'}{umgebung.app ? 'Gespeichert' : 'Übertragen'}. Du kannst zurück zur anderen App.
			{:else if fertig.stand === 'spaeter'}Kein Netz. Es liegt sicher auf diesem Gerät und geht hinaus, sobald wieder Netz da ist.
			{:else if fertig.stand === 'anmelden'}Es liegt sicher auf diesem Gerät. Zum Übertragen <a href="/login">melde dich bitte neu an</a>.{/if}
		</p>
		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<p><a class="knopf haupt" href={adresse(fertig.pfad)}>Notiz öffnen</a></p>
	{:else if geladen && leer && !unlesbar}
		<h1>Nichts abzulegen</h1>
		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<p>Tippe in einer anderen App auf „Teilen“ und wähle Lakritzel. Links, Texte und Fotos landen dann hier.</p>
		<p><button onclick={verwerfen}>Zu den Notizen</button></p>
	{:else if geladen}
		<form onsubmit={ablegen}>
			<div class="kopf">
				<h1>Ablegen</h1>
				<button type="button" onclick={verwerfen}>Verwerfen</button>
			</div>

			<ul class="stuecke" aria-label="Geteilt">
				{#each texte as t (t)}
					<li>
						<div class="wort">
							{#if t.titel}<strong>{t.titel}</strong>{/if}
							{#if t.text}<p>{t.text}</p>{/if}
							{#if t.url}<small>{new URL(t.url).hostname.replace(/^www\./, '')}</small>{/if}
						</div>
						<button type="button" class="weg" aria-label="„{t.titel || t.text || t.url}“ weglassen" onclick={() => (texte = texte.filter((x) => x !== t))}>×</button>
					</li>
				{/each}
			</ul>
			{#if fotos.length || ausstehend}
				<ul class="fotos" aria-label="Fotos">
					{#each fotos as f, i (f)}
						<li>
							<img src={f.vorschau} alt="Foto {i + 1}" />
							<button type="button" class="weg" aria-label="Foto {i + 1} weglassen" onclick={() => (fotos = fotos.filter((x) => x !== f))}>×</button>
						</li>
					{/each}
				</ul>
			{/if}
			<p class="klein" role="status">
				{#if ausstehend}{ausstehend === 1 ? 'Ein Foto wird' : `${ausstehend} Fotos werden`} vorbereitet …{/if}
			</p>
			{#if unlesbar}
				<p class="fehler" role="alert">
					{unlesbar === 1 ? 'Ein Bild lässt' : `${unlesbar} Bilder lassen`} sich nicht ablegen: Der Browser kann das Format nicht lesen (etwa HEIC), oder die Datei ist zu groß.
				</p>
			{/if}

			<fieldset class="wahl">
				<legend>Wohin?</legend>
				<label><input type="radio" bind:group={art} value="neu" />Neue Notiz</label>
				<label><input type="radio" bind:group={art} value="vorhanden" disabled={!liste.length} />Bestehende Notiz</label>
			</fieldset>

			{#if art === 'neu'}
				<label for="name">Name, mit / für Ordner</label>
				<input id="name" bind:value={name} autocomplete="off" enterkeyhint="done" />
			{:else}
				<input type="search" placeholder="Notiz suchen" aria-label="Notiz suchen" bind:value={filter} onkeydown={(e) => e.key === 'Enter' && e.preventDefault()} />
				<div class="ziele" role="radiogroup" aria-label="Notiz">
					{#each auswahl as p (p)}
						<label>
							<input type="radio" name="ziel" value={p} bind:group={ziel} />
							<span>{kurzname(p)}{#if ordner(p)}<small>{ordner(p)}</small>{/if}</span>
						</label>
					{:else}
						<p class="klein">Nichts gefunden.</p>
					{/each}
				</div>
			{/if}

			<div class="fuss">
				{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
				<button class="haupt" disabled={!bereit}>
					{laeuft ? 'Legt ab …' : art === 'vorhanden' && ziel ? `In „${kurzname(ziel)}“ ablegen` : 'Ablegen'}
				</button>
			</div>
		</form>
	{/if}
</main>

<style>
	main {
		max-width: 34rem;
		margin: 0 auto;
		padding: var(--space-4) var(--space-4) 0;
	}
	h1 {
		margin: 0;
		font-size: 1.5rem;
		color: var(--color-primary);
	}
	p {
		margin: var(--space-3) 0;
	}
	a:not(.knopf) {
		color: var(--color-link);
	}
	.knopf {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		background: var(--color-primary);
		border-color: var(--color-primary);
		color: var(--color-on-primary);
		font-weight: 700;
		text-decoration: none;
	}
	.kopf {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: var(--space-4);
	}
	button {
		min-height: 2.75rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.stuecke li {
		display: flex;
		align-items: start;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
		padding: var(--space-3);
		border-radius: var(--radius);
		background: var(--color-surface);
	}
	.wort {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.wort p {
		display: -webkit-box;
		margin: 0;
		overflow: hidden;
		white-space: pre-line;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
	}
	small {
		display: block;
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.weg {
		flex: none;
		width: 2.75rem;
		padding: 0;
		font-size: 1.4rem;
		line-height: 1;
	}
	.fotos {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
		gap: var(--space-2);
	}
	.fotos li {
		position: relative;
	}
	.fotos img {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: var(--radius);
		background: var(--color-surface);
	}
	.fotos .weg {
		position: absolute;
		top: var(--space-1);
		right: var(--space-1);
	}
	.klein {
		color: var(--color-muted);
		font-size: 0.95rem;
	}
	.klein:empty {
		display: none;
	}
	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-5);
		margin: var(--space-4) 0 var(--space-2);
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		font-weight: 700;
	}
	fieldset label,
	.ziele label {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 2.75rem;
	}
	input[type='radio'] {
		flex: none;
		width: 1.25rem;
		min-height: 0;
		height: 1.25rem;
		margin: 0;
		accent-color: var(--color-primary);
	}
	.ziele {
		margin-top: var(--space-2);
	}
	.ziele label {
		padding: var(--space-2) var(--space-1);
		border-bottom: 1px solid var(--color-border);
		overflow-wrap: anywhere;
	}
	.ziele label:has(:checked) {
		background: var(--color-surface);
		font-weight: 700;
	}
	.ziele small {
		font-weight: 400;
	}
	.fuss {
		position: sticky;
		bottom: 0;
		margin-top: var(--space-4);
		padding: var(--space-3) 0 var(--space-4);
		background: var(--color-bg);
	}
	.fuss p {
		margin: 0 0 var(--space-2);
	}
	.fuss button {
		width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
