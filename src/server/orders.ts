import 'server-only'

import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lt, ne, not, or, sql } from 'drizzle-orm'
import { revalidateTag } from 'next/cache'
import { z } from 'zod'
import { laterArrivalLine, laterArrivalRefusal, returnsRefusal, sameLineSet, totalChangedRefusal } from '@/lib/checkout-changes'
import { MAX_INSTRUCTIONS } from '@/lib/order-limits'
import { deliveryOptions, dispatchDate, expressOffered, isRemote, pinListed } from '@/lib/delivery'
import { formatWeekdayDate } from '@/lib/dates'
import { customersAddress } from '@/lib/given-name'
import { orderNumberFor } from '@/lib/ids'
import { sellerSnapshot } from '@/lib/invoice'
import { formatINR } from '@/lib/money'
import { orderTotals, REPLACED_BY_NEW_ORDER } from '@/lib/order-summary'
import { stockRefusal } from '@/lib/product-display'
import { priceBag } from '@/lib/bag-pricing'
import type { AppliedDiscount } from '@/lib/discounts'
import { awaitsConfirming, CONFIRM_FIRST } from '@/lib/office-orders'
import { codAtPin, PAY_METHOD_LABELS, withoutCash, type PayMethod } from '@/lib/pay-methods'
import { clothingRatesOn } from '@/lib/gst'
import { priceLine, type Totals } from '@/lib/pricing'
import { REFUND_DUE, whyRefundDue } from '@/lib/refunds'
import { limitedReturnsIn, promisedReturns } from '@/lib/return-terms'
import { shopRules, type ShopRules } from '@/lib/shop-rules'
import { stateByCode } from '@/lib/states'
import { goneItem, unavailableRefusal } from '@/lib/no-longer-available'
import { sellableSides } from '@/lib/sides'
import { RETURN_WAYS } from '@/lib/site/settings'
import { istDay } from '@/lib/working-days'
import { formatMobile, normaliseMobile } from './auth'
import { dropCode, getCart, takeOrdered, type CartView } from './cart'
import { db, type Tx } from './db/client'
import {
  cartLines,
  carts,
  orderLines,
  orders,
  payments,
  products,
  refunds,
  returns,
  shipments,
  users,
  variants,
  type AddressSnapshot,
  type PaymentEvent,
} from './db/schema'
import { codBlockedFor } from './cod-blocks'
import { codeRefusedNow, discountChoices, pricingLines, type DiscountCustomer } from './discounts'
import { isTestPayments } from './env'
import { sendOrderConfirmation } from './messages'
import { noticeNewOrder, noticeRefundDue } from './office-notices'
import { setAccountNewsletter, subscribe } from './newsletter'
import { categoryShown, variantOffered } from './off-shop'
import { lookupPinCode } from './pincode'
import { clientAddress, releaseRate, takeRate, waitPhrase, type RateRule } from './rate-limit'
import { sendsOnWhatsapp } from './senders/updates'
import { getViewer, requireViewer, type Viewer } from './session'
import { orderInCash, type OrderInCash } from './order-in-cash'
import { saveAddresses } from './saved-addresses'
import { notTakingOrders } from './shop-status'
import { getSettings } from './site'
import { sidesIn } from './back-in-stock'
import { recordStockMovements } from './stock-movements'
import { expireStaleOrders, releaseUnpaidOrdersOf, retryingTransaction } from './unpaid-orders'
import { testGateway } from './payments/test-gateway'
import { isUpiId } from '@/lib/refund-account'
import { holdsLink, oneLine } from '@/lib/typed-words'
import { NETBANKING_BANKS, type NextStep, type PaymentChoice, type PaymentProvider } from './payments/types'

export { REFUND_DUE }

/**
 * Why an order cannot be paid for this way now, or null when it can (Settings, Policies): a way that
 * is off, a total above the UPI limit, or cash on delivery outside its limits or at a PIN code
 * without it. `t` is the order's totals, whichever way they were worked out for.
 */
function methodRefusal(method: PayMethod, t: Pick<Totals, 'upiAvailable' | 'codAvailable' | 'goods' | 'deliveryFee'>, pin: string, rules: ShopRules): string | null {
  const another = 'Please choose another payment method.'
  if (!rules.payMethods.includes(method)) return `${PAY_METHOD_LABELS[method]} is currently unavailable. ${another}`
  if (method === 'upi' && !t.upiAvailable) return `UPI is available on orders up to ${formatINR(rules.upiMaxPerTransaction)}. ${another}`
  if (method !== 'cod') return null
  if (!codAtPin(pin, rules.codExcludedPins)) return `Cash on delivery is not available for PIN code ${pin}. ${another}`
  if (t.codAvailable) return null
  return t.goods + t.deliveryFee < rules.codMinOrder
    ? `Cash on delivery is available on orders of ${formatINR(rules.codMinOrder)} or more. ${another}`
    : `Cash on delivery is not available on orders above ${formatINR(rules.codMaxOrder)}. ${another}`
}

const GSTIN_UNAVAILABLE = 'Invoices with a business GSTIN are currently unavailable. Please remove the GSTIN to place your order.'

/** Raised inside the order transaction when stock ran out; rolls the transaction back. */
class StockShortage extends Error {}

/** Raised inside the order transaction when the bag is no longer the one checked: another request emptied or changed it. */
class BagChanged extends Error {}

/** Raised inside the order transaction when an item stopped being on sale between the check and the transaction (a side turned off, a category hidden). */
class BecameUnavailable extends Error {
  constructor(readonly variantIds: number[]) {
    super('An item is no longer available')
  }
}

/** Raised inside the order transaction when the discount code can no longer be used: its last use went to another order, say. */
class CodeRefused extends Error {}

const BAG_EMPTY = 'Your bag is empty.'
/** Another request changed the bag while this one waited for it. */
const BAG_CHANGED = 'Your bag has changed. Please review it and place your order again.'

/** True when the bag holds exactly these lines (variant and quantity), those no longer available included. */
function sameLines(cart: CartView, rows: readonly { variantId: number; quantity: number }[]): boolean {
  const all = [...cart.lines, ...cart.unavailable]
  if (rows.length !== all.length) return false
  return all.every((l) => rows.some((r) => r.variantId === l.variantId && r.quantity === l.quantity))
}

export function paymentProvider(): PaymentProvider {
  return testGateway
}

/* ───────────────────────── Checkout input ───────────────────────── */

/** A line a customer types: the name, or a line of the address. The shop repeats it in messages to the address typed with it, so it holds no line break and no link (src/lib/typed-words.ts). */
export const typedLine = (what: string, max: number, min = 0, missing?: string) =>
  z
    .string()
    .overwrite(oneLine)
    .min(min, missing)
    .max(max, `Please keep the ${what} to ${max} characters.`)
    .refine((line) => !holdsLink(line), `Enter the ${what} without a web or email address.`)

/** An address as checkout, the account and the office (New order, Edit details) take it. */
export const addressSchema = z.object({
  fullName: typedLine('name', 80, 2, 'Enter the full name.'),
  pin: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code, for example 400050.'),
  line1: typedLine('address', 120, 3, 'Enter the flat or house number and building.'),
  line2: typedLine('address', 120, 3, 'Enter the street, area or locality.'),
  landmark: typedLine('landmark', 120).optional().nullable(),
  city: typedLine('city', 60, 2, 'Enter the city.'),
  stateCode: z.string('Choose a state.').refine((c) => !!stateByCode(c), 'Choose a state.'),
})

