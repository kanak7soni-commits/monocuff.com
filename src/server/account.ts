import 'server-only'

import { and, asc, desc, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { exchangedOf, inReturn, itemsOfRefund, itemsRefunded, itemsToSendBack, newSizesToSend, type ReturnStatus } from '@/lib/admin-orders'
import { namesApart, type PaymentMethod } from '@/lib/order-summary'
import { parcelCourier, type ParcelCourier } from '@/lib/courier'
import { istDay } from '@/lib/dates'
import { pinListed } from '@/lib/delivery'
import { formerContactsAfter } from '@/lib/former-contacts'
import { MAX_ADDRESSES } from '@/lib/order-limits'
import { NEWSLETTER_OFF } from '@/lib/site/settings'
import { refundedInCash, type RefundPayee } from '@/lib/refunds'
import { courierChargeOf, feeDeducted, type CourierCharge } from '@/lib/return-terms'
import { stateByCode } from '@/lib/states'
import { isReached } from '@/lib/updates'
import { normaliseMobile } from './auth'
import { guestOrdersOf } from './customer-data'
import { returnReach } from './customer-reach'
import { db } from './db/client'
import { addresses, orderLines, orders, payments, refunds, returnLines, returns, users } from './db/schema'
import { accountNewsletter, setAccountNewsletter } from './newsletter'
import { stopWhatsappOnOrders } from './order-updates'
import { addressSchema, EMAIL_PROBLEM, MOBILE_PROBLEM, typedLine } from './orders'
import { lookupPinCode } from './pincode'
import { reaches } from './senders'
import { sendsOnWhatsapp, whatsappUnavailable } from './senders/updates'
import { takesRefundAccount } from './returns'
import { getSignedInUser } from './session'
import { getSettings } from './site'
import { normaliseOrderNumber, NUMBER_PROBLEM, searchLimit } from './track'

/**
 * The signed-in customer's own records: details and communication choices, saved addresses,
 * and the returns and payments the account pages show. Every function reads the customer from
 * the session and touches only rows that belong to them; nothing takes a user id from outside.
 */


type Failure = { ok: false; message: string; fieldErrors?: Record<string, string> }

const NOT_SIGNED_IN = { ok: false, message: 'Please sign in again to make changes to your account.' } as const satisfies Failure
const SUBSCRIBE_AGAIN = 'To subscribe again, please sign in with this email address.'
const HAS_UNSUBSCRIBED = { ok: false, message: `This email address has been unsubscribed from our newsletter. ${SUBSCRIBE_AGAIN}` } as const satisfies Failure
/** The newsletter does not go along to a new address that has unsubscribed. */
const NEWSLETTER_ENDED = `You will no longer receive our newsletter, as this email address has been unsubscribed from it. ${SUBSCRIBE_AGAIN}`
/** Turned off for an address that was only typed. It may have joined by itself as well, which the account does not show, so everybody is told what ends that. */
const NEWSLETTER_OFF_HERE = 'You have unsubscribed from our newsletter. If you still receive it, please use the unsubscribe link in the email.'

function fieldErrorsOf(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of issues) out[issue.path.map(String).join('.')] ??= issue.message
  return out
}

/* ───────────────────────── Details and communication choices ───────────────────────── */

export interface AccountDetails {
  name: string
  email: string
  /** The customer signs in with this email address (a code sent to it was confirmed), so it cannot be changed here. */
  emailSignsIn: boolean
  /** E.164: the number the customer signs in with. */
  mobile: string | null
  /** Order and delivery updates on WhatsApp instead of SMS. */
  whatsappUpdates: boolean
  /** The newsletter by email ("Join our newsletter"). */
  newsletter: boolean
}

async function detailsOf(user: typeof users.$inferSelect): Promise<AccountDetails> {
  return {
    name: user.name ?? '',
    email: user.email ?? '',
    emailSignsIn: Boolean(user.email && user.emailVerifiedAt),
    mobile: user.mobile,
    whatsappUpdates: Boolean(user.marketingWhatsappConsentAt),
    newsletter: (await accountNewsletter(db, user)) !== null,
  }
}

