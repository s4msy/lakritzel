<script lang="ts">
	import { absenderMerken, empfaengerMerken } from '#lib/adressen.ts';
	import { api } from '#lib/api.ts';
	import { buch } from '#lib/buch.svelte.ts';
	import { feldwerte, kopfSetzen, schriftSetzen, schriftVon, vorlageVon, type Feldwert } from '#lib/kopfbereich.ts';
	import { GRUPPEN, schriftDerVorlage, schriftMit, SCHRIFTEN } from '#lib/schriften.ts';
	import type { Adresse, Vorlage } from '#lib/typen.ts';
	import { umgebung } from '#lib/umgebung.ts';
	import Adressbuch from './Adressbuch.svelte';
	import Adressfrage from './Adressfrage.svelte';
	import Adresswahl from './Adresswahl.svelte';

	let { beiUebernahme }: { beiUebernahme: (text: string) => void } = $props();

	let dialog: HTMLDialogElement;
	let zipfeld = $state<HTMLInputElement>();
	let liste = $state<Vorlage[]>([]);
	let text = '';
	let gewaehlt = $state('standard');
	let werte = $state<Record<string, Feldwert>>({});
	/** Null: die Schrift der Vorlage */
	let schrift = $state<string | null>(null);
	let schriftMerken = $state(false);
	let kaputt = $state(false);
	let fehlt = $state<string | null>(null);
	let adresse = $state('');
	let arbeitet = $state<string | null>(null);
	let fehler = $state<string | null>(null);
	let meldung = $state<string | null>(null);

	let adressbuch: Adressbuch;
	let frage: Adressfrage;
	/** Eintrag im Adressbuch, aus dem der Empfänger stammt */
	let herkunft: string | null = null;

	const vorlage = $derived(liste.find((v) => v.id === gewaehlt));
	const vorgabe = $derived(schriftDerVorlage(gewaehlt));
	const schriftart = $derived(schriftMit(schrift) ?? vorgabe);
	const gemerkt = $derived(schriftart !== null && buch.daten.schrift === schriftart.id);

	function schriftWaehlen(id: string | null) {
		schrift = id;
		schriftMerken = gemerkt;
	}

	/** Öffnet die Auswahl für den aktuellen Text der Notiz. */
	export async function oeffnen(notiztext: string) {
		text = notiztext;
		fehler = meldung = fehlt = null;
		werte = {};
		herkunft = null;
		schriftWaehlen(schriftMit(schriftVon(text))?.id ?? null);
		dialog.showModal();
		try {
			[liste] = await Promise.all([api.vorlagen(), buch.laden()]);
		} catch (e) {
			fehler = (e as Error).message;
			return;
		}
		schriftMerken = gemerkt;
		const id = vorlageVon(text);
		if (!liste.some((v) => v.id === id)) fehlt = id;
		waehle(fehlt ? 'standard' : id);
	}

	function waehle(id: string) {
		gewaehlt = id;
		schriftMerken = gemerkt;
		const neu = feldwerte(text, liste.find((v) => v.id === id)?.felder ?? []);
		kaputt = neu === null;
		// Schon Eingetipptes bleibt, wenn die andere Vorlage dasselbe Feld kennt.
		werte = { ...neu, ...Object.fromEntries(Object.entries(werte).filter(([k, v]) => v !== '' && v !== false && neu && k in neu)) };
		if (id !== vorlageVon(text)) absenderEinsetzen();
	}

	const kennt = (name: string) => !!vorlage?.felder.some((f) => f.name === name);
	const wert = (name: string) => String(werte[name] ?? '');

	/** Wird die Notiz gerade erst zum Brief, steht der eigene Absender schon da. */
	function absenderEinsetzen() {
		const a = buch.daten.absender;
		if (!a || !kennt('absender') || wert('absender') || wert('absenderadresse')) return;
		const angaben = { absender: a.name, absenderadresse: a.anschrift, telefon: a.telefon, email: a.email, ort: a.ort, gruss: a.gruss };
		for (const [k, v] of Object.entries(angaben)) if (v && kennt(k)) werte[k] = v;
	}

	function empfaengerWaehlen(a: Adresse) {
		werte.empfaenger = a.anschrift;
		herkunft = a.id;
		const feld = vorlage?.felder.find((f) => f.name === 'anrede');
		if (feld) werte.anrede = a.anrede || (feld.vorgabe ?? '');
	}

	/** Nur was in diesem Formular neu eingegeben wurde, ist eine Frage wert. */
	function zuMerken() {
		const vorher = feldwerte(text, vorlage!.felder) ?? {};
		const neu = (...namen: string[]) => namen.some((n) => kennt(n) && wert(n).trim() !== String(vorher[n] ?? '').trim());
		return [
			...(neu('empfaenger') ? empfaengerMerken(buch.daten, wert('empfaenger'), wert('anrede'), herkunft) : []),
			...(neu('absender', 'absenderadresse', 'telefon', 'email')
				? absenderMerken(buch.daten, { name: wert('absender'), anschrift: wert('absenderadresse'), telefon: wert('telefon'), email: wert('email'), ort: wert('ort') })
				: [])
		];
	}

	async function uebernehmen(e: SubmitEvent) {
		e.preventDefault();
		if (!vorlage || kaputt) return;
		const merken = zuMerken();
		if (schriftMerken !== gemerkt) {
			try {
				await buch.schrift(schriftMerken ? schriftart!.id : null);
			} catch (e) {
				fehler = (e as Error).message;
				return;
			}
		}
		const neu = kopfSetzen(text, vorlage.id, vorlage.felder, $state.snapshot(werte));
		beiUebernahme(schriftSetzen(neu, schriftart === vorgabe ? null : schriftart!.id));
		dialog.close();
		frage.fragen(merken);
	}

	async function installiere(was: string, lauf: () => Promise<{ id: string }>) {
		fehler = meldung = null;
		arbeitet = was;
		try {
			const { id } = await lauf();
			liste = await api.vorlagen();
			waehle(id);
			fehlt = null;
			adresse = '';
			meldung = `„${vorlage?.name}“ ist installiert und ausgewählt.`;
		} catch (e) {
			fehler = (e as Error).message;
		} finally {
			arbeitet = null;
			zipfeld!.value = '';
		}
	}

	async function entfernen(v: Vorlage) {
		fehler = meldung = null;
		try {
			await api.vorlageEntfernen(v.id);
			liste = await api.vorlagen();
			waehle('standard');
			meldung = `„${v.name}“ ist entfernt.`;
		} catch (e) {
			fehler = (e as Error).message;
		}
	}
