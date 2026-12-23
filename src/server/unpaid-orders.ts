import 'server-only'

import { and, asc, eq, inArray, lt, or, sql } from 'drizzle-orm'
import { revalidateTag } from 'next/cache'
import { REPLACED_BY_NEW_ORDER } from '@/lib/order-summary'
import { notifyBackInStock } from './back-in-stock'
import { db, type Tx } from './db/client'
import { orderLines, orders, payments, variants } from './db/schema'
import { recordStockMovements, type StockMovement } from './stock-movements'

/*
 * Orders still waiting for their payment hold their items until `paymentDueBy` (Settings, Policies:
 * 10 to 60 minutes). Here they are given up and their items put back on sale: when the time has run
 * out, when the customer checks out again, or when staff release them from the Overview.
 */

/**
 * Runs a transaction again when PostgreSQL gives it up for a deadlock or a serialisation failure
 * (two checkouts taking the same pieces in a different order, say), which a second try resolves.
 */
export async function retryingTransaction<T>(work: (tx: Tx) => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work)
    } catch (error) {
      const code = (error as { code?: string; cause?: { code?: string } } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code
      if (attempt >= attempts || (code !== '40P01' && code !== '40001')) throw error
    }
  }
}

/**
 * Cancels one order still waiting for payment, puts its stock back and closes its open payment
 * attempts, inside the caller's transaction. Returns the sizes it put pieces back into, or null when
 * it released nothing (the order may have been paid or released meanwhile).
 */
export async function releaseWithin(tx: Tx, id: string, paymentStatus: 'expired' | 'cancelled'): Promise<number[] | null> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for('update')
  if (!order || order.status !== 'pending_payment') return null
  const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, id)).orderBy(asc(orderLines.variantId))
  const restocked: StockMovement[] = []
  for (const l of lines) {
    if (!l.variantId) continue
    const [v] = await tx
      .update(variants)
      .set({ stock: sql`${variants.stock} + ${l.quantity}` })
      .where(eq(variants.id, l.variantId))
      .returning({ stock: variants.stock })
    if (v) {
      restocked.push({
        variantId: l.variantId,
        delta: l.quantity,
        reason: paymentStatus === 'expired' ? 'order_expired' : 'order_cancelled',
        stockAfter: v.stock,
        orderId: id,
      })
    }
  }
  await recordStockMovements(tx, restocked)
  await tx.update(orders).set({ status: 'cancelled', paymentStatus: 'failed', paymentDueBy: null }).where(eq(orders.id, id))
  await tx
    .update(payments)
    .set(paymentStatus === 'cancelled' ? { status: 'cancelled', failureReason: REPLACED_BY_NEW_ORDER } : { status: 'expired' })
    .where(and(eq(payments.orderId, id), inArray(payments.status, ['created', 'pending'])))
  return restocked.map((m) => m.variantId)
}

/**
 * Cancels unpaid orders whose time to pay has run out and puts their items back, without telling the
 * cached cards: getStock() and the bag call it as they read the stock, so a page never shows an item
 * as sold out for an order that has lapsed. Returns how many it cancelled.
 */
export async function releaseOverdueOrders(): Promise<number> {
  const stale = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.status, 'pending_payment'), lt(orders.paymentDueBy, sql`now()`)))
  let released = 0
  for (const { id } of stale) {
    // The payment window is checked again under the lock: a payment may have arrived meanwhile.
    const done = await retryingTransaction(async (tx) => {
      const [due] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.id, id), lt(orders.paymentDueBy, sql`now()`)))
      const restocked = due ? await releaseWithin(tx, id, 'expired') : null
      // The pieces are on the shelf again: customers waiting with Notify me hear it, once, with
      // the change (src/server/back-in-stock.ts; only sizes now in stock, of products in the shop).
      if (restocked) await notifyBackInStock(tx, restocked)
      return restocked !== null
    })
    if (done) released++
  }
  return released
}

/** The same while a page is drawn: a failure is logged, and the page shows the stock as it is. */
export async function releaseOverdueQuietly(): Promise<void> {
  await releaseOverdueOrders().catch((error: unknown) => console.error('[orders] could not release overdue orders', error))
}

/** releaseOverdueOrders() from an action or a scheduled job: the stock lines on cached cards follow as well. */
export async function expireStaleOrders(): Promise<number> {
  const released = await releaseOverdueOrders()
  if (released) revalidateTag('stock', 'max')
  return released
}

type OrderedBy = { sessionId: string; userId: string | null }

/** The orders still waiting for payment that this browser or account placed. */
const unpaidOrdersOf = (viewer: OrderedBy) =>
  and(
    eq(orders.status, 'pending_payment'),
    viewer.userId ? or(eq(orders.userId, viewer.userId), eq(orders.sessionId, viewer.sessionId)) : eq(orders.sessionId, viewer.sessionId),
  )

/** How many of each size (by variant) the shopper's own orders still waiting for payment hold for them. */
export async function heldByUnpaidOrders(viewer: OrderedBy): Promise<Map<number, number>> {
  const rows = await db
    .select({ variantId: orderLines.variantId, quantity: sql<number>`sum(${orderLines.quantity})::int` })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .where(unpaidOrdersOf(viewer))
    .groupBy(orderLines.variantId)
  return new Map(rows.flatMap((r) => (r.variantId === null ? [] : [[r.variantId, r.quantity]])))
}

/** Cancels the shopper's orders still waiting for payment (this browser's, or the account's) and puts their stock back. */
export async function releaseUnpaidOrdersOf(viewer: OrderedBy, tx: Tx): Promise<number> {
  const open = await tx.select({ id: orders.id }).from(orders).where(unpaidOrdersOf(viewer)).orderBy(asc(orders.id))
  let released = 0
  for (const { id } of open) if ((await releaseWithin(tx, id, 'cancelled')) !== null) released++
  return released
}