/** A business's GSTIN, in capitals; blank for none. */
export const gstinField = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a 15-character GSTIN, for example 27ABCDE1234F1Z5.')
  .optional()
  .nullable()
  .or(z.literal(''))

export const EMAIL_PROBLEM = 'Enter an email address, for example name@example.in.'
export const MOBILE_PROBLEM = 'Enter a 10-digit mobile number, for example 98200 41873.'

/**
 * The payment methods the shop accepts. EMI is not one (STITCHFORD.md §5): a payment asked for by EMI,
 * or by any other method, is refused here, before anything is reserved or sent to the payment provider.
 */
const paymentSchema = z.discriminatedUnion(
  'method',
  [
    z.object({
      method: z.literal('upi'),
      flow: z.enum(['collect', 'qr']),
      upiId: z.string().trim().max(320).optional(),
    }),
    z.object({ method: z.literal('card') }),
    z.object({ method: z.literal('netbanking'), bank: z.enum(NETBANKING_BANKS) }),
    z.object({ method: z.literal('cod') }),
  ],
  { error: 'Choose a payment method.' },
)

/**
 * What checkout sends. Gift wrap and gift notes are not offered (STITCHFORD.md §5): a note sent all
 * the same is dropped with any other key this does not name, as zod objects do.
 */
export const checkoutSchema = z.object({
  mobile: z.string().refine((m) => !!normaliseMobile(m), MOBILE_PROBLEM),
  email: z.string().trim().toLowerCase().max(254, EMAIL_PROBLEM).email(EMAIL_PROBLEM),
  whatsappUpdates: z.boolean(),
  newsletter: z.boolean(),
  address: addressSchema,
  billingSame: z.boolean(),
  billingAddress: addressSchema.optional().nullable(),
  gstin: gstinField,
  /** Asked for only while Settings, Policies offers it; dropped otherwise. */
  deliveryInstructions: z.string().trim().max(MAX_INSTRUCTIONS, `Please keep the delivery instructions to ${MAX_INSTRUCTIONS} characters.`).optional().nullable(),
  deliveryMethod: z.enum(['standard', 'express']),
  payment: paymentSchema,
  /**
   * What the page showed: each line (variant and quantity, and whether it is sold as not returnable
   * or for exchange only), the total and the fee of a return in paise, how items come back, and the
   * delivery date. When a piece shown has become unavailable since (spec/SIDES.md §13.3), the bag's
   * lines have changed, or the total worked out now differs, the date is later or the return terms are
   * stricter (a fee, limit, price or holiday changed in the office meanwhile), nothing is reserved or
   * charged and the page says what changed instead, so the shopper gets only what they agreed to.
   * `shownAt`: when the page was drawn, by the server's clock (`placedSinceShown`).
   */
  expected: z
    .object({
      shownAt: z.iso.datetime().optional(),
      lines: z
        .array(z.object({ variantId: z.number().int().positive(), quantity: z.number().int().positive(), noReturns: z.boolean().optional(), exchangeOnly: z.boolean().optional() }))
        // As many as the most items an order may be allowed (Settings, Policies).
        .max(500),
      total: z.number().int().nonnegative(),
      arrives: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      returnFee: z.number().int().nonnegative().optional(),
      returnsBy: z.enum(RETURN_WAYS).optional(),
    })
    .optional(),
})

export type CheckoutInput = z.infer<typeof checkoutSchema>

export type PlaceOrderResult =
  | { ok: true; orderNumber: string; paymentId: string | null; next: NextStep }
  | {
      ok: false
      message: string
      fieldErrors?: Record<string, string>
      /**
       * Something the page showed is no longer available (§13.3): its names and the new total (null
       * when nothing is left to order). Nothing was reserved or charged.
       */
      unavailable?: { names: string[]; total: number | null }
      /**
       * The bag's lines (`lines: true`) or the total changed since checkout was shown: `total` is the
       * total now, and `reason` why, when a discount code is no longer used. Nothing was reserved or
       * charged.
       */
      changed?: { total: number; lines?: true; reason?: string }
      /** The delivery date is later than the page showed: the page asks for the dates again. Nothing was reserved or charged. */
      laterArrival?: true
      /** The shop is not taking orders (Settings, Shop status): `message` is the shop's own. */
      notTaking?: true
      /** The bag is past a limit of an order (Settings, Policies): `message` says what to change. */
      overLimit?: true
      /** Orders need an account (Settings, Policies) and nobody is signed in. */
      signIn?: true
    }

/** The refusal when pieces shown at checkout are no longer available. */
function unavailableResult(names: string[], total: number | null): PlaceOrderResult {
  return { ok: false, message: unavailableRefusal(names, total).text, unavailable: { names, total } }
}

/** The refusal when the discount code shown at checkout cannot be used after all, with the total without it. */
function codeRefusedResult(reason: string, total: number): PlaceOrderResult {
  return { ok: false, message: `${reason} ${totalChangedRefusal(total).text}`, changed: { total, reason } }
}

/** The address as an order keeps it. */
export function snapshot(a: z.infer<typeof addressSchema>, mobile: string): AddressSnapshot {
  return {
    fullName: a.fullName,
    mobile,
    pin: a.pin,
    line1: a.line1,
    line2: a.line2,
    landmark: a.landmark || null,
    city: a.city,
    stateCode: a.stateCode,
    stateName: stateByCode(a.stateCode)!.name,
  }
}

export async function nextOrderNumber(tx: Tx): Promise<string> {
  const [row] = (await tx.execute(sql`select nextval('order_number_seq')::int as n`)) as unknown as [{ n: number }]
  return orderNumberFor(row.n)
}

/**
 * Whether an order paid in cash on delivery waits on hold until staff have confirmed it with the
 * customer (Settings, Policies): every one, or the first with this mobile number or account that was
 * not cancelled. What the order is given for it; orders taken in the office are never held for this.
 */
async function heldToConfirm(tx: Tx, check: ShopRules['codCheck'], customer: { userId: string | null; mobile: string }, now: Date): Promise<{ heldAt?: Date; holdReason?: string }> {
  const held = { heldAt: now, holdReason: CONFIRM_FIRST }
  if (check !== 'first') return check === 'all' ? held : {}
  const [earlier] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(isNotNull(orders.placedAt), ne(orders.status, 'cancelled'), or(eq(orders.mobile, customer.mobile), customer.userId ? eq(orders.userId, customer.userId) : undefined)))
    .limit(1)
  return earlier ? {} : held
}

/* ───────────────────────── Place an order ───────────────────────── */

/** The answer for an order that is placed already: there is nothing more to pay, and its confirmation opens. */
const placed = (orderNumber: string): PlaceOrderResult => ({ ok: true, orderNumber, paymentId: null, next: { kind: 'complete' } })

/**
 * The order this customer has placed with exactly the items the page shows, since that page was drawn:
 * the answer to a cash on delivery order may be lost on its way, or another tab may have placed it.
 * "Your bag is empty" would then have them order everything again, so its confirmation opens instead.
 */