/** The signed-in customer's details, or null when no one is signed in. Request-time. */
export async function getAccountDetails(): Promise<AccountDetails | null> {
  const user = await getSignedInUser()
  return user ? detailsOf(user) : null
}

const detailsSchema = z.object({
  name: typedLine('name', 80, 2, 'Enter your full name.').optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, EMAIL_PROBLEM)
    .optional(),
  whatsappUpdates: z.boolean().optional(),
  newsletter: z.boolean().optional(),
})

export type DetailsInput = z.input<typeof detailsSchema>
/** `notice` says what the change has done to the newsletter, when the switch does not show it all. */
export type DetailsResult = { ok: true; details: AccountDetails; notice?: string } | Failure

/**
 * Changes any of the name, email address, WhatsApp updates and the newsletter. Fields left out are
 * kept. Consent is recorded with the time it was given (DPDP Act 2023) and withdrawn as easily: updates on
 * WhatsApp end for the orders still on their way too.
 */
export async function updateDetails(raw: unknown, now = new Date()): Promise<DetailsResult> {
  const user = await getSignedInUser()
  if (!user) return NOT_SIGNED_IN
  const parsed = detailsSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: fieldErrorsOf(parsed.error.issues) }
  const input = parsed.data
  // Withdrawn at any time, but given only while the shop sends updates there (src/server/senders/updates.ts).
  const settings = await getSettings()
  if (input.whatsappUpdates && !sendsOnWhatsapp(settings)) return { ok: false, message: whatsappUnavailable(settings) }

  const email = input.email === undefined ? user.email : input.email || null
  const wasSubscribed = (await accountNewsletter(db, user)) !== null
  // The same for the newsletter (Site, Menus and footer): a subscriber keeps it or leaves it.
  if (input.newsletter && !wasSubscribed && !settings.menus.footer.newsletter.on) return { ok: false, message: NEWSLETTER_OFF }
  const newsletter = input.newsletter ?? wasSubscribed
  if (user.emailVerifiedAt && email !== user.email) {
    return {
      ok: false,
      message: 'Some details are missing or incorrect.',
      fieldErrors: { email: `You sign in with this email address. To change it, please call customer care on ${settings.contact.clientServices.phone}.` },
    }
  }
  if (newsletter && !email) {
    return { ok: false, message: 'Please add your email address to receive our newsletter.', fieldErrors: { email: 'Enter an email address to receive our newsletter.' } }
  }

  const saved = await db.transaction(async (tx): Promise<{ ok: true; user: typeof users.$inferSelect; notice?: string } | Failure> => {
    // Read again under a lock: staff may have changed them in this very moment, which stays, and signs the customer out when they sign in with it.
    const [kept] = await tx.select().from(users).where(eq(users.id, user.id)).for('update')
    if (!kept || kept.mobile !== user.mobile || (kept.emailVerifiedAt && kept.email !== user.email)) return NOT_SIGNED_IN
    const address = input.email === undefined ? kept.email : email

    const { had, has } = await setAccountNewsletter(tx, kept, { email: address, on: input.newsletter, now })
    if (input.newsletter && !has) return HAS_UNSUBSCRIBED
    const ended = input.newsletter === undefined ? NEWSLETTER_ENDED : kept.emailVerifiedAt ? undefined : NEWSLETTER_OFF_HERE

    const [row] = await tx
      .update(users)
      .set({
        name: input.name ?? kept.name,
        email: address,
        formerContacts: formerContactsAfter(kept, { mobile: kept.mobile, email: address }, now),
        marketingWhatsappConsentAt:
          input.whatsappUpdates === undefined ? user.marketingWhatsappConsentAt : input.whatsappUpdates ? (user.marketingWhatsappConsentAt ?? now) : null,
      })
      .where(eq(users.id, user.id))
      .returning()
    if (input.whatsappUpdates === false) await stopWhatsappOnOrders(tx, user.id)
    return { ok: true, user: row!, notice: had && !has ? ended : undefined }
  })
  return saved.ok ? { ok: true, details: await detailsOf(saved.user), notice: saved.notice } : saved
}

