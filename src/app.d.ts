declare global {
	namespace App {
		interface Locals {
			angemeldet: boolean;
			/** Vor höchstens 15 Minuten angemeldet */
			frisch: boolean;
		}
	}
}

export {};
