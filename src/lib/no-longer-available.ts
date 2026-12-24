/**
 * The words for pieces that cannot be ordered because they were taken off the shop: archived or made a
 * draft again, hidden with their category, colour or size, or their side turned off (spec/SIDES.md §13,
 * §14; DESIGN.md §13 glossary: "No longer available"), wherever they show: the bag and the wishlist,
 * checkout's note and its refusal on Pay. Pure; amounts are passed back separately so the page sets
 * them in a `.price` span.
 */

import { formatINR, type Paise } from './money'
import { sizeAfterColour } from './sizes'
import { inSentence, pieceList } from '@/ui/ShopTheLook/words'

/** The refusal of any step with such a piece (add to bag, wishlist, Notify me, a quantity). */
export const NO_LONGER_AVAILABLE = 'This item is no longer available.'

/** The heading of the bag's and the wishlist's group. */
export const NO_LONGER_AVAILABLE_HEADING = 'No longer available'

/** The bag's group sentence: "This item is no longer available, so it is not included in your total." */
export function bagGroupSentence(count: number): string {
  return count === 1 ? 'This item is no longer available, so it is not included in your total.' : 'These items are no longer available, so they are not included in your total.'
}

/** The wishlist's group sentence. */
export function wishlistGroupSentence(count: number): string {
  return count === 1 ? 'This item is no longer available. It stays in your wishlist until you remove it.' : 'These items are no longer available. They stay in your wishlist until you remove them.'
}

/**
 * What an item of a bag is called once it can no longer be ordered: with its size, when that alone was
 * taken off the shop and its colour is still sold ("The Linen Shirt in White in size M (40)").
 */
export function goneItem(line: { title: string; sizeLabel: string; sizeGone?: boolean }): string {
  return line.sizeGone ? inSize(line) : line.title
}

/** "The Oxford Shirt in White in size M (40)": an item of the bag with its size as well. One named so already stays as it is. */
export function inSize({ title, sizeLabel }: { title: string; sizeLabel: string }): string {
  const size = ` in ${sizeAfterColour(sizeLabel)}`
  return title.endsWith(size) ? title : title + size
}

/** Checkout's note under the order summary: "Not included: the Linen Shirt, which is no longer available. It stays in your bag until you remove it." */
export function notIncludedNote(names: readonly string[]): string {
  const list = pieceList(names.map(inSentence))
  return names.length === 1
    ? `Not included: ${list}, which is no longer available. It stays in your bag until you remove it.`
    : `Not included: ${list}, which are no longer available. They stay in your bag until you remove them.`
}

/** The announcement when a line has just become unavailable in an open bag (§13.1). */
export function justUnavailable(name: string): string {
  return `${name} is no longer available, so it is not included in your total.`
}

/**
 * Checkout's refusal on Pay when something became unavailable while the shopper was paying (§13.3):
 * nothing was reserved or charged. `total` is the new total (null when nothing is left to order); the
 * page sets it in a `.price` span between `lead` and `tail`; `text` is the whole sentence.
 */
export function unavailableRefusal(names: readonly string[], total: Paise | null): { lead: string; total: Paise | null; tail: string; text: string } {
  if (total === null || names.length === 0) {
    const text = 'The items in your bag are no longer available, so your order could not be placed. You have not been charged. Please add other items to your bag to continue.'
    return { lead: text, total: null, tail: '', text }
  }
  const list = pieceList(names)
  const lead =
    names.length === 1
      ? `${list} is no longer available, so it is not included in this order. Your total is now `
      : `${list} are no longer available, so they are not included in this order. Your total is now `
  const tail = '. You have not been charged. Please review your order and place it again.'
  return { lead, total, tail, text: `${lead}${formatINR(total)}${tail}` }
}
