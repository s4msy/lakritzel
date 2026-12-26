<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, ohneVerbindung } from '#lib/api.ts';
	import { aufbereiten } from '#lib/bild.ts';
	import type { Ansicht } from '#lib/constants.ts';
	import { adresse } from '#lib/kritzeln/ansichten.ts';
	import type { Fund } from '#lib/suche.ts';
	import type { Vergleich } from '#lib/vergleich.ts';
	import { notizZiel, ohneEndung } from '#lib/verknuepfung.ts';
	import { Zoom } from '#lib/zoom.svelte.ts';
	import type { Auftrag, Lage, Tabellenbefehl } from '#lib/kritzeln/befehle.ts';
	import { verweisZu, type Dialogart } from '#lib/kritzeln/dialog.ts';
	import Angaben from './Angaben.svelte';
	import Editor from './Editor.svelte';
	import Einfuegen from './Einfuegen.svelte';
	import Kritzeln from './Kritzeln.svelte';
	import Werkzeugleiste from './Werkzeugleiste.svelte';

	let {
		pfad,
		dunkel,
		ansicht,
		notizen,
		praesentation,
		gast = null,
		vergleich = null,
		beiPraesentation,
		beiVorlage,
		beiAenderung,
		beiSpeichern
	}: {
		pfad: string;
		dunkel: boolean;
		ansicht: Ansicht;
		notizen: string[];
		praesentation: boolean;
		/** Bei Gästen: Anfang der Adresse für Bilder. Sie können keine hochladen und keine anderen Notizen öffnen. */
		gast?: string | null;
		vergleich?: Vergleich | null;
		beiPraesentation: () => void;
		/** Öffnet das Formular der Vorlage, beim Brief für Anschrift und Gruß. */
		beiVorlage?: () => void;
		beiAenderung: (text: string) => void;
		beiSpeichern: () => void;
	} = $props();

	const dateien = $derived(gast ?? '/files/');

	const zooms = { kritzeln: new Zoom('kritzeln'), beides: new Zoom('beides') };
	/** Folien haben kein Blatt. */
	const zoom = $derived(ansicht === 'text' || praesentation ? null : zooms[ansicht]);

	let editor: Editor;
	let kritzeln: Kritzeln;
	let einfuegen: Einfuegen;
	let angaben: Angaben;
	let lage = $state.raw<Lage | null>(null);
	let zuletzt = $state<'text' | 'kritzeln'>('kritzeln');
	const aktiv = $derived(ansicht === 'beides' ? zuletzt : ansicht);

	/* Markdown ist die Quelle. Was in einer Fläche geschrieben wird, zieht die andere nach. */
	let text = '';
	let offen = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function ausText(neu: string) {
		weitergeschrieben();
		text = neu;
		offen = true;
		clearTimeout(timer);
		if (ansicht !== 'text') timer = setTimeout(nachziehen, 150);
		beiAenderung(neu);
	}

	function nachziehen() {
		clearTimeout(timer);
		if (!offen) return;
		offen = false;
		kritzeln.aktualisieren(text);
	}

	function ausKritzeln(neu: string) {
		weitergeschrieben();
		text = neu;
		editor.aktualisieren(neu);
		beiAenderung(neu);
	}

	$effect(() => {
		if (ansicht !== 'text') nachziehen();
	});
	$effect(() => () => clearTimeout(timer));

	/* Beide Seiten rollen gemeinsam. Es führt die Seite, die zuletzt bedient wurde, sonst schöben sie sich gegenseitig an. */
	let fuehrt: 'text' | 'kritzeln' = 'kritzeln';
	let oben = 0;

	function gerollt(seite: typeof fuehrt, zeile: number) {
		if (ansicht === 'beides' && seite !== fuehrt) return;
		oben = zeile;
		if (ansicht === 'beides') (seite === 'text' ? kritzeln : editor).zeige(zeile);
	}

	let nichtRollen = () => {};

	// Beim Wechsel der Ansicht bleibt die Stelle im Text stehen.
	$effect(() => {
		void ansicht;
		const stelle = oben;
		const rolle = () => {
			editor.zeige(stelle);
			kritzeln.zeige(stelle);
		};
		const bild = requestAnimationFrame(rolle);
		// Eine eben noch verborgene Seite misst ihre Zeilen erst nach dem Einblenden.
		const spaeter = setTimeout(rolle, 120);
		nichtRollen = () => {
			cancelAnimationFrame(bild);
			clearTimeout(spaeter);
		};
		return nichtRollen;
	});

	/** Merkt sich, auf welcher Seite gerade gearbeitet wird. */
	function bedient(seite: typeof fuehrt) {
		const merke = () => (fuehrt = seite);
		return (el: HTMLElement) => {
			const arten = ['wheel', 'pointerdown', 'pointerenter', 'touchstart', 'keydown', 'focusin'];
			for (const art of arten) el.addEventListener(art, merke, { capture: true, passive: true });
			return () => arten.forEach((art) => el.removeEventListener(art, merke, { capture: true }));
		};
	}

	/** Zeigt eine andere Notiz. */
	export function laden(neu: string) {
		clearTimeout(timer);
		offen = false;
		text = neu;
		oben = 0;
		editor.laden(neu);
		kritzeln.laden(neu);
	}

	/** Übernimmt eine neuere Fassung derselben Notiz. */
	export function aktualisieren(neu: string) {
		clearTimeout(timer);
		offen = false;
		text = neu;
		editor.aktualisieren(neu);
		kritzeln.aktualisieren(neu);
	}

	let gefunden = false;

	/** Hebt Suchtreffer hervor und rollt dorthin. Null hebt nichts mehr hervor. */
	export function finde(fund: Fund | null) {
		if (!fund && !gefunden) return;
		gefunden = !!fund;
		if (fund) {
			nachziehen();
			nichtRollen();
		}
		// Nebeneinander führt eine Seite, die andere rollt mit.
		fuehrt = 'kritzeln';
		editor.finde(fund);
		kritzeln.finde(fund);
	}

	/** Wer schreibt, hat gefunden, was er suchte. */
	function weitergeschrieben() {
		// Der Editor steckt hier noch mitten in seiner Änderung.
		if (gefunden) queueMicrotask(() => finde(null));
	}

	function kopfUebernehmen(neu: string) {
		if (neu === text) return;
		aktualisieren(neu);
		beiAenderung(neu);
	}

	function auftrag(a: Auftrag) {
		(aktiv === 'text' ? editor : kritzeln).fuehreAus(a);
	}

	/* Bilder: auswählen, hineinziehen oder einfügen. Sie landen im Notiz-Repo, im Text steht der Verweis. */
	let auswahlfeld: HTMLInputElement;
	let laedt = $state(0);
	let meldung = $state<string | null>(null);

	async function hochladen(dateien: File[]) {
		const notiz = pfad;
		const seite = aktiv === 'text' ? editor : kritzeln;
		meldung = null;
		if (gast !== null) {
			meldung = 'In geteilten Notizen lassen sich keine Bilder einfügen.';
			return;
		}
		laedt += dateien.length;
		for (const datei of dateien) {
			try {
				if (!datei.type.startsWith('image/')) throw new Error(`„${datei.name}“ ist kein Bild.`);
				const { pfad: bild } = await api.bildHochladen(await aufbereiten(datei));
				if (notiz !== pfad) throw new Error(`Du hast die Notiz gewechselt. Das Bild liegt unter „${bild}“, ist aber nirgends eingefügt.`);
				seite.fuehreAus({ art: 'bild', ziel: verweisZu(notiz, bild), text: seite === kritzeln ? (lage?.bild?.text ?? '') : '' });
			} catch (e) {
				meldung = ohneVerbindung(e) ? 'Bilder lassen sich erst wieder mit Netz einfügen.' : (e as Error).message;
			} finally {
				laedt--;
			}
		}
	}

	function dialog(art: Dialogart) {
		const l = aktiv === 'text' ? null : lage;
		const auswahl = l ? l.auswahl : editor.auswahl();
		if (art === 'verweis') einfuegen.oeffnen({ art, neu: !l?.verweis, ziel: l?.verweis?.ziel, text: l?.verweis?.text ?? auswahl });
		else if (art === 'bild') auswahlfeld.click();
		else if (l?.quelle?.was === art) einfuegen.oeffnen({ art, neu: false, quelle: l.quelle.quelle, gross: l.quelle.gross });
		else einfuegen.oeffnen({ art, neu: true, quelle: auswahl || undefined });
	}

	function bearbeiten() {
		if (lage?.bild) einfuegen.oeffnen({ art: 'bild', neu: false, ...lage.bild });
		else if (lage?.quelle) dialog(lage.quelle.was);
	}

	function oeffne({ url, notiz }: { url: string; notiz: boolean }) {
		if (notiz && gast !== null) meldung = 'Dieser Link führt zu einer Notiz, die nicht geteilt ist.';
		else if (notiz) void goto(url);
		else window.open(url, '_blank', 'noopener,noreferrer');
	}

	const TABELLE: [Tabellenbefehl, string][] = [
		['zeileDavor', 'Zeile darüber'], ['zeileDanach', 'Zeile darunter'], ['spalteDavor', 'Spalte links'], ['spalteDanach', 'Spalte rechts'],
		['links', 'Linksbündig'], ['mitte', 'Zentriert'], ['rechts', 'Rechtsbündig'],
		['zeileWeg', 'Zeile löschen'], ['spalteWeg', 'Spalte löschen'], ['tabelleWeg', 'Tabelle löschen']
	];
