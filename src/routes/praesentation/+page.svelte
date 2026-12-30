<script lang="ts">
	import { page } from '$app/state';
	import Buehne from '#lib/components/Buehne.svelte';
	import { umgebung } from '#lib/umgebung.ts';
	import { ausNotiz, Vortrag } from '#lib/vortrag.svelte.ts';

	const pfad = page.url.searchParams.get('notiz') ?? '';
	const v = new Vortrag(pfad, ausNotiz(pfad), (Number(page.url.hash.slice(1)) || 1) - 1);
	const fragen = `?notiz=${encodeURIComponent(pfad)}`;
</script>

<Buehne
	{v}
	titel={pfad.slice(pfad.lastIndexOf('/') + 1).replace(/\.md$/i, '')}
	zurueck="/{fragen}"
	sprecher={umgebung.app ? undefined : () => window.open(`/praesentation/sprecher${fragen}`, `sprecher:${pfad}`, 'popup,width=1200,height=760')}
/>
