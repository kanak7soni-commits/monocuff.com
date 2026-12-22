import 'server-only'

import { and, asc, count, eq, gt, gte, isNotNull, isNull, lt, lte, ne, sql, type SQL } from 'drizzle-orm'
import { addUp, fillDays, istDays, OVERVIEW_LIST_SIZE, type DayTally, type DayWindow, type Figures } from '@/lib/admin-overview'
import type { Paise } from '@/lib/money'
import { store } from '@/theme/store'
import { db } from '../db/client'
import { notifyRequests, orders, productColours, products, returns, variants } from '../db/schema'
import { categoryShown, variantOffered } from '../off-shop'
import { returnOpen } from '../returns'
import { listComplaints, type ComplaintRow } from './complaints'
import { failedMessages, sendingStatus, type MessageRow, type SendingStatus } from './messages'
import { listOrders, type OrderListRow } from './orders'
import { listRefundsOwed, type RefundOwed } from './refunds'
import { listReturns, type ReturnListRow } from './returns'
import { listReviews, type ReviewRow } from './reviews'
import { draftsWaiting, type WaitingDraft } from './site/waiting'
import { officeLowStock } from './stock'

/*
 * The office overview (ADMIN.md, screen 2): the figures for today and the last seven days, and the
 * lists of work waiting, each leading to its filtered list (OVERVIEW_LINKS in
 * src/lib/admin-overview.ts). Read-only; the page checks `overview.view` (every role).
 *
 * The figures come from the orders' stored totals, never recomputed: an order counts on the day
 * it was placed in India (paid, or confirmed for cash on delivery), and an order cancelled since
 * is left out of the sales and counted on its own. Checkouts never paid for were never placed.
 */

/* ───────────────────────── Figures ───────────────────────── */

export interface DayFigures extends Figures {
  /** "2026-10-30" (IST). */
  day: string
  start: Date
}

export interface OverviewFigures {
  today: DayFigures
  /** Today and the six days before it. */
  week: Figures & { from: string; to: string }
  /** The same seven days one by one, oldest first. */
  days: DayFigures[]
}

/** The store's time zone as an SQL literal (a fixed setting, checked to be a zone name). */
const zone = (() => {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z_+-]+)*$/.test(store.timeZone)) throw new Error(`Unexpected time zone "${store.timeZone}"`)
  return sql.raw(`'${store.timeZone}'`)
})()

/** The calendar day an order was placed on, in India ("orders"."placed_at" written out: it is grouped by too). */
const placedDay = sql<string>`to_char(${sql.raw('"orders"."placed_at"')} at time zone ${zone}, 'YYYY-MM-DD')`

/** Each day's orders in the window (placed, by IST day), as stored. A replacement sent free of charge is not a sale. */
async function tallies(window: readonly DayWindow[]): Promise<DayTally[]> {
  const first = window[0]!
  const last = window[window.length - 1]!
  const rows = await db
    .select({
      day: placedDay,
      orders: sql<number>`count(*) filter (where ${orders.status} <> 'cancelled')::int`,
      sales: sql<string>`coalesce(sum(${orders.total}) filter (where ${orders.status} <> 'cancelled'), 0)::bigint`,
      tax: sql<string>`coalesce(sum(${orders.taxTotal}) filter (where ${orders.status} <> 'cancelled'), 0)::bigint`,
      cancelled: sql<number>`count(*) filter (where ${orders.status} = 'cancelled')::int`,
    })
    .from(orders)
    .where(and(isNotNull(orders.placedAt), ne(orders.source, 'replacement'), gte(orders.placedAt, first.start), lt(orders.placedAt, last.end)))
    .groupBy(placedDay)
  return rows.map((r) => ({ day: r.day, orders: Number(r.orders), sales: Number(r.sales), tax: Number(r.tax), cancelled: Number(r.cancelled) }))
}

/**
 * Orders, sales including GST, sales net of GST and the average order, for today and for the last
 * seven days (today included), by the calendar day in India. `now` is for tests.
 */
export async function overviewFigures(now: Date = new Date()): Promise<OverviewFigures> {
  const window = istDays(now)
  const filled = fillDays(window, await tallies(window))
  const days = filled.map((tally, index) => ({ ...addUp([tally]), day: tally.day, start: window[index]!.start }))
  return {
    today: days[days.length - 1]!,
    week: { ...addUp(filled), from: window[0]!.day, to: window[window.length - 1]!.day },
    days,
  }
}

