/**
 * Pure helpers that turn a stored order into what the payment page and the order confirmation
 * show: summary rows, totals, the delivery row and plain-English lists. The order's own figures
 * (worked out by `totals()` when it was placed) are used as they are, never recomputed.
 */

import { formatWeekdayDate } from './dates'
import { discountRowLabel } from './discounts'
import { formatINR, type Paise } from './money'
import { splitTax } from './gst'
import { OFFICE_PROVIDER } from './office-orders'
import { feeBreakdown, withinCodLimits, type Totals } from './pricing'
import { productHref } from './product-address'
import type { ShopRules } from './shop-rules'
import { ONE_SIZE } from './sizes'

export interface StoredOrderLine {
  id: number
  name: string
  fabricLine: string
  colourName: string
  sizeLabel: string
  quantity: number
  unitPrice: Paise
  productSlug: string
  imageSrc: string
  imageAlt: string
  /** Sold as not returnable, or for exchange only (src/lib/return-terms.ts). */
  noReturns?: boolean
  exchangeOnly?: boolean
}

/** A row for OrderSummary (the `SummaryLine` shape). */
export interface OrderSummaryRow {
  id: number
  name: string
  fabricLine: string
  colourName: string
  sizeLabel: string
  quantity: number
  unitPrice: Paise
  href?: string
  image: { src: string; alt: string }
  noReturns?: boolean
  exchangeOnly?: boolean
}

/** Summary rows for an order's lines. `link: false` on the payment page, where leaving is not invited. */
export function orderSummaryRows(lines: readonly StoredOrderLine[], options: { link?: boolean } = {}): OrderSummaryRow[] {
  const link = options.link ?? true
  return lines.map((l) => ({
    id: l.id,
    name: l.name,
    fabricLine: l.fabricLine,
    colourName: l.colourName,
    sizeLabel: l.sizeLabel,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    ...(link ? { href: productHref(l.productSlug, { name: l.colourName }) } : {}),
    image: { src: l.imageSrc, alt: l.imageAlt },
    ...(l.noReturns ? { noReturns: true } : l.exchangeOnly ? { exchangeOnly: true } : {}),
  }))
}

/** What an order's discount row is called: "Any 2 shirts for ₹1,799", "Code WELCOME10"; null without a discount. */
export function orderDiscountLabel(order: { discountCode: string | null; discountLabel: string | null }): string | null {
  return order.discountLabel ? discountRowLabel({ code: order.discountCode, label: order.discountLabel }) : null
}

/**
 * The order's stored totals in the shape OrderSummary reads: the goods, the discount, the fees and the
 * GST inside them as totals() gave them when the order was placed (never worked out again). Which ways to pay
 * its total still allows (a payment tried again) follow the store's limits now.
 */
export function orderTotals(
  order: {
    subtotal: Paise
    discount: Paise
    deliveryMethod: 'standard' | 'express'
    deliveryFee: Paise
    deliveryDiscount: Paise
    codFee: Paise
    feeGstRate: number
    deliveryFeeTax: Paise
    codFeeTax: Paise
    taxTotal: Paise
    total: Paise
    lines: readonly { quantity: number }[]
  },
  rules: Pick<ShopRules, 'upiMaxPerTransaction' | 'codMaxOrder' | 'codMinOrder'>,
): Totals {
  // Paid any way but cash on delivery, the order carries no cash on delivery fee.
  const beforeCodFee = order.total - order.codFee
  return {
    itemCount: order.lines.reduce((n, l) => n + l.quantity, 0),
    subtotal: order.subtotal,
    discount: order.discount,
    goods: order.subtotal - order.discount,
    delivery: order.deliveryMethod,
    deliveryFee: order.deliveryFee,
    deliveryDiscount: order.deliveryDiscount,
    codFee: order.codFee,
    feeGstRate: order.feeGstRate,
    deliveryFeeTax: order.deliveryFeeTax,
    codFeeTax: order.codFeeTax,
    freeDeliveryShortfall: 0,
    tax: order.taxTotal,
    total: order.total,
    split: null,
    upiAvailable: beforeCodFee <= rules.upiMaxPerTransaction,
    codAvailable: withinCodLimits(beforeCodFee, rules),
  }
}

