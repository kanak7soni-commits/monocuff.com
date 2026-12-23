/**
 * GST for goods sold at GST-inclusive prices (the price on the tag is the MRP).
 *
 * Apparel and clothing accessories (HSN chapters 61 and 62) are taxed by the value of a piece before
 * tax: a lower rate up to a limit and a higher one above it. Owners keep the limit, the two rates and
 * the day the next change starts in Settings, Contact and legal (`ShopRules.clothingGst`); a shop
 * starts with the rates in force from 22 September 2025: 5% up to ₹2,500, 18% above.
 * Other goods use a fixed rate set on the product. Confirm rates with the client's accountant. An
 * order keeps the rates it was placed with (order_lines.gst_rate).
 *
 * Supply within the seller's state is taxed as CGST + SGST (half each); supply to another
 * state is taxed as IGST.
 */

import { formatINR, type Paise } from './money'

/** `pieces`: how many one item holds, when it is a pack (the clothing rate goes by the value of a piece). */
export type GstRule = { kind: 'apparel'; pieces?: number } | { kind: 'fixed'; ratePercent: number }

/** GST on clothing from a day on: the rate up to a value of one piece before tax, and the rate above it. */
export interface ClothingRates {
  /** The first day it applies, "2025-09-22" (IST). */
  from: string
  limit: Paise
  lowRate: number
  highRate: number
}

/** The rates now, and the next change when it has been entered ahead. */
export interface ClothingGst extends ClothingRates {
  next: ClothingRates | null
}

/** The rates a shop starts with. */
export const STARTING_CLOTHING_GST: ClothingGst = { from: '2025-09-22', limit: 2_500_00, lowRate: 5, highRate: 18, next: null }

/** The rates on a day: the next change once its first day has begun in India. The moment is read only when a change is waiting. */
export function clothingRatesOn(gst: ClothingGst, at?: Date): ClothingRates {
  const { next, ...current } = gst
  return next && (at ?? new Date()).getTime() >= Date.parse(`${next.from}T00:00:00+05:30`) ? next : current
}

/** The rates as the settings form shows them: a next change that has begun is now the current one. */
export function currentClothingGst(gst: ClothingGst, now: Date): ClothingGst {
  return gst.next && clothingRatesOn(gst, now) === gst.next ? { ...gst.next, next: null } : gst
}

/** "5% where the value of a piece before tax is ₹2,500 or less, and 18% where it is higher", or "5%" when both rates are the same. */
export function clothingRatesPhrase(rates: Pick<ClothingRates, 'limit' | 'lowRate' | 'highRate'>): string {
  if (rates.lowRate === rates.highRate) return `${rates.lowRate}%`
  return `${rates.lowRate}% where the value of a piece before tax is ${formatINR(rates.limit)} or less, and ${rates.highRate}% where it is higher`
}

export function gstRatePercent(rule: GstRule, unitPriceInclusive: Paise, clothing: ClothingRates = STARTING_CLOTHING_GST): number {
  if (rule.kind === 'fixed') return rule.ratePercent
  // The limit applies to the value before tax. Test the lower rate first.
  const valueAtLowerRate = (unitPriceInclusive * 100) / (100 + clothing.lowRate) / (rule.pieces ?? 1)
  return valueAtLowerRate <= clothing.limit ? clothing.lowRate : clothing.highRate
}

export interface GstBreakdown {
  ratePercent: number
  /** Value before tax for the whole line. */
  taxable: Paise
  /** Tax included in the line price. */
  tax: Paise
}

/** Splits a GST-inclusive line into taxable value and tax, rounding to the paisa per unit. */
export function inclusiveBreakdown(rule: GstRule, unitPriceInclusive: Paise, quantity: number, clothing?: ClothingRates): GstBreakdown {
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Quantity must be a positive whole number')
  return unitsBreakdown(rule, Array.from({ length: quantity }, () => unitPriceInclusive), clothing)
}

/**
 * The same for a line whose units were sold at these prices: a discount shared between them can leave
 * a paisa's difference (src/lib/discounts.ts). A line has one rate, by what a unit of it cost on
 * average, because the invoice taxes the line as one row: a discount that brings a piece to the
 * limit or less before tax brings it to the lower rate (the value of a supply is its price less a discount given
 * with it, CGST Act s.15(3)(a)).
 */
export function unitsBreakdown(rule: GstRule, unitPricesInclusive: readonly Paise[], clothing?: ClothingRates): GstBreakdown {
  if (!unitPricesInclusive.length) throw new Error('Quantity must be a positive whole number')
  const total = unitPricesInclusive.reduce((t, price) => t + price, 0)
  const ratePercent = gstRatePercent(rule, Math.floor(total / unitPricesInclusive.length), clothing)
  const taxable = unitPricesInclusive.reduce((t, price) => t + Math.round((price * 100) / (100 + ratePercent)), 0)
  return { ratePercent, taxable, tax: total - taxable }
}

export interface TaxSplit {
  cgst: Paise
  sgst: Paise
  igst: Paise
}

export function splitTax(tax: Paise, sellerStateCode: string, placeOfSupplyStateCode: string): TaxSplit {
  if (sellerStateCode === placeOfSupplyStateCode) {
    const cgst = Math.floor(tax / 2)
    return { cgst, sgst: tax - cgst, igst: 0 }
  }
  return { cgst: 0, sgst: 0, igst: tax }
}
