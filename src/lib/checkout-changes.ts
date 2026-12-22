/**
 * What checkout showed against what placing the order would charge (src/server/orders.ts
 * `placeOrder`): the form posts the lines and the total it showed, and the order is placed only
 * when they are still what the bag and the live settings give. Pure; amounts are passed back
 * separately so the page sets them in a `.price` span.
 */

import { formatINR, type Paise } from './money'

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
  const tail = '. You have not been charged. Please review your order and place it again.'
  return { lead, total, tail, text: `${lead}${formatINR(total)}${tail}` }
}