/* ───────────────────────── Saved addresses ───────────────────────── */

export interface SavedAddress {
  id: string
  fullName: string
  /** E.164. */
  mobile: string
  pin: string
  line1: string
  line2: string
  landmark: string | null
  city: string
  stateCode: string
  stateName: string
  isDefault: boolean
}

function toSaved(row: typeof addresses.$inferSelect): SavedAddress {
  return {
    id: row.id,
    fullName: row.fullName,
    mobile: row.mobile,
    pin: row.pin,
    line1: row.line1,
    line2: row.line2,
    landmark: row.landmark,
    city: row.city,
    stateCode: row.stateCode,
    stateName: stateByCode(row.stateCode)?.name ?? '',
    isDefault: row.isDefault,
  }
}

async function ownAddresses(userId: string) {
  return db
    .select()
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(desc(addresses.isDefault), asc(addresses.createdAt))
}

/** The signed-in customer's addresses, the default first. Empty when no one is signed in. Request-time. */
export async function listAddresses(): Promise<SavedAddress[]> {
  const user = await getSignedInUser()
  if (!user) return []
  return (await ownAddresses(user.id)).map(toSaved)
}

/** How an account is signed in to: with a mobile number, or with an email address. */
export type SignsInWith = 'mobile' | 'email'

/**
 * Whether orders placed with the number or address this account signs in with are in another
 * account, and how that one signs in: told to a customer who has none here, and may have signed in
 * the other way before. `signsInWith` is null while no code can be sent to it: an account with a mobile
 * number alone, in a shop that sends only emails. Null when there are none.
 */
export async function ordersInAnotherAccount(): Promise<{ placedWith: SignsInWith; signsInWith: SignsInWith | null } | null> {
  const user = await getSignedInUser()
  if (!user) return null
  const confirmed = [...(user.mobile ? [eq(orders.mobile, user.mobile)] : []), ...(user.email && user.emailVerifiedAt ? [eq(orders.email, user.email)] : [])]
  if (!confirmed.length) return null
  const [other] = await db
    .select({ mobile: orders.mobile, theirMobile: users.mobile, theirEmail: users.emailVerifiedAt })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .where(and(ne(orders.userId, user.id), ne(orders.status, 'pending_payment'), or(...confirmed)))
    .orderBy(desc(orders.createdAt))
    .limit(1)
  if (!other) return null
  return {
    placedWith: user.mobile && other.mobile === user.mobile ? 'mobile' : 'email',
    signsInWith: other.theirMobile && reaches('sms') ? 'mobile' : other.theirEmail && reaches('email') ? 'email' : null,
  }
}

export type AddOrderResult = { ok: true; number: string } | { ok: false; message: string; fieldErrors?: { number: string } }

/** The one answer when an order is not added, whatever the reason, so that nobody learns from it which orders exist or whose they are. */
export const ORDER_NOT_ADDED = 'We could not add this order. Please check that the order number is correct, and that the order was placed without signing in, with the mobile number or email address you sign in with.'

/**
 * Adds an order placed without signing in to the customer's account, by its number, as when it was placed
 * in another browser: only one that is theirs already by the shop's rule (`guestOrdersOf`), its mobile
 * number or email address being one a code sent to them has confirmed. Tries are limited as in Track an order.
 */
