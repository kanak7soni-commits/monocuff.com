/**
 * Whether an address label (/admin/orders/labels) holds its words at the usual size, or prints
 * smaller: a long address, or an ordinary one typed in capitals, must not push the address to return
 * to off the label's foot. The page is made on the server, which cannot measure words, so they are
 * counted into lines from the widths of the letters. Pure.
 *
 * A label is A6 with 8 mm left free on each side (the roll of a label printer has a little more
 * room). The sizes are those of `.parcel` in src/app/(admin)/admin/(print)/_papers/papers.module.css:
 * change both together.
 */

/** The words on a label, as they are printed. */
export interface LabelWords {
  name: string
  /** The streets, the landmark and the mobile number, each on lines of its own. */
  address: string[]
  /** The town and state with the PIN code, which prints larger. */
  town: string
  collect: string
  instructions: string | null
  /** The order's number, its items and its courier, side by side where they fit. */
  facts: string[]
  /** Who it returns to, and where. */
  from: [name: string, address: string]
}

/* In CSS pixels, 96 to an inch: the room on a label, and the letters and spaces of its usual size. */
const [WIDTH, HEIGHT] = [336, 498]
const LETTERS = { text: 13.4, name: 18.75, address: 15, town: 16.5, facts: 14, small: 13 }
const [LINE, ADDRESS_LINE] = [1.6, 1.5]
const [GAP, HEADING_GAP] = [16, 8]
/** The frame around the cash to collect, and the space within it. */
const FRAME = { width: 28, height: 20 }

/** How wide the letters of the shop's face are, in letter heights (measured; a group is as wide as its widest). The figures are counted as they are set in telephone numbers, PIN codes and tracking numbers: every one as wide as the 0. */
const LETTER_WIDTHS: readonly [letters: string, width: number][] = [
  [' il!|\'’', 0.26],
  ['.,:;j', 0.28],
  ['()[]', 0.31],
  ['ftI"', 0.35],
  ['r', 0.4],
  ['/*', 0.44],
  ['sz-', 0.51],
  ['J?', 0.54],
  ['ackvyxgLF', 0.56],
  ['hnue', 0.58],
  ['bdpqoEZ', 0.6],
  ['PSY', 0.62],
  ['0123456789', 0.64],
  ['BRTX#', 0.65],
  ['KUV&', 0.69],
  ['ACD', 0.7],
  ['GHN', 0.73],
  ['OQ', 0.77],
  ['w', 0.81],
  ['mM@', 0.88],
]
/** The names and the cash to collect are in a bolder weight, which is a little wider. */
const BOLD = 1.07

/** A letter of any other script, and W, count as wide as they are tall. */
const widthOf = (letters: string) => [...letters.normalize('NFD').replace(/\p{M}/gu, '')].reduce((sum, letter) => sum + (LETTER_WIDTHS.find(([group]) => group.includes(letter))?.[1] ?? 1), 0)

/** The lines some words take in a width given in letter heights, broken between words, and within one that is longer than a line. */
function linesOf(words: string, width: number): number {
  let lines = 1
  let used = 0
  for (const word of words.split(/\s+/).filter(Boolean)) {
    const wide = widthOf(word)
    const after = used ? used + widthOf(' ') + wide : wide
    if (after <= width) {
      used = after
      continue
    }
    if (used) lines += 1
    lines += Math.ceil(wide / width) - 1
    used = wide % width
  }
  return lines
}

/** The lines of short words side by side, with a space between two, and on the next line where they do not fit. */
function rowsOf(words: string[], width: number, space: number): number {
  let rows = 0
  let used = Infinity
  for (const written of words) {
    const wide = widthOf(written)
    if (used + space + wide <= width) used += space + wide
    else {
      rows += linesOf(written, width)
      used = wide
    }
  }
  return rows
}

/** Whether a label holds all its words at the usual size. Otherwise it prints smaller (`data-long`), which holds the longest the shop accepts. */
export function labelFits({ name, address, town, collect, instructions, facts, from }: LabelWords): boolean {
  const height = (written: string, letters: number, line: number, width = WIDTH) => linesOf(written, width / letters) * letters * line
  const heading = LETTERS.small * LINE + HEADING_GAP
  const streets = address.reduce((sum, written) => sum + height(written, LETTERS.address, ADDRESS_LINE), 0)
  const rows = rowsOf(facts, WIDTH / LETTERS.facts, 24 / LETTERS.facts)
  const [shop, returnTo] = from
  const parts = [
    // The PIN code makes its line taller.
    heading + height(name, LETTERS.name, ADDRESS_LINE, WIDTH / BOLD) + streets + height(town, LETTERS.town, ADDRESS_LINE) + 8,
    height(collect, LETTERS.text, LINE, (WIDTH - FRAME.width) / BOLD) + FRAME.height,
    instructions ? height(instructions, LETTERS.text, LINE) : 0,
    rows * LETTERS.facts * LINE + (rows - 1) * 4,
    // A line and a space above it.
    13 + heading + height(shop, LETTERS.small, LINE, WIDTH / BOLD) + height(returnTo, LETTERS.small, LINE),
  ].filter(Boolean)
  return parts.reduce((sum, part) => sum + part, 0) + (parts.length - 1) * GAP <= HEIGHT
}
