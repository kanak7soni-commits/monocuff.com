import { z } from 'zod'
import { readPeriod, type PeriodFields } from './admin-discounts'
import { asSeen, MAX_PRICE, parseRupees } from './admin-products'
import { formatINR, type Paise } from './money'
import { lowestPriceBefore, wasPriceIfSaved, type OfferedPrice } from './prior-price'

/*
 * A sale set on several products at once (Catalogue, Products, Set a sale; STITCHFORD.md §5): a
 * percentage off each regular price, or one sale price, from now or from a time to come, until it
 * is ended or until a time to come. Pure functions, shared by the page (which lists each product's
 * sale price as it is typed) and the server (src/server/admin/sales.ts, which judges it again).
 */

/** What is taken off: a percentage of the regular price, or the price customers pay. */
export type SaleOffer = { kind: 'percent'; percent: number } | { kind: 'price'; price: Paise }

/** The sale price of a product: a percentage off its regular price is rounded to the nearest rupee. */
export function salePriceOf(regular: Paise, offer: SaleOffer): Paise {
  return offer.kind === 'price' ? offer.price : Math.round((regular * (100 - offer.percent)) / 10_000) * 100
}

/** What a sale needs to know of a product. */
export interface SaleProduct {
  /** The regular price (the MRP); 0 while a draft has none. */
  regular: Paise
  /** What customers pay now. */
  price: Paise
  onSale: boolean
  priorPrice: Paise | null
  /** When the sale it is in ends by itself (`saleEnd`). */
  endsAt: Date | null
  /** Every price it was offered at. */
  history: readonly OfferedPrice[]
}

/** A sale set to start later. */
export interface SaleToCome {
  price: Paise
  startsAt: Date
  endsAt: Date | null
}

/** When the sale a product is in ends by itself, or null. A product keeps one end (products.sale_ends_at): while a sale is to come it is that sale's, as only a sale without an end can have another to come. */
export function saleEnd(product: { saleStartsAt: Date | null; saleEndsAt: Date | null }): Date | null {
  return product.saleStartsAt ? null : product.saleEndsAt
}

/**
 * What Set a sale showed of a product, sent back with the form and compared under the product's lock: its
 * prices, the end of the sale it is in, and the sale to come. A sale a colleague set meanwhile is then never
 * replaced unseen, and the same sale is never set twice: its own price would be the lowest of the 30 days
 * before, and the "was" price would go.
 */
export function saleSeen({ regular, price, endsAt, next }: Pick<SaleProduct, 'regular' | 'price' | 'endsAt'> & { next: SaleToCome | null }): string {
  return asSeen(regular, price, endsAt?.getTime() ?? null, next?.price ?? null, next?.startsAt.getTime() ?? null, next?.endsAt?.getTime() ?? null)
}

/** Why the sale cannot be set on a product, or null. `startsAt` is null for a sale that starts now. */
export function saleProblem(product: Pick<SaleProduct, 'regular' | 'onSale' | 'endsAt'>, salePrice: Paise, startsAt: Date | null): string | null {
  if (!product.regular) return 'It has no price yet. Add its price first.'
  if (salePrice < 100) return 'Its sale price would be below ₹1.'
  if (salePrice >= product.regular) return `The sale price must be lower than its price, ${formatINR(product.regular)}.`
  if (startsAt && product.onSale && product.endsAt) return 'It is on sale until a set time. End that sale first, or start this one now.'
  return null
}

/** The "was" price customers would see with the sale, and the lowest price it is judged against, if nothing changes before it starts. */
export function saleOutcome(product: SaleProduct, salePrice: Paise, startsAt: Date | null, now: Date): { priorPrice: Paise | null; lowest: Paise | null } {
  const lowest = lowestPriceBefore(product.history, startsAt ?? now)
  return { priorPrice: wasPriceIfSaved(product, { price: salePrice, onSale: true }, lowest), lowest }
}

/** The form, as typed: a percentage or a price, and when the sale starts and ends in Indian time, each blank for now and for no end. */
export interface SaleFormValue extends PeriodFields {
  kind: SaleOffer['kind']
  percent: string
  price: string
}

export const NEW_SALE: SaleFormValue = { kind: 'percent', percent: '', price: '', startDate: '', startTime: '', endDate: '', endTime: '' }

const text = z.string().trim().max(20).catch('')
/** The same, from a form sent by the browser. */
export const saleFormSchema = z.object({ kind: z.enum(['percent', 'price']).catch('percent'), percent: text, price: text, startDate: text, startTime: text, endDate: text, endTime: text })

export const MAX_SALE_PERCENT = 90

/** A sale to set: its offer, and when it starts (null for now) and ends (null for when it is ended). */
export interface SaleInput {
  offer: SaleOffer
  startsAt: Date | null
  endsAt: Date | null
}

export type SaleErrors = Partial<Record<keyof SaleFormValue, string>>

export function readSaleOffer(v: Pick<SaleFormValue, 'kind' | 'percent' | 'price'>): { offer: SaleOffer | null; errors: SaleErrors } {
  if (v.kind === 'percent') {
    const percent = /^\d{1,2}$/.test(v.percent.trim()) ? Number(v.percent) : 0
    return percent >= 1 && percent <= MAX_SALE_PERCENT ? { offer: { kind: 'percent', percent }, errors: {} } : { offer: null, errors: { percent: `Enter a whole number from 1 to ${MAX_SALE_PERCENT}.` } }
  }
  const price = parseRupees(v.price)
  return price != null && price >= 100 && price <= MAX_PRICE ? { offer: { kind: 'price', price }, errors: {} } : { offer: null, errors: { price: 'Enter a whole number of rupees, for example 799.' } }
}

/** Reads the form at `now`, with every problem beside its field. */
export function readSale(v: SaleFormValue, now: Date): { ok: true; sale: SaleInput } | { ok: false; errors: SaleErrors } {
  const { offer, errors: offerErrors } = readSaleOffer(v)
  const { startsAt, endsAt, errors: periodErrors } = readPeriod(v)
  const errors: SaleErrors = { ...offerErrors, ...periodErrors }
  if (startsAt && startsAt <= now) errors.startDate ??= 'Enter a start that has not passed, or leave it blank to start now.'
  if (endsAt && endsAt <= now) errors.endDate ??= 'Enter an end that has not passed.'
  return offer && !Object.keys(errors).length ? { ok: true, sale: { offer, startsAt, endsAt } } : { ok: false, errors }
}
