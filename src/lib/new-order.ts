/**
 * An order staff take in the office (Orders, New order), added up. The form shows this as it is filled
 * in and the server works it out again before it writes anything (src/server/admin/new-order.ts), from
 * the same functions as checkout: pricing.ts, discounts.ts and gst.ts. Pure.
 */

import { priceBag } from './bag-pricing'
import { share, type Discount } from './discounts'
import type { GstRule } from './gst'
import { formatINR, type Paise } from './money'
import { isReplacement, STAFF_DISCOUNT_LABEL, type OfficePayment, type OrderSource } from './office-orders'
import { totals, type DeliveryMethod, type PricedLineInput, type Totals } from './pricing'
import type { ShopRules } from './shop-rules'

/** How staff take an order: every way but the shop itself. */
export type OfficeSource = Exclude<OrderSource, 'shop'>

export interface NewOrderLine {
  variantId: number
  unitPrice: Paise
  quantity: number
  gstRule: GstRule
  productId: number
  categoryId: number
  onSale: boolean
}

export interface NewOrderChoices {
  source: OfficeSource
  delivery: DeliveryMethod
  /** Sold at a stall and handed over there: no delivery, so no fee. */
  handedOver: boolean
  waiveFees: boolean
  /** Null while nothing is chosen: the way that was cannot be used for this order any more. */
  payment: 'cod' | OfficePayment | null
  /** Taken off the goods by staff, in place of any offer running; null when none is. */
  amountOff: Paise | null
}

/** Who an order is for, as the form holds it: the fields that a customer found by their mobile number fills in. */
export interface CustomerFields {
  email: string
  address: { fullName: string; pin: string; line1: string; line2: string; landmark: string; city: string; stateCode: string }
}

/**
 * Those fields once the mobile number is another one. What the customer found `before` brought goes with
 * them, wherever nobody has typed over it: the next customer is never sent somebody else's messages, or a
 * parcel with somebody else's landmark. What the customer `found` now has is filled in where nothing was
 * typed, their address as a whole or not at all.
 */
export function customerFields(typed: CustomerFields, before: CustomerFields | null, found: CustomerFields | null): CustomerFields {
  const own = (value: string, brought: string | undefined) => (value === brought ? '' : value)
  const { address: a } = typed
  const b = before?.address
  // The city and state belong to the PIN code: one typed since keeps them, though they may be the same as before.
  const pin = own(a.pin, b?.pin)
  const address = {
    fullName: own(a.fullName, b?.fullName),
    pin,
    line1: own(a.line1, b?.line1),
    line2: own(a.line2, b?.line2),
    landmark: own(a.landmark, b?.landmark),
    city: pin ? a.city : own(a.city, b?.city),
    stateCode: pin ? a.stateCode : own(a.stateCode, b?.stateCode),
  }
  const email = own(typed.email, before?.email)
  if (!found) return { email, address }
  const { fullName, ...where } = address
  const blank = Object.values(where).every((value) => !value.trim())
  return { email: email.trim() ? email : found.email, address: { ...(blank ? found.address : address), fullName: fullName.trim() ? fullName : found.address.fullName } }
}

export interface NewOrderFigures {
  /** The lines as they are charged: at no price for a replacement, and with their shares of the discount. */
  lines: PricedLineInput[]
  /** The discount the order gets: the amount staff took off, or the best offer running. Free delivery takes nothing off the goods: its amount is 0. */
  discount: { id: number | null; label: string; amount: Paise; onlineOnly?: boolean } | null
  totals: Totals
}

export function newOrderFigures(
  lines: readonly NewOrderLine[],
  choices: NewOrderChoices,
  shop: { rules: ShopRules; offers: readonly Discount[]; remote: boolean; stateCode: string | undefined; now: Date },
): NewOrderFigures {
  const free = isReplacement(choices)
  // No fee is charged for a replacement or an item handed over, nor when staff waive them.
  const noFees = free || choices.handedOver || choices.waiveFees
  const rules = noFees ? { ...shop.rules, standardFee: 0, remoteFee: null, expressFee: 0, codFee: 0 } : shop.rules
  const options = { delivery: choices.delivery, remote: shop.remote, payment: free ? null : choices.payment, placeOfSupplyStateCode: shop.stateCode, now: shop.now }
  if (!free && choices.amountOff === null) {
    const { applied, lines: input, totals: t } = priceBag(lines.map((l) => ({ ...l, key: l.variantId })), { offers: shop.offers, entered: null }, rules, options)
    return { lines: input, discount: applied && { id: applied.id, label: applied.label, amount: applied.amount, onlineOnly: applied.onlineOnly }, totals: t }
  }
  // What staff take off replaces any offer. A replacement has no price to take it off.
  const goods = lines.map((l) => (free ? 0 : l.unitPrice * l.quantity))
  const amount = Math.min(choices.amountOff ?? 0, goods.reduce((sum, value) => sum + value, 0))
  const shares = share(amount, goods)
  const input = lines.map((l, i): PricedLineInput => ({ unitPrice: free ? 0 : l.unitPrice, quantity: l.quantity, gstRule: l.gstRule, discount: shares[i]! }))
  return { lines: input, discount: amount > 0 ? { id: null, label: STAFF_DISCOUNT_LABEL, amount } : null, totals: totals(input, rules, options) }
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
  if (rules.maxItems !== null && t.itemCount > rules.maxItems) past.push(`Customers can order up to ${rules.maxItems === 1 ? '1 item' : `${rules.maxItems} items`} at a time.`)
  if (t.goods < rules.minOrder) past.push(`The minimum order value is ${formatINR(rules.minOrder)}.`)
  if (choices.payment === 'cod') {
    const amount = t.goods + t.deliveryFee
    if (amount > rules.codMaxOrder) past.push(`Cash on delivery is offered on orders up to ${formatINR(rules.codMaxOrder)}.`)
    if (amount < rules.codMinOrder) past.push(`Cash on delivery is offered on orders from ${formatINR(rules.codMinOrder)}.`)
  }
  return past
}
