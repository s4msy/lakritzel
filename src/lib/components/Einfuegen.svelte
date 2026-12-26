<script lang="ts">
	import type { Auftrag } from '#lib/kritzeln/befehle.ts';
	import { verweisZu, type Dialogart, type Dialogstart } from '#lib/kritzeln/dialog.ts';
	import { zielErlaubt } from '#lib/kritzeln/schema.ts';
	import { formel } from '#lib/markdown.ts';
	import { notizname, notizZiel, ohneEndung } from '#lib/verknuepfung.ts';

	let {
		pfad,
		notizen,
		beiSchluss
	}: {
		pfad: string;
		notizen: string[];
		/** Kommt erst nach dem Schließen, vorher nimmt der Editor keine Schreibmarke an. Null: abgebrochen. */
		beiSchluss: (a: Auftrag | null) => void;
	} = $props();

	let dialog: HTMLDialogElement;
	let ergebnis: Auftrag | null = null;
	let start = $state<Dialogstart>({ art: 'verweis', neu: true });
	let ziel = $state('');
	let text = $state('');
	let quelle = $state('');
	let gross = $state(false);
	let spalten = $state(3);
	let zeilen = $state(3);
	let fehler = $state<string | null>(null);

	const TITEL: Record<Dialogart, string> = {
		verweis: 'Link', bild: 'Bild', tabelle: 'Tabelle', formel: 'Formel', diagramm: 'Diagramm',
		roh: 'Markdown-Block', befehl: 'Befehl', fussnote: 'Fußnote'
	};
	const mitQuelle = $derived(!['verweis', 'bild', 'tabelle'].includes(start.art));

	/** Andere Notizen stehen im Feld mit ihrem Namen, nicht mit dem Weg dorthin. */
	function alsName(ziel: string) {
		const notiz = notizZiel(pfad, ziel);
		// Eine Sprungmarke ginge dabei verloren.
		return notiz && !ziel.includes('#') && notizen.includes(notiz) ? ohneEndung(notiz) : ziel;
	}

	export function oeffnen(s: Dialogstart) {
		start = s;
		ergebnis = null;
		ziel = s.art === 'verweis' ? alsName(s.ziel ?? '') : (s.ziel ?? '');
		text = s.text ?? '';
		quelle = s.quelle ?? (s.art === 'diagramm' ? 'graph LR\n  Idee --> Notiz\n  Notiz --> PDF' : '');
		gross = s.gross ?? false;
		fehler = null;
		dialog.showModal();
	}

	function fertig(e: SubmitEvent) {
		e.preventDefault();
		const { art } = start;
		if (art === 'tabelle') ergebnis = { art, spalten, zeilen };
		else if (art === 'verweis' || art === 'bild') {
			const adresse = ziel.trim().replace(/^www\./i, 'https://www.');
			if (!zielErlaubt(adresse)) {
				fehler = 'Diese Art von Adresse ist nicht erlaubt.';
				return;
			}
			const notiz = art === 'verweis' ? notizen.find((n) => ohneEndung(n) === adresse) : undefined;
			ergebnis = notiz
				? { art, ziel: verweisZu(pfad, notiz), text: text.trim() || notizname(notiz) }
				: { art, ziel: adresse, text: text.trim() };
		} else ergebnis = { art: 'quelle', was: art, quelle, gross };
		dialog.close();
		beiSchluss(ergebnis);
	}
</script>

<dialog bind:this={dialog} onclose={() => ergebnis || beiSchluss(null)} aria-labelledby="einfuegetitel">
	<form onsubmit={fertig}>
		<h2 id="einfuegetitel">{TITEL[start.art]} {start.neu ? 'einfügen' : 'ändern'}</h2>
		{#if start.art === 'bild'}
			<label for="e-text">Beschreibung, im PDF steht sie unter dem Bild</label>
			<input id="e-text" bind:value={text} autocomplete="off" />
		{:else if start.art === 'verweis'}
			<label for="e-ziel">Adresse oder andere Notiz</label>
			<input id="e-ziel" bind:value={ziel} required autocomplete="off" list="e-notizen" placeholder="https://…" />
			<datalist id="e-notizen">
				{#each notizen as n (n)}{#if n !== pfad}<option value={ohneEndung(n)}></option>{/if}{/each}
			</datalist>
			<label for="e-text">Angezeigter Text</label>
			<input id="e-text" bind:value={text} autocomplete="off" />
		{:else if start.art === 'tabelle'}
			<div class="zahlen">
				<div><label for="e-spalten">Spalten</label><input id="e-spalten" type="number" min="1" max="20" required bind:value={spalten} /></div>
				<div><label for="e-zeilen">Zeilen mit Kopfzeile</label><input id="e-zeilen" type="number" min="2" max="100" required bind:value={zeilen} /></div>
			</div>
		{:else if mitQuelle}
			<label for="e-quelle">
				{start.art === 'formel' ? 'Formel in LaTeX-Schreibweise' : start.art === 'diagramm' ? 'Diagramm in Mermaid-Schreibweise' : 'Quelltext'}
			</label>
			<textarea id="e-quelle" rows={start.art === 'formel' ? 3 : 9} spellcheck="false" required bind:value={quelle} placeholder={start.art === 'formel' ? '\\frac{a}{b}' : ''}></textarea>
			{#if start.art === 'formel'}
				{#if start.neu}<label class="haken"><input type="checkbox" bind:checked={gross} /> Groß in eigener Zeile</label>{/if}
				<!-- Sicher: KaTeX läuft mit trust: false -->
				<div class="probe" aria-live="polite">{@html quelle.trim() ? formel(quelle, gross) : ''}</div>
			{/if}
		{/if}
		{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
		<div class="knoepfe">
			<button type="button" onclick={() => dialog.close()}>Abbrechen</button>
			<button class="haupt">{start.neu ? 'Einfügen' : 'Übernehmen'}</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		width: min(30rem, calc(100vw - 2rem));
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
	label {
		display: block;
		margin: var(--space-3) 0 var(--space-1);
	}
	textarea {
		width: 100%;
		padding: var(--space-3);
		border: 1px solid var(--color-muted);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: inherit;
		font: 0.95rem/1.5 'Atkinson Hyperlegible Mono Variable', monospace;
		resize: vertical;
	}
	.haken {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.zahlen {
		display: grid;
		grid-template-columns: 1fr 1fr;
		align-items: end;
		gap: var(--space-3);
	}
	.probe {
		min-height: 3rem;
		padding: var(--space-3) 0;
		overflow-x: auto;
	}
	.knoepfe {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-4);
	}
</style>
