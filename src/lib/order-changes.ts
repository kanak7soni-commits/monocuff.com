/**
 * An order's money after staff change what is in it before it is dispatched (items cancelled, a size
 * exchanged for another), and after a correction moves it to another state. Everything is worked out
 * again by the shop's own rules (pricing.ts, discounts.ts, gst.ts) from what the order was charged:
 * its prices, its discount's shares and its GST rates, never today's settings.
 *
 * The discount kept on the items that remain is the share already given to them, whether or not they
 * would still qualify for it; the delivery and cash on delivery fees stay as charged, so a customer
 * never pays more because an item left the order.
 */

import { paidForUnits } from './discounts'
import { splitTax, type TaxSplit } from './gst'
import type { Paise } from './money'
import { feeBreakdown, feeGstRate, priceLine } from './pricing'

export interface ChangeableLine {
  quantity: number
  unitPrice: Paise
  /** The line's share of the order's discount. */
  discount: Paise
  gstRate: number
}

export interface ChangedLine extends ChangeableLine {
  taxable: Paise
  tax: Paise
}

/** The line with `count` of its items gone: what stays keeps its own share of the discount. Null when nothing stays. */
export function lineLess(line: ChangeableLine, count: number): ChangedLine | null {
  const quantity = line.quantity - count
  if (quantity <= 0) return null
  return repriced({ ...line, quantity, discount: line.unitPrice * quantity - paidForUnits(line, quantity) })
}

/** The `count` items taken out of the line, as a line of their own (they go on in another size): with lineLess they add up to the line. */
export function lineOf(line: ChangeableLine, count: number): ChangedLine {
  const kept = line.quantity - count
  return repriced({ ...line, quantity: count, discount: line.unitPrice * count - paidForUnits(line, count, kept) })
}

function repriced(line: ChangeableLine): ChangedLine {
  // The rate the order was charged, never worked out again: the rules may have changed since.
  const priced = priceLine({ unitPrice: line.unitPrice, quantity: line.quantity, discount: line.discount, gstRule: { kind: 'fixed', ratePercent: line.gstRate } })
  return { quantity: line.quantity, unitPrice: line.unitPrice, discount: line.discount, gstRate: line.gstRate, taxable: priced.taxable, tax: priced.tax }
}

export interface OrderFigures extends TaxSplit {
  subtotal: Paise
  discount: Paise
  feeGstRate: number
  deliveryFeeTax: Paise
  codFeeTax: Paise
  taxTotal: Paise
  total: Paise
}

/** The order's figures over its lines as they are now, with its fees as charged. */
export function orderFigures(
  lines: readonly { quantity: number; unitPrice: Paise; discount: Paise; gstRate: number; tax: Paise }[],
  fees: { deliveryFee: Paise; codFee: Paise },
  states: { seller: string; placeOfSupply: string },
): OrderFigures {
  const subtotal = lines.reduce((t, l) => t + l.unitPrice * l.quantity, 0)
  const discount = lines.reduce((t, l) => t + l.discount, 0)
  const rate = feeGstRate(lines)
  const deliveryFeeTax = feeBreakdown(fees.deliveryFee, rate).tax
  const codFeeTax = feeBreakdown(fees.codFee, rate).tax
  const taxTotal = lines.reduce((t, l) => t + l.tax, 0) + deliveryFeeTax + codFeeTax
  return {
    subtotal,
    discount,
    feeGstRate: rate,
    deliveryFeeTax,
    codFeeTax,
    taxTotal,
    ...splitTax(taxTotal, states.seller, states.placeOfSupply),
    total: subtotal - discount + fees.deliveryFee + fees.codFee,
  }
}
