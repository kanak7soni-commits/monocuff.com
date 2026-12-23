/**
 * The one place totals are worked out, so the bag, checkout, payment page, confirmation, invoice and
 * the office always agree (STITCHFORD.md §5). Prices and fees include GST; tax is the GST already
 * inside them. Nothing else works out a total, a fee or the GST inside one: an order keeps the
 * figures this gave when it was placed (src/lib/order-summary.ts reads them back).
 *
 * The order of the sum:
 *   goods (the lines at their prices) less the discount = the goods after discount. An order gets one
 *     discount (src/lib/discounts.ts decides which), shared between its lines and their units in
 *     whole paise; each unit's GST is worked out on what it costs after its share;
 *   delivery: standard is free when the goods after discount reach the free-delivery threshold, or
 *     when the discount is free delivery, and costs the standard fee otherwise (the remote fee at a
 *     remote PIN code, when there is one); express costs the express fee, or nothing from its own
 *     threshold;
 *   the cash on delivery fee, only when the payment method is cash on delivery;
 *   total = goods after discount + delivery fee + cash on delivery fee.
 *
 * The fees are charged by the seller with the goods, so they are part of the value of the supply
 * (CGST Act s.15(2)(c)) and taxed at the goods' rate: the highest GST rate among the order's lines
 * (5% for shirts), not as a separate service. To be confirmed with the owner's accountant (DESIGN.md
 * §17).
 *
 * The payment choices follow the money after the discount: cash on delivery while the goods after
 * discount and the delivery come to its smallest order at least and its largest at most (its own fee does not count towards them); UPI
 * while the total paid by UPI (which never carries the cash on delivery fee) is at most its limit.
 */

import { unitPrices } from './discounts'
import { clothingRatesOn, splitTax, unitsBreakdown, type ClothingRates, type GstRule, type TaxSplit } from './gst'
import type { Paise } from './money'
import type { PaymentMethod } from './order-summary'
import type { ShopRules } from './shop-rules'

/** What totals follow: the delivery fees and threshold, the cash on delivery fee, the payment limits, the seller's GST state and the GST on clothing (live settings). */
export type PricingRules = Pick<
  ShopRules,
  'sellerStateCode' | 'clothingGst' | 'freeDeliveryFrom' | 'standardFee' | 'remoteFee' | 'expressFee' | 'expressFreeFrom' | 'codFee' | 'upiMaxPerTransaction' | 'codMaxOrder' | 'codMinOrder'
>

export type DeliveryMethod = 'standard' | 'express'

export interface PricedLineInput {
  unitPrice: Paise
  quantity: number
  gstRule: GstRule
  /** The line's share of the order's discount, for all its units (`AppliedDiscount.byLine`); none when left out. */
  discount?: Paise
}

export interface PricedLine {
  unitPrice: Paise
  quantity: number
  /** The line at its price, before its discount. */
  lineTotal: Paise
  discount: Paise
  /** The rate, value before tax and GST of the line after its discount: they add up to what is paid for it. */
  gstRate: number
  taxable: Paise
  tax: Paise
}

/** A GST-inclusive fee: what is charged, its value before tax and the GST inside it. */
export interface FeeBreakdown {
  amount: Paise
  taxable: Paise
  tax: Paise
}

export interface Totals {
  itemCount: number
  /** The goods at their prices (GST inclusive), before any discount. */
  subtotal: Paise
  /** Taken off the goods: the lines' shares added up; 0 when no discount applies. */
  discount: Paise
  /** The goods after the discount: what free delivery and the payment limits compare. */
  goods: Paise
  delivery: DeliveryMethod
  /** GST inclusive: 0 when standard delivery is free. */
  deliveryFee: Paise
  /** The standard delivery fee the discount took away (free delivery), inside no other figure here; 0 otherwise. */
  deliveryDiscount: Paise
  /** GST inclusive: only when the payment method is cash on delivery. */
  codFee: Paise
  /** The GST rate of both fees: the highest among the lines (0 with no lines). */
  feeGstRate: number
  /** The GST inside the delivery fee and inside the cash on delivery fee. */
  deliveryFeeTax: Paise
  codFeeTax: Paise
  /**
   * How much more in goods makes standard delivery free ("Add ₹150 more for free delivery."): 0 once
   * it is free, for express, and for an order already placed.
   */
  freeDeliveryShortfall: Paise
  /** All the GST inside the total: the goods' and the fees'. */
  tax: Paise
  total: Paise
  split: TaxSplit | null
  /** UPI can pay this order: its total without a cash on delivery fee is within the UPI limit. */
  upiAvailable: boolean
  /** Cash on delivery can pay this order: the goods after discount and the delivery are within its limits. */
  codAvailable: boolean
}

