import 'server-only'

import { createHash } from 'node:crypto'
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, lt, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import {
  canCancelReturn,
  courierToReimburse,
  daysBetween,
  exchangedOf,
  inReturn,
  isReturnNumber,
  istDateValue,
  istDayStart,
  itemsOfRefund,
  itemsRefunded,
  likePattern,
  lineTitle,
  orderNumberFromSearch,
  refundBackTo,
  newSizeGone,
  newSizesToSend,
  nextReturnStep,
  RETURN_CANCEL_REASONS,
  returnEnded,
  returnNumberFromSearch,
  returnStands,
  type ReturnCancelReason,
  type ReturnFacts,
  type ReturnStep,
} from '@/lib/admin-orders'
import { countLabel } from '@/lib/admin-format'
import { asSeen } from '@/lib/admin-products'
import { dateParam, oneOf, pageWindow, param, sortParam, type SearchParamsRecord, type SortState } from '@/lib/admin-query'
import { invalid, refused, type AdminFailure, type AdminResult } from '@/lib/admin-result'
import { addDays, formatWeekdayDate } from '@/lib/dates'
import { formatINR, sum, type Paise } from '@/lib/money'
import { needsRefundAccount, payeeOf } from '@/lib/refund-account'
import { feesLeft, refundDestination, refundSummary, refundTiming, type OrderFees, type RefundDestinationInput, type RefundPayee, type RefundSummary, type RefundTiming } from '@/lib/refunds'
import { courierChargeOf, isOurFault, type CourierCharge } from '@/lib/return-terms'
import { forNewSize, newSizesNoun, type Exchanged } from '@/lib/sizes'
import { inSentence } from '@/ui/ShopTheLook/words'
import { db, type Tx } from '../db/client'
import { waitAgain } from '../back-in-stock'
import { orderLines, orderNotes, orders, payments, refunds, returnLines, returns, shipments, staff as staffTable, staffActions, variants } from '../db/schema'
import { sendReturnCancelled, sendReturnPickedUp, sendReturnReceived } from '../messages'
import { noticeRefundDue } from '../office-notices'
import { sentBefore } from '../once'
import { deliveredOn, paidForReturned, parcelToSend, recountReturns, returnsCloseOn } from '../returns'
import { getSettings } from '../site'
import { moveStock, restockReturned } from '../stock-movements'
import { listActions, recordAction, type AuditEntry } from './audit'
import { changedSince } from './changed-since'
import { fieldProblem, returnToldAfter, seenField, tellByPhone } from './order-step'
import { can, type Permission } from './permissions'
import { amountField, listRefunds, paymentRefundDue, paymentTook, recordAndPay, REFUND_STEPS, referenceField, refundRouteFields, refundsBack, type Actor, type RefundView } from './refunds'
import { refusalFor } from './session'
import { notifyBackInStock } from './stock'
import { Refusal, transact } from './tx'

/*
 * Returns in the office (ADMIN.md, screen 4). A customer books a return from their account
 * (src/server/returns.ts), or staff book it for them (./return-changes.ts), which schedules the
 * pickup and moves no stock. Then:
 *
 *   pickup_scheduled → picked_up (exchange sizes handed over at the same visit leave stock)
 *     → received (each item counted, accepted or refused, and restocked or not, with its condition)
 *     → refunded (the refund is paid; src/server/admin/refunds.ts) or exchanged (an item was, and
 *       nothing is to be refunded) or closed (neither: no refund is due, or what was not accepted has gone back)
 *   requested | pickup_scheduled → cancelled
 *
 * A return the customer sends themselves is received without a pickup: it is `picked_up` only while its items
 * are to be checked again (Check items again), as its parcel is here. An exchange whose new size is
 * sent on its own has it sent once the old item is back. A return refunded before that parcel, or
 * the items not accepted, have been sent is still to be completed; its unsent item can be refunded
 * instead, and it is then received again with that amount due. What changes a return on its way (its items,
 * its pickup, its parcels, its closing) is in ./return-changes.ts.
 *
 * Each step checks the permission, validates with zod, locks the order and then the return in one
 * transaction, moves stock through the ledger, writes the audit log, and writes the customer's
 * message to the outbox in that same transaction. The Server Actions (src/app/actions/admin/returns.ts) refresh the shop.
 */

type ReturnRow = typeof returns.$inferSelect
type ReturnStatus = ReturnRow['status']

/* ───────────────────────── The list ───────────────────────── */

export const RETURN_PAGE_SIZE = 50
export const RETURN_SORTS = ['requested', 'pickup', 'amount', 'received'] as const
export type ReturnSort = (typeof RETURN_SORTS)[number]
/**
 * What the list can be narrowed to: a status, `awaiting_parcel` for one the customer sends (so
 * `pickup_scheduled` holds only the courier's), `to_receive` for those and every return picked up, or
 * `to_complete` for every return that has reached us and has a refund or a parcel to the customer left to do.
 */
export const RETURN_STATUSES = [...returns.status.enumValues, 'awaiting_parcel', 'to_receive', 'to_complete'] as const

export interface ReturnFilter {
  /** Return or order number, customer name, mobile or email. */
  q?: string
  status?: (typeof RETURN_STATUSES)[number]
  /** Requested on or after / on or before (YYYY-MM-DD, IST). */
  from?: string
  to?: string
  sort?: SortState<ReturnSort>
  page?: number
  pageSize?: number
}

/** The filters an address holds (/admin/returns?status=…): the list and its download read them alike. */
export function returnFilterFrom(params: SearchParamsRecord): ReturnFilter & { sort: SortState<ReturnSort> } {
  return {
    q: param(params, 'q'),
    status: oneOf(params, 'status', RETURN_STATUSES),
    from: dateParam(params, 'from'),
    to: dateParam(params, 'to'),
    sort: sortParam(params, RETURN_SORTS, { key: 'requested', dir: 'desc' }),
  }
}

export interface ReturnListRow {
  id: string
  number: string
  orderNumber: string
  customer: string
  city: string
  status: ReturnStatus
  resolution: 'refund' | 'exchange'
  sentBy: 'pickup' | 'customer'
  items: number
  refundAmount: Paise
  pickupDate: string | null
  /** When it was marked as received, once it has been. */
  receivedAt: Date | null
  /** A new size, or items not accepted, are still to be sent to the customer. */
  toSend: boolean
  /** A new size still to be handed over or sent, of which fewer are in stock than the exchange needs: staff agree another with the customer. */
  short: { size: string; stock: number } | null
  createdAt: Date
}

/** Returns that have reached us and are not completed: received, or refunded with a parcel to the customer still to be sent. */
const toComplete = or(eq(returns.status, 'received'), and(eq(returns.status, 'refunded'), parcelToSend))!
/** Returns the courier is booked to collect. */
const toPickUp = and(inArray(returns.status, ['requested', 'pickup_scheduled']), eq(returns.sentBy, 'pickup'))!
/** Returns whose parcel the customer sends, until it is received. */
const awaitingParcel = and(inArray(returns.status, ['requested', 'pickup_scheduled']), eq(returns.sentBy, 'customer'))!
/** Returns on their way to us. */
const toReceive = or(eq(returns.status, 'picked_up'), awaitingParcel)!

const ofStatus = (status: NonNullable<ReturnFilter['status']>): SQL => {
  if (status === 'to_complete') return toComplete
  if (status === 'to_receive') return toReceive
  if (status === 'awaiting_parcel') return awaitingParcel
  return status === 'pickup_scheduled' || status === 'picked_up' ? and(eq(returns.status, status), eq(returns.sentBy, 'pickup'))! : eq(returns.status, status)
}

