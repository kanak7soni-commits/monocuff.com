/**
 * The colour families the shop's colour filter can list a colour under (Catalogue, Products, Edit
 * colour, "Filter as"): "Sky" and "Navy stripe" both under Blue, so that a customer can ask for blue.
 * The swatches stand for the family beside its name. Below them, the swatch a new colour starts with. Pure.
 */
export const COLOUR_FAMILIES = [
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Blue', hex: '#3E6A9E' },
  { name: 'Green', hex: '#4F6B4A' },
  { name: 'Grey', hex: '#8A8C8E' },
  { name: 'Black', hex: '#1C1C1E' },
  { name: 'Brown', hex: '#7A5638' },
  { name: 'Pink', hex: '#E3A7AE' },
  { name: 'Red', hex: '#A3312F' },
  { name: 'Yellow', hex: '#E2BC4A' },
  { name: 'Purple', hex: '#6E5484' },
] as const

export const COLOUR_FAMILY_NAMES = COLOUR_FAMILIES.map((f) => f.name) as [string, ...string[]]

/** The colour words a colour's name is read by, for the swatch it starts with. */
const COLOUR_WORDS: Readonly<Record<string, string>> = {
  white: '#F7F7F4',
  ivory: '#F3EEDD',
  cream: '#F1E9D2',
  ecru: '#E9E1CF',
  beige: '#D9CBB0',
  stone: '#CFC6B4',
  sand: '#D8C4A0',
  khaki: '#B5A77C',
  tan: '#B98D5E',
  camel: '#B88A52',
  brown: '#6B4A33',
  chocolate: '#4A3226',
  coffee: '#4A3226',
  rust: '#A5522D',
  orange: '#D9772B',
  peach: '#F0B999',
  coral: '#E5806A',
  red: '#A3312F',
  maroon: '#6B1F2A',
  burgundy: '#5E1B2B',
  wine: '#5E1B2B',
  pink: '#E3A7AE',
  rose: '#D98E99',
  lilac: '#C3B1D9',
  lavender: '#C7B9DE',
  purple: '#6E5484',
  plum: '#5B3350',
  navy: '#27324A',
  indigo: '#2E3B63',
  denim: '#4A6080',
  wash: '#5B7596',
  blue: '#3E6A9E',
  sky: '#A9C1D9',
  teal: '#2C6E6F',
  turquoise: '#3FA7A3',
  aqua: '#8FCBC9',
  mint: '#B9D8C4',
  sage: '#B7C4AE',
  olive: '#6B6B45',
  bottle: '#2F4A3A',
  green: '#3F6B4A',
  yellow: '#E2BC4A',
  mustard: '#C4952F',
  gold: '#C9A24B',
  grey: '#8A8C8E',
  gray: '#8A8C8E',
  silver: '#BFC3C6',
  charcoal: '#3F4245',
  black: '#1C1C1E',
}

/** A colour moved part of the way to white (255) or to black (0). */
const towards = (hex: string, end: number, share: number) =>
  `#${[1, 3, 5]
    .map((at) => {
      const from = Number.parseInt(hex.slice(at, at + 2), 16)
      return Math.round(from + (end - from) * share).toString(16).padStart(2, '0')
    })
    .join('')
    .toUpperCase()}`

/** The swatches the shop uses now, by the colour's name in lower case. */
export type SwatchesUsed = Readonly<Record<string, string>>

/**
 * The swatch a new colour starts with: the one the shop already shows for that name ("Sky"), else one for the
 * first colour its name holds ("Navy stripe", "Bottle green"), lighter or darker where the name says so ("Light
 * blue"). Null when the name says no colour.
 */
export function swatchFor(name: string, used: SwatchesUsed): string | null {
  const typed = name.trim().toLowerCase()
  if (Object.hasOwn(used, typed)) return used[typed]!
  const words = typed.split(/[^\p{L}]+/u)
  const word = words.find((w) => Object.hasOwn(COLOUR_WORDS, w))
  if (!word) return null
  const hex = COLOUR_WORDS[word]!
  if (words.some((w) => w === 'light' || w === 'pale')) return towards(hex, 255, 0.55)
  return words.some((w) => w === 'dark' || w === 'deep') ? towards(hex, 0, 0.3) : hex
}