async function placedSinceShown(viewer: Viewer, expected: CheckoutInput['expected']): Promise<PlaceOrderResult | null> {
  if (!expected?.shownAt || !expected.lines.length) return null
  const since = await db
    .select({ id: orders.id, number: orders.number })
    .from(orders)
    .where(and(placedBy(viewer), gte(orders.placedAt, new Date(expected.shownAt)), ne(orders.status, 'cancelled')))
    .orderBy(desc(orders.placedAt))
    .limit(10)
  if (!since.length) return null
  const lines = await db
    .select({ orderId: orderLines.orderId, variantId: orderLines.variantId, quantity: orderLines.quantity })
    .from(orderLines)
    .where(inArray(orderLines.orderId, since.map((order) => order.id)))
  const same = since.find((order) => {
    const its = lines.filter((line) => line.orderId === order.id)
    return its.length === expected.lines.length && expected.lines.every((e) => its.some((line) => line.variantId === e.variantId && line.quantity === e.quantity))
  })
  return same ? placed(same.number) : null
}

/*
 * How many orders are taken in an hour: stock is held, and messages are sent, the moment one is placed,
 * so nobody can empty the shelves with a script or fill somebody else's telephone. Far more than
 * customers place; a network counts many of them, because phones share one address through their carrier.
 */
export const ORDERS_AN_HOUR = { customer: 10, mobile: 10, network: 100 } as const

async function orderRules(viewer: Viewer, mobile: string): Promise<RateRule[]> {
  const windowSeconds = 60 * 60
  // Others' orders given a customer's own number do not stop the customer, who has signed in with it.
  const [account] = viewer.userId ? await db.select({ mobile: users.mobile }).from(users).where(eq(users.id, viewer.userId)) : []
  return [
    { bucket: 'order:customer', key: viewer.userId ?? viewer.sessionId, max: ORDERS_AN_HOUR.customer, windowSeconds },
    { bucket: 'order:mobile', key: account?.mobile === mobile ? null : mobile, max: ORDERS_AN_HOUR.mobile, windowSeconds },
    { bucket: 'order:network', key: await clientAddress(), max: ORDERS_AN_HOUR.network, windowSeconds },
  ]
}