/** The conditions of a filter, for a query on `returns` joined to its order: the list and its download share them. */
export function listConditions(filter: ReturnFilter): SQL | undefined {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    const returnNumber = returnNumberFromSearch(q)
    const orderNumber = orderNumberFromSearch(q)
    const digits = q.replace(/\D/g, '')
    const match = [
      ilike(returns.number, likePattern(q)),
      ilike(orders.number, likePattern(q)),
      ilike(orders.email, likePattern(q)),
      sql`${orders.shippingAddress}->>'fullName' ilike ${likePattern(q)}`,
      sql`${orders.billingAddress}->>'fullName' ilike ${likePattern(q)}`,
    ]
    if (returnNumber) match.push(eq(returns.number, returnNumber))
    if (orderNumber) match.push(eq(orders.number, orderNumber))
    if (digits.length >= 4 && /^[\d\s+()-]+$/.test(q)) match.push(ilike(orders.mobile, likePattern(digits.length > 10 ? digits.slice(-10) : digits)))
    where.push(or(...match)!)
  }
  if (filter.status) where.push(ofStatus(filter.status))
  const from = istDayStart(filter.from)
  const to = istDayStart(filter.to)
  if (from) where.push(gte(returns.createdAt, from))
  if (to) where.push(lt(returns.createdAt, addDays(to, 1)))
  return where.length ? and(...where) : undefined
}

/** The entries of a return's history that say whether it has been received; the newest of them holds. */
const RECEIPT_STEPS = ['return.received', 'return.receipt_undone'] as const

/** When a return was marked as received, from the history; null once that was undone. */
const receivedAt = sql<string | null>`(select case when a.action = 'return.received' then a.created_at end from staff_actions a where a.entity = 'return' and a.entity_id = "returns"."number" and a.action in ('return.received', 'return.receipt_undone') order by a.created_at desc, a.id desc limit 1)`

/** Of these returns, those with a new size of which too few are in stock for all their items together, each with the first of them (../../lib/admin-orders.ts exchangedOf says how many are needed). */
async function newSizesShort(ids: readonly string[]): Promise<Map<string, { size: string; stock: number }>> {
  if (!ids.length) return new Map()
  const [bought, wanted] = [alias(variants, 'bought'), alias(variants, 'wanted')]
  const needed = sql<number>`coalesce(${returnLines.newSizeQuantity}, case when ${returnLines.accepted} is false then 0 else coalesce(${returnLines.receivedQuantity}, ${returnLines.quantity}) end)`
  const rows = await db
    .select({ returnId: returnLines.returnId, size: wanted.size, stock: wanted.stock })
    .from(returnLines)
    .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
    .innerJoin(bought, eq(bought.id, orderLines.variantId))
    .innerJoin(wanted, and(eq(wanted.productId, orderLines.productId), eq(wanted.colourId, bought.colourId), eq(wanted.size, returnLines.exchangeSize)))
    .where(inArray(returnLines.returnId, [...ids]))
    .groupBy(returnLines.returnId, wanted.id)
    .having(sql`${wanted.stock} < sum(${needed})`)
    .orderBy(desc(sql`min(${returnLines.id})`))
  return new Map(rows.map(({ returnId, size, stock }) => [returnId, { size, stock }]))
}

/** One page of returns, newest first unless sorted otherwise, and how many match. */
export async function listReturns(filter: ReturnFilter = {}): Promise<{ rows: ReturnListRow[]; total: number }> {
  const where = listConditions(filter)
  const sort = filter.sort ?? { key: 'requested', dir: 'desc' }
  const column = sort.key === 'pickup' ? returns.pickupDate : sort.key === 'amount' ? returns.refundAmount : sort.key === 'received' ? receivedAt : returns.createdAt
  const { offset, limit } = pageWindow(filter.page ?? 1, filter.pageSize ?? RETURN_PAGE_SIZE)
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        id: returns.id,
        number: returns.number,
        orderNumber: orders.number,
        address: orders.shippingAddress,
        status: returns.status,
        resolution: returns.resolution,
        sentBy: returns.sentBy,
        refundAmount: returns.refundAmount,
        pickupDate: returns.pickupDate,
        receivedAt,
        toSend: sql<boolean>`${parcelToSend}`,
        exchangeAt: returns.exchangeAt,
        exchangeSentOn: returns.exchangeSentOn,
        createdAt: returns.createdAt,
        items: sql<number>`(select coalesce(sum(rl.quantity), 0) from return_lines rl where rl.return_id = "returns"."id")::int`,
      })
      .from(returns)
      .innerJoin(orders, eq(orders.id, returns.orderId))
      .where(where)
      .orderBy(sort.dir === 'asc' ? sql`${column} asc nulls last` : sql`${column} desc nulls last`, desc(returns.number))
      .offset(offset)
      .limit(limit),
    db.select({ total: count() }).from(returns).innerJoin(orders, eq(orders.id, returns.orderId)).where(where),
  ])
  const short = await newSizesShort(rows.filter((r) => r.status !== 'cancelled' && r.status !== 'closed' && r.status !== 'exchanged' && !newSizeGone(r)).map((r) => r.id))
  return {
    rows: rows.map((r) => ({
      id: r.id,
      number: r.number,
      orderNumber: r.orderNumber,
      customer: r.address.fullName,
      city: r.address.city,
      status: r.status,
      resolution: r.resolution,
      sentBy: r.sentBy,
      items: Number(r.items),
      refundAmount: r.refundAmount,
      pickupDate: r.pickupDate,
      receivedAt: r.receivedAt ? new Date(r.receivedAt) : null,
      toSend: r.toSend,
      short: short.get(r.id) ?? null,
      createdAt: r.createdAt,
    })),
    total: counted?.total ?? 0,
  }
}

/** How many returns wait at each step, for the shortcuts above the list. */
export async function returnQueueCounts(): Promise<Record<'toPickUp' | 'toReceive' | 'toClose', number>> {
  const waiting = async (where: SQL) => (await db.select({ n: count() }).from(returns).where(where))[0]?.n ?? 0
  const [pickUp, receive, close] = await Promise.all([waiting(toPickUp), waiting(toReceive), waiting(toComplete)])
  return { toPickUp: pickUp, toReceive: receive, toClose: close }
}

/* ───────────────────────── One return ───────────────────────── */

export interface ReturnLineView {
  id: number
  orderLineId: number
  productId: number | null
  variantId: number | null
  name: string
  fabricLine: string
  colourName: string
  size: string
  sizeLabel: string
  imageSrc: string
  imageAlt: string
  /** What was paid for these units, after the order's discount. */
  paid: Paise
  quantity: number
  reason: string
  comment: string | null
  /** For an exchange: the size the customer wants instead, and how many are in stock now. */
  exchangeSize: string | null
  exchangeStock: number | null
  /** Sold as not returnable, or for exchange only. */
  noReturns: boolean
  exchangeOnly: boolean
  /** The reason puts the fault with us. */
  ourFault: boolean
  /** As the columns hold them (nextReturnStep): null until it is received. */
  receivedQuantity: number | null
  accepted: boolean | null
  newSizeQuantity: number | null
  /** A refund paid for the return is for this item. */
  refunded: boolean
  /** Once received: how many came and went back into stock, why it was refused, and the condition noted. */
  received: { quantity: number; restocked: number; refusal: string | null; note: string | null } | null
}

