<script lang="ts">
	import { api } from '#lib/api.ts';
	import { RECHTE } from '#lib/constants.ts';
	import type { Freigabe, Recht } from '#lib/typen.ts';
	import { umgebung } from '#lib/umgebung.ts';
	import { datum, zeitpunkt } from '#lib/zeit.ts';

	let {
		beiAenderung,
		beiVorschlag
	}: {
		/** Links sind dazugekommen oder weggefallen. */
		beiAenderung: () => void;
		beiVorschlag: (id: string, nr: number) => void;
	} = $props();

	const ERKLAERT: Record<Recht, string> = {
		schreiben: 'Gäste schlagen Änderungen vor, du nimmst sie an oder lehnst sie ab.',
		lesen: 'Gäste sehen immer den aktuellen Stand.',
		praesentieren: 'Gäste sehen die Folien, ohne deine Sprechernotizen.'
	};

	let dialog: HTMLDialogElement;
	let pfad = $state('');
	let folien = $state(false);
	let liste = $state<Freigabe[] | null>(null);
	let recht = $state<Recht>('schreiben');
	let tage = $state('30');
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);
	let kopiert = $state<string | null>(null);
	/** Link, dessen Ende noch einmal bestätigt werden muss */
	let ende = $state<string | null>(null);

	const wartend = $derived((liste ?? []).flatMap((f) => f.gaeste.filter((g) => g.offen).map((g) => ({ ...g, id: f.id }))));
	const adresse = (f: Freigabe) => `${umgebung.server()}/teilen#${f.token}`;

	/** Öffnet den Dialog für eine Notiz. `istPraesentation`: Es gibt Folien zu zeigen. */
	export async function oeffnen(notiz: string, istPraesentation: boolean) {
		pfad = notiz;
		folien = istPraesentation;
		if (!folien && recht === 'praesentieren') recht = 'schreiben';
		liste = null;
		fehler = kopiert = ende = null;
		if (!dialog.open) dialog.showModal();
		await tue(async () => void (liste = await api.freigaben(notiz)));
	}

	async function tue(was: () => Promise<void>) {
		fehler = null;
		laeuft = true;
		try {
			await was();
		} catch (e) {
			fehler = (e as Error).message;
		} finally {
			laeuft = false;
		}
	}

	const anlegen = (e: SubmitEvent) => {
		e.preventDefault();
		void tue(async () => {
			liste = await api.freigeben(pfad, recht, tage ? Number(tage) : null);
			await kopieren(liste.at(-1)!);
			beiAenderung();
		});
	};

	const beenden = (f: Freigabe) => {
		if (ende !== f.id) return void (ende = f.id);
		void tue(async () => {
			await api.freigabeBeenden(f.id);
			liste = await api.freigaben(pfad);
			ende = null;
			beiAenderung();
		});
	};

	async function kopieren(f: Freigabe) {
		try {
			await umgebung.kopieren(adresse(f));
			kopiert = f.id;
		} catch {
			// Ohne HTTPS gibt es keine Zwischenablage. Die Adresse steht zum Markieren daneben.
			kopiert = null;
		}
	}
</script>

<dialog bind:this={dialog} aria-labelledby="teilentitel">
	<h2 id="teilentitel">„{pfad.slice(pfad.lastIndexOf('/') + 1).replace(/\.md$/i, '')}“ teilen</h2>

	{#if wartend.length}
		<section class="wartend">
			{#each wartend as g (`${g.id} ${g.nr}`)}
				<p>
					<span><strong>{g.name}</strong> schlägt Änderungen vor, {zeitpunkt(g.gesendet)}</span>
					<button
						class="haupt"
						onclick={() => {
							dialog.close();
							beiVorschlag(g.id, g.nr);
						}}>Ansehen</button
					>
				</p>
			{/each}
		</section>
	{/if}

	{#if liste?.length}
		<ul>
			{#each liste as f (f.id)}
				<li>
					<span class="art">
						<strong>{RECHTE[f.recht]}</strong>
						{f.bis === null ? 'unbegrenzt' : f.abgelaufen ? 'abgelaufen' : `bis ${datum(f.bis)}`}
					</span>
					<input readonly value={adresse(f)} aria-label="Adresse des Links" onfocus={(e) => e.currentTarget.select()} />
					<span class="knoepfe">
						<button onclick={() => kopieren(f)} disabled={f.abgelaufen}>{kopiert === f.id ? 'Kopiert ✓' : 'Kopieren'}</button>
						<button class={{ warnung: ende === f.id }} disabled={laeuft} onclick={() => beenden(f)}>{ende === f.id ? 'Wirklich beenden?' : 'Beenden'}</button>
					</span>
					{#if ende === f.id}
						<small>Der Link funktioniert dann nicht mehr.{#if f.gaeste.some((g) => g.offen)} Offene Vorschläge gehen verloren.{/if}</small>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<form onsubmit={anlegen}>
		<fieldset>
			<legend>Neuer Link</legend>
			{#each Object.entries(RECHTE).filter(([r]) => folien || r !== 'praesentieren') as [wert, label] (wert)}
				<label class="wahl">
					<input type="radio" name="recht" value={wert} bind:group={recht} />
					<span>{label}<small>{ERKLAERT[wert as Recht]}</small></span>
				</label>
			{/each}
		</fieldset>
		<label class="dauer">
			Gültig
			<select bind:value={tage}>
				<option value="1">1 Tag</option>
				<option value="7">7 Tage</option>
				<option value="30">30 Tage</option>
				<option value="365">1 Jahr</option>
				<option value="">unbegrenzt</option>
			</select>
		</label>
		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<p class="klein">Wer den Link kennt, kommt ohne Anmeldung an diese eine Notiz und ihre Bilder.</p>
		<div class="knoepfe rechts">
			<button type="button" onclick={() => dialog.close()}>Schließen</button>
			<button class="haupt" disabled={laeuft}>Link erstellen</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		width: min(34rem, calc(100vw - 1.5rem));
		max-height: calc(100dvh - 2rem);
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
		margin: 0 0 var(--space-4);
		font-size: 1.3rem;
		overflow-wrap: anywhere;
	}
	.wartend {
		margin-bottom: var(--space-4);
		padding: var(--space-1) var(--space-3);
		border-radius: var(--radius);
		background: var(--color-surface);
	}
	.wartend p {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		margin: var(--space-2) 0;
		overflow-wrap: anywhere;
	}
	ul {
		list-style: none;
		margin: 0 0 var(--space-4);
		padding: 0;
	}
	li {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3) 0;
		border-bottom: 1px solid var(--color-border);
	}
	.art strong {
		margin-right: var(--space-2);
	}
	li input {
		color: var(--color-muted);
		text-overflow: ellipsis;
	}
	.knoepfe {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.rechts {
		justify-content: flex-end;
		margin-top: var(--space-4);
	}
	.warnung {
		border-color: var(--color-danger);
		color: var(--color-danger);
	}
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		font-weight: 700;
	}
	.wahl {
		display: flex;
		gap: var(--space-3);
		padding: var(--space-2) 0;
		cursor: pointer;
	}
	.wahl input {
		flex: none;
		width: 1.2rem;
		min-height: 0;
		height: 1.2rem;
		margin: 0.15rem 0 0;
		accent-color: var(--color-primary);
	}
	small {
		display: block;
		color: var(--color-muted);
		font-size: 0.9rem;
	}
	.dauer {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		margin-top: var(--space-2);
	}
	select {
		min-height: 2.5rem;
		padding: 0 var(--space-2);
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
</style>
