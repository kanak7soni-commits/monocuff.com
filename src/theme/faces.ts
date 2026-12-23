/**
 * The house typefaces the office can choose from (Settings, Appearance): Albert Sans, Stitchford's
 * own (STITCHFORD.md §2.4), then the four serifs of the Reskin board. Each has an italic, for the
 * fabric line under a product's name. Amounts are never set in the house face, whichever is chosen.
 * src/theme/fonts.ts loads the starting face; src/theme/house-faces.ts the others. Keys are stored
 * in the appearance settings.
 */

export const HOUSE_FACES = [
  { key: 'albert-sans', label: 'Albert Sans' },
  { key: 'baskervville', label: 'Baskervville' },
  { key: 'brygada-1918', label: 'Brygada 1918' },
  { key: 'bona-nova', label: 'Bona Nova' },
  { key: 'castoro', label: 'Castoro' },
] as const

export type HouseFaceKey = (typeof HOUSE_FACES)[number]['key']

/** The face src/theme/fonts.ts loads today. */
export const STARTING_HOUSE_FACE: HouseFaceKey = 'albert-sans'