export async function placeOrder(raw: unknown, now = new Date()): Promise<PlaceOrderResult> {
  const parsed = checkoutSchema.safeParse(raw)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) fieldErrors[issue.path.join('.')] ??= issue.message
    return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors }
  }
  const paused = await notTakingOrders(now)
  if (paused) return { ok: false, message: paused, notTaking: true }
  const input = parsed.data
  const mobile = normaliseMobile(input.mobile)!
  // The limits and promises the customer was shown at checkout are the store's live settings: the
  // order is checked against the same ones (src/server/site getSettings()).
  const settings = await getSettings()
  // Asked for at checkout only while the shop offers WhatsApp; a form sent with it all the same is told by SMS.
  const whatsappUpdates = input.whatsappUpdates && sendsOnWhatsapp(settings)
  const rules = shopRules(settings)

  const pinInfo = await lookupPinCode(input.address.pin)
  if (!pinInfo) {
    return { ok: false, message: 'We could not find this PIN code.', fieldErrors: { 'address.pin': 'We could not find this PIN code. Please check it and try again.' } }
  }
  if (pinInfo.state.code !== input.address.stateCode) {
    return {
      ok: false,
      message: 'The PIN code and state do not match.',
      fieldErrors: { 'address.stateCode': `PIN code ${pinInfo.pin} is in ${pinInfo.state.name}.` },
    }
  }
  if (pinListed(pinInfo.pin, rules.notServed)) {
    return { ok: false, message: settings.delivery.notServedMessage, fieldErrors: { 'address.pin': settings.delivery.notServedMessage } }
  }
  // Express is offered only while it is switched on (Settings, Policies), and only to its cities.
  if (input.deliveryMethod === 'express' && !rules.expressOn) {
    return { ok: false, message: 'Express delivery is currently unavailable.', fieldErrors: { deliveryMethod: 'Express delivery is currently unavailable. Please choose standard delivery.' } }
  }
  if (input.deliveryMethod === 'express' && !expressOffered(pinInfo.pin, rules)) {
    return { ok: false, message: 'Express delivery is not available for this PIN code.', fieldErrors: { deliveryMethod: `Express delivery is available in ${settings.delivery.expressCities}. Please choose standard delivery for this PIN code.` } }
  }

  const viewer = await requireViewer()
  if (await codBlockedFor({ userId: viewer.userId, mobile, email: input.email })) rules.payMethods = withoutCash(rules.payMethods)
  if (!settings.policies.guestOn && !viewer.userId) return { ok: false, message: 'Please sign in to place your order.', signIn: true }
  if (input.gstin && !settings.policies.gstinOn) {
    return { ok: false, message: GSTIN_UNAVAILABLE, fieldErrors: { gstin: GSTIN_UNAVAILABLE } }
  }
  let cart = await getCart()
  // Only the pieces on sale are ordered (the sellable rule, spec/SIDES.md §2.4): a bag left with
  // none says so; one whose pieces all became unavailable while the page was open says that.
  if (!cart.id || cart.lines.length === 0) {
    const done = await placedSinceShown(viewer, input.expected)
    if (done) return done
    if (cart.unavailable.length) return unavailableResult([], null)
    return { ok: false, message: BAG_EMPTY }
  }
  // A piece that looks sold out may only be held by another shopper's order whose time to pay has
  // run out and that the scheduled job has not released yet: release those first, so the sale is
  // not lost (and the shopper not told it sold out) while the job is late or not yet set up.
  if (cart.lines.some((l) => l.quantity > l.stock) && (await expireStaleOrders()) > 0) cart = await getCart()

  // Sold out since the page was drawn: the page keeps what was typed, for when the bag has been put right.
  const short = stockRefusal(cart.lines)
  if (short) return { ok: false, message: short }

  // The limits of an order (Settings, Policies), as the bag and checkout showed them.
  if (cart.refusal) return { ok: false, message: cart.refusal, overLimit: true }

  const options = deliveryOptions(pinInfo.pin, pinInfo.state.code, now, rules)
  const chosen = options.find((o) => o.method === input.deliveryMethod) ?? options[0]!
  const remote = isRemote(pinInfo.pin, rules)
  const pricing = await pricingLines(cart.lines)
  if (pricing.length !== cart.lines.length) return { ok: false, message: BAG_CHANGED }
  const hsnOf = new Map(pricing.map((line) => [line.key, line.hsn]))
  // The discount is judged again now that the mobile number, the delivery and the way to pay are known:
  // a code for a first order, or for one use, may not be for this customer, and one for paying online
  // does not apply to cash on delivery. The fees and their GST are fixed here, with the order
  // (STITCHFORD.md §5): cash on delivery adds its fee.
  const customer: DiscountCustomer = { ...viewer, mobile }
  const pricedAs = { delivery: chosen.method, remote, payment: input.payment.method, placeOfSupplyStateCode: pinInfo.state.code, now }
  const { applied: discount, code, lines: pricedInput, totals: t } = priceBag(pricing, await discountChoices(cart.code?.code ?? null, customer), rules, pricedAs)
  // The GST rates on clothing the day it is placed, kept with its lines (Settings, Contact and legal).
  const clothing = clothingRatesOn(rules.clothingGst, now)

  // What the page showed, compared with the bag now (§13.3): a piece shown that has become
  // unavailable since (a side turned off while the shopper was paying) leaves the order, and the
  // shopper is shown the new total before anything is reserved or charged.
  if (input.expected) {
    const sellable = new Set(cart.lines.map((l) => l.variantId))
    const gone = cart.unavailable.filter((l) => input.expected!.lines.some((e) => e.variantId === l.variantId) && !sellable.has(l.variantId))
    if (gone.length) return unavailableResult(gone.map(goneItem), t.total)
    // The bag changed in another tab (a size swapped at the same price, a quantity), or a piece is
    // back on sale: the page is drawn again with the bag as it is.
    if (!sameLineSet(input.expected.lines, cart.lines)) {
      return (await placedSinceShown(viewer, input.expected)) ?? { ok: false, message: BAG_CHANGED, changed: { total: t.total, lines: true } }
    }
    // Return terms made stricter in the office while checkout was open: the page is drawn again with what applies now.
    const stricter = returnsRefusal({ lines: cart.lines, fee: settings.policies.returnFee, by: settings.policies.returnsBy }, { lines: input.expected.lines, fee: input.expected.returnFee, by: input.expected.returnsBy })
    if (stricter) return { ok: false, message: stricter, changed: { total: t.total, lines: true } }
  }
  // A code shown as applied that is not for this customer leaves the bag, with the reason and the new
  // total: nobody pays more than they were shown. The bag itself may not have applied it, when only
  // the delivery or payment chosen at checkout made it the larger saving.
  const shownApplied = cart.code?.applied || (cart.code?.refused === false && input.expected !== undefined && input.expected.total !== t.total)
  if (shownApplied && code?.refused) {
    await dropCode(cart.id)
    return codeRefusedResult(code.message ?? '', t.total)
  }
  // What the shopper agreed to is what is charged and promised: a fee or price changed in the office
  // while checkout was open, or a later delivery date (a holiday added there, or midnight or the
  // cut-off passed on this page), is shown before anything is reserved or charged.
  if (input.expected) {
    const later = input.expected.arrives !== undefined && istDay(chosen.arrives) > input.expected.arrives ? formatWeekdayDate(chosen.arrives) : null
    if (input.expected.total !== t.total) {
      const reason = later ? laterArrivalLine(later) : undefined
      return { ok: false, message: [reason, totalChangedRefusal(t.total).text].filter(Boolean).join(' '), changed: { total: t.total, ...(reason ? { reason } : {}) }, ...(later ? { laterArrival: true as const } : {}) }
    }
    if (later) return { ok: false, message: laterArrivalRefusal(later), laterArrival: true }
  }

  const choice = input.payment
  const refusal = methodRefusal(choice.method, t, pinInfo.pin, rules)
  if (refusal) return { ok: false, message: refusal, fieldErrors: { payment: refusal } }
  if (choice.method === 'upi' && choice.flow === 'collect' && !isUpiId(choice.upiId ?? '')) {
    return { ok: false, message: 'Enter your UPI ID.', fieldErrors: { 'payment.upiId': 'Enter a UPI ID, for example name@okicici.' } }
  }

  const limits = await orderRules(viewer, mobile)
  const allowed = await takeRate(limits, now)
  if (!allowed.ok) return { ok: false, message: `Too many orders have been placed in a short time. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }

  const shipping = snapshot(input.address, mobile)
  const billing = input.billingSame || !input.billingAddress ? null : snapshot(input.billingAddress, mobile)
  const paymentChoice: PaymentChoice =
    choice.method === 'upi'
      ? choice.flow === 'collect'
        ? { method: 'upi', flow: 'collect', upiId: choice.upiId!.trim() }
        : { method: 'upi', flow: 'qr' }
      : choice

  // Reserve stock and write the order in one transaction. Pieces are taken in variant order, so two
  // checkouts of the same pieces queue behind each other instead of deadlocking.
  const reserveOrder = [...cart.lines].sort((a, b) => a.variantId - b.variantId)
  const result = await retryingTransaction(async (tx) => {
    // One checkout of a bag at a time: a second "Place order" (a double click, another tab) waits
    // here, then finds the bag emptied or changed and stops, instead of placing a second order.
    const [locked] = await tx.select({ id: carts.id }).from(carts).where(eq(carts.id, cart.id!)).for('update')
    const held = locked
      ? await tx.select({ variantId: cartLines.variantId, quantity: cartLines.quantity }).from(cartLines).where(eq(cartLines.cartId, cart.id!))
      : []
    if (!held.length) throw new BagChanged(BAG_EMPTY)
    if (!sameLines(cart, held)) throw new BagChanged(BAG_CHANGED)

    // Checking out again replaces an earlier order still waiting for payment (a UPI request left
    // open when the shopper went back to choose another payment method, say), so the same items are
    // never held, or paid for, twice.
    await releaseUnpaidOrdersOf(viewer, tx)

    // The code's row stays locked until this order is written, so its last use is taken once.
    if (discount?.code) {
      const refused = await codeRefusedNow(tx, discount.code, customer, pricing, now)
      if (refused) throw new CodeRefused(refused)
    }

    // A piece taken out of the shop in the office (archived, or back to draft) after it went in the
    // bag is no longer for sale: the confirmation says it "leaves the shop at once". A piece whose
    // side was turned off, or whose category, colour or size was hidden in this very moment, is not ordered either:
    // nothing is reserved, and the shopper is shown the new summary (spec/SIDES.md §13.3). Both are
    // read in the transaction, never cached.
    const sides = sellableSides(await sidesIn(tx))
    const offSale = await tx
      .select({ variantId: variants.id, status: products.status })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(inArray(variants.id, reserveOrder.map((l) => l.variantId)), or(ne(products.status, 'active'), sql`${products.side}::text not in (${sql.join(sides.map((side) => sql`${side}`), sql`, `)})`, not(categoryShown), not(variantOffered))))
    const withdrawn = reserveOrder.find((l) => offSale.some((o) => o.variantId === l.variantId && o.status !== 'active'))
    if (withdrawn) throw new StockShortage(`${withdrawn.title} is no longer available. Please remove it from your bag.`)
    if (offSale.length) throw new BecameUnavailable(offSale.map((o) => o.variantId))

    // What each size's stock became, for the stock ledger once the order exists.
    const taken: { variantId: number; quantity: number; stockAfter: number }[] = []
    for (const line of reserveOrder) {
      const [ok] = await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} - ${line.quantity}` })
        .where(and(eq(variants.id, line.variantId), sql`${variants.stock} >= ${line.quantity}`))
        .returning({ id: variants.id, stock: variants.stock })
      if (ok) taken.push({ variantId: line.variantId, quantity: line.quantity, stockAfter: ok.stock })
      if (!ok) {
        const [left] = await tx.select({ stock: variants.stock }).from(variants).where(eq(variants.id, line.variantId))
        throw new StockShortage(stockRefusal([{ ...line, stock: left?.stock ?? 0 }]) ?? BAG_CHANGED)
      }
    }
    const number = await nextOrderNumber(tx)
    const isCod = choice.method === 'cod'
    const [order] = await tx
      .insert(orders)
      .values({
        number,
        userId: viewer.userId,
        sessionId: viewer.sessionId,
        email: input.email,
        mobile,
        status: isCod ? 'confirmed' : 'pending_payment',
        paymentStatus: isCod ? 'cash_on_delivery' : 'pending',
        paymentMethod: choice.method,
        deliveryMethod: chosen.method,
        deliveryFee: t.deliveryFee,
        codFee: t.codFee,
        feeGstRate: t.feeGstRate,
        deliveryFeeTax: t.deliveryFeeTax,
        codFeeTax: t.codFeeTax,
        subtotal: t.subtotal,
        discount: t.discount,
        ...discountColumns(discount, t),
        taxTotal: t.tax,
        cgst: t.split!.cgst,
        sgst: t.split!.sgst,
        igst: t.split!.igst,
        total: t.total,
        placeOfSupply: pinInfo.state.code,
        seller: sellerSnapshot(settings.contact),
        ...promisedReturns(settings.policies),
        shippingAddress: shipping,
        billingAddress: billing,
        gstin: input.gstin || null,
        deliveryInstructions: (settings.policies.deliveryNotesOn && input.deliveryInstructions) || null,
        whatsappUpdates,
        estimatedDelivery: istDay(chosen.arrives),
        dispatchBy: istDay(dispatchDate(now, rules, chosen.method)),
        paymentDueBy: isCod ? null : minutesAfter(now, rules.holdMinutes),
        placedAt: isCod ? now : null,
        ...(isCod ? await heldToConfirm(tx, rules.codCheck, { userId: viewer.userId, mobile }, now) : {}),
      })
      .returning()
    if (!order) throw new Error('Order insert failed')
    await tx.insert(orderLines).values(
      cart.lines.map((l, index) => {
        const priced = priceLine(pricedInput[index]!, clothing)
        return {
          orderId: order.id,
          variantId: l.variantId,
          productId: l.productId,
          productSlug: l.productSlug,
          name: l.name,
          fabricLine: l.fabricLine,
          colourName: l.colourName,
          size: l.size,
          sizeLabel: l.sizeLabel,
          imageSrc: l.image.src,
          imageAlt: l.image.alt,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          discount: priced.discount,
          gstRate: priced.gstRate,
          taxable: priced.taxable,
          tax: priced.tax,
          hsn: hsnOf.get(l.id)!,
          noReturns: l.noReturns ?? false,
          exchangeOnly: l.exchangeOnly ?? false,
        }
      }),
    )
    await recordStockMovements(
      tx,
      taken.map((t) => ({ variantId: t.variantId, delta: -t.quantity, reason: 'order', stockAfter: t.stockAfter, orderId: order.id })),
    )
    const [payment] = await tx
      .insert(payments)
      .values({
        orderId: order.id,
        provider: paymentProvider().id,
        method: choice.method,
        amount: t.total,
        status: 'created',
        upiId: paymentChoice.method === 'upi' && paymentChoice.flow === 'collect' ? paymentChoice.upiId : null,
        events: [{ at: now.toISOString(), type: 'created' }],
      })
      .returning()

    // Only while the shop offers it at all (Site, Menus and footer) and at checkout (Settings, Policies).
    const joins = input.newsletter && settings.menus.footer.newsletter.on && settings.policies.newsletterTickOn
    // Keep the customer's details for next time. The email address is kept to write to, never to sign
    // in with; the mobile number stays with the order and the saved address, because a number on the
    // account signs in to it and this one may be a family member's (src/server/auth.ts).
    if (viewer.userId) {
      const [user] = await tx.select().from(users).where(eq(users.id, viewer.userId))
      if (user) {
        await tx
          .update(users)
          .set({
            name: user.name ?? customersAddress(order).fullName,
            email: user.email ?? input.email,
            // The tick at checkout starts as the account's choice and settles it, given or withdrawn; without the tick it stands.
            marketingWhatsappConsentAt: !sendsOnWhatsapp(settings) ? user.marketingWhatsappConsentAt : whatsappUpdates ? (user.marketingWhatsappConsentAt ?? now) : null,
          })
          .where(eq(users.id, user.id))
        await saveAddresses(tx, user.id, order!)
      }
    }
    if (joins) {
      const [account] = viewer.userId ? await tx.select().from(users).where(and(eq(users.id, viewer.userId), eq(users.email, input.email))) : []
      // With the account's own address the account joins, so Account details shows it and can end it.
      if (account) await setAccountNewsletter(tx, account, { email: input.email, on: true, source: 'checkout', now })
      else await subscribe(tx, input.email, 'checkout', { theirs: true, now })
    }
    // Cash on delivery is confirmed at once, so its bag loses the lines ordered with the order.
    if (isCod) await takeOrdered(cart.id!, { lines: cart.lines, discountCode: order.discountCode }, tx)
    return { ok: true as const, order, payment: payment! }
  }).catch((error: unknown) => {
    if (error instanceof StockShortage) return { ok: false as const, message: error.message }
    if (error instanceof BagChanged) return { ok: false as const, message: error.message, bagChanged: true }
    if (error instanceof BecameUnavailable) return { ok: false as const, message: '', becameUnavailable: error.variantIds as number[] | undefined }
    if (error instanceof CodeRefused) return { ok: false as const, message: error.message, codeRefused: true }
    throw error
  })
  /** The total of the bag as it is after one of the refusals below, delivered and paid for as asked. */
  const totalNow = async (bag: CartView): Promise<number> => priceBag(await pricingLines(bag.lines), await discountChoices(bag.code?.code ?? null, customer), rules, pricedAs).totals.total
  if (!result.ok) {
    await releaseRate(limits, now)
    if ('bagChanged' in result && result.bagChanged) return (await placedSinceShown(viewer, input.expected)) ?? { ok: false, message: result.message }
    if ('codeRefused' in result && result.codeRefused) {
      await dropCode(cart.id)
      const total = await totalNow(await getCart())
      return codeRefusedResult(result.message, total)
    }
    if ('becameUnavailable' in result && result.becameUnavailable) {
      // The rare race between the check above and the transaction: the bag as it is now.
      const gone = result.becameUnavailable
      const now = await getCart()
      const names = cart.lines.filter((l) => gone.includes(l.variantId)).map((l) => goneItem(now.unavailable.find((u) => u.id === l.id) ?? l))
      if (!now.lines.length) return unavailableResult([], null)
      return unavailableResult(names, await totalNow(now))
    }
    return result
  }

  revalidateTag('stock', 'max')

  if (choice.method === 'cod') {
    await sendOrderConfirmation({
      email: input.email,
      mobile,
      whatsapp: whatsappUpdates,
      name: await calledIn(result.order),
      orderNumber: result.order.number,
      items: cart.lines,
      address: shipping,
      express: chosen.method === 'express',
      total: t.total,
      discount: discount?.amount ? { label: discount.label, amount: discount.amount } : null,
      deliveryFee: t.deliveryFee,
      codFee: t.codFee,
      arrives: formatWeekdayDate(chosen.arrives),
      cashOnDelivery: true,
      mayCall: awaitsConfirming(result.order),
      returns: { limited: limitedReturnsIn(cart.lines), fee: result.order.returnFee, courierCap: result.order.returnCourierCap },
    })
    await noticeNewOrder(result.order)
    return { ok: true, orderNumber: result.order.number, paymentId: result.payment.id, next: { kind: 'complete' } }
  }

  const next = await startPayment(result.order, result.payment, paymentChoice, settings.contact)
  return { ok: true, orderNumber: result.order.number, paymentId: result.payment.id, next }
}

