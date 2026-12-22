/**
 * An order staff take in the office (Orders, New order), added up. The form shows this as it is filled
 * in and the server works it out again before it writes anything (src/server/admin/new-order.ts), from
 * the same functions as checkout: pricing.ts, discounts.ts and gst.ts. Pure.
 */

import { bestOffer, share, type Discount } from './discounts'
import type { GstRule } from './gst'
import { formatINR, type Paise } from './money'
import { isReplacement, STAFF_DISCOUNT_LABEL, type OfficePayment, type OrderSource } from './office-orders'
import { totals, type DeliveryMethod, type PricedLineInput, type PricingRules, type Totals } from './pricing'

/** How staff take an order: every way but the shop itself. */
export type OfficeSource = Exclude<OrderSource, 'shop'>

export interface NewOrderLine {
  variantId: number
  unitPrice: Paise
  quantity: number
  gstRule: GstRule
  categoryId: number
  onSale: boolean
}

export interface NewOrderChoices {
  source: OfficeSource
  delivery: DeliveryMethod
  /** Sold at a stall and handed over there: no delivery, so no fee. */
  handedOver: boolean
  waiveFees: boolean
  payment: 'cod' | OfficePayment
  /** Taken off the goods by staff, in place of any offer running; null when none is. */
  amountOff: Paise | null
}

export interface NewOrderFigures {
  /** The lines as they are charged: at no price for a replacement, and with their shares of the discount. */
  lines: PricedLineInput[]
  /** The discount the order gets: the amount staff took off, or the best offer running. */
  discount: { id: number | null; label: string; amount: Paise } | null
  totals: Totals
}

export function newOrderFigures(
  lines: readonly NewOrderLine[],
  choices: NewOrderChoices,
  shop: { rules: PricingRules; offers: readonly Discount[]; remote: boolean; stateCode: string | undefined; now: Date },
): NewOrderFigures {
  const free = isReplacement(choices)
  const priced = lines.map((l) => ({ key: l.variantId, unitPrice: free ? 0 : l.unitPrice, quantity: l.quantity, categoryId: l.categoryId, onSale: l.onSale }))
  const goods = priced.reduce((t, l) => t + l.unitPrice * l.quantity, 0)
  let discount: NewOrderFigures['discount'] = null
  let shares: Paise[] = lines.map(() => 0)
  if (!free && choices.amountOff !== null) {
    const amount = Math.min(choices.amountOff, goods)
    if (amount > 0) {
      discount = { id: null, label: STAFF_DISCOUNT_LABEL, amount }
      shares = share(amount, priced.map((l) => l.unitPrice * l.quantity))
    }
  } else if (!free) {
    const offer = bestOffer(shop.offers, priced, shop.now)
    if (offer) {
      discount = { id: offer.id, label: offer.label, amount: offer.amount }
      shares = lines.map((l) => offer.byLine.get(l.variantId) ?? 0)
    }
  }
  const input = priced.map((l, i): PricedLineInput => ({ unitPrice: l.unitPrice, quantity: l.quantity, gstRule: lines[i]!.gstRule, discount: shares[i]! }))
  // No fee is charged for a replacement or an item handed over, nor when staff waive them.
  const noFees = free || choices.handedOver || choices.waiveFees
  const rules = noFees ? { ...shop.rules, standardFee: 0, remoteFee: null, expressFee: 0, codFee: 0 } : shop.rules
  return {
    lines: input,
    discount,
    totals: totals(input, rules, { delivery: choices.delivery, remote: shop.remote, payment: free ? null : choices.payment, placeOfSupplyStateCode: shop.stateCode, now: shop.now }),
  }
}

/**
 * The shop's limits this order is past, in words. Staff may go past them, so each is said and none
 * stops the order; stock, PIN codes and where express goes are not limits and are always checked.
 */
export function pastLimits(
  figures: Pick<NewOrderFigures, 'totals'>,
  lines: readonly Pick<NewOrderLine, 'quantity'>[],
  choices: Pick<NewOrderChoices, 'source' | 'payment'>,
  rules: { maxPerItem: number; maxItems: number | null; minOrder: Paise; codMaxOrder: Paise; codMinOrder: Paise },
): string[] {
  if (isReplacement(choices) || !lines.length) return []
  const t = figures.totals
  const past: string[] = []
  if (lines.some((l) => l.quantity > rules.maxPerItem)) past.push(`Customers can order up to ${rules.maxPerItem} of one item.`)
  if (rules.maxItems !== null && t.itemCount > rules.maxItems) past.push(`Customers can order up to ${rules.maxItems} items at a time.`)
  if (t.goods < rules.minOrder) past.push(`The minimum order value is ${formatINR(rules.minOrder)}.`)
  if (choices.payment === 'cod') {
    const amount = t.goods + t.deliveryFee
    if (amount > rules.codMaxOrder) past.push(`Cash on delivery is offered on orders up to ${formatINR(rules.codMaxOrder)}.`)
    if (amount < rules.codMinOrder) past.push(`Cash on delivery is offered on orders from ${formatINR(rules.codMinOrder)}.`)
  }
  return past
}