export async function addOrder(rawNumber: unknown, now = new Date()): Promise<AddOrderResult> {
  const user = await getSignedInUser()
  if (!user) return NOT_SIGNED_IN
  const number = normaliseOrderNumber(rawNumber)
  if (!number) return { ok: false, message: NUMBER_PROBLEM, fieldErrors: { number: NUMBER_PROBLEM } }
  const limited = await searchLimit({ bucket: 'track:account', key: user.id }, await getSettings(), now)
  if (limited) return { ok: false, message: limited }
  const [joined] = await db
    .update(orders)
    .set({ userId: user.id })
    .where(and(eq(orders.number, number), isNotNull(orders.placedAt), guestOrdersOf(user)))
    .returning({ number: orders.number })
  return joined ? { ok: true, number: joined.number } : { ok: false, message: ORDER_NOT_ADDED }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** An address of the account: one an order may be sent to, with the mobile number of whoever receives it. */
const savedAddressSchema = addressSchema.extend({
  id: z.string().regex(UUID).optional().nullable(),
  mobile: z.string().refine((m) => !!normaliseMobile(m), MOBILE_PROBLEM),
  makeDefault: z.boolean().optional(),
})

export type AddressInput = z.input<typeof savedAddressSchema>
export type AddressesResult = { ok: true; addresses: SavedAddress[]; savedId?: string } | Failure

/**
 * Adds an address, or changes one of the customer's own (`id`). The first address is the default. One saved already,
 * as when the form is sent again after the connection was lost, is not added twice.
 */
export async function saveAddress(raw: unknown): Promise<AddressesResult> {
  const user = await getSignedInUser()
  if (!user) return NOT_SIGNED_IN
  const parsed = savedAddressSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: fieldErrorsOf(parsed.error.issues) }
  const input = parsed.data

  const pinInfo = await lookupPinCode(input.pin)
  if (!pinInfo) return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: { pin: 'We could not find this PIN code. Please check it and try again.' } }
  if (pinInfo.state.code !== input.stateCode) {
    return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: { stateCode: `PIN code ${pinInfo.pin} is in ${pinInfo.state.name}.` } }
  }

  const { delivery } = await getSettings()
  if (pinListed(pinInfo.pin, delivery.notServed)) return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: { pin: delivery.notServedMessage } }

  const values = {
    fullName: input.fullName,
    mobile: normaliseMobile(input.mobile)!,
    pin: pinInfo.pin,
    line1: input.line1,
    line2: input.line2,
    landmark: input.landmark || null,
    city: input.city,
    stateCode: input.stateCode,
  }
  const existing = await ownAddresses(user.id)
  if (input.id && !existing.some((a) => a.id === input.id)) return { ok: false, message: 'We could not find this address. Please reload the page and try again.' }
  const id = input.id ?? existing.find((a) => (Object.keys(values) as (keyof typeof values)[]).every((field) => a[field] === values[field]))?.id
  if (!id && existing.length >= MAX_ADDRESSES) {
    return { ok: false, message: `You can save up to ${MAX_ADDRESSES} addresses. To add another, please delete one you no longer use.` }
  }
  // The only address is always the default; otherwise the customer chooses.
  const makeDefault = existing.length === 0 || (Boolean(id) && existing.length === 1) || Boolean(input.makeDefault)

  const savedId = await db.transaction(async (tx) => {
    if (makeDefault) await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id))
    if (id) {
      await tx
        .update(addresses)
        .set({ ...values, ...(makeDefault ? { isDefault: true } : {}) })
        .where(and(eq(addresses.id, id), eq(addresses.userId, user.id)))
      return id
    }
    const [row] = await tx
      .insert(addresses)
      .values({ ...values, userId: user.id, isDefault: Boolean(makeDefault) })
      .returning({ id: addresses.id })
    return row!.id
  })
  return { ok: true, addresses: (await ownAddresses(user.id)).map(toSaved), savedId }
}

