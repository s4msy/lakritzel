<script lang="ts">
	import '../app.css';
	import { onMount, type Snippet } from 'svelte';
	import { dev } from '$app/env';
	import { page } from '$app/state';

	let { children }: { children: Snippet } = $props();

	onMount(() => {
		// Der Service Worker hebt das ganze Programm für unterwegs auf. Das gehört nur auf Geräte des Besitzers.
		if (page.url.pathname.startsWith('/teilen/')) return;
		void navigator.serviceWorker?.register('/service-worker.js', dev ? { type: 'module' } : undefined).catch(() => {});
	});
</script>

{@render children()}
