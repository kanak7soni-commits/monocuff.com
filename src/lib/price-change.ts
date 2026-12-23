import { z } from 'zod'
import { MAX_PRICE, parseRupees } from './admin-products'
import { gstRatePercent, type ClothingRates, type GstRule } from './gst'
import { formatINR, type Paise } from './money'
import type { OfferedPrice } from './prior-price'
import { saleOutcome, type SaleProduct } from './sale'

/*
 * One change to the prices of several products at once (Catalogue, Products, Change price;
 * STITCHFORD.md §13.8): raised or lowered by a percentage or an amount, to the rupee or to a price
 * that ends in 9. It changes the regular price, the MRP: a sale price, running or set to start,
 * stays as it is. Pure functions, shared by the page (which lists each product's new price as the
 * change is typed) and the server (src/server/admin/price-changes.ts, which works it out again).
 */

export interface PriceChange {
  direction: 'raise' | 'lower'
  /** A percentage of each price (to two decimals), or an amount. */
  by: { kind: 'percent'; percent: number } | { kind: 'amount'; amount: Paise }
  /** To the nearest rupee, or to the nearest price that ends in 9. */
  ending: 'rupee' | 'nine'
}

/**
 * The nearest price ending in 9, in rupees, the lower of two as near: 1,320 becomes 1,319. A price
 * raised never comes out at or below what it was, nor one lowered at or above it: it then takes the
 * next one the way it was going, so rounding never adds more than reaching that 9 needs.
 */
function endingInNine(rupees: number, before: number, direction: PriceChange['direction']): number {
  const below = Math.floor((rupees - 9) / 10) * 10 + 9
  const nearest = rupees - below <= below + 10 - rupees ? below : below + 10
  if (direction === 'raise') return nearest > before ? nearest : nearest + 10
  return nearest < before ? nearest : nearest - 10
}

/** A price once it is changed: whole rupees, and the price as it was when the change comes to less than half a rupee. */
export function changedPrice(price: Paise, { direction, by, ending }: PriceChange): Paise {
  const step = by.kind === 'amount' ? by.amount : (price * Math.round(by.percent * 100)) / 10_000
  const rupees = Math.round((direction === 'raise' ? price + step : price - step) / 100)
  const before = price / 100
  if (rupees === before) return price
  return (ending === 'nine' ? endingInNine(rupees, before, direction) : rupees) * 100
}

/** A product whose price is changed: what a sale needs to know of it, the sale set to start and its rule of GST. */
export interface PricedForChange extends SaleProduct {
  next: { price: Paise; startsAt: Date } | null
  gstRule: GstRule
}

/** Why a price cannot be changed, or null. A sale price must stay lower than the price, as on the product's own page. */
export function priceChangeProblem(product: Pick<PricedForChange, 'regular' | 'price' | 'onSale'> & { next: { price: Paise } | null }, price: Paise): string | null {
  if (!product.regular) return 'It has no price yet. Add its price first.'
  if (price < 100) return 'Its price would be below ₹1.'
  if (price > MAX_PRICE) return `Its price would be more than ${formatINR(MAX_PRICE)}.`
  if (product.onSale && product.price >= price) return `It is on sale at ${formatINR(product.price)}, and its price must stay higher than that. End the sale first.`
  if (product.next && product.next.price >= price) return `A sale at ${formatINR(product.next.price)} is set to start, and its price must stay higher than that. Cancel that sale first.`
  if (price === product.regular) return 'Its price would stay the same.'
  return null
}

/** What else follows from a new price. */
export interface PriceChangeOutcome {
  /** The "was" price the sale set to start will show, judged on its first day with the new price offered from now. */
  priorPrice: Paise | null
  /** The rate of GST, when the new price moves the product to another: at once, or once the sale it is in ends. */
  gst: { from: number; to: number } | null
}

export function priceChangeOutcome(product: PricedForChange, price: Paise, clothing: ClothingRates, now: Date): PriceChangeOutcome {
  const { next, gstRule, regular } = product
  const [from, to] = [gstRatePercent(gstRule, regular, clothing), gstRatePercent(gstRule, price, clothing)]
  const gst = from === to ? null : { from, to }
  if (!next) return { priorPrice: null, gst }
  // Customers pay the new price from now, where the product is in the shop at its regular price.
  const pays = product.onSale ? product.price : price
  const offered = !product.onSale && product.history.some((period) => period.until === null)
  const history: readonly OfferedPrice[] = offered ? [...product.history.map((period) => ({ ...period, until: period.until ?? now })), { price, from: now, until: null }] : product.history
  return { priorPrice: saleOutcome({ ...product, regular: price, price: pays, history }, next.price, next.startsAt, now).priorPrice, gst }
}

/* ───────────────────────── The form ───────────────────────── */

export interface PriceChangeValue {
  direction: PriceChange['direction']
  kind: PriceChange['by']['kind']
  percent: string
  amount: string
  ending: PriceChange['ending']
}

export const NEW_PRICE_CHANGE: PriceChangeValue = { direction: 'raise', kind: 'percent', percent: '', amount: '', ending: 'rupee' }

const text = z.string().trim().max(20).catch('')
/** The form, as the browser sends it. */
export const priceChangeSchema = z.object({
  direction: z.enum(['raise', 'lower']).catch('raise'),
  kind: z.enum(['percent', 'amount']).catch('percent'),
  percent: text,
  amount: text,
  ending: z.enum(['rupee', 'nine']).catch('rupee'),
})

/** The largest percentage: a price at most doubled, and one lowered never given away. */
export const MAX_CHANGE_PERCENT = { raise: 100, lower: 90 } as const

export type PriceChangeErrors = Partial<Record<'percent' | 'amount', string>>

/** Reads the form, with a problem beside its field. */
export function readPriceChange({ direction, kind, percent, amount, ending }: PriceChangeValue): { change: PriceChange | null; errors: PriceChangeErrors } {
  if (kind === 'percent') {
    const typed = /^\d{1,3}(?:\.\d{1,2})?$/.test(percent.trim()) ? Number(percent) : 0
    const most = MAX_CHANGE_PERCENT[direction]
    return typed > 0 && typed <= most ? { change: { direction, by: { kind, percent: typed }, ending }, errors: {} } : { change: null, errors: { percent: `Enter a percentage up to ${most}, for example 10 or 7.5.` } }
  }
  const typed = parseRupees(amount)
  return typed != null && typed >= 100 && typed <= MAX_PRICE ? { change: { direction, by: { kind, amount: typed }, ending }, errors: {} } : { change: null, errors: { amount: 'Enter a whole number of rupees, for example 100.' } }
}