/* ───────────────────────── Time to pay ───────────────────────── */

/*
 * An order keeps its items for the time set in Settings, Policies from the moment it is placed. A
 * payment begun near the end of it would outlive the order, and money approved in the time the page
 * shows would arrive for an order just given up: so each payment keeps the order at least as long as
 * the customer has for it.
 */
/** The least time an order still waits once another payment for it is begun. */
const PAYMENT_MINUTES = 10
/** An approval in the last second has to reach the shop: the order waits this much longer than the customer. */
const ANSWER_MINUTES = 2

const minutesAfter = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000)

/** `orders.payment_due_by`, or `until` when that is later. */
const dueByAtLeast = (until: Date) => sql<Date>`greatest(${orders.paymentDueBy}, ${until.toISOString()}::timestamptz)`

/**
 * Asks the payment provider to take a payment that has just been written, and keeps its answer, unless
 * something closed the payment meanwhile (the order was given up, or yet another payment begun).
 */
async function startPayment(
  order: Pick<typeof orders.$inferSelect, 'id' | 'number' | 'email' | 'mobile' | 'shippingAddress' | 'billingAddress' | 'gstin' | 'paymentDueBy'>,
  payment: Pick<typeof payments.$inferSelect, 'id' | 'amount'>,
  choice: PaymentChoice,
  contact: { upiPayee: string; legalName: string },
): Promise<NextStep> {
  const { providerRef, next } = await paymentProvider().start({
    paymentId: payment.id,
    orderNumber: order.number,
    amount: payment.amount,
    choice,
    customer: { name: customersAddress(order).fullName, email: order.email, mobile: order.mobile },
    payee: { upiId: contact.upiPayee, name: contact.legalName },
  })
  const expiresAt = 'expiresAt' in next ? new Date(next.expiresAt) : order.paymentDueBy
  if ('expiresAt' in next) {
    await db
      .update(orders)
      .set({ paymentDueBy: dueByAtLeast(minutesAfter(new Date(next.expiresAt), ANSWER_MINUTES)) })
      .where(and(eq(orders.id, order.id), eq(orders.status, 'pending_payment')))
  }
  const event: PaymentEvent = { at: new Date().toISOString(), type: 'started', detail: next.kind }
  await db
    .update(payments)
    .set({ providerRef, status: 'pending', expiresAt, events: sql`${payments.events} || ${JSON.stringify([event])}::jsonb` })
    .where(and(eq(payments.id, payment.id), eq(payments.status, 'created')))
  return next
}

