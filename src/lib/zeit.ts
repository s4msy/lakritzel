const uhr = new Intl.DateTimeFormat('de', { hour: '2-digit', minute: '2-digit' });
const tag = new Intl.DateTimeFormat('de', { day: '2-digit', month: '2-digit', year: 'numeric' });

export const datum = (iso: string) => tag.format(new Date(iso));

/** „heute, 14:32“ oder „24.12.2026, 14:32“ */
export function zeitpunkt(iso: string): string {
	const d = new Date(iso);
	return `${tag.format(d) === tag.format(new Date()) ? 'heute' : tag.format(d)}, ${uhr.format(d)}`;
}

/** Datum wie im Brief: 26. Dezember 2026 */
export const langesDatum = (d = new Date()) => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
