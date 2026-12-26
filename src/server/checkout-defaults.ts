import 'server-only'

import { and, desc, eq, isNull, ne, or, sql, type SQL } from 'drizzle-orm'
import { bagFigures, type DiscountWords } from '@/lib/bag-pricing'
import { contactsChangedAfter } from '@/lib/former-contacts'
import { customersAddress, givenName } from '@/lib/given-name'
import type { Totals } from '@/lib/pricing'
import type { ShopRules } from '@/lib/shop-rules'
import type { CartView } from './cart'
import { db } from './db/client'
import { addresses, orders, users } from './db/schema'
import { discountChoices, pricingLines, shownCodes } from './discounts'
import { getViewer } from './session'

/**
 * What the checkout form starts with: a signed-in customer's saved details and default address
 * (or, without one, the address of their last order that has one), or, for a guest, the details from
 * the last order placed in this browser. An order begun lately and not paid for (its payment did not go
 * through, or its time ran out) is gone on with instead: everything typed for it, whoever it is going to,
 * but for what the customer has changed in their account since. Request-time: render inside Suspense.
 */

export interface CheckoutAddress {
  fullName: string
  pin: string
  line1: string
  line2: string
  landmark: string
  city: string
  /** GST state code, as in src/lib/states.ts ("27" for Maharashtra). */
  stateCode: string
}

export interface CheckoutDefaults {
  /** The signed-in customer, or null for a guest. */
  userId: string | null
  /** For "Signed in as Ananya". */
  firstName: string | null
  /** Ten digits as the customer would type them ("98200 41873"), or "". */
  mobile: string
  email: string
  /** The customer's earlier choice; never ticked for someone who has not chosen it. */
  whatsappUpdates: boolean
  address: CheckoutAddress | null
  /** Typed for the order gone on with, where it was given a billing address of its own; its GSTIN; and what the courier is told. */
  billing: CheckoutAddress | null
  gstin: string
  instructions: string
  /** Where the details came from. */
  source: 'account' | 'previous-order' | null
}

const EMPTY: CheckoutDefaults = {
  userId: null,
  firstName: null,
  mobile: '',
  email: '',
  whatsappUpdates: false,
  address: null,
  billing: null,
  gstin: '',
  instructions: '',
  source: null,
}

/** How long an order that was not paid for is gone on with. */
const GONE_ON_WITH_MS = 24 * 3_600_000

/** An address as the form holds it. */
const typed = (a: Omit<CheckoutAddress, 'landmark'> & { landmark?: string | null }): CheckoutAddress => ({
  fullName: a.fullName,
  pin: a.pin,
  line1: a.line1,
  line2: a.line2,
  landmark: a.landmark ?? '',
  city: a.city,
  stateCode: a.stateCode,
})

/** The order this customer began last, if it still waits for its payment or was given up without one: the checkout goes on with it. */
async function begunLast(whose: SQL): Promise<{ at: Date; typedThen: Omit<CheckoutDefaults, 'userId' | 'source'> } | null> {
  const [order] = await db.select().from(orders).where(whose).orderBy(desc(orders.createdAt)).limit(1)
  if (!order || order.placedAt || order.source !== 'shop' || Date.now() - order.createdAt.getTime() > GONE_ON_WITH_MS) return null
  return {
    at: order.createdAt,
    typedThen: {
      firstName: givenName(customersAddress(order).fullName),
      mobile: typedMobile(order.mobile),
      email: order.email,
      whatsappUpdates: order.whatsappUpdates,
      address: typed(order.shippingAddress),
      billing: order.billingAddress && typed(order.billingAddress),
      gstin: order.gstin ?? '',
      instructions: order.deliveryInstructions ?? '',
    },
  }
}

/** "+919820041873" → "98200 41873" */
function typedMobile(e164: string | null | undefined): string {
  const digits = (e164 ?? '').replace(/^\+91/, '')
  return /^\d{10}$/.test(digits) ? `${digits.slice(0, 5)} ${digits.slice(5)}` : ''
}