</script>

<div class="rahmen">
	<Werkzeugleiste lage={aktiv === 'text' ? null : lage} beiAuftrag={auftrag} beiDialog={dialog} {praesentation} {beiPraesentation} {zoom} bilder={gast === null} beiAngaben={() => angaben.oeffnen(text)} />
	<div class="flaeche {ansicht}">
		<section class="links" aria-label="Markdown" {@attach bedient('text')}>
			<Editor
				bind:this={editor}
				{pfad}
				{notizen}
				{vergleich}
				beiAenderung={ausText}
				{beiSpeichern}
				beiScroll={(z) => gerollt('text', z)}
				beiFokus={() => (zuletzt = 'text')}
				beiBildern={hochladen}
			/>
		</section>
		<section class="rechts" aria-label="Kritzeln" {@attach bedient('kritzeln')}>
			<Kritzeln
				bind:this={kritzeln}
				{notizen}
				{dateien}
				{zoom}
				{beiVorlage}
				{vergleich}
				{pfad}
				{dunkel}
				beiAenderung={ausKritzeln}
				beiLage={(l) => (lage = l)}
				{beiSpeichern}
				beiVerweis={() => dialog('verweis')}
				beiBearbeiten={bearbeiten}
				beiOeffnen={oeffne}
				beiBildern={hochladen}
				beiAngaben={() => angaben.oeffnen(text)}
				beiScroll={(z) => gerollt('kritzeln', z)}
				beiFokus={() => {
					nachziehen();
					zuletzt = 'kritzeln';
				}}
			/>
		</section>
	</div>
	<input
		type="file"
		accept="image/*"
		multiple
		hidden
		bind:this={auswahlfeld}
		onchange={() => {
			void hochladen([...(auswahlfeld.files ?? [])]);
			auswahlfeld.value = '';
		}}
	/>
	{#if laedt}<div class="kontext" role="status">{laedt === 1 ? 'Das Bild wird' : `${laedt} Bilder werden`} hochgeladen …</div>{/if}
	{#if meldung}
		<div class="kontext" role="alert">
			<span class="fehler">{meldung}</span>
			<button type="button" onclick={() => (meldung = null)}>Schließen</button>
		</div>
	{/if}
	<!-- Unten, damit der Text beim Betreten einer Tabelle nicht springt -->
	{#if aktiv !== 'text' && lage && (lage.tabelle || lage.verweis || lage.quelle || lage.bild || lage.sprache !== null)}
		<div class="kontext" role="toolbar" aria-label="Werkzeuge zur Auswahl">
			{#if lage.verweis}
				{const notiz = $derived(notizZiel(pfad, lage.verweis.ziel))}
				<span class="ziel" title={lage.verweis.ziel}>{notiz ? ohneEndung(notiz) : lage.verweis.ziel}</span>
				<button type="button" onclick={() => oeffne(adresse(pfad, lage!.verweis!.ziel, dateien))}>Öffnen</button>
				<button type="button" onclick={() => dialog('verweis')}>Ändern</button>
				<button type="button" onclick={() => auftrag({ art: 'verweisWeg' })}>Link entfernen</button>
			{/if}
			{#if lage.quelle || lage.bild}
				{#if lage.bild && gast === null}<button type="button" onclick={() => dialog('bild')}>Austauschen</button>{/if}
				<button type="button" onclick={bearbeiten}>{lage.bild ? 'Beschreibung' : lage.quelle!.was === 'formel' ? 'Formel' : lage.quelle!.was === 'diagramm' ? 'Diagramm' : 'Quelltext'} bearbeiten</button>
			{/if}
			{#if lage.bild}
				<div class="breite" role="group" aria-label="Breite des Bildes">
					<span>Breite</span>
					{#each ['25%', '50%', '75%', '100%', ''] as wert (wert)}
						<button type="button" aria-pressed={lage.bild.breite === wert} onclick={() => auftrag({ art: 'breite', wert })}>{wert.replace('%', ' %') || 'Original'}</button>
					{/each}
				</div>
			{/if}
			{#if lage.sprache !== null}
				<label>Sprache <input value={lage.sprache} placeholder="z. B. python" autocomplete="off" onchange={(e) => auftrag({ art: 'sprache', wert: e.currentTarget.value })} /></label>
			{/if}
			{#if lage.tabelle}
				{#each TABELLE as [wert, name] (wert)}
					<button type="button" onmousedown={(e) => e.preventDefault()} onclick={() => auftrag({ art: 'tabellenbefehl', wert })}>{name}</button>
				{/each}
			{/if}
		</div>
	{/if}
</div>
<Angaben bind:this={angaben} beiUebernahme={kopfUebernehmen} />
<Einfuegen bind:this={einfuegen} {pfad} {notizen} beiSchluss={(a) => (a ? auftrag(a) : (aktiv === 'text' ? editor : kritzeln).fokus())} />

<style>
	.rahmen {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.flaeche {
		flex: 1;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		min-height: 0;
	}
	.flaeche:not(.beides) {
		grid-template-columns: minmax(0, 1fr);
	}
	.flaeche.text .rechts,
	.flaeche.kritzeln .links {
		display: none;
	}
	section {
		min-height: 0;
		overflow: hidden;
	}
	.beides .rechts {
		border-left: 1px solid var(--color-border);
	}
	.kontext {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		background: var(--color-surface);
		border-top: 1px solid var(--color-border);
	}
	.kontext button {
		flex: none;
		min-height: 2.25rem;
		font-size: 0.95rem;
	}
	.kontext label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.kontext input {
		width: 10rem;
		min-height: 2.25rem;
	}
	.breite {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-left: var(--space-3);
	}
	.breite span {
		margin-right: var(--space-1);
		color: var(--color-muted);
	}
	.breite [aria-pressed='true'] {
		border-color: var(--color-primary);
		color: var(--color-primary);
	}
	.ziel {
		max-width: 22rem;
		overflow: hidden;
		color: var(--color-muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	@media (max-width: 800px), (max-width: 960px) and (max-height: 500px) and (pointer: coarse) {
		.kontext {
			flex-wrap: nowrap;
			overflow-x: auto;
		}
	}
</style>