/** Deletes one of the customer's addresses. If it was the default, the oldest remaining one takes its place. */
export async function deleteAddress(id: unknown): Promise<AddressesResult> {
  const user = await getSignedInUser()
  if (!user) return NOT_SIGNED_IN
  if (typeof id !== 'string' || !UUID.test(id)) return { ok: false, message: 'We could not find this address. Please reload the page and try again.' }
  const done = await db.transaction(async (tx) => {
    const [removed] = await tx
      .delete(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.userId, user.id)))
      .returning({ isDefault: addresses.isDefault })
    if (!removed) return false
    if (removed.isDefault) {
      const [next] = await tx.select({ id: addresses.id }).from(addresses).where(eq(addresses.userId, user.id)).orderBy(asc(addresses.createdAt)).limit(1)
      // Nobody chose it: it is no newer than it was (src/server/checkout-defaults.ts).
      if (next) await tx.update(addresses).set({ isDefault: true, updatedAt: sql`${addresses.updatedAt}` }).where(eq(addresses.id, next.id))
    }
    return true
  })
  if (!done) return { ok: false, message: 'We could not find this address. Please reload the page and try again.' }
  return { ok: true, addresses: (await ownAddresses(user.id)).map(toSaved) }
}

/** Makes one of the customer's addresses the default for checkout and returns. */
export async function setDefaultAddress(id: unknown): Promise<AddressesResult> {
  const user = await getSignedInUser()
  if (!user) return NOT_SIGNED_IN
  if (typeof id !== 'string' || !UUID.test(id)) return { ok: false, message: 'We could not find this address. Please reload the page and try again.' }
  const done = await db.transaction(async (tx) => {
    const [own] = await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, user.id)))
    if (!own) return false
    await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id))
    await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, id))
    return true
  })
  if (!done) return { ok: false, message: 'We could not find this address. Please reload the page and try again.' }
  return { ok: true, addresses: (await ownAddresses(user.id)).map(toSaved) }
}

/* ───────────────────────── Returns and payments, for the account pages ───────────────────────── */

export interface PaidWith {
  method: PaymentMethod
  cardLast4: string | null
  upiId: string | null
}

export interface AccountReturnLine {
  orderLineId: number
  name: string
  /** Its name in a sentence that lists the items, with its colour and size when the order holds the product in more than one. */
  named: string
  /** How many of it the order holds. */
  ordered: number
  /** How many came back once received, 0 when it was not in the parcel; until then, how many are booked. */
  quantity: number
  booked: number
  reason: string
  exchangeSize: string | null
  /** How many of its new size are the customer's: those handed over or sent, whatever the parcel then held, or those still to come. */
  newSizes: number
  /** Once checked: whether the item was accepted, and why not. */
  accepted: boolean | null
  refusal: string | null
  /** Refunded or exchanged, or to be: not an item refused, nor one that was not in the parcel. */
  inReturn: boolean
  /** The refund due, or the one paid last, is for this item. */
  inRefund: boolean
  /** A refund paid for the return is for this item. */
  refunded: boolean
}

export interface AccountReturn {
  id: string
  number: string
  orderId: string
  orderNumber: string
  status: ReturnStatus
  resolution: 'refund' | 'exchange'
  refundTo: 'original' | 'credit'
  /** What is refunded for the items in all, with any fees given back: what has been, and what is still due. */
  refundAmount: number
  /** The part of it refunded before, when one item is refunded after the others; else 0. */
  refundedBefore: number
  /** The return fee taken from it, once, from the first refund; 0 for none. */
  returnFee: number
  /** "2026-11-02"; null until it is paid, and for one paid in cash. */
  refundExpectedBy: string | null
  refundedAt: Date | null
  /** Its refund was paid in cash, so the customer already has it. */
  refundedInCash: boolean
  /** The day the pickup is booked for, "2026-10-20". */
  pickupDate: string | null
  /** That day has gone, and no one has recorded that the courier came. */
  pickupPassed: boolean
  /** The day the courier collected it, once it has (null when it is not known). */
  collectedOn: string | null
  /** Sent by the customer with their own courier, rather than collected. */
  sentBy: 'pickup' | 'customer'
  /** What is repaid of the courier's charge for a parcel the customer sends, and what has been (null before it is). */
  courierCharge: CourierCharge
  courierPaid: number | null
  /** The parcel it comes back in, once known. */
  parcel: ParcelCourier
  /** The new size of an exchange: handed over at the pickup, or sent on its own, with its parcel once it is. */
  exchangeAt: 'pickup' | 'after'
  newSize: { sentOn: string; parcel: ParcelCourier } | null
  /** Items not accepted, sent back to the customer; `notWanted` when the customer does not want them. */
  sentBack: { at: Date; parcel: ParcelCourier } | null
  notWanted: boolean
  /** A new size, or items not accepted, are still to be sent to the customer. */
  toSend: boolean
  createdAt: Date
  lines: AccountReturnLine[]
  /** How the order was paid, which is where a refund goes, unless the customer gave another account. */
  paidWith: PaidWith | null
  refundAccount: RefundPayee | null
  /** The customer can give or change that account here, until the refund is paid. */
  takesAccount: boolean
  /** The order's mobile number, which customer care calls for that account while none is given. */
  mobile: string
  /** The messages about it reach the customer: by email or by SMS, while each is sent. */
  reached: boolean
}