export interface ReturnDetail {
  ret: ReturnRow
  order: {
    id: string
    number: string
    status: (typeof orders.$inferSelect)['status']
    email: string
    mobile: string
    userId: string | null
    /** The customer's personal data has been erased: their page is gone, and what is written about the return goes 48 hours after it is complete. */
    erased: boolean
    customer: string
    paymentMethod: (typeof orders.$inferSelect)['paymentMethod']
    /** How it was really paid; the way chosen while no payment has been taken. */
    paidBy: (typeof orders.$inferSelect)['paymentMethod']
    /** "the card ending 4417": where a refund back the way the customer paid goes, for staff. */
    refundsTo: string
    /** The same for the dialogs that pay it: through the provider, or by staff's own hand. */
    refundsBack: ReturnType<typeof refundsBack>
    /** For a replacement, sent free of charge: the order it was sent for, on which any refund is issued. */
    replaces: string | null
    /** The last day to return from this order, or null before delivery. */
    returnUntil: Date | null
    /** The delivery and cash on delivery fees the order was charged and that have not been refunded. */
    fees: OrderFees
    /** The delivery date promised, and the day it was delivered: for judging a late delivery. */
    promised: string
    delivered: Date | null
  }
  /** What is repaid of the courier's charge when the customer sends the parcel. */
  courierCharge: CourierCharge
  lines: ReturnLineView[]
  /** The refunds recorded for this return. */
  refunds: RefundView[]
  /** What the order's payments took and what can still be refunded. */
  money: RefundSummary
  /** Less is left to refund on the order than is due for the items, so the return refunds that. */
  limited: boolean
  /** Internal notes on this return, newest first. */
  notes: { id: number; body: string; createdAt: Date; staffName: string }[]
  /** The staff member who booked it, when the customer did not. */
  bookedBy: string | null
  history: AuditEntry[]
}

/** What one receive recorded for each line, kept in the audit entry. */
interface ReceivedLine {
  id: number
  booked?: number
  received?: number
  /** How many went back into stock; yes or no for a return received before they were counted. */
  restocked: number | boolean
  refusal?: string | null
  /** Gone, with the refusal, from a return completed years ago (../old-data.ts). */
  note?: string | null
}

/** Everything the return's page shows, or null for an unknown number. */
export async function getReturnDetail(number: string): Promise<ReturnDetail | null> {
  if (!isReturnNumber(number)) return null
  const [ret] = await db.select().from(returns).where(eq(returns.number, number)).limit(1)
  if (!ret) return null
  const [[order], lineRows, paymentRows, allRefunds, history, [shipment], notes, [booker], { policies }] = await Promise.all([
    db.select().from(orders).where(eq(orders.id, ret.orderId)).limit(1),
    db
      .select({ line: returnLines, ordered: orderLines })
      .from(returnLines)
      .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
      .where(eq(returnLines.returnId, ret.id))
      .orderBy(asc(returnLines.id)),
    db.select().from(payments).where(eq(payments.orderId, ret.orderId)).orderBy(asc(payments.createdAt)),
    listRefunds(ret.orderId),
    listActions({ entity: 'return', entityId: ret.number }, { limit: 100 }),
    db.select({ events: shipments.events }).from(shipments).where(eq(shipments.orderId, ret.orderId)).limit(1),
    db
      .select({ id: orderNotes.id, body: orderNotes.body, createdAt: orderNotes.createdAt, staffName: staffTable.name })
      .from(orderNotes)
      .innerJoin(staffTable, eq(staffTable.id, orderNotes.staffId))
      .where(eq(orderNotes.returnId, ret.id))
      .orderBy(desc(orderNotes.createdAt), desc(orderNotes.id)),
    ret.bookedBy ? db.select({ name: staffTable.name }).from(staffTable).where(eq(staffTable.id, ret.bookedBy)) : [],
    getSettings(),
  ])
  if (!order) return null

  const [first] = order.replacesOrderId ? await db.select({ number: orders.number }).from(orders).where(eq(orders.id, order.replacesOrderId)) : []
  const exchangeStock = await exchangeStockFor(lineRows.map(({ line, ordered }) => ({ id: line.id, ordered, exchangeSize: line.exchangeSize })))
  const receipt = history.find((h) => RECEIPT_STEPS.some((step) => step === h.action))
  const received = (receipt?.action === 'return.received' ? (receipt.detail.lines ?? []) : []) as ReceivedLine[]
  const returned = lineRows.map(({ line }) => line)
  const ofReturn = allRefunds.filter((r) => r.returnId === ret.id)
  const refundsMade = ofReturn.filter((r) => r.status === 'processed')
  const refunded = new Set(itemsRefunded(returned, refundsMade))
  const captured = paymentRows.find((p) => p.status === 'captured' && !paymentRefundDue(p))
  const delivery = { ...order, shipment: shipment ?? null }
  const delivered = deliveredOn(delivery)
  return {
    ret,
    order: {
      id: order.id,
      number: order.number,
      status: order.status,
      email: order.email,
      mobile: order.mobile,
      userId: order.userId,
      erased: order.customerErasedAt !== null,
      customer: order.shippingAddress.fullName,
      paymentMethod: order.paymentMethod,
      paidBy: captured?.method ?? order.paymentMethod,
      refundsTo: refundBackTo(captured ?? (order.paymentMethod ? { method: order.paymentMethod } : null)),
      refundsBack: refundsBack(captured),
      replaces: first?.number ?? null,
      returnUntil: returnsCloseOn(delivery),
      fees: feesLeft({ delivery: order.deliveryFee, cod: order.codFee }, allRefunds.map((r) => r.fees)),
      promised: order.estimatedDelivery,
      delivered,
    },
    courierCharge: courierChargeOf(order.returnCourierCap, returned, policies),
    lines: lineRows.map(({ line, ordered }) => {
      const got = received.find((r) => r.id === line.id)
      return {
        id: line.id,
        orderLineId: line.orderLineId,
        productId: ordered.productId,
        variantId: ordered.variantId,
        name: ordered.name,
        fabricLine: ordered.fabricLine,
        colourName: ordered.colourName,
        size: ordered.size,
        sizeLabel: ordered.sizeLabel,
        imageSrc: ordered.imageSrc,
        imageAlt: ordered.imageAlt,
        paid: line.paid,
        quantity: line.quantity,
        reason: line.reason,
        comment: line.comment,
        exchangeSize: line.exchangeSize,
        exchangeStock: exchangeStock.get(line.id)?.stock ?? null,
        noReturns: ordered.noReturns,
        exchangeOnly: ordered.exchangeOnly,
        ourFault: isOurFault(line),
        receivedQuantity: line.receivedQuantity,
        accepted: line.accepted,
        newSizeQuantity: line.newSizeQuantity,
        refunded: refunded.has(line),
        received: got
          ? {
              quantity: line.receivedQuantity ?? line.quantity,
              restocked: line.restockedQuantity ?? (got.restocked ? line.quantity : 0),
              refusal: line.refusal,
              note: got.note ?? null,
            }
          : null,
      }
    }),
    refunds: ofReturn,
    money: refundSummary(
      paymentRows.map((p) => ({ id: p.id, amount: p.amount, method: p.method, taken: paymentTook(p), refundDue: paymentRefundDue(p) })),
      allRefunds.map((r) => ({ paymentId: r.paymentId, amount: r.amount, status: r.status })),
    ),
    limited: isLimited(ret, returned, refundsMade.length > 0),
    notes,
    bookedBy: booker?.name ?? null,
    history,
  }
}

