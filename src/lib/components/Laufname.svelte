<script lang="ts">
	/**
	 * Ein Name in einer Zeile. Was nicht hineinpasst, läuft durch, solange die Maus auf der Zeile liegt
	 * oder sie den Tastaturfokus hat. Ohne Maus lässt er sich mit dem Finger zur Seite schieben.
	 */
	let { text }: { text: string } = $props();

	/** Pixel je Sekunde */
	const TEMPO = 45;
	const PAUSE = 700;

	let laeuft = $state(false);
	/** Mit dem Finger verschoben. Die drei Punkte würden dann den Rest des Namens verdecken. */
	let geschoben = $state(false);

	function laufen(fenster: HTMLElement) {
		const zeile = fenster.closest<HTMLElement>('li, h2')!;
		const schrift = fenster.firstElementChild as HTMLElement;
		const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
		let lauf: Animation | undefined;
		let bild = 0;

		function halt() {
			cancelAnimationFrame(bild);
			lauf?.cancel();
			laeuft = false;
		}
		function start() {
			halt();
			// Die Knöpfe der Zeile erscheinen erst jetzt und nehmen dem Namen Platz weg.
			bild = requestAnimationFrame(() => {
				const weg = fenster.scrollWidth - fenster.clientWidth;
				zeile.title = weg > 0 && ruhig.matches ? text : '';
				if (weg <= 0 || ruhig.matches) return;
				laeuft = true;
				const dauer = (weg / TEMPO) * 1000 + 2 * PAUSE;
				const rand = PAUSE / dauer;
				const ende = `translateX(${-weg}px)`;
				lauf = schrift.animate(
					[
						{ transform: 'none' },
						{ transform: 'none', offset: rand },
						{ transform: ende, offset: 1 - rand },
						{ transform: ende }
					],
					{ duration: dauer, iterations: Infinity, direction: 'alternate' }
				);
			});
		}
		const maus = (e: PointerEvent) => {
			if (e.pointerType === 'mouse') start();
		};
		const fokus = (e: FocusEvent) => {
			if ((e.target as Element).matches(':focus-visible')) start();
		};
		const verlassen = () => {
			if (!zeile.matches(':hover')) halt();
		};
		zeile.addEventListener('pointerenter', maus);
		zeile.addEventListener('pointerleave', halt);
		zeile.addEventListener('focusin', fokus);
		zeile.addEventListener('focusout', verlassen);
		return () => {
			halt();
			zeile.removeEventListener('pointerenter', maus);
			zeile.removeEventListener('pointerleave', halt);
			zeile.removeEventListener('focusin', fokus);
			zeile.removeEventListener('focusout', verlassen);
		};
	}

	/** Ein zur Seite geschobener Name rückt nach dem Lesen wieder an den Anfang. */
	function zurueck(e: Event) {
		const fenster = e.currentTarget as HTMLElement;
		if (fenster.scrollLeft > 0) setTimeout(() => fenster.scrollTo({ left: 0, behavior: 'smooth' }), 2500);
	}
</script>

<span class={['fenster', { laeuft, geschoben }]} {@attach laufen} onscroll={(e) => (geschoben = e.currentTarget.scrollLeft > 0)} onscrollend={zurueck}><span>{text}</span></span>

<style>
	.fenster {
		display: block;
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.laeuft,
	.geschoben {
		text-overflow: clip;
	}
	/* Nur so lässt sich der Text verschieben. In Ruhe bleibt er inline, sonst fehlen die drei Punkte. */
	.laeuft span {
		display: inline-block;
	}
	@media (hover: none) {
		.fenster {
			overflow-x: auto;
			overflow-y: hidden;
			overscroll-behavior-x: contain;
			scrollbar-width: none;
			/* Der Finger darf die Zeile auch ober- und unterhalb der Schrift greifen. */
			margin-block: calc(-1 * var(--space-2));
			padding-block: var(--space-2);
		}
	}
</style>
