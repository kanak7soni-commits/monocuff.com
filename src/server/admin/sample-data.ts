import 'server-only'

import { and, eq, exists, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { countLabel } from '@/lib/admin-format'
import { refused, type AdminResult } from '@/lib/admin-result'
import { db, type Tx } from '../db/client'
import { creditNotes, documentCounters, newsletterSubscribers, notifyRequests, orders, otpChallenges, outbox, payments, returns, reviews, staffActions, users } from '../db/schema'
import { expireReviews, recountReviews } from '../reviews'
import { recordAction } from './audit'
import { can } from './permissions'
import type { Actor } from './refunds'
import { Refusal, transact } from './tx'

/*
 * The sample orders and customers a new shop is loaded with (scripts/seed.ts, seedCustomers), and
 * clearing them before real sales start. A sample customer is known by the mobile number and email
 * address together, a sample order by the payment the seed gave it, so nothing else can match.
 */

const SAMPLE_CUSTOMERS = [
  { mobile: '+919820041873', email: 'ananya.rao@gmail.com' },
  { mobile: '+919811027364', email: 'kabir.mehta@gmail.com' },
] as const

const isSampleCustomer = or(...SAMPLE_CUSTOMERS.map((c) => and(eq(users.mobile, c.mobile), eq(users.email, c.email))))
const isSampleOrder = exists(
  db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.orderId, orders.id), eq(payments.provider, 'test'), eq(payments.providerRef, sql`'pay_seed_' || ${orders.number}`))),
)

type Reader = Pick<Tx, 'select'>
const sampleOrders = (tx: Reader) => tx.select({ id: orders.id, number: orders.number, invoiceNumber: orders.invoiceNumber }).from(orders).where(isSampleOrder)
const sampleCustomers = (tx: Reader) => tx.select({ id: users.id, mobile: users.mobile, email: users.email }).from(users).where(isSampleCustomer)

/** "4 orders and 2 customers", or null when none are left. */
export async function sampleData(): Promise<string | null> {
  const [placed, people] = await Promise.all([sampleOrders(db), sampleCustomers(db)])
  if (!placed.length && !people.length) return null
  return [placed.length && countLabel(placed.length, 'order'), people.length && countLabel(people.length, 'customer')].filter(Boolean).join(' and ')
}

/**
 * Clears them, with their returns, refunds, credit notes, reviews and messages. An order placed
 * since under a sample customer's account is kept, as a guest's. When no invoice (or credit note) is
 * left, the numbers the samples used are given back, so real sales start the series.
 */
export async function clearSampleData(actor: Actor): Promise<AdminResult> {
  if (!can(actor.role, 'settings.edit')) return refused('Only owners can clear the sample orders and customers.')
  let redraw = false
  const result = await transact(async (tx): Promise<AdminResult> => {
    const placed = await sampleOrders(tx)
    const people = await sampleCustomers(tx)
    if (!placed.length && !people.length) throw new Refusal(refused('The sample orders and customers have already been cleared.'))
    const orderIds = placed.map((o) => o.id)
    const userIds = people.map((u) => u.id)

    const reviewed = userIds.length ? await tx.delete(reviews).where(inArray(reviews.userId, userIds)).returning({ id: reviews.id, productId: reviews.productId }) : []
    for (const id of [...new Set(reviewed.map((r) => r.productId))].sort((a, b) => a - b)) await recountReviews(tx, id)
    redraw = reviewed.length > 0

    const about: [entity: 'order' | 'return' | 'review' | 'customer', ids: string[]][] = [
      ['order', placed.map((o) => o.number)],
      ['return', []],
      ['review', reviewed.map((r) => String(r.id))],
      ['customer', userIds],
    ]
    if (orderIds.length) {
      about[1]![1] = (await tx.select({ number: returns.number }).from(returns).where(inArray(returns.orderId, orderIds))).map((r) => r.number)
      const credited = await tx.select({ number: creditNotes.number }).from(creditNotes).where(inArray(creditNotes.orderId, orderIds))
      await tx.delete(orders).where(inArray(orders.id, orderIds))
      const [[invoiced], [noted]] = await Promise.all([
        tx.select({ id: orders.id }).from(orders).where(isNotNull(orders.invoiceNumber)).limit(1),
        tx.select({ id: creditNotes.id }).from(creditNotes).limit(1),
      ])
      if (!invoiced) await giveBack(tx, 'invoice', placed.map((o) => o.invoiceNumber))
      if (!noted) await giveBack(tx, 'credit_note', credited.map((c) => c.number))
    }
    // The history of what is cleared goes with it: its entries would lead nowhere.
    for (const [entity, ids] of about) if (ids.length) await tx.delete(staffActions).where(and(eq(staffActions.entity, entity), inArray(staffActions.entityId, ids)))

    const contacts = people.flatMap((u) => [u.mobile, u.email]).filter((c): c is string => Boolean(c))
    if (contacts.length) {
      await tx.delete(outbox).where(inArray(outbox.recipient, contacts))
      await tx.delete(newsletterSubscribers).where(inArray(newsletterSubscribers.email, contacts))
      await tx.delete(notifyRequests).where(inArray(notifyRequests.contact, contacts))
      await tx.delete(otpChallenges).where(inArray(otpChallenges.mobile, contacts))
    }
    // Their addresses, bags and wishlists go with the accounts.
    if (userIds.length) await tx.delete(users).where(inArray(users.id, userIds))
    await recordAction(tx, actor, 'customer.samples_cleared', 'customer', 'list', { orders: orderIds.length, customers: userIds.length })
    return { ok: true, message: 'Sample orders and customers cleared.' }
  })
  if (redraw && result.ok) expireReviews()
  return result
}

/** Ends a series that has only counted the samples' own numbers; one the owner has moved on is left as it is. */
async function giveBack(tx: Tx, kind: 'invoice' | 'credit_note', numbers: readonly (string | null)[]) {
  const last = Math.max(0, ...numbers.map((n) => Number(n?.split('/').at(-1) ?? 0)))
  if (last) await tx.delete(documentCounters).where(and(eq(documentCounters.kind, kind), eq(documentCounters.last, last)))
}
