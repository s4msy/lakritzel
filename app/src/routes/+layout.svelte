<script lang="ts">
	import '../../../src/app.css';
	import { onMount, type Snippet } from 'svelte';
	import { wegwischen } from '../lib/api.ts';
	import { leistenFaerben } from '../lib/bruecke.ts';

	let { children }: { children: Snippet } = $props();

	onMount(() => {
		// Die Oberfläche schreibt beim Wegwischen zuerst das Letzte in die Datei. Danach geht es zum Git-Server.
		const sicht = () => document.hidden && setTimeout(wegwischen, 400);
		document.addEventListener('visibilitychange', sicht);
		const dunkles = matchMedia('(prefers-color-scheme: dark)');
		const farbe = () => {
			const t = document.documentElement.dataset.theme;
			leistenFaerben(t ? t === 'dark' : dunkles.matches);
		};
		farbe();
		dunkles.addEventListener('change', farbe);
		const blick = new MutationObserver(farbe);
		blick.observe(document.documentElement, { attributeFilter: ['data-theme'] });
		return () => {
			document.removeEventListener('visibilitychange', sicht);
			dunkles.removeEventListener('change', farbe);
			blick.disconnect();
		};
	});
</script>

{@render children()}
