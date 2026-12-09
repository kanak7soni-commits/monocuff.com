/**
 * The house typefaces the office can choose from (Settings, Appearance), from the Reskin board.
 * Each has the italic the boards use; none has the rupee sign, so amounts stay in the shop face.
 * src/theme/fonts.ts loads the face in use. Keys are stored in the appearance settings.
 */

export const HOUSE_FACES = [
  { key: 'baskervville', label: 'Baskervville' },
  { key: 'brygada-1918', label: 'Brygada 1918' },
  { key: 'bona-nova', label: 'Bona Nova' },
  { key: 'castoro', label: 'Castoro' },
] as const

export type HouseFaceKey = (typeof HOUSE_FACES)[number]['key']

/** The face src/theme/fonts.ts loads today. */
export const STARTING_HOUSE_FACE: HouseFaceKey = 'baskervville'