export async function getCheckoutDefaults(): Promise<CheckoutDefaults> {
  const viewer = await getViewer()
  if (!viewer) return EMPTY
  const asGuest = and(eq(orders.sessionId, viewer.sessionId), isNull(orders.userId))!

  if (viewer.userId) {
    const [user] = await db.select().from(users).where(eq(users.id, viewer.userId)).limit(1)
    if (!user) return EMPTY
    const [saved] = await db
      .select()
      .from(addresses)
      .where(eq(addresses.userId, user.id))
      .orderBy(desc(addresses.isDefault), desc(addresses.createdAt))
      .limit(1)
    // One begun in this browser before signing in is theirs too.
    const begun = await begunLast(or(eq(orders.userId, user.id), asGuest)!)
    if (begun) {
      const { at, typedThen } = begun
      const changed = contactsChangedAfter(user.formerContacts, at)
      return {
        ...typedThen,
        ...(changed.email ? { email: user.email ?? '' } : null),
        // A default address saved or chosen since, with its number. What the courier was told was about the other door.
        ...(saved && saved.updatedAt > at ? { address: typed(saved), mobile: typedMobile(user.mobile ?? saved.mobile), instructions: '' } : changed.mobile ? { mobile: typedMobile(user.mobile) } : null),
        // Given with the order, perhaps before signing in, or in the account since. Withdrawn there, it is withdrawn from the order as well (`stopWhatsappOnOrders`).
        whatsappUpdates: typedThen.whatsappUpdates || Boolean(user.marketingWhatsappConsentAt),
        userId: user.id,
        firstName: givenName(user.name) ?? typedThen.firstName,
        source: 'account',
      }
    }
    // An account made with a mobile number alone has no email or address yet; its orders (one placed as a guest
    // before the account was made, say) may hold them. One handed over at a stall has no address, and may have no email.
    const lastOrder = async (given: SQL) => {
      const [order] = await db.select().from(orders).where(and(eq(orders.userId, user.id), given)).orderBy(desc(orders.createdAt)).limit(1)
      return order && { email: order.email, address: customersAddress(order) }
    }
    const address = saved ?? (await lastOrder(sql`${orders.shippingAddress}->>'line1' <> ''`))?.address ?? null
    const email = user.email ?? (await lastOrder(ne(orders.email, '')))?.email ?? ''
    return {
      ...EMPTY,
      userId: user.id,
      firstName: givenName(user.name) ?? givenName(address?.fullName),
      mobile: typedMobile(user.mobile ?? saved?.mobile),
      email,
      whatsappUpdates: Boolean(user.marketingWhatsappConsentAt),
      address: address && typed(address),
      source: 'account',
    }
  }

  const begun = await begunLast(asGuest)
  if (begun) return { ...begun.typedThen, userId: null, firstName: null, source: 'previous-order' }
  const [order] = await db.select().from(orders).where(asGuest).orderBy(desc(orders.createdAt)).limit(1)
  if (!order) return EMPTY
  return {
    ...EMPTY,
    mobile: typedMobile(order.mobile),
    email: order.email,
    whatsappUpdates: order.whatsappUpdates,
    address: typed(customersAddress(order)),
    source: 'previous-order',
  }
}

/** The bag priced one way of delivery: paid online (UPI, card or net banking) or in cash on delivery, which adds its fee and leaves out a discount for paying online. */
export interface PaymentTotals {
  online: Totals
  cod: Totals
  /** What the summary says of the discount, paid each way. */
  words: { online: DiscountWords; cod: DiscountWords }
  /** Said beside cash on delivery once it is chosen, when the bag's discount is only for paying online; null otherwise. */
  leftOutInCash: string | null
}

/** The bag's totals at checkout, for each delivery method offered and each way to pay. */
export interface CheckoutTotals {
  standard: PaymentTotals
  /** Standard delivery at a remote PIN code, when it has a fee of its own (Settings, Policies); otherwise null. */
  remote: PaymentTotals | null
  /** Null while express delivery is switched off (Settings, Policies). */
  express: PaymentTotals | null
}

/**
 * The bag's totals for each delivery method and way to pay, worked out by `bagFigures()` exactly as the
 * order will be, so checkout shows the real figure (the discount that applies that way; the delivery
 * fee, or free delivery; the cash on delivery fee once it is chosen; the GST inside them) and the
 * payment choices that figure allows.
 */
export async function getDeliveryTotals(cart: Pick<CartView, 'lines'> & Partial<Pick<CartView, 'code'>>, rules: ShopRules): Promise<CheckoutTotals> {
  const viewer = await getViewer()
  const customer = { userId: viewer?.userId ?? null, sessionId: viewer?.sessionId ?? null, mobile: null }
  const [lines, choices, shown] = await Promise.all([pricingLines(cart.lines), discountChoices(cart.code?.code ?? null, customer), shownCodes(customer)])
  const now = new Date()
  const both = (delivery: 'standard' | 'express', remote = false): PaymentTotals => {
    const paid = (payment: 'upi' | 'cod') => bagFigures(lines, { ...choices, shown }, rules, { delivery, remote, payment, now })
    const [online, cod] = [paid('upi'), paid('cod')]
    const wordsOf = ({ discount, code, codes, nextOffer, freeDeliveryEnds }: DiscountWords): DiscountWords => ({ discount, code, codes, nextOffer, freeDeliveryEnds })
    return { online: online.totals, cod: cod.totals, words: { online: wordsOf(online), cod: wordsOf(cod) }, leftOutInCash: online.leftOutInCash }
  }
  return { standard: both('standard'), remote: rules.remoteFee === null ? null : both('standard', true), express: rules.expressOn ? both('express') : null }
}
