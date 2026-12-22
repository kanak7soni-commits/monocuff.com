import 'server-only'

import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { PaymentMethod } from '@/lib/order-summary'
import { pinListed } from '@/lib/delivery'
import { NEWSLETTER_OFF, offersWhatsapp } from '@/lib/site/settings'
import { stateByCode } from '@/lib/states'
import { normaliseMobile } from './auth'
import { db } from './db/client'
import { addresses, newsletterSubscribers, orderLines, orders, payments, returnLines, returns, users } from './db/schema'
import { lookupPinCode } from './pincode'
import { getSignedInUser } from './session'
import { getSettings } from './site'

/**
 * The signed-in customer's own records: details and communication choices, saved addresses,
 * and the returns and payments the account pages show. Every function reads the customer from
 * the session and touches only rows that belong to them; nothing takes a user id from outside.
 */

export const MAX_ADDRESSES = 10

type Failure = { ok: false; message: string; fieldErrors?: Record<string, string> }

const NOT_SIGNED_IN: Failure = { ok: false, message: 'Please sign in again to make changes to your account.' }

function fieldErrorsOf(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of issues) out[issue.path.map(String).join('.')] ??= issue.message
  return out
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string; cause?: { code?: string } } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code
  return code === '23505'
}

/* ───────────────────────── Details and communication choices ───────────────────────── */

export interface AccountDetails {
  name: string
  email: string
  /** E.164: the number the customer signs in with. */
  mobile: string | null
  /** Order and delivery updates on WhatsApp instead of SMS. */
  whatsappUpdates: boolean
  /** The newsletter by email ("Join our newsletter"). */
  newsletter: boolean
  /** Signs in with an email address and password as well as by code. */
  hasPassword: boolean
}

async function subscribed(email: string | null): Promise<boolean> {
  if (!email) return false
  const [row] = await db
    .select({ email: newsletterSubscribers.email })
    .from(newsletterSubscribers)
    .where(and(eq(newsletterSubscribers.email, email), isNull(newsletterSubscribers.unsubscribedAt)))
    .limit(1)
  return Boolean(row)
}

/** The signed-in customer's details, or null when no one is signed in. Request-time. */
export async function getAccountDetails(): Promise<AccountDetails | null> {
  const user = await getSignedInUser()
  if (!user) return null
  return {
    name: user.name ?? '',
    email: user.email ?? '',
    mobile: user.mobile,
    whatsappUpdates: Boolean(user.marketingWhatsappConsentAt),
    newsletter: await subscribed(user.email),
    hasPassword: Boolean(user.passwordHash),
  }
}

const detailsSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name.').max(80, 'Enter a name of up to 80 characters.').optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, 'Enter an email address, for example name@example.in.')
    .optional(),
  whatsappUpdates: z.boolean().optional(),
  newsletter: z.boolean().optional(),
})

export type DetailsInput = z.input<typeof detailsSchema>
export type DetailsResult = { ok: true; details: AccountDetails } | Failure

/**
 * Changes any of the name, email address, WhatsApp updates and the newsletter. Fields left out are
 * kept. Consent is recorded with the time it was given (DPDP Act 2023) and withdrawn as easily.
 */
export async function updateDetails(raw: unknown, now = new Date()): Promise<DetailsResult> {
  const user = await getSignedInUser()
  if (!user) return NOT_SIGNED_IN
  const parsed = detailsSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: fieldErrorsOf(parsed.error.issues) }
  const input = parsed.data
  // Withdrawn at any time, but given only while the shop offers WhatsApp (Settings, Contact and legal).
  const settings = await getSettings()
  if (input.whatsappUpdates && !offersWhatsapp(settings)) {
    return { ok: false, message: 'Order updates on WhatsApp are currently unavailable. We will send your updates by SMS and email.' }
  }

  const email = input.email === undefined ? user.email : input.email || null
  const wasSubscribed = await subscribed(user.email)
  // The same for the newsletter (Site, Menus and footer): a subscriber keeps it or leaves it.
  if (input.newsletter && !wasSubscribed && !settings.menus.footer.newsletter.on) return { ok: false, message: NEWSLETTER_OFF }
  const newsletter = input.newsletter ?? wasSubscribed
  if (!email && user.passwordHash) {
    return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: { email: 'You use this email address to sign in. To change it, enter another email address.' } }
  }
  if (newsletter && !email) {
    return { ok: false, message: 'Please add your email address to receive our newsletter.', fieldErrors: { email: 'Enter an email address to receive our newsletter.' } }
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          name: input.name ?? user.name,
          email,
          marketingWhatsappConsentAt:
            input.whatsappUpdates === undefined ? user.marketingWhatsappConsentAt : input.whatsappUpdates ? (user.marketingWhatsappConsentAt ?? now) : null,
          marketingEmailConsentAt: newsletter ? (wasSubscribed && email === user.email ? (user.marketingEmailConsentAt ?? now) : now) : null,
        })
        .where(eq(users.id, user.id))

      // The newsletter list is kept by email address: unsubscribe the old address when it changes.
      if (user.email && (!newsletter || email !== user.email) && wasSubscribed) {
        await tx.update(newsletterSubscribers).set({ unsubscribedAt: now }).where(eq(newsletterSubscribers.email, user.email))
      }
      if (newsletter && email) {
        await tx
          .insert(newsletterSubscribers)
          .values({ email, source: 'account', consentAt: now })
          .onConflictDoUpdate({ target: newsletterSubscribers.email, set: { unsubscribedAt: null, consentAt: now } })
      }
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        message: 'Some details are missing or incorrect.',
        fieldErrors: { email: 'This email address is already registered to another account. Sign in to that account, or enter a different email address.' },
      }
    }
    throw error
  }

  const [updated] = await db.select().from(users).where(eq(users.id, user.id)).limit(1)
  return {
    ok: true,
    details: {
      name: updated?.name ?? '',
      email: updated?.email ?? '',
      mobile: updated?.mobile ?? null,
      whatsappUpdates: Boolean(updated?.marketingWhatsappConsentAt),
      newsletter: await subscribed(updated?.email ?? null),
      hasPassword: Boolean(updated?.passwordHash),
    },
  }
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const addressSchema = z.object({
  id: z.string().regex(UUID).optional().nullable(),
  fullName: z.string().trim().min(2, 'Enter the full name.').max(80),
  mobile: z.string().refine((m) => !!normaliseMobile(m), 'Enter a 10-digit mobile number, for example 98200 41873.'),
  pin: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code, for example 400050.'),
  line1: z.string().trim().min(3, 'Enter the flat or house number and building.').max(120),
  line2: z.string().trim().min(3, 'Enter the street, area or locality.').max(120),
  landmark: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().min(2, 'Enter the city.').max(60),
  stateCode: z.string().refine((c) => !!stateByCode(c), 'Choose a state.'),
  makeDefault: z.boolean().optional(),
})