/** Whether what is left to refund on its order limits what a return still open refunds (recountReturns, ../returns.ts). `before`: a refund of it has been paid, with the fee. */
function isLimited(ret: ReturnRow, lines: readonly (typeof returnLines.$inferSelect)[], before: boolean): boolean {
  return !returnEnded(ret.status) && ret.refundAmount + (before ? 0 : ret.fee) < sum(itemsOfRefund(lines, null).map((l) => l.paid))
}

/** What is repaid of the courier's charge for a stored return, read with its items. */
async function courierChargeFor(returnId: string, order: Pick<typeof orders.$inferSelect, 'returnCourierCap'>, tx: Tx | typeof db = db): Promise<CourierCharge> {
  const lines = await tx
    .select({ ourFault: returnLines.ourFault, reason: returnLines.reason, accepted: returnLines.accepted, receivedQuantity: returnLines.receivedQuantity })
    .from(returnLines)
    .where(eq(returnLines.returnId, returnId))
  return courierChargeOf(order.returnCourierCap, lines, (await getSettings()).policies)
}

/**
 * The size an exchange sends out, for each exchange line: the same product in the colour bought,
 * in the size asked for. Read with `tx` to lock nothing; the pickup locks what it takes.
 */
export async function exchangeStockFor(
  lines: readonly { id: number; ordered: Pick<typeof orderLines.$inferSelect, 'productId' | 'variantId'>; exchangeSize: string | null }[],
  tx: Tx | typeof db = db,
): Promise<Map<number, { variantId: number; stock: number }>> {
  const out = new Map<number, { variantId: number; stock: number }>()
  for (const { id, ordered, exchangeSize } of lines) {
    if (!exchangeSize || !ordered.variantId || !ordered.productId) continue
    const [bought] = await tx.select({ colourId: variants.colourId }).from(variants).where(eq(variants.id, ordered.variantId)).limit(1)
    if (!bought) continue
    const [other] = await tx
      .select({ id: variants.id, stock: variants.stock })
      .from(variants)
      .where(and(eq(variants.productId, ordered.productId), eq(variants.colourId, bought.colourId), eq(variants.size, exchangeSize)))
      .limit(1)
    if (other) out.set(id, { variantId: other.id, stock: other.stock })
  }
  return out
}

/** The new sizes an order's customer has been given in exchanges, and how many of each. */
export async function newSizesGiven(orderId: string, tx: Tx | typeof db = db): Promise<{ variantId: number; quantity: number }[]> {
  const given = await tx
    .select({ id: returnLines.id, quantity: returnLines.newSizeQuantity, exchangeSize: returnLines.exchangeSize, ordered: { productId: orderLines.productId, variantId: orderLines.variantId } })
    .from(returnLines)
    .innerJoin(returns, eq(returns.id, returnLines.returnId))
    .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
    .where(and(eq(returns.orderId, orderId), gt(returnLines.newSizeQuantity, 0)))
    .orderBy(asc(returnLines.id))
  const sizes = await exchangeStockFor(given, tx)
  return given.flatMap(({ id, quantity }) => (quantity && sizes.has(id) ? [{ variantId: sizes.get(id)!.variantId, quantity }] : []))
}

/* ───────────────────────── Shared pieces of the steps ───────────────────────── */

export const returnNumber = z.string().trim().refine(isReturnNumber, 'This return could not be found. Please reload the page.')

export function denied(actor: Actor, permission: Permission): AdminResult | null {
  return can(actor.role, permission) ? null : refused(refusalFor(permission))
}

/** Locks the return's order, then the return (the order engine's order of locks), and reads both. */
export async function lockReturn(tx: Tx, number: string): Promise<{ ret: ReturnRow; order: typeof orders.$inferSelect } | null> {
  const [ref] = await tx.select({ orderId: returns.orderId }).from(returns).where(eq(returns.number, number)).limit(1)
  if (!ref) return null
  const [order] = await tx.select().from(orders).where(eq(orders.id, ref.orderId)).for('update')
  const [ret] = await tx.select().from(returns).where(eq(returns.number, number)).for('update')
  return order && ret ? { ret, order } : null
}

export function returnIs(ret: ReturnRow): string {
  return `Return ${ret.number} ${returnStands(ret)}`
}

/** The return's lines with what was bought, inside the caller's transaction. */
export async function linesOf(tx: Tx, returnId: string) {
  return tx
    .select({ line: returnLines, ordered: orderLines })
    .from(returnLines)
    .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
    .where(eq(returnLines.returnId, returnId))
    .orderBy(asc(returnLines.id))
}

/** "your card ending 4417": where the return's refund goes and how soon, for the customer's messages: the account kept with it, or asked for when they paid in cash, else back the way they paid. */
async function refundsTo(tx: Tx, order: typeof orders.$inferSelect, ret: Pick<ReturnRow, 'refundAccount'>): Promise<{ destination: string; timing: RefundTiming }> {
  const to = (input: RefundDestinationInput) => ({ destination: refundDestination(input), timing: refundTiming(input.method, input.paidBy) })
  if (ret.refundAccount) return to({ method: ret.refundAccount.kind, payee: ret.refundAccount, paidBy: null })
  const rows = await tx.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(asc(payments.createdAt))
  const captured = rows.find((p) => p.status === 'captured' && !paymentRefundDue(p))
  if (needsRefundAccount(captured?.method ?? order.paymentMethod)) return { destination: 'your UPI ID or bank account', timing: 'account' }
  return to({ method: 'original', paidBy: captured?.method ?? order.paymentMethod, cardLast4: captured?.cardLast4, upiId: captured?.upiId })
}

/** The refund still due for a return, as its messages tell it: how much, after which fee, where it goes and how soon. Null when none is. */
export async function refundDue(tx: Tx, order: typeof orders.$inferSelect, ret: ReturnRow) {
  if (ret.refundAmount === 0 || ret.status === 'refunded') return null
  // The fee is taken once, from the first refund of the return.
  const returnFee = (await refundsPaid(tx, ret.id)).length ? 0 : ret.fee
  return { amount: ret.refundAmount, returnFee, ...(await refundsTo(tx, order, ret)) }
}

/** Whether everything in the return is exchanged: the customer then reads "exchange". */
export const allExchanged = (lines: Awaited<ReturnType<typeof linesOf>>) => lines.every(({ line }) => line.exchangeSize)

/** The refunds paid for the return so far, oldest first. */
export async function refundsPaid(tx: Tx, returnId: string): Promise<(typeof refunds.$inferSelect)[]> {
  return tx.select().from(refunds).where(and(eq(refunds.returnId, returnId), eq(refunds.status, 'processed'))).orderBy(asc(refunds.processedAt))
}

/**
 * Where a return stands after a step, by the facts it leaves: as it was while something is still to be done. When
 * nothing is, it has ended: as refunded, for what it refunded, when a refund of it was paid before; else as an
 * exchange when an item was exchanged, or closed.
 */
export async function standingAfter(tx: Tx, ret: ReturnRow, facts: ReturnFacts): Promise<Pick<ReturnRow, 'status' | 'refundAmount'>> {
  const next = nextReturnStep(facts)
  if (next !== 'exchange' && next !== 'close') return { status: ret.status, refundAmount: ret.refundAmount }
  const refunded = sum((await refundsPaid(tx, ret.id)).map((r) => r.amount - r.deliveryFee - r.codFee))
  return refunded ? { status: 'refunded', refundAmount: refunded } : { status: next === 'exchange' ? 'exchanged' : 'closed', refundAmount: 0 }
}