</script>

{#snippet schriftkarte(id: string | null, name: string, hinweis: string, familie?: string)}
	<label class="schrift">
		<input type="radio" name="schrift" checked={id === (schriftart?.id ?? null)} onchange={() => schriftWaehlen(id)} />
		<span class="probe" style:font-family={familie}>{name}</span>
		<small>{hinweis}{id && id === vorgabe?.id ? ' · Standard dieser Vorlage' : ''}</small>
	</label>
{/snippet}

<dialog bind:this={dialog} aria-labelledby="vorlagentitel">
	<h2 id="vorlagentitel">Vorlage und Schrift</h2>
	{#if kaputt}
		<p class="fehler" role="alert">Der Kopfbereich dieser Notiz enthält einen Tippfehler. Bitte erst im Text zwischen den beiden „---“ korrigieren.</p>
	{/if}
	{#if fehlt}
		<p class="fehler" role="alert">Diese Notiz nutzt die Vorlage „{fehlt}“, die hier nicht installiert ist.</p>
	{/if}

	<form id="vorlagenform" onsubmit={uebernehmen}>
		<fieldset class="karten">
			<legend class="versteckt">Vorlage wählen</legend>
			{#each liste as v (v.id)}
				<label class="karte">
					<input type="radio" name="vorlage" value={v.id} checked={v.id === gewaehlt} onchange={() => waehle(v.id)} />
					{#if v.bild}
						<img src={api.vorschau(v.id)} alt="" />
					{:else}
						<span class="ohnebild" aria-hidden="true">Aa</span>
					{/if}
					<span class="name">{v.name}</span>
				</label>
			{/each}
		</fieldset>

		{#if vorlage}
			<div class="info">
				<p>{vorlage.beschreibung}</p>
				{#if vorlage.git}
					<p class="klein">Von {vorlage.git.url}, Stand {vorlage.git.commit.slice(0, 7)}</p>
				{:else if vorlage.quelle}
					<p class="klein">{vorlage.quelle}</p>
				{/if}
				{#if !vorlage.eingebaut && !umgebung.app}
					<div class="reihe">
						{#if vorlage.git}
							<button type="button" disabled={!!arbeitet} onclick={() => installiere('git', () => api.vorlageAusGit(vorlage!.git!.url))}>Aktualisieren</button>
						{/if}
						<button type="button" disabled={!!arbeitet} onclick={() => entfernen(vorlage!)}>Entfernen</button>
					</div>
				{/if}
			</div>
			<details class="schriften">
				<summary>Schrift: <span style:font-family={schriftart?.familie}>{schriftart?.name ?? 'die der Vorlage'}</span></summary>
				{#if !vorgabe}
					{@render schriftkarte(null, 'Schrift der Vorlage', 'Was die Vorlage selbst mitbringt')}
				{/if}
				{#each GRUPPEN as [gruppe, titel] (gruppe)}
					<fieldset>
						<legend>{titel}</legend>
						{#each SCHRIFTEN.filter((s) => s.gruppe === gruppe) as s (s.id)}
							{@render schriftkarte(s.id, s.name, s.hinweis, s.familie)}
						{/each}
					</fieldset>
				{/each}
				{#if schriftart}
					<label class="ja">
						<input type="checkbox" bind:checked={schriftMerken} />
						Auch für neue Notizen verwenden
					</label>
				{/if}
				<p class="klein">Gilt für das PDF und das Blatt. Formeln und Code behalten ihre Schrift.</p>
			</details>
			<div class="felder">
				{#each vorlage.felder as f (`${vorlage.id}/${f.name}`)}
					{#if f.art === 'ja'}
						<label class="ja">
							<input type="checkbox" checked={werte[f.name] === true} onchange={(e) => (werte[f.name] = e.currentTarget.checked)} />
							{f.titel}
						</label>
					{:else}
						<div class={['feld', { breit: f.art === 'zeilen' }]}>
							<label for="feld-{f.name}">{f.titel}</label>
							{#if f.art === 'zeilen'}
								{#if f.name === 'empfaenger'}<Adresswahl anschrift={wert('empfaenger')} beiWahl={empfaengerWaehlen} beiBuch={() => adressbuch.oeffnen()} />{/if}
								<textarea id="feld-{f.name}" rows="3" value={String(werte[f.name] ?? '')} oninput={(e) => (werte[f.name] = e.currentTarget.value)}></textarea>
							{:else if f.art === 'auswahl'}
								<select id="feld-{f.name}" value={String(werte[f.name] ?? '')} onchange={(e) => (werte[f.name] = e.currentTarget.value)}>
									<option value="">Keine Angabe</option>
									{#each f.auswahl ?? [] as a (a)}<option>{a}</option>{/each}
								</select>
							{:else}
								<input id="feld-{f.name}" value={String(werte[f.name] ?? '')} oninput={(e) => (werte[f.name] = e.currentTarget.value)} autocomplete="off" />
							{/if}
							{#if f.hinweis}<small>{f.hinweis}</small>{/if}
						</div>
					{/if}
				{/each}
			</div>
		{/if}
	</form>

	{#if umgebung.app}<p class="klein">Weitere Vorlagen installierst du im Browser auf deinem Lakritzel-Server.</p>{:else}
	<details>
		<summary>Weitere Vorlage installieren</summary>
		<p>Ein ZIP oder ein öffentliches Git-Repo mit einer Pandoc-Vorlage. LaTeX läuft abgeschottet, eine fremde Vorlage sieht also nur die Notiz, die du mit ihr setzt.</p>
		<form class="reihe" onsubmit={(e) => (e.preventDefault(), installiere('git', () => api.vorlageAusGit(adresse)))}>
			<input type="url" aria-label="Git-Adresse" placeholder="https://github.com/…/…" bind:value={adresse} required />
			<button disabled={!!arbeitet}>{arbeitet === 'git' ? 'Holt …' : 'Holen'}</button>
		</form>
		<input class="versteckt" type="file" accept=".zip" tabindex="-1" aria-hidden="true" bind:this={zipfeld}
			onchange={() => zipfeld?.files?.[0] && installiere('zip', () => api.vorlageAusZip(zipfeld!.files![0]))} />
		<button type="button" disabled={!!arbeitet} onclick={() => zipfeld?.click()}>{arbeitet === 'zip' ? 'Installiert …' : 'ZIP auswählen'}</button>
	</details>
	{/if}

	{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
	{#if meldung}<p role="status">{meldung}</p>{/if}
	<div class="knoepfe">
		<button type="button" onclick={() => dialog.close()}>Abbrechen</button>
		<button class="haupt" form="vorlagenform" disabled={!vorlage || kaputt}>Übernehmen</button>
	</div>
</dialog>
<Adressbuch bind:this={adressbuch} />
<Adressfrage bind:this={frage} />

<style>
	dialog {
		width: min(46rem, calc(100vw - 1.5rem));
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
		margin: 0 0 var(--space-4);
		font-size: 1.3rem;
	}
	.karten {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		border: 0;
	}
	.karte {
		position: relative;
		display: grid;
		gap: var(--space-2);
		width: 8.5rem;
		padding: var(--space-2);
		border: 2px solid var(--color-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.karte:has(:checked) {
		border-color: var(--color-primary);
		background: var(--color-surface);
	}
	.karte:has(:focus-visible) {
		outline: 3px solid var(--color-link);
		outline-offset: 2px;
	}
	.karte input {
		position: absolute;
		opacity: 0;
	}
	.karte img,
	.ohnebild {
		width: 100%;
		aspect-ratio: 210 / 297;
		object-fit: cover;
		border: 1px solid var(--color-border);
		background: #fff;
	}
	.ohnebild {
		display: grid;
		place-items: center;
		font-size: 2rem;
		color: #6d5c4b;
	}
	.name {
		text-align: center;
		overflow-wrap: anywhere;
	}
	.karte:has(:checked) .name {
		font-weight: 700;
	}
	.schriften {
		margin-top: var(--space-4);
		border-bottom: 1px solid var(--color-border);
	}
	.schriften fieldset {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(9.5rem, 100%), 1fr));
		gap: var(--space-2);
		margin: var(--space-3) 0 0;
		padding: 0;
		border: 0;
	}
	.schriften legend {
		margin-bottom: var(--space-1);
		padding: 0;
		color: var(--color-muted);
	}
	.schriften summary span,
	.probe {
		font-size: 1.2rem;
	}
	.schrift {
		position: relative;
		display: grid;
		align-content: center;
		padding: var(--space-2) var(--space-3);
		border: 2px solid var(--color-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.schrift input {
		position: absolute;
		opacity: 0;
	}
	.schrift:has(:checked) {
		border-color: var(--color-primary);
		background: var(--color-surface);
	}
	.schrift:has(:focus-visible) {
		outline: 3px solid var(--color-link);
		outline-offset: 2px;
	}
	.info p {
		margin: var(--space-3) 0 0;
	}
	.klein,
	small {
		color: var(--color-muted);
		font-size: 0.9rem;
		overflow-wrap: anywhere;
	}
	.felder {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
		gap: var(--space-3) var(--space-4);
		margin: var(--space-4) 0;
	}
	.feld {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	.ja {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 2.75rem;
	}
	.ja input {
		width: 1.25rem;
		height: 1.25rem;
		accent-color: var(--color-primary);
	}
	textarea,
	select {
		width: 100%;
		min-height: 2.75rem;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-muted);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: inherit;
		font: inherit;
	}
	details {
		padding: var(--space-3) 0;
		border-top: 1px solid var(--color-border);
	}
	summary {
		cursor: pointer;
	}
	.reihe {
		display: flex;
		gap: var(--space-2);
		margin: var(--space-3) 0;
	}
	.versteckt {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.knoepfe {
		position: sticky;
		bottom: 0;
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		padding: var(--space-3) 0 var(--space-4);
		background: var(--color-bg);
	}
	@media (max-width: 800px), (max-width: 960px) and (max-height: 500px) and (pointer: coarse) {
		dialog {
			padding: var(--space-4) var(--space-4) 0;
		}
		.karte {
			width: calc(33% - var(--space-2));
			min-width: 5.5rem;
		}
	}
</style>
