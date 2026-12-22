/**
 * The live checks of "Show this when the shop sells" and "Wording for one side" (spec/SIDES.md
 * §12.1–12.3), run by the office's section editor as staff type and by the tests. They are notes,
 * never problems: the words can be saved as they are, but each says what would read oddly while the
 * shop sells only women or only men.
 *
 * - two photographs side by side in the sections, both with a condition (alternatives), of which
 *   both or neither would show in one of the three states;
 * - a heading whose section would be empty in a state it shows in;
 * - words that pair the sides ("women and men", "women’s and men’s", "Women or Men", "for both")
 *   in a part that shows while one side is off.
 *
 * Pure.
 */

import type { Block, ListItem, OneSideWording, ShopState } from '@/content/types'
import { SHOP_STATES, shownIn } from '@/lib/sides'
import type { CopyIssue } from './copy-checks'

/** A state as a sentence ends it: "while the shop sells women only". */
export const STATE_PHRASE: Record<ShopState, string> = {
  both: 'while the shop sells women and men',
  women: 'while the shop sells women only',
  men: 'while the shop sells men only',
}

/** What the three checkboxes are called (SIDES.md §12.1), in the order they are shown. */
export const STATE_LABELS: Record<ShopState, string> = {
  both: 'Women and men',
  women: 'Women only',
  men: 'Men only',
}

const PAIRED = /\bwomen and men\b|\bwomen[’']s and men[’']s\b|\bwomen or men\b|\bfor both\b/i

export const PAIRED_NOTE = 'This may be incorrect when only one department is shown. Use {{sidesPhrase}} or {{clothingPhrase}}, or choose when it shows.'

/** The states both conditions allow (an item inside a section shows only where the section does). */
function within(outer: readonly ShopState[] | undefined, inner: readonly ShopState[] | undefined): ShopState[] {
  return SHOP_STATES.filter((state) => shownIn(outer, state) && shownIn(inner, state))
}

/**
 * Whether words shown in these states, with these one-side versions, pair the sides where one is
 * off: the main words show in a one-side state that has no version of its own.
 */
function pairsTheSides(text: string, states: readonly ShopState[], wording: OneSideWording | undefined): boolean {
  if (!PAIRED.test(text)) return false
  return states.some((state) => state !== 'both' && !wording?.[state])
}

/** The one-side versions that pair the sides themselves. */
function pairedVersions(wording: OneSideWording | undefined, states: readonly ShopState[]): ('women' | 'men')[] {
  return (['women', 'men'] as const).filter((side) => states.includes(side) && wording?.[side] && PAIRED.test(wording[side]!))
}

function textNotes(text: string, wording: OneSideWording | undefined, states: readonly ShopState[], path: string, wordingPath: string): CopyIssue[] {
  const notes: CopyIssue[] = []
  if (pairsTheSides(text, states, wording)) notes.push({ path, message: PAIRED_NOTE })
  for (const side of pairedVersions(wording, states)) notes.push({ path: `${wordingPath}.${side}`, message: PAIRED_NOTE })
  return notes
}

/** Notes on a list's points and a table's rows that pair the sides. */
function itemNotes(block: Block, at: string): CopyIssue[] {
  if (block.type === 'list') {
    return block.items.flatMap((item: string | ListItem, i) => {
      const states = within(block.shownWhen, typeof item === 'string' ? undefined : item.shownWhen)
      return typeof item === 'string'
        ? textNotes(item, undefined, states, `${at}.items.${i}`, `${at}.items.${i}.oneSide`)
        : textNotes(item.text, item.oneSide, states, `${at}.items.${i}.text`, `${at}.items.${i}.oneSide`)
    })
  }
  if (block.type === 'table') {
    return block.rows.flatMap((row, r) => {
      const cells = Array.isArray(row) ? row : row.cells
      const states = within(block.shownWhen, Array.isArray(row) ? undefined : row.shownWhen)
      return cells.flatMap((cell, c) => (pairsTheSides(cell, states, undefined) ? [{ path: Array.isArray(row) ? `${at}.rows.${r}.${c}` : `${at}.rows.${r}.cells.${c}`, message: PAIRED_NOTE }] : []))
    })
  }
  return []
}

const isHeading = (block: Block) => block.type === 'h2' || block.type === 'h3'
const headingLevel = (block: Block) => (block.type === 'h2' ? 2 : block.type === 'h3' ? 3 : 9)

/**
 * The notes on a list of sections, by path (`${prefix}.3.text`, `${prefix}.4`): alternative
 * photographs, headings left with nothing under them, and words that pair the sides.
 */
export function sideNotes(blocks: readonly Block[], prefix = 'blocks'): CopyIssue[] {
  const notes: CopyIssue[] = []
  blocks.forEach((block, index) => {
    const at = `${prefix}.${index}`
    const states = within(undefined, block.shownWhen)

    // Words that pair the sides.
    switch (block.type) {
      case 'p':
      case 'h2':
      case 'h3':
      case 'note':
      case 'quote':
        notes.push(...textNotes(block.text, block.oneSide, states, `${at}.text`, `${at}.oneSide`))
        break
      case 'dl':
        block.items.forEach((item, i) => {
          if (pairsTheSides(item.text, states, undefined)) notes.push({ path: `${at}.items.${i}.text`, message: PAIRED_NOTE })
        })
        break
      case 'faq':
        block.items.forEach((item, i) => {
          if (pairsTheSides(item.answer, states, undefined)) notes.push({ path: `${at}.items.${i}.answer`, message: PAIRED_NOTE })
        })
        break
      default:
        notes.push(...itemNotes(block, at))
    }

    // Two photographs in a row, each with a condition: one of them in every state.
    const previous = blocks[index - 1]
    if (block.type === 'image' && previous?.type === 'image' && block.shownWhen && previous.shownWhen) {
      const odd = SHOP_STATES.some((state) => Number(shownIn(previous.shownWhen, state)) + Number(shownIn(block.shownWhen, state)) !== 1)
      if (odd) notes.push({ path: at, message: 'With these settings, both photographs or neither will sometimes show.' })
    }

    // A heading with nothing under it in a state it shows in.
    if (isHeading(block)) {
      const level = headingLevel(block)
      const under: Block[] = []
      for (const next of blocks.slice(index + 1)) {
        if (isHeading(next) && headingLevel(next) <= level) break
        under.push(next)
      }
      if (under.length) {
        const empty = states.filter((state) => under.every((b) => !shownIn(b.shownWhen, state) || (isHeading(b) && headingLevel(b) > level)))
        if (empty.length) notes.push({ path: at, message: `Nothing under this heading shows ${empty.map((s) => STATE_PHRASE[s]).join(' or ')}. Set the heading to show only when its content does.` })
      }
    }
  })
  return notes
}

/** Notes on a page's or story's own words with one-side versions (description, introduction). */
export function wordingNotes(fields: readonly { path: string; text: string | undefined; oneSide?: OneSideWording }[]): CopyIssue[] {
  return fields.flatMap((field) => (field.text ? textNotes(field.text, field.oneSide, SHOP_STATES, field.path, `${field.path}OneSide`) : []))
}
