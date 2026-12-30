<script lang="ts">
	import '../../../src/app.css';
	import { onMount, type Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { wegwischen } from '../lib/api.ts';
	import { beiGeteiltem, leistenFaerben } from '../lib/bruecke.ts';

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
		// Liegt die Seite schon offen, muss sie das Neue erst einlesen.
		const taub = beiGeteiltem(() => (location.pathname === '/ablegen' ? location.reload() : void goto('/ablegen')));
		return () => {
			taub();
			document.removeEventListener('visibilitychange', sicht);
			dunkles.removeEventListener('change', farbe);
			blick.disconnect();
		};
	});
</script>

{@render children()}
