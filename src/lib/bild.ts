/** Mehr braucht auch eine ganze Seite im Druck nicht, und das Git-Repo bleibt klein. */
const MAX_KANTE = 2560;

const FORMATFEHLER = 'Dieses Bild kann der Browser nicht lesen. PNG, JPG, WebP, GIF und SVG funktionieren.';

const alsDatenUrl = (datei: Blob) =>
	new Promise<string>((ok, fehler) => {
		const leser = new FileReader();
		leser.onload = () => ok(leser.result as string);
		leser.onerror = () => fehler(leser.error);
		leser.readAsDataURL(datei);
	});

async function dekodieren(datei: File): Promise<{ bild: CanvasImageSource; breite: number; hoehe: number }> {
	if (datei.type !== 'image/svg+xml') {
		// Dreht Handyfotos gleich richtig herum.
		const bild = await createImageBitmap(datei);
		return { bild, breite: bild.width, hoehe: bild.height };
	}
	const bild = new Image();
	bild.src = await alsDatenUrl(datei);
	await bild.decode();
	const [b, h] = [bild.naturalWidth || 800, bild.naturalHeight || 600];
	// Vektorgrafik hat keine feste Auflösung, also groß genug für den Druck zeichnen.
	const faktor = Math.max(1, 1600 / Math.max(b, h));
	return { bild, breite: b * faktor, hoehe: h * faktor };
}

const durchsichtig = (ctx: CanvasRenderingContext2D) => {
	const { data } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
	for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
	return false;
};

/**
 * Macht aus jedem Bild ein PNG oder JPG, denn nur die kommen auch ins PDF.
 * Fotos werden dabei verkleinert und verlieren ihre Aufnahmedaten samt Standort.
 */
export async function aufbereiten(datei: File): Promise<File> {
	if (datei.type === 'image/png') return datei;
	try {
		const { bild, breite, hoehe } = await dekodieren(datei);
		const jpeg = datei.type === 'image/jpeg';
		if (jpeg) {
			const anfang = new TextDecoder('latin1').decode(await datei.slice(0, 65_536).arrayBuffer());
			if (Math.max(breite, hoehe) <= MAX_KANTE && !anfang.includes('Exif\0')) return datei;
		}
		const faktor = Math.min(1, MAX_KANTE / Math.max(breite, hoehe));
		const flaeche = document.createElement('canvas');
		flaeche.width = Math.max(1, Math.round(breite * faktor));
		flaeche.height = Math.max(1, Math.round(hoehe * faktor));
		const ctx = flaeche.getContext('2d')!;
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(bild, 0, 0, flaeche.width, flaeche.height);
		const foto = jpeg || (!['image/svg+xml', 'image/gif'].includes(datei.type) && !durchsichtig(ctx));
		const typ = foto ? 'image/jpeg' : 'image/png';
		const daten = await new Promise<Blob | null>((ok) => flaeche.toBlob(ok, typ, 0.9));
		if (!daten) throw new Error();
		return new File([daten], datei.name, { type: typ });
	} catch {
		throw new Error(FORMATFEHLER);
	}
}

/** Bilder aus Zwischenablage oder Ziehen. Leer, wenn daneben Text steht: Tabellen aus Excel bringen immer auch ein Bild mit. */
export function bilderAus(daten: DataTransfer | null): File[] {
	const bilder = [...(daten?.files ?? [])].filter((d) => d.type.startsWith('image/'));
	if (!bilder.length) return [];
	const html = new DOMParser().parseFromString(daten!.getData('text/html'), 'text/html');
	return daten!.getData('text/plain').trim() || html.body.textContent?.trim() ? [] : bilder;
}
