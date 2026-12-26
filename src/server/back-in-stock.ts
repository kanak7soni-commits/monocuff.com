import 'server-only'

import { and, eq, gt, gte, inArray, isNull, lte, ne, notExists, or, sql, type SQL } from 'drizzle-orm'
import { scopeOf, sellableSides, type ShopScope } from '@/lib/sides'
import { db, type Tx } from './db/client'
import { notifyRequests, orderLines, orders, productColours, products, siteDocuments, staffActions, stockMovements, variants } from './db/schema'
import { sendBackInStock } from './messages'
import { categoryShown, coloursOffered, variantOffered } from './off-shop'
import { reaches } from './senders'
import { startingDocument } from './site/starting-content'
import { checked } from './site/stored'
import { sidesSettingsSchema, statusSettingsSchema } from '@/lib/site/settings'
import { statusAt } from '@/lib/site/shop-status'

/**
 * The requests that can be answered now: those left with an email address while only emails are sent,
 * so one left with a mobile number waits for an SMS service instead of being used up; every one while
 * no service is connected, when the shop is being tried out (src/server/senders).
 */
function answerable(): SQL | undefined {
  const byEmail = sql`${notifyRequests.contact} like '%@%'`
  if (reaches('email')) return reaches('sms') ? undefined : byEmail
  return reaches('sms') ? sql`not ${byEmail}` : sql`false`
}

/*
 * The requests waiting for one size, counted in a query that reads its row of variants (Stock, a
 * product's page). The id is written out in full ("variants"."id"): Drizzle leaves a column bare in the
 * select list of a query on one table, and a bare "id" would be the subquery's own row's id.
 */
const sizeId = sql`${variants}.${sql.identifier('id')}`
export const requestsWaiting = sql<number>`(select count(*) from ${notifyRequests} n where n.variant_id = ${sizeId} and n.notified_at is null)::int`
/** Those of them left with a mobile number, which wait for an SMS service while only emails are sent. */
export const requestsWaitingForSms = reaches('sms')
  ? sql<number>`0`
  : sql<number>`(select count(*) from ${notifyRequests} n where n.variant_id = ${sizeId} and n.notified_at is null and n.contact not like '%@%')::int`

/**
 * Answers the Notify me requests waiting for sizes that are in stock again (ADMIN.md, screen 6):
 * one back-in-stock message per customer and size, and every waiting request of theirs for it
 * marked notified, inside the caller's transaction, so the message is written with the change that
 * brought the size back and never twice. Only sizes in stock now, of products on sale: a draft's or
 * archived product's requests wait until it is published, those of a side that is off until the side
 * is turned on again (spec/SIDES.md §16), and those of a hidden category until it is shown
 * (STITCHFORD.md §4.6; showing it answers them in its own transaction), and those of a colour or a
 * size not offered until it is again. One left where no service of the shop's reaches waits as well,
 * and so do all of them while the shop is closed or takes no orders: a customer told then could not
 * buy the item, and would not be told again.
 *
 * Called wherever a size can come back: the office's stock adjustments, restocked returns,
 * cancelled orders, publishing and a category shown again (src/server/admin), and the order engine
 * when an unpaid order's pieces go back on the shelf (src/server/orders.ts). What none of them could
 * answer is answered when the shop is opened, and by the scheduled job (`answerWaitingRequests`).
 * Returns how many messages were written.
 */
