import { discountDates } from '@/lib/admin-discounts'
import type { ProductStatus } from '@/lib/admin-products'
import { formatINR, type Paise } from '@/lib/money'
import type { PriceChangeOutcome, PricedForChange } from '@/lib/price-change'
import { discountPercent } from '@/ui/Price'

/*
 * What the office says about a price and its "was" price (src/lib/prior-price.ts): the words under
 * the price form as it is typed, in the publish dialog and in a product's history. Pure functions,
 * shared by the forms and the pages.
 */

/** `shop`: customers see it now. `hidden`: published, in a category hidden from the shop. `draft`: not published. `new`: not added yet. */
export type PriceState = 'shop' | 'hidden' | 'draft' | 'new'

export const priceState = (product: { status: ProductStatus; categoryHidden: boolean }): PriceState => (product.status !== 'active' ? 'draft' : product.categoryHidden ? 'hidden' : 'shop')

const customersPay = (state: PriceState) => (state === 'shop' ? 'Customers pay' : `Once ${state === 'hidden' ? 'its category is shown' : 'it is published'}, customers pay`)

export interface PriceOutcome {
  /** The product's name, as in "The Chambray Shirt appears in Sale". */
  name: string
  /** The regular price (the MRP). */
  price: Paise
  /** The sale price; null when none is set. */
  salePrice: Paise | null
  /** The "was" price customers would see; null when none may be shown. */
  priorPrice: Paise | null
  /** The lowest price it was offered at in the last 30 days; null when it was not published. */
  lowest: Paise | null
  state: PriceState
  /** The price is the one saved already, so nothing is judged again. */
  saved?: boolean
}

/** What customers see once the price is saved: the price they pay, and the "was" price or why there is none. */
export function priceOutcome({ name, price, salePrice, priorPrice, lowest, state, saved = false }: PriceOutcome): string {
  const published = state === 'shop'
  const pay = `${customersPay(state)} ${formatINR(salePrice ?? price)}`
  if (salePrice == null) return `${pay}.`
  if (priorPrice != null) return `${pay}, was ${formatINR(priorPrice)} (${discountPercent(salePrice, priorPrice)}% off). ${name} ${published ? 'appears' : 'will appear'} in Sale.`
  const none = `${pay}. ${published ? 'No “was” price is shown and the product does not appear in Sale' : 'No “was” price will be shown and the product will not appear in Sale'}`
  if (state === 'new') return `${none}, because a new product has no earlier price.`
  if (saved) return `${none}.`
  return lowest == null ? `${none}, because it was not published in the last 30 days.` : `${none}, because its lowest price in the last 30 days was ${formatINR(lowest)}.`
}

/** How a price reads in the publish dialog: "₹899, was ₹1,049", or the price alone. */
export function priceInShop({ price, salePrice, priorPrice }: Pick<PriceOutcome, 'price' | 'salePrice' | 'priorPrice'>): string {
  const now = formatINR(salePrice ?? price)
  return priorPrice != null ? `${now}, was ${formatINR(priorPrice)}` : now
}

/** What a new regular price means for a product, in Change price: what customers pay, what becomes of its sale (running or set to start) and its rate of GST. */
export function newPriceOutcome(product: PricedForChange & { status: ProductStatus; categoryHidden: boolean }, price: Paise, { priorPrice, gst }: PriceChangeOutcome, now: Date): string {
  const state = priceState(product)
  const published = state === 'shop'
  const reduced = (salePrice: Paise, was: Paise | null) => `${formatINR(salePrice)}${was !== null ? `, was ${formatINR(was)}` : published ? ', with no “was” price' : ''}`
  const { next, endsAt } = product
  const until = endsAt ? `, until ${discountDates({ startsAt: null, endsAt }, now).replace(/^Until /, '')}. The new price applies after that.` : '. The new price applies once the sale ends.'
  return [
    product.onSale
      ? `Its sale price stays ${reduced(product.price, product.priorPrice)}${until}`
      : `${customersPay(state)} ${formatINR(price)}.`,
    next ? `${discountDates({ startsAt: next.startsAt, endsAt: null }, now)}, on sale at ${reduced(next.price, priorPrice)}.` : '',
    gst ? `GST changes from ${gst.from}% to ${gst.to}%${product.onSale ? ' once the sale ends' : ''}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}
