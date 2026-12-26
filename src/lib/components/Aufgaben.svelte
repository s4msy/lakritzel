<script lang="ts">
	import type { Aufgabe, Aufgabennotiz } from '#lib/aufgaben.ts';

	/** Offene Aufgaben aus allen Notizen. Was hier abgehakt wird, bleibt durchgestrichen stehen, bis man die Seite verlässt. */
	let {
		notizen,
		stelle,
		adresse,
		beiHaken,
		beiAusblenden,
		beiSprung
	}: {
		notizen: Aufgabennotiz[];
		/** Wie weit gerollt ist. Beim Zurückkommen aus einer Notiz geht es dort weiter. */
		stelle: { oben: number };
		adresse: (pfad: string) => string;
		/** Falsch, wenn sich der Haken nicht setzen ließ */
		beiHaken: (pfad: string, a: Aufgabe, an: boolean) => Promise<boolean>;
		/** Hält eine Notiz aus der Übersicht heraus oder holt sie zurück. */
		beiAusblenden: (pfad: string, aus: boolean) => Promise<void>;
		beiSprung: (pfad: string, a: Aufgabe, e: MouseEvent) => void;
	} = $props();

	let gerade = $state<string[]>([]);
	const kennung = (pfad: string, a: Aufgabe) => `${pfad}\n${a.zeile}\n${a.text}`;
	const zuSehen = $derived(
		notizen
			.filter((n) => !n.ausgeblendet)
			.map(({ pfad, aufgaben }) => ({ pfad, aufgaben: aufgaben.filter((a) => !a.erledigt || gerade.includes(kennung(pfad, a))) }))
			.filter((n) => n.aufgaben.length)
	);
	const offene = (n: Aufgabennotiz) => n.aufgaben.filter((a) => !a.erledigt).length;
	const ausgeblendet = $derived(notizen.filter((n) => n.ausgeblendet && offene(n)));
	const name = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	const ordner = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));

	async function haken(pfad: string, a: Aufgabe, box: HTMLInputElement) {
		const an = box.checked;
		const k = kennung(pfad, a);
		if (!gerade.includes(k)) gerade.push(k);
		if (!(await beiHaken(pfad, a, an))) box.checked = !an;
	}

	let seite: HTMLElement;

	async function ausblenden(pfad: string, aus: boolean) {
		await beiAusblenden(pfad, aus);
		// Den Knopf gibt es danach nicht mehr.
		seite.focus({ preventScroll: true });
	}
</script>

<div
	class="seite"
	tabindex="-1"
	bind:this={seite}
	{@attach (el) => {
		el.scrollTop = stelle.oben;
	}}
	onscroll={(e) => (stelle.oben = e.currentTarget.scrollTop)}
>
	<div class="spalte">
		{#each zuSehen as n (n.pfad)}
			<section aria-label={name(n.pfad)}>
				<h2><a href={adresse(n.pfad)}>{name(n.pfad)}</a>{#if ordner(n.pfad)}<span>{ordner(n.pfad)}</span>{/if}
					<button onclick={() => ausblenden(n.pfad, true)} aria-label="„{name(n.pfad)}“ ausblenden" title="Aufgaben dieser Notiz hier nicht mehr zeigen">Ausblenden</button>
				</h2>
				<ul>
					{#each n.aufgaben as a (a.zeile)}
						<li style:--tiefe={Math.min(a.tiefe, 4)}>
							<label><input type="checkbox" checked={a.erledigt} aria-label={a.text} onchange={(e) => haken(n.pfad, a, e.currentTarget)} /></label>
							<a class={{ erledigt: a.erledigt }} href={adresse(n.pfad)} title="In der Notiz zeigen" onclick={(e) => beiSprung(n.pfad, a, e)}>{a.text}</a>
						</li>
					{/each}
				</ul>
			</section>
		{:else}
			<p class="leer">Nichts offen{ausgeblendet.length ? ', außer in ausgeblendeten Notizen' : ''}. Neue Aufgaben entstehen in deinen Notizen, mit „Aufgabenliste“ in der Werkzeugleiste.</p>
		{/each}
		{#if ausgeblendet.length}
			<details>
				<summary>{ausgeblendet.length === 1 ? '1 Notiz' : `${ausgeblendet.length} Notizen`} ausgeblendet</summary>
				<ul>
					{#each ausgeblendet as n (n.pfad)}
						<li class="weg">
							<a href={adresse(n.pfad)}>{name(n.pfad)}<small>{ordner(n.pfad) ? `${ordner(n.pfad)}, ` : ''}{offene(n)} offen</small></a>
							<button onclick={() => ausblenden(n.pfad, false)} aria-label="„{name(n.pfad)}“ einblenden">Einblenden</button>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</div>
</div>

<style>
	.seite {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
	}
	.seite:focus {
		outline: none;
	}
	.spalte {
		max-width: 46rem;
		margin-inline: auto;
		padding: var(--space-4) var(--space-4) var(--space-5);
	}
	section + section {
		margin-top: var(--space-5);
	}
	h2 {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--space-3);
		margin: 0 0 var(--space-1);
		padding-bottom: var(--space-1);
		border-bottom: 1px solid var(--color-border);
		font-size: 1.1rem;
		overflow-wrap: anywhere;
	}
	h2 a {
		color: var(--color-primary);
		text-decoration: none;
	}
	h2 span {
		color: var(--color-muted);
		font-size: 0.875rem;
		font-weight: 400;
	}
	button {
		min-height: 2.25rem;
		margin-left: auto;
		border-color: transparent;
		background: none;
		color: var(--color-muted);
		font-size: 0.875rem;
		font-weight: 400;
	}
	details {
		margin-top: var(--space-5);
		color: var(--color-muted);
	}
	summary {
		padding: var(--space-2);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.weg {
		align-items: center;
	}
	small {
		margin-left: var(--space-3);
		font-size: 0.875rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		margin-left: calc(var(--tiefe, 0) * 1.75rem);
	}
	label {
		display: grid;
		flex: none;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		cursor: pointer;
	}
	input {
		width: 1.25rem;
		height: 1.25rem;
		margin: 0;
		accent-color: var(--color-primary);
		cursor: inherit;
	}
	li a {
		flex: 1;
		min-width: 0;
		padding: var(--space-2);
		border-radius: var(--radius);
		color: inherit;
		overflow-wrap: anywhere;
		text-decoration: none;
	}
	li a:hover {
		background: var(--color-surface);
	}
	h2 a:hover {
		text-decoration: underline;
	}
	li .erledigt {
		color: var(--color-muted);
		text-decoration: line-through;
	}
	.leer {
		color: var(--color-muted);
		text-align: center;
	}
	@media (hover: none), (max-width: 800px) {
		label {
			width: 2.75rem;
			height: 2.75rem;
		}
		button {
			min-height: 2.75rem;
		}
		li a {
			padding-block: 0.625rem;
		}
	}
</style>
