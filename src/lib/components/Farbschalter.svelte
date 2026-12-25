<script lang="ts">
	let { dunkel, beiWechsel }: { dunkel: boolean; beiWechsel: () => void } = $props();
</script>

<!-- Das Symbol zeigt, was gerade gilt, nicht was der Klick bewirkt. -->
<button onclick={beiWechsel} aria-label={dunkel ? 'Zu hellem Design wechseln' : 'Zu dunklem Design wechseln'} title={dunkel ? 'Dunkles Design ist an' : 'Helles Design ist an'}>
	<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
		{#if dunkel}
			<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
		{:else}
			<circle cx="12" cy="12" r="4.2" />
			<path d="M12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
		{/if}
	</svg>
</button>

<style>
	button {
		display: inline-grid;
		place-items: center;
		width: 2.5rem;
		padding: 0;
	}
</style>