/* ───────────────────────── Payment outcomes ───────────────────────── */

export type PaymentOutcome = { kind: 'captured'; detail?: string; cardLast4?: string } | { kind: 'failed'; reason: string } | { kind: 'cancelled' }

/** Applies a provider's verdict. Idempotent: a payment already final is left alone. */
export async function applyPaymentOutcome(paymentId: string, outcome: PaymentOutcome): Promise<void> {
  const confirmed = await retryingTransaction(async (tx) => {
    // The order is locked before its payment, as everywhere else (expiry, checking out again), so
    // an outcome arriving while the order is released waits instead of deadlocking.
    const [ref] = await tx.select({ orderId: payments.orderId }).from(payments).where(eq(payments.id, paymentId))
    if (!ref) return null
    const [order] = await tx.select().from(orders).where(eq(orders.id, ref.orderId)).for('update')
    const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update')
    if (!payment) return null
    // Told again of a payment that is captured, or already marked for its refund.
    if (payment.status === 'captured' || payment.events.some((e) => e.type === REFUND_DUE)) return null
    const waiting = order?.status === 'pending_payment'
    if (outcome.kind === 'captured' && !waiting) {
      // The money arrived after the order was released (its time ran out, or the shopper checked
      // out again), or after another attempt paid for it. Nothing is confirmed and the stock stays
      // as it is; the payment keeps its status so the shopper's pages stay consistent, and is
      // marked for a refund.
      const unwanted = `Payment received ${whyRefundDue(Boolean(order?.placedAt))}`
      const at = new Date().toISOString()
      const late: PaymentEvent[] = [
        { at, type: 'captured', detail: outcome.detail },
        { at, type: REFUND_DUE, detail: unwanted },
      ]
      await tx
        .update(payments)
        .set({ events: sql`${payments.events} || ${JSON.stringify(late)}::jsonb` })
        .where(eq(payments.id, payment.id))
      if (order) await noticeRefundDue({ amount: payment.amount, orderNumber: order.number, why: `${unwanted}.` }, tx)
      console.error(`[payments] ${payment.id}: ${unwanted.toLowerCase()}; refund due`)
      return null
    }
    if (!order || !waiting) return null
    // While the order waits, the first money to arrive pays for it, whichever attempt brings it: one a bank
    // declined first, or a UPI request still open in the customer's app after they chose another way here.
    const open = ['created', 'pending'].includes(payment.status)
    if (!open && outcome.kind !== 'captured') return null
    const event: PaymentEvent = {
      at: new Date().toISOString(),
      type: outcome.kind,
      detail: outcome.kind === 'failed' ? outcome.reason : outcome.kind === 'captured' ? outcome.detail : undefined,
    }
    const events = sql`${payments.events} || ${JSON.stringify([event])}::jsonb`
    if (outcome.kind === 'captured') {
      await tx.update(payments).set({ status: 'captured', failureReason: null, cardLast4: outcome.cardLast4 ?? payment.cardLast4, events }).where(eq(payments.id, payment.id))
      await withdrawOpenPayments(tx, order.id)
      await tx
        .update(orders)
        .set({ status: 'confirmed', paymentStatus: 'paid', paymentMethod: payment.method, placedAt: new Date(), paymentDueBy: null })
        .where(eq(orders.id, order.id))
      return order
    }
    await tx
      .update(payments)
      .set({ status: outcome.kind === 'failed' ? 'failed' : 'cancelled', failureReason: outcome.kind === 'failed' ? outcome.reason : 'Cancelled', events })
      .where(eq(payments.id, payment.id))
    await tx.update(orders).set({ paymentStatus: 'failed' }).where(eq(orders.id, order.id))
    return null
  })
  if (confirmed) await confirmOrdered(confirmed, false)
}

/** The name an order's customer is called by: that of the account it was placed with, else the one given with their own address. */
async function calledIn(order: Pick<typeof orders.$inferSelect, 'userId' | 'shippingAddress' | 'billingAddress' | 'gstin'>, via: Tx | typeof db = db): Promise<string> {
  const [account] = order.userId ? await via.select({ name: users.name }).from(users).where(eq(users.id, order.userId)) : []
  return account?.name?.trim() || customersAddress(order).fullName
}

/** Once an order that waited for its payment is confirmed: empties the bag that placed it and confirms by email and SMS or WhatsApp. */
export async function confirmOrdered(confirmed: typeof orders.$inferSelect, cashOnDelivery: boolean, via: Tx | typeof db = db): Promise<void> {
  const cartRow = confirmed.userId
    ? await via.select().from(carts).where(eq(carts.userId, confirmed.userId)).limit(1)
    : confirmed.sessionId
      ? await via.select().from(carts).where(eq(carts.sessionId, confirmed.sessionId)).limit(1)
      : []
  const ordered = await via.select().from(orderLines).where(eq(orderLines.orderId, confirmed.id)).orderBy(asc(orderLines.id))
  if (cartRow[0]) {
    // Only what was ordered leaves the bag; a line no longer available stays until it is removed (§13.4).
    await takeOrdered(cartRow[0].id, { lines: ordered, discountCode: confirmed.discountCode }, via)
  }
  await sendOrderConfirmation({
    email: confirmed.email,
    mobile: confirmed.mobile,
    whatsapp: confirmed.whatsappUpdates,
    name: await calledIn(confirmed, via),
    orderNumber: confirmed.number,
    items: ordered,
    address: confirmed.shippingAddress,
    express: confirmed.deliveryMethod === 'express',
    total: confirmed.total,
    discount: confirmed.discountLabel && confirmed.discount ? { label: confirmed.discountLabel, amount: confirmed.discount } : null,
    deliveryFee: confirmed.deliveryFee,
    codFee: confirmed.codFee,
    arrives: formatWeekdayDate(new Date(`${confirmed.estimatedDelivery}T12:00:00+05:30`)),
    cashOnDelivery,
    mayCall: awaitsConfirming(confirmed),
    returns: { limited: limitedReturnsIn(ordered), fee: confirmed.returnFee, courierCap: confirmed.returnCourierCap },
  }, via)
  await noticeNewOrder(cashOnDelivery ? { ...confirmed, paymentMethod: 'cod' } : confirmed, via)
}