export async function notifyBackInStock(tx: Tx, variantIds: readonly number[], scope?: ShopScope): Promise<number> {
  if (!variantIds.length) return 0
  // The sides open as this transaction sees them (the toggle passes the scope it is writing).
  const sides = sellableSides(scope ?? (await sidesIn(tx)))
  const sizes = await tx
    .select({
      variantId: variants.id,
      size: variants.size,
      colourName: productColours.name,
      productName: products.name,
      slug: products.slug,
      colours: coloursOffered,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(inArray(variants.id, [...new Set(variantIds)]), gt(variants.stock, 0), eq(products.status, 'active'), inArray(products.side, sides), categoryShown, variantOffered))
  if (!sizes.length || !(await takesOrders(tx))) return 0
  // Marked under the row locks of the update, so two changes at the same moment cannot both send.
  const requests = await tx
    .update(notifyRequests)
    .set({ notifiedAt: sql`now()` })
    .where(and(inArray(notifyRequests.variantId, sizes.map((s) => s.variantId)), isNull(notifyRequests.notifiedAt), answerable()))
    .returning({ variantId: notifyRequests.variantId, contact: notifyRequests.contact })
  // A customer who asked twice for the same size (two taps at once) is notified once.
  const sent = new Set<string>()
  for (const request of requests) {
    const key = `${request.variantId}:${request.contact.toLowerCase()}`
    if (sent.has(key)) continue
    sent.add(key)
    const size = sizes.find((s) => s.variantId === request.variantId)!
    await sendBackInStock(tx, {
      contact: request.contact,
      productName: size.productName,
      size: size.size,
      // The colour is named when the piece comes in more than one, as the request's confirmation does.
      colourName: size.colours > 1 ? size.colourName : null,
      slug: size.slug,
    })
  }
  return sent.size
}

/**
 * Answers the requests still waiting for a size that is in stock: those left with a mobile number once
 * the shop sends SMS, those whose size came back while the shop was not taking orders, and any whose
 * size came back in a way nothing answered. Run when the shop is opened in the office (Shop status) and by
 * the scheduled job (/api/cron/expire-orders). Returns how many messages were written.
 */
export async function answerWaitingRequests(): Promise<number> {
  const waiting = await db
    .selectDistinct({ id: notifyRequests.variantId })
    .from(notifyRequests)
    .innerJoin(variants, eq(variants.id, notifyRequests.variantId))
    .where(and(isNull(notifyRequests.notifiedAt), gt(variants.stock, 0), answerable()))
  return waiting.length ? db.transaction((tx) => notifyBackInStock(tx, waiting.map((v) => v.id))) : 0
}

/**
 * For sizes sold out again once pieces are taken out of stock that never came back (Undo Received): the customers told
 * because of that receipt (`receipt`, its entry in History) wait for their size again. Not one told once pieces from
 * elsewhere had come, nor one who has ordered the size since. Returns how many they are.
 */
export async function waitAgain(tx: Tx, variantIds: readonly number[], { returnId, receipt }: { returnId: string; receipt: number }): Promise<number> {
  if (!variantIds.length) return 0
  const receivedAt = sql`(select a.created_at from ${staffActions} a where a.id = ${receipt})`
  const others = tx
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.variantId, notifyRequests.variantId),
        gt(stockMovements.delta, 0),
        sql`${stockMovements.returnId} is distinct from ${returnId}`,
        gt(stockMovements.createdAt, receivedAt),
        lte(stockMovements.createdAt, notifyRequests.notifiedAt),
      ),
    )
  const ordered = tx
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(orderLines, eq(orderLines.orderId, orders.id))
    .where(
      and(
        eq(orderLines.variantId, notifyRequests.variantId),
        gte(orders.placedAt, receivedAt),
        ne(orders.status, 'cancelled'),
        or(sql`lower(${orders.email}) = lower(${notifyRequests.contact})`, eq(orders.mobile, notifyRequests.contact)),
      ),
    )
  const again = await tx
    .update(notifyRequests)
    .set({ notifiedAt: null })
    .where(and(inArray(notifyRequests.variantId, [...variantIds]), gte(notifyRequests.notifiedAt, receivedAt), notExists(others), notExists(ordered)))
    .returning({ contact: notifyRequests.contact })
  return new Set(again.map((request) => request.contact.toLowerCase())).size
}

/** "2 messages have been queued for customers", in the office's answers: they are sent once a provider is connected (Messages). */
export function queuedMessages(count: number): string {
  return count === 1 ? '1 message has been queued for a customer' : `${count} messages have been queued for customers`
}

/** Which sides are open, read in the transaction (never cached): a change committed just before is seen. */
export async function sidesIn(tx: Tx): Promise<ShopScope> {
  const [row] = await tx.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.sides'))
  return scopeOf(checked(sidesSettingsSchema, row?.published, () => ({ women: false, men: true }), 'settings.sides'))
}

/** Whether customers can order now, read in the transaction (never cached): the shop is open, or its planned closing has not begun. */
async function takesOrders(tx: Tx): Promise<boolean> {
  const [row] = await tx.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.status'))
  return statusAt(checked(statusSettingsSchema, row?.published, () => startingDocument('settings.status'), 'settings.status'), new Date()).mode === 'open'
}
