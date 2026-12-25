export const MINUTE = 60_000;

/**
 * Wiederholt einen Lauf, bis `halt` kommt. Der Abstand gilt jedes Mal neu und zählt ab dem Ende des letzten Laufs.
 * So fragt niemand oft nach, wenn gerade nichts passiert.
 */
export function takte(lauf: () => Promise<unknown>, abstand: () => number) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let faellig = 0;
	let aus = false;
	const stelle = () => {
		if (aus) return;
		const ms = abstand();
		faellig = Date.now() + ms;
		clearTimeout(timer);
		timer = setTimeout(async () => {
			faellig = 0;
			await lauf().catch(() => {});
			stelle();
		}, ms);
	};
	stelle();
	return {
		/** Zieht den nächsten Lauf vor, wenn der Abstand inzwischen kürzer ist. */
		eiliger() {
			if (faellig && Date.now() + abstand() < faellig) stelle();
		},
		halt() {
			aus = true;
			clearTimeout(timer);
		}
	};
}
