import { formatINR, type Paise } from '@/lib/money'
import { discountPercent } from '@/ui/Price'

/*
 * What the office says about a price and its "was" price (src/lib/prior-price.ts): the words under
 * the price form as it is typed, in the publish dialog and in a product's history. Pure functions,
 * shared by the forms and the pages.
 */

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
  /** `shop`: published now. `draft`: not published, so the price shows once it is. `new`: not added yet. */
  state: 'shop' | 'draft' | 'new'
  /** The price is the one saved already, so nothing is judged again. */
  saved?: boolean
}

/** What customers see once the price is saved: the price they pay, and the "was" price or why there is none. */
export function priceOutcome({ name, price, salePrice, priorPrice, lowest, state, saved = false }: PriceOutcome): string {
  const published = state === 'shop'
  const pay = `${published ? 'Customers pay' : 'Once it is published, customers pay'} ${formatINR(salePrice ?? price)}`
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

/** One side of a price change in the audit log. Entries from before the shop kept a record of its prices have no `priorPrice`. */
export interface RecordedChange {
  price?: number
  salePrice?: number | null
  priorPrice?: number | null
}

/** A price in a product's history: "₹899, was ₹1,049", "₹899 (sale price, MRP ₹1,049)", "₹1,049"; "no price" before a draft had one. */
export function priceInHistory({ price = 0, salePrice, priorPrice }: RecordedChange): string {
  if (!price) return 'no price'
  if (salePrice == null) return formatINR(price)
  return priorPrice != null ? `${formatINR(salePrice)}, was ${formatINR(priorPrice)}` : `${formatINR(salePrice)} (sale price, MRP ${formatINR(price)})`
}