/**
 * Takes the new sizes out of stock, handed over at the pickup or packed on their own: `size` is what
 * each line is exchanged for, and the line keeps how many. Refuses (throws, nothing kept) when one is not in stock. Returns a size for each unit.
 */
export async function takeNewSizes(tx: Tx, actor: Actor, ret: ReturnRow, lines: Awaited<ReturnType<typeof linesOf>>): Promise<string[]> {
  const exchanges = lines.filter(({ line }) => line.exchangeSize && inReturn(line))
  const sizes = await exchangeStockFor(exchanges.map(({ line, ordered }) => ({ id: line.id, ordered, exchangeSize: line.exchangeSize })), tx)
  const taken: string[] = []
  // Sizes in variant order, as everywhere stock moves.
  exchanges.sort((a, b) => (sizes.get(a.line.id)?.variantId ?? 0) - (sizes.get(b.line.id)?.variantId ?? 0))
  for (const { line, ordered } of exchanges) {
    const units = line.receivedQuantity ?? line.quantity
    const size = sizes.get(line.id)
    const named = lineTitle({ name: ordered.name, colourName: ordered.colourName, size: line.exchangeSize! })
    const title = inSentence(named)
    if (!size) throw new Refusal(refused(`${named} is no longer available, so the exchange cannot be completed. Please contact the customer to offer a refund instead.`))
    const moved = await moveStock(tx, {
      variantId: size.variantId,
      delta: -units,
      reason: 'exchange',
      returnId: ret.id,
      orderId: ret.orderId,
      staffId: actor.id,
      note: `Exchange${forNewSize(ordered.size)}, return ${ret.number}`,
    })
    if (!moved.ok) {
      throw new Refusal(
        refused(
          `${moved.stock === 0 ? `${named} is out of stock` : `Only ${moved.stock} of ${title} ${moved.stock === 1 ? 'is' : 'are'} in stock`}, so the exchange cannot be completed. Adjust the stock if more items have arrived, or contact the customer to offer a refund.`,
        ),
      )
    }
    await tx.update(returnLines).set({ newSizeQuantity: units }).where(eq(returnLines.id, line.id))
    for (let n = 0; n < units; n++) taken.push(line.exchangeSize!)
  }
  return taken
}

/**
 * What Mark as picked up and the new size's dispatch were opened with, as the page sends it back (`seen`): when
 * the new sizes are handed over, and which size, for how many, of each item. Those are what leave stock.
 */
export function newSizesSeen({ exchangeAt }: Pick<ReturnRow, 'exchangeAt'>, lines: readonly Pick<ReturnLineView, 'id' | 'exchangeSize' | 'quantity' | 'receivedQuantity' | 'accepted'>[]): string {
  const exchanges = lines.filter((l) => l.exchangeSize && inReturn(l)).sort((a, b) => a.id - b.id)
  return asSeen(exchangeAt, ...exchanges.flatMap((l) => [l.id, l.exchangeSize, l.receivedQuantity ?? l.quantity]))
}

/** What Refund return was opened with, as the page sends it back (`seen`): what becomes of each item. The amount due goes beside it (`seenAmount`), as a refund of the order changes it too. */
export function outcomesSeen(lines: readonly Pick<ReturnLineView, 'id' | 'exchangeSize'>[]): string {
  return asSeen(...[...lines].sort((a, b) => a.id - b.id).flatMap((l) => [l.id, l.exchangeSize]))
}

/* ───────────────────────── Mark picked up ───────────────────────── */

const pickSchema = z.object({
  number: returnNumber,
  /** newSizesSeen */
  seen: seenField,
  /** The day it was collected, which the customer reads in their account; today when left out. */
  collectedOn: z
    .string()
    .trim()
    .refine((v) => istDayStart(v) !== null, 'Enter the date it was collected.')
    .optional(),
})

/**
 * Mark picked up: the courier has collected the return, today or on an earlier day. Exchange sizes are
 * handed over at the same visit, so they leave stock now (a size that has sold out meanwhile is refused,
 * and nothing changes), unless the return says they are sent afterwards. Refused from a page that showed
 * other sizes (`seen`), for staff to check what was handed over. The customer is told what happens next.
 * Needs returns.process.
 */
export async function markPickedUp(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = pickSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const today = istDateValue(now)
  const collectedOn = parsed.data.collectedOn ?? today
  if (daysBetween(collectedOn, today) < 0) return fieldProblem('collectedOn', 'The date cannot be in the future.')

  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, parsed.data.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    if (ret.status === 'picked_up' && ret.sentBy === 'pickup') return refused(`Return ${ret.number} is already marked as picked up.`)
    if (ret.status !== 'requested' && ret.status !== 'pickup_scheduled') return refused(`${returnIs(ret)}, so it cannot be marked as picked up.`)
    if (ret.sentBy === 'customer') return refused(`The customer sends return ${ret.number}, so there is no pickup. Mark it as received when the parcel arrives.`)
    if (daysBetween(istDateValue(ret.createdAt), collectedOn) < 0) return fieldProblem('collectedOn', 'Enter a date after the return was booked.')

    const lines = await linesOf(tx, ret.id)
    const { seen } = parsed.data
    if (seen !== undefined && seen !== newSizesSeen(ret, lines.map(({ line }) => line))) return changedSince(tx, actor, 'return', ret.number, ['return.item_changed', 'return.pickup_changed', 'return.sent_by_customer'])
    // Handed over at the same visit, or sent on their own once this parcel has been collected.
    const handed = ret.exchangeAt === 'pickup' ? await takeNewSizes(tx, actor, ret, lines) : []

    await tx.update(returns).set({ status: 'picked_up', collectedOn }).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.picked_up', 'return', ret.number, { order: order.number, collectedOn, ...(handed.length ? { handedOver: handed } : {}) })
    const told = await sendReturnPickedUp(
      {
        email: order.email,
        mobile: order.mobile,
        returnNumber: ret.number,
        newSizes: exchangedOf(lines.map(({ line }) => line)),
        sizesFollow: ret.exchangeAt === 'after',
        exchangeOnly: allExchanged(lines),
        refund: await refundDue(tx, order, ret),
      },
      tx,
    )
    return {
      ok: true,
      message: `Return ${ret.number} marked as picked up.${handed.length ? ` ${countLabel(handed.length, 'exchange item')} deducted from stock.` : ''}${told ? ` ${await returnToldAfter(order)}` : ''}`,
    }
  })
}

/* ───────────────────────── Mark received ───────────────────────── */

const receiveSchema = z.object({
  number: returnNumber,
  lines: z
    .array(
      z.object({
        id: z.coerce.number().int().positive(),
        /** How many came; all that were booked when left out. */
        received: z.coerce.number({ error: 'Enter how many you received.' }).int('Enter a whole number.').min(0, 'Enter 0 or more.').optional(),
        /** How many go back into stock: all that came, none, or a number. */
        restock: z.union([z.boolean(), z.coerce.number({ error: 'Enter how many go back into stock.' }).int('Enter a whole number.').min(0, 'Enter 0 or more.')]),
        accepted: z.boolean().default(true),
        /** Why it is refused, in words the customer reads. */
        refusal: z
          .string()
          .trim()
          .max(200, 'Use 200 characters or fewer.')
          .optional()
          .transform((v) => v || null),
        note: z
          .string()
          .trim()
          .max(200, 'Use 200 characters or fewer.')
          .optional()
          .transform((v) => v || null),
      }),
    )
    .min(1, 'Confirm the items received.'),
})

