/** Die drei Ansichten der Schreibfläche. `kritzeln` ist der codefreie Editor. */
export const ANSICHTEN = { kritzeln: 'Kritzeln', beides: 'Beides', text: 'Markdown' } as const;
export type Ansicht = keyof typeof ANSICHTEN;
