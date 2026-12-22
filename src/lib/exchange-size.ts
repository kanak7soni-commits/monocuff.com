/** The reasons that say which way the size was wrong (RETURN_REASONS, src/lib/refunds.ts). */
export type Misfit = 'smaller' | 'larger'

export function misfitOf(reason: string): Misfit | null {
  return reason === 'Too big' ? 'smaller' : reason === 'Too small' ? 'larger' : null
}

/**
 * The size to offer first for an exchange: the nearest one available that is smaller for "Too big" and
 * larger for "Too small", by the product's own order of sizes. Null when there is none that way (the
 * customer chooses, or takes the refund), and for any other reason unless only one size is left.
 */
export function suggestedExchangeSize(order: readonly string[], own: string, available: readonly string[], reason: string): string | null {
  const wanted = misfitOf(reason)
  if (!wanted) return available.length === 1 ? available[0]! : null
  const at = order.indexOf(own)
  if (at < 0) return null
  const towards = wanted === 'smaller' ? order.slice(0, at).reverse() : order.slice(at + 1)
  return towards.find((size) => available.includes(size)) ?? null
}