export type ReceiveInput = z.input<typeof receiveSchema>

/**
 * Mark received: the return has reached us and been checked. For each item: how many came, how many
 * go back into stock (a damaged item stays out), and whether it is accepted, or refused with a
 * reason the customer reads. What is refunded follows it; what is refused is sent back. An item whose
 * new size the customer already has is accepted. Sizes that come back send their Notify me messages. Checked
 * again, a return moves only what the check before had not (`restockReturned`), and customers told of a size that
 * is sold out by it wait again. Needs returns.process.
 */
export async function markReceived(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = receiveSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data

  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    const waiting = ret.status === 'requested' || ret.status === 'pickup_scheduled'
    if (ret.status === 'received') return refused(`Return ${ret.number} is already marked as received.`)
    if (waiting && ret.sentBy === 'pickup') return refused(`Return ${ret.number} has not been picked up yet. Mark it as picked up first.`)
    if (!waiting && ret.status !== 'picked_up') return refused(`${returnIs(ret)}, so it cannot be marked as received.`)

    const lines = await linesOf(tx, ret.id)
    const ids = new Set(lines.map(({ line }) => line.id))
    const given = new Set(input.lines.map((l) => l.id))
    if (given.size !== input.lines.length || given.size !== ids.size || [...given].some((id) => !ids.has(id))) {
      return refused('The items in this return have changed. Please reload the page and try again.')
    }

    const fieldErrors: Record<string, string> = {}
    const counted = lines.map(({ line, ordered }) => {
      const typed = input.lines.find((l) => l.id === line.id)!
      const at = `lines.${input.lines.indexOf(typed)}`
      const received = typed.received ?? line.quantity
      if (received > line.quantity) fieldErrors[`${at}.received`] = `Enter ${line.quantity} or fewer.`
      const accepted = typed.accepted || received === 0
      const restock = !accepted ? 0 : typed.restock === true ? received : typed.restock === false ? 0 : typed.restock
      if (restock > received) fieldErrors[`${at}.restock`] = `Enter ${received} or fewer.`
      if (!accepted && !typed.refusal) fieldErrors[`${at}.refusal`] = 'Enter the reason, in words for the customer.'
      if (!accepted && line.exchangeSize && newSizeGone(ret)) fieldErrors[`${at}.accepted`] = `The customer already has the ${newSizesNoun(exchangedOf([line]))}, so this item must be accepted.`
      return { line, ordered, received, accepted, restock, refusal: accepted ? null : typed.refusal, note: typed.note }
    })
    if (Object.keys(fieldErrors).length) return { ok: false, message: 'Please check the details.', fieldErrors }
    // With a new size given at the door there may be nothing to wait for: the exchange is made, whether or not the parcel holds the item.
    if (counted.every((l) => l.received === 0 && !l.line.newSizeQuantity)) return refused('Enter how many items you received. If none have arrived, wait until they do.')

    const restocked = await restockReturned(
      tx,
      ret.id,
      counted.map((l) => ({ returnLineId: l.line.id, quantity: l.restock, already: l.line.restockedQuantity, note: l.note })),
      actor.id,
    )
    const sizesOf = (is: 'backInStock' | 'soldOut') => restocked.flatMap((r) => (r[is] && r.variantId ? [r.variantId] : []))
    const notified = await notifyBackInStock(tx, sizesOf('backInStock'))
    const waitingOn = await waitForSizes(tx, ret, sizesOf('soldOut'))
    const backOf = (id: number) => restocked.find((r) => r.returnLineId === id && r.variantId !== null)?.quantity ?? 0
    for (const l of counted) {
      // Its new size given, an item is exchanged though it did not come: it cannot be returned again.
      const taken = Math.max(l.received, l.line.newSizeQuantity ?? 0)
      await tx
        .update(returnLines)
        .set({
          receivedQuantity: l.received,
          restockedQuantity: backOf(l.line.id),
          accepted: l.accepted,
          refusal: l.refusal,
          ...(taken !== l.line.quantity ? { paid: await paidForReturned(tx, ret.id, l.ordered, taken) } : {}),
        })
        .where(eq(returnLines.id, l.line.id))
    }
    await tx.update(returns).set({ status: 'received', receivedAt: now }).where(eq(returns.id, ret.id))
    const after = (await recountReturns(tx, order)).get(ret.id)!
    const pieces = restocked.filter((r) => r.variantId !== null).reduce((n, r) => n + r.quantity, 0)
    const gone = sum(restocked.map((r) => r.gone))
    await recordAction(tx, actor, 'return.received', 'return', ret.number, {
      order: order.number,
      lines: counted.map((l): ReceivedLine & { name: string } => ({
        id: l.line.id,
        name: l.ordered.name,
        booked: l.line.quantity,
        received: l.received,
        restocked: backOf(l.line.id),
        ...(l.refusal ? { refusal: l.refusal } : {}),
        note: l.note,
      })),
      restocked: pieces,
      ...(gone ? { gone } : {}),
      ...(notified ? { notified } : {}),
      ...(waitingOn ? { waiting: waitingOn } : {}),
    })
    const current = await linesOf(tx, ret.id)
    const facts = { ...after, lines: current.map(({ line }) => line) }
    const named = ({ name, colourName, size }: typeof orderLines.$inferSelect) => ({ name, colourName, size })
    const told = await sendReturnReceived(
      {
        email: order.email,
        mobile: order.mobile,
        returnNumber: ret.number,
        newSizes: current.flatMap(({ line, ordered }) => exchangedOf([line]).map((item) => ({ ...item, name: ordered.name }))),
        sizesFollow: newSizesToSend(facts),
        exchangeOnly: allExchanged(lines),
        refund: await refundDue(tx, order, after),
        missing: counted.filter((l) => l.received < l.line.quantity).map((l) => ({ ...named(l.ordered), received: l.received, booked: l.line.quantity })),
        refused: counted.filter((l) => !l.accepted).map((l) => ({ ...named(l.ordered), quantity: l.received, reason: l.refusal! })),
      },
      tx,
    )
    if (after.refundAmount > 0) await noticeRefundDue({ amount: after.refundAmount, orderNumber: order.number, returnNumber: ret.number, why: `Return ${ret.number} has been received.` }, tx)
    const missed = gone
      ? ` ${countLabel(gone, 'item')} returned to stock before ${gone === 1 ? 'is' : 'are'} no longer there: ${lines.filter(({ line }) => restocked.some((r) => r.returnLineId === line.id && r.gone)).map(({ ordered }) => lineTitle(ordered)).join('; ')}. Please check the orders to be packed.`
      : ''
    return {
      ok: true,
      message: `Return ${ret.number} marked as received, ${pieces ? `${countLabel(pieces, 'item')} returned to stock` : 'no items returned to stock'}.${missed}${waitingOn ? ` ${waitOnceMore(waitingOn)}` : ''}${told ? await tellByPhone(order) : ''}${NEXT[nextReturnStep(facts) ?? 'exchange']?.(after.refundAmount, exchangedOf(facts.lines)) ?? ''}`,
    }
  })
}

/**
 * Customers told that a size is back in stock wait for it again, once a return has taken the pieces out that it had put there
 * (`waitAgain`): all of those told since it was first received, however often its items were checked again. Returns how many they are.
 */
