/**
 * GST for goods sold at GST-inclusive prices (the price on the tag is the MRP).
 *
 * Apparel and clothing accessories (HSN chapters 61 and 62), as revised from 22 September 2025:
 *   5%  when the sale value of a piece is ₹2,500 or less
 *   18% when it is above ₹2,500
 * Other goods use a fixed rate set on the product. Confirm rates with the client's accountant.
 *
 * Supply within the seller's state is taxed as CGST + SGST (half each); supply to another
 * state is taxed as IGST.
 */

import type { Paise } from './money'

/** `pieces`: how many one item holds, when it is a pack (the clothing rate goes by the value of a piece). */
export type GstRule = { kind: 'apparel'; pieces?: number } | { kind: 'fixed'; ratePercent: number }

export const APPAREL_THRESHOLD: Paise = 2_500_00

export function gstRatePercent(rule: GstRule, unitPriceInclusive: Paise): number {
  if (rule.kind === 'fixed') return rule.ratePercent
  // The threshold applies to the value before tax. Test the lower slab first.
  const valueAtLowerSlab = (unitPriceInclusive * 100) / 105 / (rule.pieces ?? 1)
  return valueAtLowerSlab <= APPAREL_THRESHOLD ? 5 : 18
}

export interface GstBreakdown {
  ratePercent: number
  /** Value before tax for the whole line. */
  taxable: Paise
  /** Tax included in the line price. */
  tax: Paise
}

/** Splits a GST-inclusive line into taxable value and tax, rounding to the paisa per unit. */
export function inclusiveBreakdown(rule: GstRule, unitPriceInclusive: Paise, quantity: number): GstBreakdown {
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Quantity must be a positive whole number')
  return unitsBreakdown(rule, Array.from({ length: quantity }, () => unitPriceInclusive))
}

/**
 * The same for a line whose units were sold at these prices: a discount shared between them can leave
 * a paisa's difference (src/lib/discounts.ts). A line has one rate, by what a unit of it cost on
 * average, because the invoice taxes the line as one row: a discount that brings a piece to ₹2,500
 * or less before tax brings its rate to 5% (the value of a supply is its price less a discount given
 * with it, CGST Act s.15(3)(a)).
 */
export function unitsBreakdown(rule: GstRule, unitPricesInclusive: readonly Paise[]): GstBreakdown {
  if (!unitPricesInclusive.length) throw new Error('Quantity must be a positive whole number')
  const total = unitPricesInclusive.reduce((t, price) => t + price, 0)
  const ratePercent = gstRatePercent(rule, Math.floor(total / unitPricesInclusive.length))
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
