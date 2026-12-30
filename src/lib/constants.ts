/** Die drei Ansichten der Schreibfläche. `kritzeln` ist der codefreie Editor. */
export const ANSICHTEN = { kritzeln: 'Kritzeln', beides: 'Beides', text: 'Markdown' } as const;
export type Ansicht = keyof typeof ANSICHTEN;

/** Was ein Freigabelink erlauben kann */
export const RECHTE = { schreiben: 'Mitschreiben', lesen: 'Lesen', praesentieren: 'Präsentation ansehen' } as const;

/** Ab hier gilt das Layout fürs Handy, hochkant wie quer. Dieselbe Bedingung steht in den Stilen der Komponenten. */
export const SCHMAL = '(max-width: 800px), (max-width: 960px) and (max-height: 500px) and (pointer: coarse)';

/** Hier landen hochgeladene Bilder, auf der obersten Ebene des Notiz-Repos. */
export const BILDORDNER = 'images';

/** Dorthin schickt Android, was andere Apps teilen. Dieselbe Adresse steht im Manifest. */
export const ABLEGEN = '/ablegen';

/** Name für den Hintergrundabgleich des Browsers */
export const SENDEN = 'lakritzel-senden';
/** Zwischenspeicher für Bilder aus Notizen, die auf diesem Gerät schon zu sehen waren */
export const BILDLAGER = 'lakritzel-bilder';

/** Betreff eines Commits, der nur Links und Bildwege an einen neuen Namen oder Ordner anpasst. Server und App benutzen denselben. */
export const VERWEISE = 'Verweise: ';