export async function waitForSizes(tx: Tx, ret: ReturnRow, soldOut: readonly number[]): Promise<number> {
  if (!soldOut.length) return 0
  const steps = await tx
    .select({ id: staffActions.id, action: staffActions.action, detail: staffActions.detail })
    .from(staffActions)
    .where(and(eq(staffActions.entity, 'return'), eq(staffActions.entityId, ret.number), inArray(staffActions.action, ['return.received', 'return.receipt_undone'])))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
  const undone = steps.findIndex((step) => step.action === 'return.receipt_undone' && !step.detail.again)
  const receipt = steps.slice(0, undone < 0 ? undefined : undone).findLast((step) => step.action === 'return.received')
  return receipt ? waitAgain(tx, soldOut, { returnId: ret.id, receipt: receipt.id }) : 0
}

export const waitOnceMore = (customers: number) => `${countLabel(customers, 'customer')} had been told that their size is back in stock, and will be told again once it is.`

/** What to do next, said once a return is received. */
const NEXT: Partial<Record<ReturnStep, (refund: Paise, exchanged: Exchanged[]) => string>> = {
  refund: (amount) => ` Next, refund ${formatINR(amount)}.`,
  send_new_size: (amount, exchanged) => ` Next, send the ${newSizesNoun(exchanged)}${amount ? `, then refund ${formatINR(amount)}` : ''}.`,
  send_back: () => ' Next, send back the items not accepted.',
  exchange: () => ' Next, mark it as exchanged.',
  close: () => ' No refund is due. Next, close the return.',
}

/* ───────────────────────── Refund a return ───────────────────────── */

const ticked = z.union([z.boolean(), z.literal('on').transform(() => true)]).default(false)

/** The customer's own courier charge as staff record it, once they have transferred it. */
const courierPaidFields = [['courierAmount', amountField], ['courierReference', referenceField]] as const

function checkCourierPaid(value: { courierAmount?: string; courierReference?: string }, ctx: z.RefinementCtx) {
  for (const [name, field] of courierPaidFields) {
    const checked = field.safeParse(value[name] ?? '')
    if (!checked.success) ctx.addIssue({ code: 'custom', path: [name], message: checked.error.issues[0]!.message })
    else if (!checked.data) ctx.addIssue({ code: 'custom', path: [name], message: 'Make the transfer first, then enter its reference (UTR).' })
  }
}

/** Why an amount is more than the shop repays, or null. */
function overCourierCharge(amount: Paise, { cap, fault }: CourierCharge): AdminFailure | null {
  if (fault || amount <= cap) return null
  const message = cap > 0 ? `Enter an amount of up to ${formatINR(cap)}, the maximum promised to the customer.` : 'The customer was told that they pay the courier charge, so it cannot be reimbursed.'
  return { ok: false, message: 'Please check the details.', fieldErrors: { courierAmount: message } }
}

const COURIER_PAID_ALREADY = 'The courier charge has already been reimbursed for this return.'

/** Record it on the return, in the refund's transaction or its own. */
async function recordCourierPaid(tx: Tx, actor: Actor, ret: { id: string; number: string }, paid: { amount: Paise; reference: string }, now: Date): Promise<void> {
  await tx.update(returns).set({ courierPaid: paid.amount, courierPaidReference: paid.reference, courierPaidAt: now }).where(eq(returns.id, ret.id))
  await recordAction(tx, actor, 'return.courier_paid', 'return', ret.number, { amount: paid.amount, reference: paid.reference })
}

const refundReturnSchema = z
  .object({
    number: returnNumber,
    /** outcomesSeen, and what was due, in paise. */
    seen: seenField,
    seenAmount: seenField,
    /** Refund the order's delivery and cash on delivery fees too. */
    fees: ticked,
    /** Why the amount is lower than the items', for the customer. */
    lowerBecause: z.string().trim().max(200, 'Use 200 characters or fewer.').optional(),
    /** The customer's own courier charge, paid back apart from the refund. */
    courierPaid: ticked,
    courierAmount: z.string().trim().optional(),
    courierReference: z.string().trim().optional(),
    note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  })
  .and(refundRouteFields)
  .superRefine((value, ctx) => {
    if (value.courierPaid) checkCourierPaid(value, ctx)
  })

/** Marks the account kept with a return, so that a refund says which one staff paid: the customer can change it meanwhile. */
export function accountMark(account: RefundPayee): string {
  return createHash('sha256').update(JSON.stringify(Object.entries(account).sort())).digest('base64url').slice(0, 16)
}

/**
 * Refund a received return: records the refund against the order (never more than the value of the
 * items accepted, nor more than is left to refund on the order) and pays it, back the way the customer
 * paid, or to a UPI ID or bank account with the transfer's reference: one typed now, or the one kept
 * with the return (`method` "saved"). It can give the order's fees back too, and record the courier
 * charge paid back to the customer, an expense of the shop and never part of the refund. An amount
 * lower than the items' needs its reason. The return is then refunded and the customer told once: how
 * much, why, where and by when. Refused from a page that showed other outcomes, or another amount due: it would
 * complete the return without the item changed since. Needs refunds.issue (owners and managers).
 */