export interface TotalsOptions {
  /** Standard unless express is chosen (checkout offers express only while it is switched on). */
  delivery?: DeliveryMethod
  /** The PIN code is in a remote area, where standard delivery may have a fee of its own (once it is known). */
  remote?: boolean
  /** The way to pay, once chosen: cash on delivery adds its fee. */
  payment?: PaymentMethod | null
  /** The order's discount is free delivery: standard delivery costs nothing. */
  freeDelivery?: boolean
  /** The state the goods go to: CGST + SGST within the seller's state, IGST elsewhere. */
  placeOfSupplyStateCode?: string
  /** The moment the order is placed, which decides the GST rates on clothing; now when left out. */
  now?: Date
}

/** One line priced, with its GST at the rates on clothing given (`clothingRatesOn(rules.clothingGst, now)`). */
export function priceLine(input: PricedLineInput, clothing?: ClothingRates): PricedLine {
  const { unitPrice, quantity, discount = 0 } = input
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Quantity must be a positive whole number')
  const lineTotal = unitPrice * quantity
  if (!Number.isInteger(discount) || discount < 0 || discount > lineTotal) throw new Error(`A line of ${lineTotal} cannot be discounted by ${discount}`)
  const b = unitsBreakdown(input.gstRule, unitPrices({ unitPrice, quantity, discount }), clothing)
  return { unitPrice, quantity, lineTotal, discount, gstRate: b.ratePercent, taxable: b.taxable, tax: b.tax }
}

/** The GST rate of the fees: the highest rate among the lines (5% for shirts; 18% once a line is taxed at 18%). */
export function feeGstRate(lines: readonly { gstRate: number }[]): number {
  return lines.reduce((rate, l) => Math.max(rate, l.gstRate), 0)
}

/** A GST-inclusive fee split into its value before tax and the GST inside it, to the paisa. */
export function feeBreakdown(amount: Paise, ratePercent: number): FeeBreakdown {
  const taxable = Math.round((amount * 100) / (100 + ratePercent))
  return { amount, taxable, tax: amount - taxable }
}

/** The delivery fee for goods worth `goods` after discount: each method free from its threshold; below it, express its fee, standard the standard or the remote fee. */
export function deliveryFeeFor(
  method: DeliveryMethod,
  goods: Paise,
  rules: Pick<PricingRules, 'freeDeliveryFrom' | 'standardFee' | 'remoteFee' | 'expressFee' | 'expressFreeFrom'>,
  remote = false,
): Paise {
  if (method === 'express') return rules.expressFreeFrom !== null && goods >= rules.expressFreeFrom ? 0 : rules.expressFee
  if (goods >= rules.freeDeliveryFrom) return 0
  return remote ? (rules.remoteFee ?? rules.standardFee) : rules.standardFee
}

/** Whether an amount (the goods after discount and the delivery) is within cash on delivery's smallest and largest order. */
export function withinCodLimits(amount: Paise, rules: Pick<PricingRules, 'codMaxOrder' | 'codMinOrder'>): boolean {
  return amount >= rules.codMinOrder && amount <= rules.codMaxOrder
}

/**
 * The totals of some lines under the store's rules, for a delivery method and (once chosen) a way to
 * pay. With no lines there is nothing to deliver, so no fee either.
 */
export function totals(lines: readonly PricedLineInput[], rules: PricingRules, options: TotalsOptions = {}): Totals {
  const clothing = clothingRatesOn(rules.clothingGst, options.now)
  const priced = lines.map((line) => priceLine(line, clothing))
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0)
  const subtotal = priced.reduce((t, l) => t + l.lineTotal, 0)
  const discount = priced.reduce((t, l) => t + l.discount, 0)
  const goods = subtotal - discount
  const delivery = options.delivery ?? 'standard'
  const charged = itemCount > 0 ? deliveryFeeFor(delivery, goods, rules, options.remote) : 0
  const deliveryDiscount = options.freeDelivery && delivery === 'standard' ? charged : 0
  const deliveryFee = charged - deliveryDiscount
  const codFee = itemCount > 0 && options.payment === 'cod' ? rules.codFee : 0
  const rate = feeGstRate(priced)
  const deliveryFeeTax = feeBreakdown(deliveryFee, rate).tax
  const codFeeTax = feeBreakdown(codFee, rate).tax
  const tax = priced.reduce((t, l) => t + l.tax, 0) + deliveryFeeTax + codFeeTax
  // What any way to pay but cash on delivery is asked for, and what the cash on delivery limit compares.
  const beforeCodFee = goods + deliveryFee
  const total = beforeCodFee + codFee
  return {
    itemCount,
    subtotal,
    discount,
    goods,
    delivery,
    deliveryFee,
    deliveryDiscount,
    codFee,
    feeGstRate: rate,
    deliveryFeeTax,
    codFeeTax,
    freeDeliveryShortfall: delivery === 'standard' && deliveryFee > 0 ? Math.max(0, rules.freeDeliveryFrom - goods) : 0,
    tax,
    total,
    split: options.placeOfSupplyStateCode ? splitTax(tax, rules.sellerStateCode, options.placeOfSupplyStateCode) : null,
    upiAvailable: beforeCodFee <= rules.upiMaxPerTransaction,
    codAvailable: withinCodLimits(beforeCodFee, rules),
  }
}