export type AddressInput = z.input<typeof addressSchema>
export type AddressesResult = { ok: true; addresses: SavedAddress[]; savedId?: string } | Failure

/** Adds an address, or changes one of the customer's own (`id`). The first address is the default. */
export async function saveAddress(raw: unknown): Promise<AddressesResult> {
  const user = await getSignedInUser()
  if (!user) return NOT_SIGNED_IN
  const parsed = addressSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: fieldErrorsOf(parsed.error.issues) }
  const input = parsed.data

  const pinInfo = await lookupPinCode(input.pin)
  if (!pinInfo) return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: { pin: 'We could not find this PIN code. Please check it and try again.' } }
  if (pinInfo.state.code !== input.stateCode) {
    return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: { stateCode: `PIN code ${pinInfo.pin} is in ${pinInfo.state.name}.` } }
  }

  const { delivery } = await getSettings()
  if (pinListed(pinInfo.pin, delivery.notServed)) return { ok: false, message: 'Some details are missing or incorrect.', fieldErrors: { pin: delivery.notServedMessage } }

  const existing = await ownAddresses(user.id)
  if (input.id && !existing.some((a) => a.id === input.id)) return { ok: false, message: 'We could not find this address. Please reload the page and try again.' }
  if (!input.id && existing.length >= MAX_ADDRESSES) {
    return { ok: false, message: `You can save up to ${MAX_ADDRESSES} addresses. To add another, please delete one you no longer use.` }
  }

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
  // The only address is always the default; otherwise the customer chooses.
  const makeDefault = existing.length === 0 || (Boolean(input.id) && existing.length === 1) || Boolean(input.makeDefault)

  const savedId = await db.transaction(async (tx) => {
    if (makeDefault) await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id))
    if (input.id) {
      await tx
        .update(addresses)
        .set({ ...values, ...(makeDefault ? { isDefault: true } : {}) })
        .where(and(eq(addresses.id, input.id), eq(addresses.userId, user.id)))
      return input.id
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
      if (next) await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, next.id))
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
  quantity: number
  reason: string
  exchangeSize: string | null
}

export interface AccountReturn {
  id: string
  number: string
  orderId: string
  orderNumber: string
  status: 'requested' | 'pickup_scheduled' | 'picked_up' | 'received' | 'refunded' | 'exchanged' | 'cancelled'
  resolution: 'refund' | 'exchange'
  refundTo: 'original' | 'credit'
  refundAmount: number
  /** "2026-11-02" */
  refundExpectedBy: string | null
  refundedAt: Date | null
  /** "2026-10-20" */
  pickupDate: string | null
  createdAt: Date
  lines: AccountReturnLine[]
  /** How the order was paid, which is where a refund goes. */
  paidWith: PaidWith | null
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
    .select({ ret: returns, orderNumber: orders.number })
    .from(returns)
    .innerJoin(orders, eq(orders.id, returns.orderId))
    .where(eq(orders.userId, user.id))
    .orderBy(desc(returns.createdAt))
  if (!rows.length) return []
  const ids = rows.map((r) => r.ret.id)
  const [lineRows, paid] = await Promise.all([
    db
      .select({
        returnId: returnLines.returnId,
        orderLineId: returnLines.orderLineId,
        quantity: returnLines.quantity,
        reason: returnLines.reason,
        exchangeSize: returnLines.exchangeSize,
        name: orderLines.name,
      })
      .from(returnLines)
      .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
      .where(inArray(returnLines.returnId, ids))
      .orderBy(asc(returnLines.id)),
    paymentsForOrders([...new Set(rows.map((r) => r.ret.orderId))]),
  ])
  return rows.map(({ ret, orderNumber }) => ({
    id: ret.id,
    number: ret.number,
    orderId: ret.orderId,
    orderNumber,
    status: ret.status,
    resolution: ret.resolution,
    refundTo: ret.refundTo,
    refundAmount: ret.refundAmount,
    refundExpectedBy: ret.refundExpectedBy,
    refundedAt: ret.refundedAt,
    pickupDate: ret.pickupDate,
    createdAt: ret.createdAt,
    lines: lineRows
      .filter((l) => l.returnId === ret.id)
      .map((l) => ({ orderLineId: l.orderLineId, name: l.name, quantity: l.quantity, reason: l.reason, exchangeSize: l.exchangeSize })),
    paidWith: paid.get(ret.orderId) ?? null,
  }))
}