export async function refundReturn(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult<{ refundId?: string }>> {
  const no = denied(actor, 'refunds.issue')
  if (no) return no
  const typed = (raw ?? {}) as Record<string, unknown>
  const [ref] = await db
    .select({ id: returns.id, number: returns.number, orderNumber: orders.number, refundAccount: returns.refundAccount })
    .from(returns)
    .innerJoin(orders, eq(orders.id, returns.orderId))
    .where(eq(returns.number, String(typed.number ?? '').trim()))
    .limit(1)
  const saved = ref?.refundAccount
  if (saved && typed.method === 'saved' && typed.account !== accountMark(saved)) {
    return refused('The account for this refund has been changed since you opened this page. If you have not made the transfer, reload the page to see the new account. If you have, choose UPI ID or Bank account and enter the account you paid.')
  }
  const parsed = refundReturnSchema.safeParse(typed.method === 'saved' && saved ? { ...typed, method: saved.kind, ...saved } : raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  if (!ref) return refused('This return could not be found. Please reload the page.')
  const answered = await sentBefore<{ refundId?: string; pending?: boolean }>(raw, input)
  if (answered) return answered
  const [order] = await db.select().from(orders).where(eq(orders.number, ref.orderNumber))
  const courier = input.courierPaid ? { amount: amountField.parse(input.courierAmount), reference: input.courierReference! } : null
  const over = courier && overCourierCharge(courier.amount, await courierChargeFor(ref.id, order!))
  if (over) return over
  const before = await listRefunds(order!.id)
  const fees: OrderFees = input.fees ? feesLeft({ delivery: order!.deliveryFee, cod: order!.codFee }, before.map((r) => r.fees)) : { delivery: 0, cod: 0 }

  return recordAndPay(
    actor,
    ref.orderNumber,
    {
      method: input.method,
      amount: input.amount + fees.delivery + fees.cod,
      payee: payeeOf(input),
      reference: input.reference,
      reason: 'returned',
      returnId: ref.id,
      note: input.note || null,
      fees,
      customerNote: input.lowerBecause || null,
    },
    {
      // Under the order's lock: the return must still be waiting for its refund, and the amount within its items' value.
      lockReturn: async (tx) => {
        const [ret] = await tx.select().from(returns).where(eq(returns.id, ref.id)).for('update')
        if (!ret) return 'This return could not be found. Please reload the page.'
        if (ret.status === 'refunded') return `Return ${ret.number} has already been refunded.`
        if (ret.status !== 'received') {
          return ret.status === 'picked_up' || ret.status === 'requested' || ret.status === 'pickup_scheduled'
            ? `Return ${ret.number} has not been received and checked yet. Mark it as received first.`
            : `${returnIs(ret)}, so it cannot be refunded.`
        }
        // A refund the payment provider did not answer is paid as it is, never recorded again.
        const [waiting] = await tx
          .select({ amount: refunds.amount })
          .from(refunds)
          .where(and(eq(refunds.returnId, ret.id), eq(refunds.status, 'pending')))
          .limit(1)
        if (waiting) return `A refund of ${formatINR(waiting.amount)} is already due for return ${ret.number}. Pay that refund on this page instead.`
        if (input.seen !== undefined && input.seen !== outcomesSeen((await linesOf(tx, ret.id)).map(({ line }) => line))) return changedSince(tx, actor, 'return', ret.number, ['return.item_changed'])
        if (input.seenAmount !== undefined && input.seenAmount !== String(ret.refundAmount)) return changedSince(tx, actor, 'order', ref.orderNumber, REFUND_STEPS)
        // The return fee may be left out, as a gesture; the items' value never exceeded. A refund paid before took the fee already.
        const before = (await refundsPaid(tx, ret.id)).length > 0
        const max = ret.refundAmount > 0 ? ret.refundAmount + (before ? 0 : ret.fee) : 0
        if (input.amount > max) {
          const lines = (await linesOf(tx, ret.id)).map(({ line }) => line)
          const why = isLimited(ret, lines, before) ? `the amount available to refund on order ${ref.orderNumber}` : 'the value of the items returned for a refund'
          return { field: 'amount', message: `The maximum refund for this return is ${formatINR(max)}, ${why}.` }
        }
        if (input.amount < ret.refundAmount && !input.lowerBecause) {
          return { field: 'lowerBecause', message: 'Enter why the amount is lower. The customer reads this.' }
        }
        if (courier && ret.courierPaidAt) return { field: 'courierAmount', message: COURIER_PAID_ALREADY }
        // Another return of the order may have given the fees back since this one was opened.
        if (fees.delivery + fees.cod > 0) {
          const [given] = await tx
            .select({ delivery: sql<number>`coalesce(sum(${refunds.deliveryFee}), 0)::int`, cod: sql<number>`coalesce(sum(${refunds.codFee}), 0)::int` })
            .from(refunds)
            .where(eq(refunds.orderId, ret.orderId))
          if (given!.delivery + fees.delivery > order!.deliveryFee || given!.cod + fees.cod > order!.codFee) return 'The order’s fees have already been refunded. Please reload the page.'
        }
        return null
      },
      alsoRecord: async (tx) => {
        if (courier) await recordCourierPaid(tx, actor, ref, courier, now)
      },
      form: raw,
      entered: input,
    },
    now,
  )
}

const reimburseSchema = z
  .object({ number: returnNumber, courierAmount: z.string().trim().optional(), courierReference: z.string().trim().optional() })
  .superRefine(checkCourierPaid)

/**
 * Record the courier charge paid back to a customer who sent the parcel, when there is no refund to
 * record it with: an exchange, or a receipt that came after the refund. No message is sent, and the
 * customer sees it in their account. Needs refunds.issue (owners and managers).
 */
export async function reimburseCourier(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'refunds.issue')
  if (no) return no
  const parsed = reimburseSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const paid = { amount: amountField.parse(parsed.data.courierAmount), reference: parsed.data.courierReference! }
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, parsed.data.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    if (!courierToReimburse(ret)) return refused(ret.courierPaidAt ? COURIER_PAID_ALREADY : `The courier charge for return ${ret.number} cannot be recorded here. Please reload the page.`)
    const over = overCourierCharge(paid.amount, await courierChargeFor(ret.id, order, tx))
    if (over) return over
    await recordCourierPaid(tx, actor, ret, paid, now)
    return { ok: true, message: `Courier charge of ${formatINR(paid.amount)} recorded for return ${ret.number}.` }
  })
}

/* ───────────────────────── Mark exchanged ───────────────────────── */

/**
 * Mark exchanged: a received return with nothing to refund, whose new sizes the customer has (handed
 * over at the pickup, or sent), is complete. Needs returns.process.
 */
export async function markExchanged(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = pickSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, parsed.data.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    if (ret.status === 'exchanged') return refused(`Return ${ret.number} is already marked as exchanged.`)
    if (ret.status !== 'received') return refused(`${returnIs(ret)}. Mark it as received before completing the exchange.`)
    if (ret.refundAmount > 0) return refused(`Return ${ret.number} has a refund of ${formatINR(ret.refundAmount)} due. Issue the refund instead.`)
    const facts = { ...ret, lines: (await linesOf(tx, ret.id)).map(({ line }) => line) }
    if (newSizesToSend(facts)) return refused(`First send the ${newSizesNoun(exchangedOf(facts.lines))} for return ${ret.number}, then mark it as exchanged.`)
    if (nextReturnStep(facts) !== 'exchange') return refused(`Nothing in return ${ret.number} was exchanged. Send back the items not accepted, or close the return.`)
    await tx.update(returns).set(await standingAfter(tx, ret, facts)).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.exchanged', 'return', ret.number, { order: order.number })
    return { ok: true, message: `Return ${ret.number} marked as exchanged.` }
  })
}

/* ───────────────────────── Cancel ───────────────────────── */

const cancelSchema = z.object({
  number: returnNumber,
  reason: z.enum(RETURN_CANCEL_REASONS.map((r) => r.value) as [ReturnCancelReason, ...ReturnCancelReason[]], {
    message: 'Choose a reason.',
  }),
  note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
})

/**
 * Cancel a return before the courier collects it: the pickup is called off and its items can be
 * returned again within the window. The customer is told. Needs returns.cancel (owners and managers).
 */
export async function cancelReturn(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'returns.cancel')
  if (no) return no
  const parsed = cancelSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data

  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    if (ret.status === 'cancelled') return refused(`Return ${ret.number} is already cancelled.`)
    if (!canCancelReturn(ret.status)) return refused(`${returnIs(ret)}, so it can no longer be cancelled.`)
    await tx.update(returns).set({ status: 'cancelled' }).where(eq(returns.id, ret.id))
    await recountReturns(tx, order)
    await recordAction(tx, actor, 'return.cancelled', 'return', ret.number, {
      order: order.number,
      reason: input.reason,
      ...(input.note ? { note: input.note } : {}),
    })
    const lines = await linesOf(tx, ret.id)
    const [shipment] = await tx.select({ events: shipments.events }).from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
    const until = returnsCloseOn({ ...order, shipment: shipment ?? null })
    await sendReturnCancelled(
      {
        email: order.email,
        mobile: order.mobile,
        returnNumber: ret.number,
        newSizes: exchangedOf(lines.map(({ line }) => line)),
        exchangeOnly: lines.every(({ line }) => line.exchangeSize),
        askedByCustomer: input.reason === 'customer',
        pickup: ret.sentBy === 'pickup',
        returnUntil: until && until > now ? formatWeekdayDate(until) : null,
      },
      tx,
    )
    return { ok: true, message: `Return ${ret.number}${ret.sentBy === 'pickup' ? ' and its pickup' : ''} cancelled. ${await returnToldAfter(order)}` }
  })
}
