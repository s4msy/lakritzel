<script lang="ts">
	import { page } from '$app/state';
	import { gastApi } from '#lib/api.ts';
	import Buehne from '#lib/components/Buehne.svelte';
	import { Vortrag } from '#lib/vortrag.svelte.ts';

	const token = page.params.token!;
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
		(Number(page.url.hash.slice(1)) || 1) - 1
	);
</script>

<Buehne {v} {titel} zurueck={nurFolien ? undefined : `/teilen/${token}`} />
