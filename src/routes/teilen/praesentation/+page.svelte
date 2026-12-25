<script lang="ts">
	import { page } from '$app/state';
	import { gastApi } from '#lib/api.ts';
	import Buehne from '#lib/components/Buehne.svelte';
	import { Vortrag } from '#lib/vortrag.svelte.ts';

	/** Hinter dem # stehen Token und Folie: `#token/3` */
	const [token, start] = page.url.hash.slice(1).split('/');
	let titel = $state('');
	let nurFolien = $state(true);
	let hash = '';

	const v = new Vortrag(
		`gast:${token}`,
		async () => {
			const r = await gastApi.folien(token, hash);
			titel = r.titel;
			nurFolien = r.recht === 'praesentieren';
			hash = r.hash;
			return r.folien ?? null;
		},
		(Number(start) || 1) - 1
	);
</script>

<Buehne {v} {titel} zurueck={nurFolien ? undefined : `/teilen#${token}`} anker="{token}/" />

<svelte:window onhashchange={() => location.hash.startsWith(`#${token}/`) || location.reload()} />
