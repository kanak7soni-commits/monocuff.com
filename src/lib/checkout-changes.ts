/**
 * What checkout showed against what placing the order would charge and promise (src/server/orders.ts
 * `placeOrder`): the form posts the lines, the total and the delivery date it showed, and the order
 * is placed only when they are still what the bag and the live settings give. Pure; amounts are
 * passed back separately so the page sets them in a `.price` span.
 */

import { inSentence, pieceList } from '@/ui/ShopTheLook/words'
import { formatINR, type Paise } from './money'
import type { ItemReturns } from './return-terms'
import type { ReturnWay } from './site/settings'

const PLACE_AGAIN = 'You have not been charged. Please review your order and place it again.'

/** Shown when the answer to a cash on delivery order never reached the page: it may have been placed all the same, and asking again then opens it (src/server/orders.ts). */
export const ORDER_ANSWER_LOST = 'The connection was lost before we could confirm your order. Please try again. If your order has already been placed, its confirmation will open.'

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

/** How far an item's own return terms go: not returnable, for exchange only, or as the policy says. */
const strictness = (item: ItemReturns | undefined) => (item?.noReturns ? 2 : item?.exchangeOnly ? 1 : 0)

/**
 * The refusal on Pay when the terms of returning something are less favourable than checkout showed
 * (changed in the office meanwhile, or by a sale that began): "The Striped Oxford can no longer be
 * returned or exchanged, unless faulty, delivered late or not what you ordered. …", "… can now only be
 * exchanged for another size, …", "A fee of ₹99 now applies to returns. …", "Doorstep pickup is no longer
 * available for returns. …". Null when they are as shown.
 */
export function returnsRefusal(
  now: { lines: readonly (ItemReturns & { variantId: number; name: string })[]; fee: Paise; by: ReturnWay },
  shown: { lines: readonly (ItemReturns & { variantId: number })[]; fee?: Paise; by?: ReturnWay },
): string | null {
  const stricter = now.lines.filter((item) => strictness(item) > strictness(shown.lines.find((line) => line.variantId === item.variantId)))
  const saying = (what: string, items: typeof stricter) => {
    const [first, ...rest] = [...new Set(items.map((item) => item.name))]
    return first ? [`${pieceList([first, ...rest.map(inSentence)])} ${what}, unless faulty, delivered late or not what you ordered.`] : []
  }
  // The fee is deducted from a refund, so it matters while something in the bag can be returned for one.
  const fee = shown.fee !== undefined && now.fee > shown.fee && now.lines.some((item) => !strictness(item)) ? [`A fee of ${formatINR(now.fee)} now applies to returns.`] : []
  // The way back matters while something in the bag can be sent back at all.
  const sent = shown.by === 'pickup' && now.by === 'customer' && now.lines.some((item) => strictness(item) < 2) ? ['Returns are now sent to us by tracked courier, as doorstep pickup is no longer available.'] : []
  const changes = [
    ...saying('can no longer be returned or exchanged', stricter.filter((item) => item.noReturns)),
    ...saying('can now only be exchanged for another size', stricter.filter((item) => !item.noReturns)),
    ...fee,
    ...sent,
  ]
  return changes.length ? [...changes, PLACE_AGAIN].join(' ') : null
}