/**
 * An order not yet paid for, paid in cash instead: the same goods and delivery with the cash on
 * delivery fee and the GST inside it added, as totals() adds them at checkout.
 */
export function paidInCash(online: Totals, rules: Pick<ShopRules, 'codFee' | 'sellerStateCode'>, placeOfSupplyStateCode: string): Totals {
  const codFeeTax = feeBreakdown(rules.codFee, online.feeGstRate).tax
  const tax = online.tax + codFeeTax
  return { ...online, codFee: rules.codFee, codFeeTax, tax, total: online.total + rules.codFee, split: splitTax(tax, rules.sellerStateCode, placeOfSupplyStateCode) }
}

/**
 * The fees inside an order's total, for its messages: "including ₹79 for delivery", "with free
 * delivery", "including ₹49 for cash on delivery, with free delivery".
 */
export function feesPhrase(order: { deliveryFee: Paise; codFee: Paise }): string {
  const cod = order.codFee > 0 ? `${formatINR(order.codFee)} for cash on delivery` : ''
  if (order.deliveryFee > 0) return `including ${formatINR(order.deliveryFee)} for delivery${cod ? ` and ${cod}` : ''}`
  return cod ? `including ${cod}, with free delivery` : 'with free delivery'
}

/** The stored delivery estimate ("2026-10-29") as a date at noon in India. */
export function arrivalDate(estimatedDelivery: string): Date {
  return new Date(`${estimatedDelivery}T12:00:00+05:30`)
}

/** "Thursday 29 October" */
export function arrivalLabel(estimatedDelivery: string): string {
  return formatWeekdayDate(arrivalDate(estimatedDelivery))
}

/** "Delivery, arrives Thursday 29 October" or "Express delivery, arrives Monday 26 October". */
export function deliveryRowLabel(method: 'standard' | 'express', arrives: string): string {
  return `${method === 'express' ? 'Express delivery' : 'Delivery'}, arrives ${arrives}`
}

/**
 * Product names as a phrase: "The Oxford Shirt", "The Oxford Shirt and the Linen Shirt", "The Oxford Shirt, the
 * Linen Shirt and the Denim Shirt". A leading "The" is lowered after the first name.
 */
export function itemNames(names: readonly string[]): string {
  const lowered = names.map((n, i) => (i > 0 ? n.replace(/^The /, 'the ') : n))
  if (lowered.length <= 1) return lowered[0] ?? ''
  return `${lowered.slice(0, -1).join(', ')} and ${lowered.at(-1)}`
}

/**
 * The same phrase for the middle of a sentence, as the return card and the Account board say it:
 * "the Oxford Shirt", "the Oxford Shirt and the Linen Shirt" ("refunded for the Oxford Shirt").
 */
export function piecesInSentence(names: readonly string[]): string {
  return itemNames(names).replace(/^The /, 'the ')
}

type Described = { name: string; colourName: string; size: string }

/**
 * The names of a return's items, with the colour and size of a product that is in it more than once, so that a
 * sentence tells them apart: "The Linen Shirt (White, size L)", "The Linen Shirt (White, size M)". Given all that
 * was `ordered`, also where the order holds the product in another colour or size: a customer who orders two sizes
 * to keep one reads which of them the return is for.
 */
export function namesApart(lines: readonly Described[], ordered: readonly Described[] = lines): string[] {
  const twice = (l: Described) =>
    lines.some((other) => other !== l && other.name === l.name) || ordered.some((other) => other.name === l.name && (other.colourName !== l.colourName || other.size !== l.size))
  return lines.map((l) => (twice(l) ? `${l.name} (${l.colourName}, ${l.size === ONE_SIZE ? 'one size' : `size ${l.size}`})` : l.name))
}

/** How many of an item ordered more than once are meant: "quantity 1 of 2", "quantity 2" for both. Null for one ordered alone. */
export function howMany(count: number, ordered: number): string | null {
  if (ordered < 2 || !count) return null
  return count < ordered ? `quantity ${count} of ${ordered}` : `quantity ${count}`
}