/* ───────────────────────── Work waiting ───────────────────────── */

export interface WorkList<Row> {
  /** How many there are in all. */
  total: number
  /** The first few, the one to do first at the top. */
  rows: Row[]
}

export interface UnpaidRow {
  number: string
  customer: string
  city: string
  startedAt: Date
  /** When the items held for it go back on sale if it is still unpaid. */
  dueBy: Date | null
  total: Paise
  method: (typeof orders.$inferSelect)['paymentMethod']
}

export interface StockWorkRow {
  variantId: number
  productSlug: string
  productName: string
  colourName: string
  /** How many colours the product comes in (the colour is named only when there is a choice). */
  colours: number
  size: string
  stock: number
  /** Notify me requests waiting. */
  waiting: number
  /** The product's side (a side that is off: its requests wait for it, spec/SIDES.md §20.7). */
  side: 'women' | 'men' | 'unisex'
}

export interface OverviewWork {
  /** Drafts of the site waiting for someone to publish them, latest first (one with a set time publishes itself). */
  drafts: { total: number; rows: WaitingDraft[] }
  toPack: WorkList<OrderListRow>
  /** Packed and waiting for the courier (a count: the list is the Orders screen's). */
  toShip: number
  /** Waiting on hold, each with its reason. */
  onHold: WorkList<OrderListRow>
  /** Parcels coming back, or back with the shop. */
  comingBack: WorkList<OrderListRow>
  /** Past their delivery date and not delivered. */
  late: WorkList<OrderListRow>
  unpaid: WorkList<UnpaidRow>
  /** Refunds to pay and payments marked refund due, oldest first, with what is owed in all. */
  refundsOwed: WorkList<RefundOwed> & { amount: Paise }
  toPickUp: WorkList<ReturnListRow>
  /** Returns requested without a pickup scheduled (rare: the shop schedules one as the return is made). */
  requested: number
  toReceive: WorkList<ReturnListRow>
  /** Received and not completed, or refunded with a parcel to the customer still to be sent. */
  toClose: WorkList<ReturnListRow>
  lowStock: WorkList<StockWorkRow>
  /** The office's low stock number (Settings, Policies). */
  lowStockAt: number
  /** Sold-out sizes with Notify me requests waiting. */
  soldOutWaiting: WorkList<StockWorkRow>
  /** Complaints not yet answered, the longest waiting first. */
  complaints: WorkList<ComplaintRow>
  /** Customers' reviews waiting to be checked and published. */
  reviews: WorkList<ReviewRow>
  /** Messages to customers that could not be sent in the last days, newest first. */
  failed: WorkList<MessageRow>
  /** Messages the provider could not take yet, and why (src/server/admin/messages.ts). */
  held: SendingStatus['held']
}

const waitingCount = sql<number>`(select count(*) from ${notifyRequests} n where n.variant_id = ${variants.id} and n.notified_at is null)::int`
const colourCount = sql<number>`(select count(*) from ${productColours} c where c.product_id = ${products.id})::int`

/** Sizes of products on sale (published, their category shown) matching `where`, ordered, with how many there are. */
async function stockWork(where: SQL | undefined, order: SQL[], limit: number): Promise<WorkList<StockWorkRow>> {
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        variantId: variants.id,
        productSlug: products.slug,
        productName: products.name,
        colourName: productColours.name,
        colours: colourCount,
        size: variants.size,
        stock: variants.stock,
        waiting: waitingCount,
        side: products.side,
      })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
      .where(and(eq(products.status, 'active'), categoryShown, variantOffered, where))
      .orderBy(...order, asc(products.name), asc(productColours.sort), asc(variants.sort), asc(variants.id))
      .limit(limit),
    db
      .select({ n: count() })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.status, 'active'), categoryShown, variantOffered, where)),
  ])
  return { total: counted?.n ?? 0, rows: rows.map((r) => ({ ...r, colours: Number(r.colours), waiting: Number(r.waiting) })) }
}

