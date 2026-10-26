/**
 * The one place totals are worked out, so the bag, checkout, payment page, confirmation and
 * invoice always agree. Prices are GST-inclusive; tax is the GST already inside them.
 */

import { store } from '@/theme/store'
import { noCostEmiFrom } from './emi'
import { inclusiveBreakdown, splitTax, type GstRule, type TaxSplit } from './gst'
import type { Paise } from './money'

export interface PricedLineInput {
  unitPrice: Paise
  quantity: number
  gstRule: GstRule
}

export interface PricedLine {
  unitPrice: Paise
  quantity: number
  lineTotal: Paise
  gstRate: number
  taxable: Paise
  tax: Paise
}

export interface Totals {
  itemCount: number
  subtotal: Paise
  deliveryFee: Paise
  /** GST included in the subtotal (delivery is free or GST-inclusive). */
  tax: Paise
  total: Paise
  split: TaxSplit | null
  /** Lowest no-cost EMI monthly figure, when EMI is offered. */
  emiFrom: Paise | null
  upiAvailable: boolean
  codAvailable: boolean
}

export function priceLine(input: PricedLineInput): PricedLine {
  const b = inclusiveBreakdown(input.gstRule, input.unitPrice, input.quantity)
  return {
    unitPrice: input.unitPrice,
    quantity: input.quantity,
    lineTotal: input.unitPrice * input.quantity,
    gstRate: b.ratePercent,
    taxable: b.taxable,
    tax: b.tax,
  }
}

export function totals(
  lines: readonly PricedLineInput[],
  options: { deliveryFee?: Paise; placeOfSupplyStateCode?: string } = {},
): Totals {
  const priced = lines.map(priceLine)
  const subtotal = priced.reduce((t, l) => t + l.lineTotal, 0)
  const deliveryFee = options.deliveryFee ?? 0
  // Express delivery is a service charged at 18% GST, included in the fee.
  const deliveryTax = deliveryFee ? deliveryFee - Math.round((deliveryFee * 100) / 118) : 0
  const tax = priced.reduce((t, l) => t + l.tax, 0) + deliveryTax
  const total = subtotal + deliveryFee
  return {
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    subtotal,
    deliveryFee,
    tax,
    total,
    split: options.placeOfSupplyStateCode ? splitTax(tax, store.sellerStateCode, options.placeOfSupplyStateCode) : null,
    emiFrom: noCostEmiFrom(total),
    upiAvailable: total <= store.policies.upiMaxPerTransaction,
    codAvailable: total <= store.policies.codMaxOrder,
  }
}