/** The name of a return's item (`namesApart`) with how many are in the return: "The Oxford Shirt (quantity 1 of 2)", "The Oxford Shirt (White, size L, quantity 2)". */
export function withQuantity(name: string, count: number, ordered: number): string {
  const many = howMany(count, ordered)
  if (!many) return name
  return name.endsWith(')') ? `${name.slice(0, -1)}, ${many})` : `${name} (${many})`
}

/**
 * What did not come of an item in a return, named as in a sentence: "The parcel did not contain the Oxford
 * Shirt.", "For the Oxford Shirt, we received 1 item instead of 2.". Null when all that was booked came.
 */
export function notInParcel(item: string, received: number, booked: number): string | null {
  if (received >= booked) return null
  return received ? `For ${item}, we received ${received} ${received === 1 ? 'item' : 'items'} instead of ${booked}.` : `The parcel did not contain ${item}.`
}

/** Said where nothing was taken and a customer's bank may still show that it was: "within 5 to 7 working days" (the refund times of Settings, Policies). */
export const bankReversal = ({ refundWindow }: { refundWindow: string }) => `If your bank shows a deduction, it will be reversed within ${refundWindow}.`

/** The reason stored on a payment attempt closed because the shopper checked out the same bag again. */
export const REPLACED_BY_NEW_ORDER = 'Replaced by a new order'

/**
 * The ways an order is paid: UPI, card, net banking and cash on delivery at checkout, and a bank
 * transfer or cash on an order the office takes or marks as paid (src/lib/office-orders.ts). EMI is not offered
 * (STITCHFORD.md §5); the database's type still holds the value for older payments
 * (src/server/db/schema.ts), and the words below read such a payment as the card it was made on.
 */
export type PaymentMethod = 'upi' | 'card' | 'netbanking' | 'cod' | 'bank' | 'cash'

/** "UPI", "card", "net banking", "cash on delivery": for paidBy and lists of ways to pay. */
export function paymentMethodName(method: PaymentMethod | null | undefined): string {
  switch (method) {
    case 'upi':
      return 'UPI'
    case 'card':
      return 'card'
    case 'netbanking':
      return 'net banking'
    case 'cod':
      return 'cash on delivery'
    case 'bank':
      return 'bank transfer'
    case 'cash':
      return 'cash'
    case null:
    case undefined:
      return 'the payment method chosen'
    default:
      // An older payment the database still marks EMI: it was made on a credit card.
      return 'card'
  }
}

/** "by UPI", "by bank transfer", "in cash": for "Paid ₹88,300 by UPI". */
export function paidBy(method: PaymentMethod | null | undefined): string {
  return method === 'cash' ? 'in cash' : `by ${paymentMethodName(method)}`
}

/**
 * The way to pay chosen at checkout, without any payment's details (the office's "Chosen at
 * checkout"): "UPI", "Credit or debit card", "Net banking", "Cash on delivery". Never "UPI, by QR
 * code", which only a payment can say.
 */
export function paymentChoice(method: PaymentMethod): string {
  return method === 'upi' ? 'UPI' : paymentMethodDetail({ method })
}

/** The payment method in a table row: "UPI, ananyarao@okicici", "Card ending 1111", "Net banking". */
export function paymentMethodDetail(payment: { method: PaymentMethod; provider?: string; upiId?: string | null; cardLast4?: string | null }): string {
  switch (payment.method) {
    case 'upi':
      // A payment the office recorded came some other way than the checkout's QR code.
      return payment.upiId ? `UPI, ${payment.upiId}` : payment.provider === OFFICE_PROVIDER ? 'UPI' : 'UPI, by QR code'
    case 'bank':
      return 'Bank transfer'
    case 'cash':
      return 'Cash'
    case 'netbanking':
      return 'Net banking'
    case 'cod':
      return 'Cash on delivery'
    default:
      // A card, or an older payment the database still marks EMI: it was made on a credit card.
      return payment.cardLast4 ? `Card ending ${payment.cardLast4}` : 'Credit or debit card'
  }
}
