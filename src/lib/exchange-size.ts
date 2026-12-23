import { ONE_SIZE } from './sizes'

/** The size a reason asks for instead, read from its words: the owner writes the reasons (Settings, Policies). */
export type Misfit = 'smaller' | 'larger'

export function misfitOf(reason: string): Misfit | null {
  const big = /\b(big|large|loose|long|wide)\b/i.test(reason)
  const small = /\b(small|tight|short|narrow)\b/i.test(reason)
  // "Too big or too small" says neither way.
  return big === small ? null : big ? 'smaller' : 'larger'
}

/**
 * The size to offer first for an exchange: the nearest one available that is smaller for "Too big" and
 * larger for "Too small", by the product's own order of sizes. Null when there is none that way (the
 * customer chooses, or takes the refund), and for any other reason unless only one size is left.
 * When the fault is ours, the size bought is among those available, and is the one to send again.
 */
export function suggestedExchangeSize(order: readonly string[], own: string, available: readonly string[], reason: string): string | null {
  const wanted = misfitOf(reason)
  if (!wanted) return available.includes(own) ? own : available.length === 1 ? available[0]! : null
  const at = order.indexOf(own)
  if (at < 0) return null
  const towards = wanted === 'smaller' ? order.slice(0, at).reverse() : order.slice(at + 1)
  return towards.find((size) => available.includes(size)) ?? null
}

/** What a return form offers for one item: the arguments of `suggestedExchangeSize`. */
type Offer = Parameters<typeof suggestedExchangeSize>

/**
 * The size to exchange for once the reason or the quantity has changed, from the one held until then: the size
 * offered first, unless the customer picked another. A size picked that can no longer be sent is given up for no
 * other: the customer chooses again.
 */
export function heldExchangeSize(held: string | null, before: Offer, now: Offer): string | null {
  if (held === null || held === suggestedExchangeSize(...before)) return suggestedExchangeSize(...now)
  return now[2].includes(held) ? held : null
}

/** The sizes with enough left to exchange so many of an item. */
export function enoughLeft<S extends { stock: number }>(sizes: readonly S[], quantity: number): S[] {
  return sizes.filter((s) => s.stock >= quantity)
}

/** "Only 1 left in L"; of an item in one size, "Only 1 left". */
export function onlyLeft(stock: number, size: string): string {
  return `Only ${stock} left${size === ONE_SIZE ? '' : ` in ${size}`}`
}
