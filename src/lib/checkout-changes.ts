/**
 * What checkout showed against what placing the order would charge and promise (src/server/orders.ts
 * `placeOrder`): the form posts the lines, the total and the delivery date it showed, and the order
 * is placed only when they are still what the bag and the live settings give. Pure; amounts are
 * passed back separately so the page sets them in a `.price` span.
 */

import { inSentence, pieceList } from '@/ui/ShopTheLook/words'
import { formatINR, type Paise } from './money'

const PLACE_AGAIN = 'You have not been charged. Please review your order and place it again.'

type Line = { variantId: number; quantity: number }

/** True when both hold the same sizes in the same quantities, in any order. */
export function sameLineSet(a: readonly Line[], b: readonly Line[]): boolean {
  if (a.length !== b.length) return false
  const count = new Map<number, number>()
  for (const l of a) count.set(l.variantId, (count.get(l.variantId) ?? 0) + l.quantity)
  for (const l of b) count.set(l.variantId, (count.get(l.variantId) ?? 0) - l.quantity)
  return [...count.values()].every((n) => n === 0)
}

/**
 * The refusal on Pay when the total has changed since checkout was shown (an express fee or a price
 * changed in the office meanwhile): nothing was reserved or charged. "Your total is now ₹20,000. You
 * have not been charged. Please review your order and place it again."
 */
export function totalChangedRefusal(total: Paise): { lead: string; total: Paise; tail: string; text: string } {
  const lead = 'Your total is now '
  const tail = `. ${PLACE_AGAIN}`
  return { lead, total, tail, text: `${lead}${formatINR(total)}${tail}` }
}

/** "Your order will now arrive on Wednesday 6 January.": the delivery date is later than checkout showed. */
export function laterArrivalLine(arrives: string): string {
  return `Your order will now arrive on ${arrives}.`
}

/** The refusal on Pay when only the delivery date is later: the settings changed, or midnight or the cut-off passed, with checkout open. */
export function laterArrivalRefusal(arrives: string): string {
  return `${laterArrivalLine(arrives)} ${PLACE_AGAIN}`
}

/** The refusal on Pay when items have become not returnable since checkout was shown: "The Striped Oxford is now sold as not returnable, unless faulty or not what you ordered. …" */
export function noReturnsRefusal(names: readonly string[]): string {
  const [first = '', ...rest] = names
  return `${pieceList([first, ...rest.map(inSentence)])} ${names.length > 1 ? 'are' : 'is'} now sold as not returnable, unless faulty or not what you ordered. ${PLACE_AGAIN}`
}
