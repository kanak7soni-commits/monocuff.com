/**
 * The house typefaces the office can choose from (Settings, Appearance): Albert Sans, Stitchford's
 * own (STITCHFORD.md §2.4), then the four serifs of the Reskin board. Each has an italic, for the
 * fabric line under a product's name. Amounts are never set in the house face, whichever is chosen.
 * src/theme/fonts.ts loads the starting face; src/theme/house-faces.ts the others. Keys are stored
 * in the appearance settings. `source` is where its project is published: the Credits page names the
 * face in use, with its makers (`{{headingTypeface}}`, src/lib/site/facts.ts).
 */

export const HOUSE_FACES = [
  { key: 'albert-sans', label: 'Albert Sans', source: 'https://github.com/usted/Albert-Sans' },
  { key: 'baskervville', label: 'Baskervville', source: 'https://github.com/anrt-type/ANRT-Baskervville' },
  { key: 'brygada-1918', label: 'Brygada 1918', source: 'https://github.com/kosmynkab/Brygada-1918' },
  { key: 'bona-nova', label: 'Bona Nova', source: 'https://github.com/kosmynkab/Bona-Nova' },
  { key: 'castoro', label: 'Castoro', source: 'https://github.com/TiroTypeworks/Castoro' },
] as const

export type HouseFaceKey = (typeof HOUSE_FACES)[number]['key']

/** The face src/theme/fonts.ts loads today. */
export const STARTING_HOUSE_FACE: HouseFaceKey = 'albert-sans'
