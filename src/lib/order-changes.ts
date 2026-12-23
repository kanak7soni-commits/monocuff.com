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

import { addressInline, sameAddress, type WrittenAddress } from './address'
import { asSeen } from './admin-products'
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

type NamedAddress = WrittenAddress & { fullName: string; landmark?: string | null }

/**
 * Who an order's invoice is made out to, as Edit details shows it: the billing name whenever the order
 * has a billing address of its own, even one under the customer's name, so a blank name is only ever an
 * invoice made out to the delivery name and address; and that address, when it is another one.
 */
export function billingShown(order: { shippingAddress: NamedAddress; billingAddress: NamedAddress | null }): { name: string; address: string | null } {
  const billed = order.billingAddress
  return { name: billed?.fullName ?? '', address: billed && !sameAddress(billed, order.shippingAddress) ? addressInline(billed) : null }
}

/* ───────────────────────── What a page showed ───────────────────────── */

/*
 * An order's page sends back what its forms were opened with (`asSeen`), and the step compares it with
 * the order as it is by then, under its lock: a change someone else has made since is never undone
 * unseen (src/server/admin/order-step.ts changedSince).
 */

/** Edit details: every value its fields show, with the billing address it states. */
export function detailsSeen(order: { shippingAddress: NamedAddress; billingAddress: NamedAddress | null; mobile: string; email: string; gstin: string | null; estimatedDelivery: string }): string {
  const { shippingAddress: to, billingAddress: billed } = order
  return asSeen(to.fullName, addressInline(to), to.landmark ?? '', order.mobile, order.email, billed ? billed.fullName : null, billed ? addressInline(billed) : null, order.gstin, order.estimatedDelivery)
}

/** Cancel item and Change size: the item's size and how many the order has of it. */
export function itemSeen(line: { size: string; quantity: number }): string {
  return asSeen(line.size, line.quantity)
}

/** Cancel order: every item it lists. */
export function itemsSeen(lines: readonly { id: number; size: string; quantity: number }[]): string {
  return asSeen(...[...lines].sort((a, b) => a.id - b.id).flatMap((l) => [l.id, l.size, l.quantity]))
}

/** Mark as packed and Mark as dispatched: what is in the parcel, and what its label says. */
export function parcelSeen(order: { shippingAddress: NamedAddress; mobile: string }, lines: Parameters<typeof itemsSeen>[0]): string {
  const { shippingAddress: to } = order
  return asSeen(to.fullName, addressInline(to), to.landmark ?? '', order.mobile, itemsSeen(lines))
}
