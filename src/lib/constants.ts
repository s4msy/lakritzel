/** Die drei Ansichten der Schreibfläche. `kritzeln` ist der codefreie Editor. */
export const ANSICHTEN = { kritzeln: 'Kritzeln', beides: 'Beides', text: 'Markdown' } as const;
export type Ansicht = keyof typeof ANSICHTEN;

/** Hier landen hochgeladene Bilder, auf der obersten Ebene des Notiz-Repos. */
export const BILDORDNER = 'images';

/** Name für den Hintergrundabgleich des Browsers */
export const SENDEN = 'lakritzel-senden';
/** Zwischenspeicher für Bilder aus Notizen, die auf diesem Gerät schon zu sehen waren */
export const BILDLAGER = 'lakritzel-bilder';