async function unpaidWork(limit: number): Promise<WorkList<UnpaidRow>> {
  const where = eq(orders.status, 'pending_payment')
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        number: orders.number,
        address: orders.shippingAddress,
        createdAt: orders.createdAt,
        dueBy: orders.paymentDueBy,
        total: orders.total,
        method: orders.paymentMethod,
      })
      .from(orders)
      .where(where)
      // Those still open first (staff may chase them), then those whose time ran out (the scheduled job releases them).
      .orderBy(sql`(${orders.paymentDueBy} > now()) desc nulls last`, asc(orders.createdAt), asc(orders.number))
      .limit(limit),
    db.select({ n: count() }).from(orders).where(where),
  ])
  return {
    total: counted?.n ?? 0,
    rows: rows.map((r) => ({ number: r.number, customer: r.address.fullName, city: r.address.city, startedAt: r.createdAt, dueBy: r.dueBy, total: r.total, method: r.method })),
  }
}

/**
 * The lists of work waiting, the first `limit` of each (the one to do first at the top) and how
 * many there are: orders to pack (oldest first; those on hold wait in a list of their own), orders on hold, parcels
 * coming back, orders past their delivery date, unpaid checkouts, money owed back, returns to
 * pick up (earliest pickup first), to receive and to complete (first received first), sizes running low, sold-out sizes customers are
 * waiting for, reviews to check (oldest first), and messages that could not be sent. Sizes count only for products on sale.
 */
export async function overviewWork(limit = OVERVIEW_LIST_SIZE): Promise<OverviewWork> {
  const low = await officeLowStock()
  const oldestFirst = { key: 'placed', dir: 'asc' } as const
  const byPickup = { key: 'pickup', dir: 'asc' } as const
  const [toPack, toShip, onHold, comingBack, late, unpaid, owed, toPickUp, [requested], toReceive, toClose, lowStock, soldOutWaiting, reviews, drafts, unanswered, failed, sending] = await Promise.all([
    listOrders({ status: 'confirmed', sort: oldestFirst, pageSize: limit }),
    listOrders({ status: 'packed', pageSize: 1 }),
    listOrders({ view: 'on_hold', sort: oldestFirst, pageSize: limit }),
    listOrders({ view: 'coming_back', sort: oldestFirst, pageSize: limit }),
    listOrders({ view: 'late', sort: { key: 'arrives', dir: 'asc' }, pageSize: limit }),
    unpaidWork(limit),
    listRefundsOwed(500),
    listReturns({ status: 'pickup_scheduled', sort: byPickup, pageSize: limit }),
    db.select({ n: count() }).from(returns).where(eq(returns.status, 'requested')),
    listReturns({ status: 'picked_up', sort: byPickup, pageSize: limit }),
    listReturns({ status: 'to_complete', sort: { key: 'received', dir: 'asc' }, pageSize: limit }),
    stockWork(and(gt(variants.stock, 0), lte(variants.stock, low)), [asc(variants.stock)], limit),
    stockWork(and(lte(variants.stock, 0), sql`${waitingCount} > 0`), [sql`${waitingCount} desc`], limit),
    listReviews({ status: 'pending', sort: { key: 'written', dir: 'asc' }, pageSize: limit }),
    draftsWaiting(),
    listComplaints({ open: true, pageSize: limit }),
    failedMessages(limit),
    sendingStatus(),
  ])
  const unpublished = drafts.filter((draft) => !draft.scheduledAt)
  return {
    toPack: { total: toPack.total, rows: toPack.rows },
    toShip: toShip.total,
    onHold: { total: onHold.total, rows: onHold.rows },
    comingBack: { total: comingBack.total, rows: comingBack.rows },
    late: { total: late.total, rows: late.rows },
    unpaid,
    refundsOwed: { total: owed.length, rows: owed.slice(0, limit), amount: owed.reduce((sum, o) => sum + o.amount, 0) },
    toPickUp: { total: toPickUp.total, rows: toPickUp.rows },
    requested: requested?.n ?? 0,
    toReceive: { total: toReceive.total, rows: toReceive.rows },
    toClose: { total: toClose.total, rows: toClose.rows },
    lowStock,
    lowStockAt: low,
    soldOutWaiting,
    complaints: unanswered,
    reviews,
    drafts: { total: unpublished.length, rows: unpublished.slice(0, limit) },
    failed,
    held: sending.held,
  }
}

/** What waits in the sections of the navigation: orders to pack, and returns with something still to be done. */
export async function navigationCounts(): Promise<{ orders: number; returns: number }> {
  const [[toPack], [open]] = await Promise.all([
    db.select({ n: count() }).from(orders).where(and(eq(orders.status, 'confirmed'), isNull(orders.heldAt))),
    db.select({ n: count() }).from(returns).where(returnOpen),
  ])
  return { orders: toPack?.n ?? 0, returns: open?.n ?? 0 }
}
