<script lang="ts" module>
	const PFADE = {
		menue: 'M4 6h16M4 12h16M4 18h16',
		aufgaben: 'M4 4h16v16H4zM8 12l3 3 5-6',
		klappen: 'M9 6l6 6-6 6',
		mehr: 'M12 5h.01M12 12h.01M12 19h.01',
		stift: 'M4 20h4L19 9l-4-4L4 16zM12.5 7.5l4 4',
		teilen: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.600 13.500l6.800 4M15.400 6.500l-6.800 4',
		sync: 'M20 11a8 8 0 0 0-14.500-4L3 9.500M3 4v5.500h5.500M4 13a8 8 0 0 0 14.500 4l2.500-2.500M21 20v-5.500h-5.500',
		aenderungen: 'M12 4v10M7 9h10M7 19h10',
		schild: 'M12 3l7 3v5c0 5-3 8.500-7 10-4-1.500-7-5-7-10V6zM9 12l2 2 4-4',
		fassungen: 'M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4.500l3 2',
		eimer: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
		kritzeln: 'M3 16C6 5 10 4 9.5 10c-.5 5-2 8 .5 8 3 0 3-7 5.5-7 2 0 0 5 2 5 1.2 0 2-.8 3.5-2',
		beides: 'M3 5h18v14H3zM12 5v14',
		text: 'M3 17V7l4 5 4-5v10M17.5 7v10M14 13.5l3.5 3.5 3.5-3.5',
		praesentieren: 'M7 4.5 19 12 7 19.5z',
		drucken: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 13h10v8H7z',
		vorlage: 'M4 4h16v16H4zM4 9h16M10 9v11',
		pdf: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
		tex: 'M6 3h8l4 4v14H6zM14 3v4h4M10.5 11 8.5 13.5l2 2.5M13.5 11l2 2.5-2 2.5'
	};
	export type Symbolname = keyof typeof PFADE;
</script>

<script lang="ts">
	let { name }: { name: Symbolname } = $props();
</script>

<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width={name === 'mehr' ? 3 : 2} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
	<path d={PFADE[name]} />
</svg>

<style>
	svg {
		flex: none;
	}
</style>
