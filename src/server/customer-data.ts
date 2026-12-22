import 'server-only'

import { and, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { Tx } from './db/client'
import {
  carts,
  codBlocks,
  complaints,
  customerNotes,
  newsletterSubscribers,
  notifyRequests,
  orders,
  otpChallenges,
  outbox,
  refunds,
  returns,
  reviews,
  sessions,
  staffActions,
  users,
} from './db/schema'
import { sendAccountClosed } from './messages'
import { recountReviews } from './reviews'

/*
 * Whose data is whose, and erasing it: one way for a customer who asks (Shop, Customers), a guest
 * found by mobile number, and an account not used for years (./unused-accounts.ts). Orders, payments,
 * returns, refunds and invoices stay, as company and tax law ask (/legal/privacy, Data retention);
 * so do answered complaints; everything else that identifies the person goes.
 */

export interface CustomerPerson {
  /** Null for a guest. */
  userId: string | null
  /** E.164. An account's signs it in. */
  mobile: string | null
  email: string | null
  /** The account signs in with the email address (a code sent to it was confirmed); until then it may have been mistyped. */
  emailSignsIn: boolean
  /** Every mobile number and email address they gave, on their account and their orders, that is no other account's. */
  contacts: string[]
  /** Their orders: placed signed in, or as a guest with the mobile number or email address they sign in with. */
  orderIds: string[]
}

type Reader = Pick<Tx, 'select'>

/** Everything that belongs to an account, or to a guest's mobile number. Null when there is no such account or guest order. */
export async function customerPerson(tx: Reader, who: { userId: string } | { mobile: string }): Promise<CustomerPerson | null> {
  const [user] = 'userId' in who ? await tx.select().from(users).where(eq(users.id, who.userId)) : []
  if ('userId' in who && !user) return null
  const mobile = user ? user.mobile : 'mobile' in who ? who.mobile : null
  const confirmedEmail = user?.emailVerifiedAt && user.email ? user.email.toLowerCase() : null
  const mine: SQL[] = user ? [eq(orders.userId, user.id)] : []
  const asGuest: SQL[] = []
  if (mobile) asGuest.push(eq(orders.mobile, mobile))
  if (confirmedEmail) asGuest.push(eq(sql`lower(${orders.email})`, confirmedEmail))
  if (asGuest.length) mine.push(and(isNull(orders.userId), isNull(orders.customerErasedAt), or(...asGuest))!)
  const placed = mine.length ? await tx.select({ id: orders.id, mobile: orders.mobile, email: orders.email, at: orders.createdAt }).from(orders).where(or(...mine)).orderBy(orders.createdAt) : []
  if (!user && !placed.length) return null
  const given = [...new Set([mobile, user?.email, ...placed.flatMap((o) => [o.mobile, o.email])].filter((c): c is string => Boolean(c)).map((c) => c.toLowerCase()))]
  // An order may carry a family member's number: what belongs to another account is theirs, unless this one signs in with it.
  const others = given.length
    ? await tx
        .select({ mobile: users.mobile, email: sql<string | null>`lower(${users.email})` })
        .from(users)
        .where(and(user ? ne(users.id, user.id) : undefined, or(inArray(users.mobile, given), inArray(sql`lower(${users.email})`, given))))
    : []
  const taken = new Set(others.flatMap((o) => [o.mobile, o.email]))
  return {
    userId: user?.id ?? null,
    mobile,
    email: user ? user.email : (placed.at(-1)?.email.toLowerCase() || null),
    emailSignsIn: confirmedEmail !== null,
    contacts: given.filter((c) => c === mobile || c === confirmedEmail || !taken.has(c)),
    orderIds: placed.map((o) => o.id),
  }
}

/** Why the data is still needed, in a sentence: an order on its way, a return or refund to settle, a complaint to answer. Null when it can be erased. */
export async function stillNeeded(tx: Reader, person: CustomerPerson): Promise<string | null> {
  const { orderIds, contacts } = person
  if (orderIds.length) {
    const [order] = await tx.select({ number: orders.number }).from(orders).where(and(inArray(orders.id, orderIds), notInArray(orders.status, ['delivered', 'cancelled']))).limit(1)
    if (order) return `Order ${order.number} is still in progress.`
    const [ret] = await tx.select({ number: returns.number }).from(returns).where(and(inArray(returns.orderId, orderIds), notInArray(returns.status, ['refunded', 'exchanged', 'closed', 'cancelled']))).limit(1)
    if (ret) return `Return ${ret.number} is still in progress.`
    const [refund] = await tx.select({ number: orders.number }).from(refunds).innerJoin(orders, eq(orders.id, refunds.orderId)).where(and(inArray(refunds.orderId, orderIds), eq(refunds.status, 'pending'))).limit(1)
    if (refund) return `A refund for order ${refund.number} has not been paid.`
  }
  if (contacts.length) {
    const [complaint] = await tx.select({ number: complaints.number }).from(complaints).where(and(isNull(complaints.answeredAt), or(inArray(complaints.mobile, contacts), inArray(complaints.email, contacts)))).limit(1)
    if (complaint) return `Complaint ${complaint.number} has not been answered.`
  }
  return null
}

/**
 * Erases everything but the orders and their documents, and tells the customer. Check `stillNeeded`
 * first, in the same transaction. True when a published review went (the caller redraws the shop's pages).
 */
export async function eraseCustomer(tx: Tx, person: CustomerPerson, maskedRef: string): Promise<boolean> {
  const { userId, contacts, orderIds } = person
  let reviewed: number[] = []
  if (orderIds.length) {
    // A guest's bag and wishlist are kept by the browser session that placed the order.
    const browsers = await tx
      .selectDistinct({ id: sessions.id })
      .from(sessions)
      .innerJoin(orders, eq(orders.sessionId, sessions.id))
      .where(and(inArray(orders.id, orderIds), isNull(sessions.userId)))
    const ids = browsers.map((s) => s.id)
    if (ids.length) {
      await tx.delete(carts).where(inArray(carts.sessionId, ids))
      await tx.delete(sessions).where(inArray(sessions.id, ids))
    }
    await tx.update(orders).set({ customerErasedAt: sql`now()`, sessionId: null, deliveryInstructions: null }).where(inArray(orders.id, orderIds))
    // History keeps which of an order's details staff corrected, without the details themselves.
    await tx
      .update(staffActions)
      .set({ detail: sql`jsonb_set(${staffActions.detail}, '{changes}', (select coalesce(jsonb_agg(jsonb_build_object('field', c->'field')), '[]'::jsonb) from jsonb_array_elements(${staffActions.detail}->'changes') c))` })
      .where(
        and(
          eq(staffActions.entity, 'order'),
          eq(staffActions.action, 'order.details_changed'),
          inArray(staffActions.entityId, tx.select({ number: orders.number }).from(orders).where(inArray(orders.id, orderIds))),
          sql`jsonb_typeof(${staffActions.detail}->'changes') = 'array'`,
        ),
      )
    await tx.update(returns).set({ refundAccount: null }).where(and(inArray(returns.orderId, orderIds), isNotNull(returns.refundAccount)))
  }
  if (contacts.length) {
    await tx.delete(notifyRequests).where(inArray(notifyRequests.contact, contacts))
    await tx.delete(newsletterSubscribers).where(inArray(newsletterSubscribers.email, contacts))
    await tx.delete(otpChallenges).where(or(inArray(otpChallenges.mobile, contacts), inArray(otpChallenges.email, contacts)))
    await tx.delete(outbox).where(inArray(sql`lower(${outbox.recipient})`, contacts))
    await tx.delete(codBlocks).where(inArray(codBlocks.contact, contacts))
    await tx.delete(customerNotes).where(inArray(customerNotes.mobile, contacts))
    // A guest is named in History by their number: it is masked there too.
    await tx
      .update(staffActions)
      .set({ entityId: maskedRef })
      .where(and(eq(staffActions.entity, 'customer'), inArray(staffActions.entityId, contacts.map((c) => c.replace(/^\+/, '')))))
  }
  if (userId) {
    // The sessions, addresses, bag, wishlist and notes go with the account.
    const gone = await tx.delete(reviews).where(eq(reviews.userId, userId)).returning({ productId: reviews.productId, status: reviews.status })
    reviewed = [...new Set(gone.filter((r) => r.status === 'published').map((r) => r.productId))].sort((a, b) => a - b)
    for (const id of reviewed) await recountReviews(tx, id)
    await tx.delete(users).where(eq(users.id, userId))
  }
  await sendAccountClosed({ ...person, hadAccount: Boolean(userId) }, tx)
  return reviewed.length > 0
}
