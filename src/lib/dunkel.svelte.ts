import { onMount } from 'svelte';

/** Ist die Oberfläche gerade dunkel? Folgt dem Schalter in der App, auch aus anderen Tabs, und dem System. */
export function dunkelheit() {
	let dunkel = $state(false);
	onMount(() => {
		const system = matchMedia('(prefers-color-scheme: dark)');
		const pruefen = () => {
			const t = document.documentElement.dataset.theme;
			dunkel = t ? t === 'dark' : system.matches;
		};
		const speicher = (e: StorageEvent) => {
			if (e.key !== 'theme') return;
			if (e.newValue) document.documentElement.dataset.theme = e.newValue;
			else delete document.documentElement.dataset.theme;
			pruefen();
		};
		pruefen();
		system.addEventListener('change', pruefen);
		addEventListener('storage', speicher);
		return () => {
			system.removeEventListener('change', pruefen);
			removeEventListener('storage', speicher);
		};
	});
	return {
		get an() {
			return dunkel;
		},
		wechseln() {
			dunkel = !dunkel;
			const t = dunkel ? 'dark' : 'light';
			document.documentElement.dataset.theme = t;
			localStorage.setItem('theme', t);
		}
	};
}
