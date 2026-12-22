import 'server-only'

import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { totals, type Totals } from '@/lib/pricing'
import type { ShopRules } from '@/lib/shop-rules'
import type { CartView } from './cart'
import { db } from './db/client'
import { addresses, orders, products, users } from './db/schema'
import { getViewer } from './session'

/**
 * What the checkout form starts with: a signed-in customer's saved details and default address
 * (or, without one, the address of their last order), or, for a guest, the details from the last
 * order placed in this browser (a payment that did not go through, say). Request-time: render
 * inside Suspense.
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
  source: null,
}

/** "+919820041873" → "98200 41873" */
function typedMobile(e164: string | null | undefined): string {
  const digits = (e164 ?? '').replace(/^\+91/, '')
  return /^\d{10}$/.test(digits) ? `${digits.slice(0, 5)} ${digits.slice(5)}` : ''
}

function firstNameOf(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0]
  return first ? first : null
}

export async function getCheckoutDefaults(): Promise<CheckoutDefaults> {
  const viewer = await getViewer()
  if (!viewer) return EMPTY

  if (viewer.userId) {
    const [user] = await db.select().from(users).where(eq(users.id, viewer.userId)).limit(1)
    if (!user) return EMPTY
    const [saved] = await db
      .select()
      .from(addresses)
      .where(eq(addresses.userId, user.id))
      .orderBy(desc(addresses.isDefault), desc(addresses.createdAt))
      .limit(1)
    // An account made with a mobile number alone has no email or address yet; the last order
    // (one placed as a guest before the account was made, say) may hold them.
    const [lastOrder] =
      user.email && saved
        ? []
        : await db
            .select({ email: orders.email, address: orders.shippingAddress })
            .from(orders)
            .where(eq(orders.userId, user.id))
            .orderBy(desc(orders.createdAt))
            .limit(1)
    const address = saved ?? lastOrder?.address ?? null
    return {
      userId: user.id,
      firstName: firstNameOf(user.name) ?? firstNameOf(address?.fullName),
      mobile: typedMobile(user.mobile ?? saved?.mobile),
      email: user.email ?? lastOrder?.email ?? '',
      whatsappUpdates: Boolean(user.marketingWhatsappConsentAt),
      address: address
        ? {
            fullName: address.fullName,
            pin: address.pin,
            line1: address.line1,
            line2: address.line2,
            landmark: address.landmark ?? '',
            city: address.city,
            stateCode: address.stateCode,
          }
        : null,
      source: 'account',
    }
  }

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.sessionId, viewer.sessionId), isNull(orders.userId)))
    .orderBy(desc(orders.createdAt))
    .limit(1)
  if (!order) return EMPTY
  const a = order.shippingAddress
  return {
    userId: null,
    firstName: null,
    mobile: typedMobile(order.mobile),
    email: order.email,
    whatsappUpdates: order.whatsappUpdates,
    address: {
      fullName: a.fullName,
      pin: a.pin,
      line1: a.line1,
      line2: a.line2,
      landmark: a.landmark ?? '',
      city: a.city,
      stateCode: a.stateCode,
    },
    source: 'previous-order',
  }
}

/** The bag priced one way: paid online (UPI, card or net banking) or in cash on delivery, which adds its fee. */
export interface PaymentTotals {
  online: Totals
  cod: Totals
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
 * The bag's totals for each delivery method and way to pay, worked out by `totals()` exactly as the
 * order will be, so checkout shows the real figure (the delivery fee, or free delivery; the cash on
 * delivery fee once it is chosen; the GST inside them) and the payment choices that figure allows.
 */
export async function getDeliveryTotals(cart: Pick<CartView, 'lines'>, rules: ShopRules): Promise<CheckoutTotals> {
  const ids = [...new Set(cart.lines.map((l) => l.productId))]
  const gstRules = ids.length
    ? await db.select({ id: products.id, gstRule: products.gstRule }).from(products).where(inArray(products.id, ids))
    : []
  const ruleById = new Map(gstRules.map((r) => [r.id, r.gstRule]))
  const priced = cart.lines.map((l) => ({
    unitPrice: l.unitPrice,
    quantity: l.quantity,
    gstRule: ruleById.get(l.productId) ?? ({ kind: 'apparel' } as const),
    discount: l.discount,
  }))
  const both = (delivery: 'standard' | 'express', remote = false): PaymentTotals => ({
    online: totals(priced, rules, { delivery, remote }),
    cod: totals(priced, rules, { delivery, remote, payment: 'cod' }),
  })
  return { standard: both('standard'), remote: rules.remoteFee === null ? null : both('standard', true), express: rules.expressOn ? both('express') : null }
}
