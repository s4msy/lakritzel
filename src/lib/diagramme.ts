const bilder = new Map<string, string>();
let nummer = 0;

/** Zeichnet alle Mermaid-Diagramme im Element. Mermaid wird erst geladen, wenn es eines gibt. */
export async function zeichneDiagramme(halter: HTMLElement, dunkel: boolean) {
	const quellen = [...halter.querySelectorAll<HTMLElement>('pre.mermaid-quelle')];
	if (!quellen.length) return;
	const { default: mermaid } = await import('mermaid');
	mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dunkel ? 'dark' : 'neutral', fontFamily: 'inherit' });
	for (const pre of quellen) {
		if (!pre.isConnected) return;
		const quelle = (pre.dataset.quelle ??= pre.textContent ?? '');
		const schluessel = `${dunkel}\0${quelle}`;
		const id = `mermaid-${++nummer}`;
		try {
			if (!bilder.has(schluessel)) bilder.set(schluessel, (await mermaid.render(id, quelle)).svg);
			pre.innerHTML = bilder.get(schluessel)!;
			pre.classList.add('gezeichnet');
		} catch (e) {
			document.getElementById(`d${id}`)?.remove();
			pre.title = `Diagramm fehlerhaft: ${(e as Error).message}`;
			pre.classList.add('fehlerhaft');
		}
	}
}