/** What is answered when an order no longer waits for its payment: paid for or placed meanwhile (in another tab, or by a request whose answer was lost), its confirmation opens. */
async function notWaiting(orderNumber: string): Promise<PlaceOrderResult> {
  const order = await getOrderForViewer(orderNumber)
  if (order?.placedAt) return placed(order.number)
  return { ok: false, message: 'This order can no longer be paid for. Please review your bag and place a new order.' }
}

/**
 * Another payment method for an order waiting for its payment: a fresh payment attempt, or cash on
 * delivery, which confirms the order at once with its fee added. `expectedTotal` is what the page
 * showed for cash on delivery, so a fee changed in the office meanwhile is shown before it is agreed
 * to. Not while the shop is not taking orders: only a payment already begun may finish then.
 */
export async function retryPayment(orderNumber: string, raw: unknown, expectedTotal?: unknown): Promise<PlaceOrderResult> {
  const parsed = paymentSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: 'Choose a payment method.' }
  const order = await getOrderForViewer(orderNumber)
  if (!order || order.status !== 'pending_payment') return notWaiting(orderNumber)
  const paused = await notTakingOrders()
  if (paused) return { ok: false, message: paused, notTaking: true }
  if (order.paymentDueBy && order.paymentDueBy < new Date()) {
    await expireStaleOrders()
    return { ok: false, message: 'Your payment session has expired, so your items are no longer reserved. Please check out again.' }
  }
  const choice = parsed.data
  const settings = await getSettings()
  const rules = shopRules(settings)
  if (await codBlockedFor(order)) rules.payMethods = withoutCash(rules.payMethods)
  const inCash = choice.method === 'cod' ? await orderInCash(order, rules) : null
  const refusal = methodRefusal(choice.method, inCash?.totals ?? orderTotals(order, rules), order.shippingAddress.pin, rules)
  if (refusal) return { ok: false, message: refusal, fieldErrors: { payment: refusal } }
  if (inCash) return payInCash(order, inCash, rules, expectedTotal)
  if (choice.method === 'upi' && choice.flow === 'collect' && !isUpiId(choice.upiId ?? '')) return { ok: false, message: 'Enter a UPI ID, for example name@okicici.', fieldErrors: { 'payment.upiId': 'Enter a UPI ID, for example name@okicici.' } }
  const paymentChoice: PaymentChoice =
    choice.method === 'upi' ? (choice.flow === 'collect' ? { method: 'upi', flow: 'collect', upiId: choice.upiId!.trim() } : { method: 'upi', flow: 'qr' }) : choice
  const begun = await retryingTransaction(async (tx) => {
    const [current] = await tx.select({ status: orders.status }).from(orders).where(eq(orders.id, order.id)).for('update')
    if (current?.status !== 'pending_payment') return null
    await withdrawOpenPayments(tx, order.id)
    const [created] = await tx
      .insert(payments)
      .values({
        orderId: order.id,
        provider: paymentProvider().id,
        method: choice.method,
        amount: order.total,
        upiId: paymentChoice.method === 'upi' && paymentChoice.flow === 'collect' ? paymentChoice.upiId : null,
        events: [{ at: new Date().toISOString(), type: 'created' }],
      })
      .returning()
    const [held] = await tx
      .update(orders)
      .set({ paymentStatus: 'pending', paymentMethod: choice.method, paymentDueBy: dueByAtLeast(minutesAfter(new Date(), PAYMENT_MINUTES)) })
      .where(eq(orders.id, order.id))
      .returning()
    return created && held ? { payment: created, order: held } : null
  })
  if (!begun) return notWaiting(orderNumber)
  const next = await startPayment(begun.order, begun.payment, paymentChoice, settings.contact)
  return { ok: true, orderNumber: order.number, paymentId: begun.payment.id, next }
}

/**
 * Confirms an order waiting for its payment as cash on delivery: its open payment attempts are
 * withdrawn, the fee is added, a discount that was only for paying online gives way to the one it then
 * gets (./order-in-cash.ts), and its bag is emptied.
 */
async function payInCash(order: OrderView, inCash: OrderInCash, rules: ShopRules, expectedTotal: unknown): Promise<PlaceOrderResult> {
  const { totals: t, repriced } = inCash
  if (expectedTotal !== t.total) return { ok: false, message: totalChangedRefusal(t.total).text, changed: { total: t.total } }
  const now = new Date()
  const code = repriced?.discount?.code ?? null
  const result = await retryingTransaction(async (tx) => {
    const [current] = await tx.select({ status: orders.status }).from(orders).where(eq(orders.id, order.id)).for('update')
    if (current?.status !== 'pending_payment') return null
    // A code the order takes up only now is held until it is written, as when an order is placed.
    const refused = code && repriced ? await codeRefusedNow(tx, code, repriced.customer, repriced.pricing, now) : null
    if (refused) throw new CodeRefused(refused)
    await withdrawOpenPayments(tx, order.id)
    const [created] = await tx
      .insert(payments)
      .values({ orderId: order.id, provider: paymentProvider().id, method: 'cod', amount: t.total, status: 'created', events: [{ at: now.toISOString(), type: 'created' }] })
      .returning({ id: payments.id })
    const [confirmed] = await tx
      .update(orders)
      .set({
        status: 'confirmed',
        paymentStatus: 'cash_on_delivery',
        paymentMethod: 'cod',
        deliveryFee: t.deliveryFee,
        codFee: t.codFee,
        feeGstRate: t.feeGstRate,
        deliveryFeeTax: t.deliveryFeeTax,
        codFeeTax: t.codFeeTax,
        ...(repriced ? { discount: t.discount, ...discountColumns(repriced.discount, t) } : {}),
        taxTotal: t.tax,
        cgst: t.split!.cgst,
        sgst: t.split!.sgst,
        igst: t.split!.igst,
        total: t.total,
        placedAt: now,
        paymentDueBy: null,
        ...(await heldToConfirm(tx, rules.codCheck, order, now)),
      })
      .where(eq(orders.id, order.id))
      .returning()
    for (const { id, ...line } of repriced?.lines ?? []) await tx.update(orderLines).set(line).where(eq(orderLines.id, id))
    return created && confirmed ? { payment: created, confirmed } : null
  }).catch((error: unknown) => {
    if (error instanceof CodeRefused) return error
    throw error
  })
  if (result instanceof CodeRefused) {
    await dropCode(repriced?.cartId ?? null)
    return codeRefusedResult(result.message, (await orderInCash(order, rules)).totals.total)
  }
  if (!result) return notWaiting(order.number)
  await confirmOrdered({ ...result.confirmed, whatsappUpdates: order.whatsappUpdates }, true)
  return { ok: true, orderNumber: order.number, paymentId: result.payment.id, next: { kind: 'complete' } }
}