/** How each of the signed-in customer's orders was paid (the captured payment), by order id. */
export async function paymentsForOrders(orderIds: readonly string[]): Promise<Map<string, PaidWith>> {
  const user = await getSignedInUser()
  if (!user || orderIds.length === 0) return new Map()
  const rows = await db
    .select({
      orderId: payments.orderId,
      method: payments.method,
      cardLast4: payments.cardLast4,
      upiId: payments.upiId,
      status: payments.status,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(and(inArray(payments.orderId, [...orderIds]), eq(orders.userId, user.id)))
    .orderBy(desc(payments.createdAt))
  const out = new Map<string, PaidWith>()
  for (const row of rows) {
    if (row.status !== 'captured' || out.has(row.orderId)) continue
    out.set(row.orderId, { method: row.method, cardLast4: row.cardLast4, upiId: row.upiId })
  }
  return out
}

/** The signed-in customer's returns, newest first, with what is in each and how the order was paid. Request-time. */
export async function listAccountReturns(): Promise<AccountReturn[]> {
  const user = await getSignedInUser()
  if (!user) return []
  const rows = await db
    .select({ ret: returns, orderNumber: orders.number, paymentMethod: orders.paymentMethod, mobile: orders.mobile, email: orders.email, courierCap: orders.returnCourierCap })
    .from(returns)
    .innerJoin(orders, eq(orders.id, returns.orderId))
    .where(eq(orders.userId, user.id))
    .orderBy(desc(returns.createdAt))
  if (!rows.length) return []
  const ids = rows.map((r) => r.ret.id)
  const orderIds = [...new Set(rows.map((r) => r.ret.orderId))]
  const [lineRows, ordered, paid, settings, refunded] = await Promise.all([
    db
      .select({ line: returnLines, name: orderLines.name, colourName: orderLines.colourName, size: orderLines.size, ordered: orderLines.quantity })
      .from(returnLines)
      .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
      .where(inArray(returnLines.returnId, ids))
      .orderBy(asc(returnLines.id)),
    db.select({ orderId: orderLines.orderId, name: orderLines.name, colourName: orderLines.colourName, size: orderLines.size }).from(orderLines).where(inArray(orderLines.orderId, orderIds)),
    paymentsForOrders(orderIds),
    getSettings(),
    db
      .select({ id: refunds.id, returnId: refunds.returnId, amount: refunds.amount, deliveryFee: refunds.deliveryFee, codFee: refunds.codFee, method: refunds.method, payee: refunds.payee, status: refunds.status })
      .from(refunds)
      .where(inArray(refunds.returnId, ids))
      .orderBy(asc(refunds.processedAt)),
  ])
  const { delivery, policies } = settings
  const parcel = (carrier: string | null, awb: string | null, trackingAddress: string | null) => parcelCourier(carrier ? { carrier, awb, trackingAddress } : null, delivery)
  return rows.map(({ ret, orderNumber, paymentMethod, mobile, email, courierCap }) => {
    const lines = lineRows.filter((l) => l.line.returnId === ret.id)
    const facts = { ...ret, lines: lines.map((l) => l.line) }
    const named = namesApart(lines, ordered.filter((l) => l.orderId === ret.orderId))
    const paidBack = refunded.filter((r) => r.returnId === ret.id && r.status === 'processed')
    // While its items are checked again (Check items again), its parcel is here all the same: the customer has been told so.
    const here = ret.status === 'picked_up' && facts.lines.some((l) => l.restockedQuantity !== null) ? 'received' : ret.status
    // Received again for one more item, and nothing is left to refund for it: it stands as refunded.
    const status = here === 'received' && ret.refundAmount === 0 && paidBack.length ? 'refunded' : here
    // Refunded: its last refund. Otherwise the one still due, after any paid for its other items.
    const last = status === 'refunded' ? paidBack.at(-1) : undefined
    const before = paidBack.filter((r) => r !== last).reduce((t, r) => t + r.amount, 0)
    const toRefund = new Set(itemsOfRefund(facts.lines, last?.id ?? null))
    const alreadyRefunded = new Set(itemsRefunded(facts.lines, paidBack))
    const [first] = paidBack
    const firstItems = itemsOfRefund(facts.lines, first?.id ?? null).reduce((t, l) => t + l.paid, 0)
    return {
      id: ret.id,
      number: ret.number,
      orderId: ret.orderId,
      orderNumber,
      status,
      resolution: ret.resolution,
      refundTo: ret.refundTo,
      refundAmount: before + (last?.amount ?? ret.refundAmount),
      refundedBefore: before,
      returnFee: feeDeducted(ret.fee, firstItems, first ? first.amount - first.deliveryFee - first.codFee : ret.refundAmount),
      refundExpectedBy: status === 'refunded' ? ret.refundExpectedBy : null,
      refundedAt: status === 'refunded' ? ret.refundedAt : null,
      refundedInCash: last ? refundedInCash(last.method, paid.get(ret.orderId)?.method) : false,
      pickupDate: ret.pickupDate,
      pickupPassed: ret.sentBy === 'pickup' && (ret.status === 'requested' || ret.status === 'pickup_scheduled') && ret.pickupDate !== null && ret.pickupDate < istDay(),
      collectedOn: ret.collectedOn,
      sentBy: ret.sentBy,
      courierCharge: courierChargeOf(courierCap, facts.lines, policies),
      courierPaid: ret.courierPaidAt ? ret.courierPaid : null,
      parcel: parcel(ret.carrier, ret.awb, ret.trackingAddress),
      exchangeAt: ret.exchangeAt,
      newSize: ret.exchangeSentOn ? { sentOn: ret.exchangeSentOn, parcel: parcel(ret.exchangeCarrier, ret.exchangeAwb, ret.exchangeTrackingAddress) } : null,
      sentBack: ret.sentBackAt ? { at: ret.sentBackAt, parcel: parcel(ret.sentBackCarrier, ret.sentBackAwb, ret.sentBackTrackingAddress) } : null,
      notWanted: ret.notWantedAt !== null,
      toSend: newSizesToSend(facts) || itemsToSendBack(facts),
      createdAt: ret.createdAt,
      lines: lines.map(({ line, name, ordered }, index) => ({
        orderLineId: line.orderLineId,
        name,
        named: named[index]!,
        ordered,
        quantity: line.receivedQuantity ?? line.quantity,
        booked: line.quantity,
        reason: line.reason,
        exchangeSize: line.exchangeSize,
        newSizes: exchangedOf([line])[0]?.quantity ?? 0,
        accepted: line.accepted,
        refusal: line.refusal,
        inReturn: inReturn(line),
        inRefund: toRefund.has(line),
        refunded: alreadyRefunded.has(line),
      })),
      paidWith: paid.get(ret.orderId) ?? null,
      refundAccount: last ? last.payee : ret.refundAccount,
      takesAccount: takesRefundAccount(ret, paid.get(ret.orderId)?.method ?? paymentMethod, refunded.some((r) => r.returnId === ret.id && r.status === 'pending')),
      mobile,
      reached: isReached(returnReach({ email }, settings)),
    }
  })
}
