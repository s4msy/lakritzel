/** Die drei Ansichten der Schreibfläche. `kritzeln` ist der codefreie Editor. */
export const ANSICHTEN = { kritzeln: 'Kritzeln', beides: 'Beides', text: 'Markdown' } as const;
export type Ansicht = keyof typeof ANSICHTEN;

/** Hier landen hochgeladene Bilder, auf der obersten Ebene des Notiz-Repos. */
export const BILDORDNER = 'images';