/** What an order keeps of its discount beside the amount off its goods: which one, its words then, and the delivery it made free. */
function discountColumns(discount: AppliedDiscount | null, t: Pick<Totals, 'deliveryDiscount'>) {
  return {
    discountId: discount?.id ?? null,
    discountCode: discount?.code ?? null,
    discountLabel: discount?.label ?? null,
    deliveryDiscount: t.deliveryDiscount,
    discountOnlineOnly: discount?.onlineOnly ?? false,
  }
}

/** Only one payment attempt is open at a time: an earlier one (a UPI request still waiting in the app, say) is withdrawn. Approved all the same, it pays for the order while that waits, and is refunded once the order has been paid for (applyPaymentOutcome). */
export async function withdrawOpenPayments(tx: Tx, orderId: string): Promise<void> {
  await tx
    .update(payments)
    .set({ status: 'cancelled', failureReason: ANOTHER_WAY_TO_PAY })
    .where(and(eq(payments.orderId, orderId), inArray(payments.status, ['created', 'pending'])))
}

/** The reason stored on a payment attempt withdrawn because the shopper chose another payment method. */
export const ANOTHER_WAY_TO_PAY = 'You chose another payment method'

/* ───────────────────────── Reading orders ───────────────────────── */

export type OrderView = NonNullable<Awaited<ReturnType<typeof getOrderForViewer>>>

/** Whether an account asks for its order updates on WhatsApp: they then go there for all its orders, as the office sends them (src/server/admin/order-step.ts). */
async function asksForWhatsapp(userId: string | null): Promise<boolean> {
  if (!userId) return false
  const [user] = await db.select({ consent: users.marketingWhatsappConsentAt }).from(users).where(eq(users.id, userId))
  return Boolean(user?.consent)
}

/** The orders this browser or account placed. */
const placedBy = (viewer: Viewer) => (viewer.userId ? or(eq(orders.userId, viewer.userId), eq(orders.sessionId, viewer.sessionId)) : eq(orders.sessionId, viewer.sessionId))

/** The order if the viewer placed it (signed in, or in this browser session). Request-time. */
export async function getOrderForViewer(number: string) {
  const viewer = await getViewer()
  if (!viewer) return null
  const [order] = await db.select().from(orders).where(and(eq(orders.number, number), placedBy(viewer))).limit(1)
  if (!order) return null
  const [lines, paymentRows, refundRows, shipmentRows, returnRows, [first], customerName] = await Promise.all([
    db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id)),
    db.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(desc(payments.createdAt)),
    db.select().from(refunds).where(eq(refunds.orderId, order.id)).orderBy(asc(refunds.createdAt)),
    db.select().from(shipments).where(eq(shipments.orderId, order.id)),
    db.select().from(returns).where(eq(returns.orderId, order.id)),
    order.replacesOrderId ? db.select({ number: orders.number }).from(orders).where(eq(orders.id, order.replacesOrderId)) : [],
    calledIn(order),
  ])
  return {
    ...order,
    customerName,
    whatsappUpdates: order.whatsappUpdates || (await asksForWhatsapp(order.userId)),
    lines,
    payments: paymentRows,
    refunds: refundRows.map((refund) => ({ ...refund, returnNumber: returnRows.find((r) => r.id === refund.returnId)?.number ?? null })),
    shipment: shipmentRows[0] ?? null,
    returns: returnRows,
    // The order a replacement was sent for.
    replaces: first?.number ?? null,
  }
}

/** An order placed longer after than this has nothing to do with the one given up. */
const NEWER_WITHIN = 24 * 60 * 60_000

/**
 * The number of the next order a customer placed after one that was given up unpaid, whether placing it
 * replaced the first or the first had run out by then; null when there is none. It may wait for its own
 * payment: /order/[number] opens that.
 */
export async function newerOrder(order: Pick<OrderView, 'status' | 'placedAt' | 'createdAt'>): Promise<string | null> {
  if (order.status !== 'cancelled' || order.placedAt) return null
  const viewer = await getViewer()
  if (!viewer) return null
  const [newer] = await db
    .select({ number: orders.number })
    .from(orders)
    .where(
      and(
        placedBy(viewer),
        eq(orders.source, 'shop'),
        gt(orders.createdAt, order.createdAt),
        lt(orders.createdAt, new Date(order.createdAt.getTime() + NEWER_WITHIN)),
        ne(orders.status, 'cancelled'),
      ),
    )
    .orderBy(asc(orders.createdAt))
    .limit(1)
  return newer?.number ?? null
}

/** How long after an order the empty bag still names it. */
const JUST_PLACED = 60 * 60_000

/**
 * The number of the order a customer placed within the last hour, for a bag with nothing in it: the answer to
 * "Place order" may have been lost on its way, and checkout opened again then leads there. Null when there is none.
 */
export async function orderJustPlaced(): Promise<string | null> {
  const viewer = await getViewer()
  if (!viewer) return null
  const [placed] = await db
    .select({ number: orders.number })
    .from(orders)
    .where(and(placedBy(viewer), eq(orders.source, 'shop'), gt(orders.placedAt, new Date(Date.now() - JUST_PLACED)), ne(orders.status, 'cancelled')))
    .orderBy(desc(orders.placedAt))
    .limit(1)
  return placed?.number ?? null
}

/**
 * Why an order is cancelled: after it was placed ('cancelled'), or before it was paid for, because the customer
 * placed another ('replaced', with that one's number while it is known) or let its payment session expire.
 */
export async function cancelledBecause(order: Pick<OrderView, 'status' | 'placedAt' | 'createdAt' | 'payments'>): Promise<{ reason: 'cancelled' | 'replaced' | 'expired'; newer: string | null }> {
  if (order.placedAt) return { reason: 'cancelled', newer: null }
  const newer = await newerOrder(order)
  return { reason: newer || order.payments.some((p) => p.failureReason === REPLACED_BY_NEW_ORDER) ? 'replaced' : 'expired', newer }
}

export async function getPaymentForViewer(paymentId: string) {
  if (!/^[0-9a-f-]{36}$/.test(paymentId)) return null
  const [payment] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1)
  if (!payment) return null
  const [order] = await db.select({ number: orders.number }).from(orders).where(eq(orders.id, payment.orderId))
  if (!order) return null
  const viewable = await getOrderForViewer(order.number)
  if (!viewable) return null
  return { payment, order: viewable }
}

export async function listOrdersForUser(userId: string) {
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, userId), sql`${orders.status} <> 'pending_payment'`))
    .orderBy(desc(orders.createdAt))
  if (!rows.length) return []
  const ids = rows.map((o) => o.id)
  const [lines, shipmentRows, returnRows, whatsapp] = await Promise.all([
    db.select().from(orderLines).where(inArray(orderLines.orderId, ids)).orderBy(asc(orderLines.id)),
    db.select().from(shipments).where(inArray(shipments.orderId, ids)),
    db.select().from(returns).where(inArray(returns.orderId, ids)),
    asksForWhatsapp(userId),
  ])
  return rows.map((o) => ({
    ...o,
    whatsappUpdates: o.whatsappUpdates || whatsapp,
    lines: lines.filter((l) => l.orderId === o.id),
    shipment: shipmentRows.find((s) => s.orderId === o.id) ?? null,
    returns: returnRows.filter((r) => r.orderId === o.id),
  }))
}

export { expireStaleOrders, formatMobile, isTestPayments }
