import 'server-only'

import { randomInt } from 'node:crypto'
import { and, asc, count, desc, eq, gte, ilike, inArray, like, lt, ne, not, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { townAndState } from '@/lib/address'
import {
  canCancelOrder,
  CANCEL_REASONS,
  cancelReasonLabel,
  canMarkDelivered,
  carriers,
  daysBetween,
  isAwb,
  istDateValue,
  istDayStart,
  likePattern,
  normaliseAwb,
  orderNumberFromSearch,
  TRACKING_KINDS,
  type CancelReason,
} from '@/lib/admin-orders'
import { countLabel } from '@/lib/admin-format'
import { dateParam, oneOf, pageWindow, param, sortParam, type SearchParamsRecord, type SortState } from '@/lib/admin-query'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { courierInSentence, OWN_DELIVERY, parcelCourier, trackingAddressOf } from '@/lib/courier'
import { addDays, endOfDay, formatDate, formatFullDate, formatWeekdayDate } from '@/lib/dates'
import { isOrderNumber } from '@/lib/ids'
import { orderReturnDays } from '@/lib/invoice'
import { formatINR, type Paise } from '@/lib/money'
import { cashToCollect, collectedPhrase, COLLECTED_AS, isReplacement, numbersFrom, ORDER_SOURCES, returnsFromAccount, type CollectedAs, type OrderSource } from '@/lib/office-orders'
import { itemsSeen, parcelSeen } from '@/lib/order-changes'
import { isRunningLate } from '@/lib/order-status'
import { arrivalLabel, type PaymentMethod } from '@/lib/order-summary'
import { currentScans, isCurrentParcel, isLateScan, stateAfter, type ParcelState } from '@/lib/parcels'
import { parseRupees, refundRoutes, refundSummary, type RefundDestinationInput, type RefundSummary } from '@/lib/refunds'
import { stateByCode } from '@/lib/states'
import { orderInvoice } from '@/lib/tax-invoice'
import { customerTold, isReached } from '@/lib/updates'
import { customerReach } from '../customer-reach'
import { db, type Tx } from '../db/client'
import {
  orderLines,
  orderNotes,
  orders,
  payments,
  returns,
  shipments,
  staff as staffTable,
  users,
  variants,
  courierPayments,
  type EarlierParcel,
  type PaymentEvent,
  type TrackingEvent,
} from '../db/schema'
import { creditCancelled, creditNotesOf, issueInvoice, type CreditNote } from '../invoices'
import {
  sendDeliveryDateChanged,
  sendOrderCancelled,
  sendOrderDelivered,
  sendOrderDispatched,
  sendOutForDelivery,
  returnsOf,
  type InvoiceForMessage,
} from '../messages'
import { getSettings } from '../site'
import { moveStock, notPutBack } from '../stock-movements'
import { queuedMessages } from '../back-in-stock'
import { transactOnce } from '../once'
import { releaseWithin } from '../unpaid-orders'
import { listActions, recordAction, type AuditEntry } from './audit'
import { courierHoldsCash } from './courier-money'
import {
  arrivalField,
  changedSince,
  checkArrival,
  dateChangedSince,
  denied,
  fieldProblem,
  handedOver,
  heldRefusal,
  isUniqueViolation,
  ITEM_STEPS,
  lockOrder,
  optionalArrivalField,
  ORDER_NOT_FOUND,
  orderIs,
  parcelChangedSince,
  parcelOf,
  orderNumber,
  recipientOf,
  seenField,
  stampFrom,
  stillStands,
  toldAfter,
  type OrderRow,
  type OrderStatus,
} from './order-step'
import { listRefunds, paymentRefundDue, paymentTook, recordRefund, refundOwedCondition, refundState, type Actor, type RefundView } from './refunds'
import { notifyBackInStock } from './stock'
import { Refusal, transact } from './tx'

/*
 * Orders in the office (ADMIN.md, screen 3): the list and one order's page, and every step an
 * order takes after it is placed. Each step checks the staff member's permission, validates its
 * input with zod, locks the order and checks its state inside one transaction (so two people
 * pressing at once cannot ship twice), writes the audit log in that transaction, and moves stock
 * through the ledger (src/server/stock-movements.ts). The customer's message is written to the
 * outbox in that same transaction (src/server/messages.ts), so a change is never saved without it. The Server Actions in src/app/actions/admin/orders.ts
 * then refresh the shop (revalidateTag('stock') when stock moved, and refresh()).
 *
 *   confirmed → packed → shipped ⇄ out_for_delivery → delivered
 *   confirmed | packed → cancelled (restocked; a paid order leaves a refund to pay)
 */

type PaymentStatus = OrderRow['paymentStatus']

/* ───────────────────────── The list ───────────────────────── */

export const ORDER_PAGE_SIZE = 50
export const ORDER_SORTS = ['placed', 'arrives', 'total'] as const
export type OrderSort = (typeof ORDER_SORTS)[number]
export const ORDER_STATUSES = orders.status.enumValues
/** The payment filter: the order's payment status, money owed back (`refund_due`), or cash the courier collected and has not paid us (`with_courier`). */
export const PAYMENT_FILTERS = [...orders.paymentStatus.enumValues, 'refund_due', 'with_courier'] as const
export type PaymentFilter = (typeof PAYMENT_FILTERS)[number]

/** Orders that need attention, whatever their stage: on hold, with a parcel coming back or back with us, or past their delivery date. */
export const ORDER_VIEWS = ['on_hold', 'coming_back', 'late'] as const
export type OrderSetApart = (typeof ORDER_VIEWS)[number]

export const ORDER_PAYMENT_METHODS = ['upi', 'card', 'netbanking', 'cod', 'bank', 'cash'] as const satisfies readonly PaymentMethod[]
export const DELIVERY_METHODS = orders.deliveryMethod.enumValues

export interface OrderFilter {
  /** Order number, customer name, mobile number or email address, AWB, product, colour or SKU, city or PIN code. */
  q?: string
  status?: OrderStatus
  payment?: PaymentFilter
  /** How it is paid for, whatever its payment's status now. */
  method?: PaymentMethod
  delivery?: OrderRow['deliveryMethod']
  /** The courier its parcel is with, or was. */
  courier?: string
  /** Only these orders, by number (those ticked on the list). */
  numbers?: readonly string[]
  view?: OrderSetApart
  /** How it came: through the shop, or taken by staff. */
  source?: OrderSource
  /** Placed on or after this day (YYYY-MM-DD, IST). */
  from?: string
  /** Placed on or before this day. */
  to?: string
  sort?: SortState<OrderSort>
  page?: number
  pageSize?: number
}

export interface OrderListRow {
  id: string
  number: string
  placedAt: Date
  customer: string
  email: string
  mobile: string
  city: string
  status: OrderStatus
  paymentStatus: PaymentStatus
  paymentMethod: OrderRow['paymentMethod']
  deliveryMethod: OrderRow['deliveryMethod']
  total: Paise
  /** The delivery and cash on delivery fees inside the total, as charged (STITCHFORD.md §5). */
  deliveryFee: Paise
  codFee: Paise
  items: number
  /** A refund to pay, or a payment marked refund due that refunds do not cover yet. */
  refundOwed: boolean
  held: boolean
  holdReason: string | null
  source: OrderSource
  parcel: ParcelState | null
  /** Its updates go on WhatsApp: asked for on the order, or in the customer's account (`recipientOf` in order-step.ts). */
  whatsapp: boolean
  /** "2026-10-31" */
  estimatedDelivery: string
  /** Its delivery date has passed, and it has not been delivered. */
  late: boolean
  /** What is in its parcel and on its label (parcelSeen): sent back with Mark as packed and Mark as dispatched. */
  seenParcel: string
}

/** The filters an address holds (/admin/orders?status=…): the list, its download and what is printed from it read them alike. */
export function orderFilterFrom(params: SearchParamsRecord): OrderFilter & { sort: SortState<OrderSort> } {
  return {
    q: param(params, 'q'),
    status: oneOf(params, 'status', ORDER_STATUSES),
    payment: oneOf(params, 'payment', PAYMENT_FILTERS),
    method: oneOf(params, 'method', ORDER_PAYMENT_METHODS),
    delivery: oneOf(params, 'delivery', DELIVERY_METHODS),
    courier: param(params, 'courier'),
    view: oneOf(params, 'view', ORDER_VIEWS),
    source: oneOf(params, 'source', ORDER_SOURCES.map((s) => s.value)),
    from: dateParam(params, 'from'),
    to: dateParam(params, 'to'),
    numbers: numbersFrom(params.orders),
    sort: sortParam(params, ORDER_SORTS, { key: 'placed', dir: 'desc' }),
  }
}

const placedAt = sql<Date>`coalesce(${orders.placedAt}, ${orders.createdAt})`

/*
 * Orders on hold, and parcels coming back or back with us, have lists of their own: the stages of
 * work (To pack, Packed, Dispatched) leave them out, so nobody packs or chases them there.
 */
const onHold = sql`${orders.heldAt} is not null`
const comingBack = sql`exists (select 1 from ${shipments} s where s.order_id = "orders"."id" and ((s.state = 'coming_back' and "orders"."status" in ('shipped', 'out_for_delivery')) or (s.state = 'back' and "orders"."status" = 'packed')))`
const inStages = and(not(onHold), not(comingBack))!

/** Past its delivery date in India and not delivered, wherever it stands (isRunningLate in src/lib/order-status.ts, in SQL): its customer reads "Delivery delayed", or "Out for delivery" on the day it is. */
const runningLate = (now: Date) => and(inArray(orders.status, ['confirmed', 'packed', 'shipped', 'out_for_delivery']), lt(orders.estimatedDelivery, istDateValue(now)), not(comingBack))!

/** Orders with an item matching every word typed ("oxford sky", "SF-OX-SKY-M"). */
function itemMatches(q: string): SQL {
  const words = q.split(/\s+/).filter(Boolean).slice(0, 8)
  const each = words.map((word) => sql`concat_ws(' ', ol.name, ol.colour_name, ol.size, v.sku) ilike ${likePattern(word)}`)
  return sql`exists (select 1 from ${orderLines} ol left join ${variants} v on v.id = ol.variant_id where ol.order_id = "orders"."id" and ${sql.join(each, sql` and `)})`
}

/** Orders with a parcel of this AWB, now or before they were sent again. */
function awbMatches(awb: string): SQL {
  return sql`exists (select 1 from ${shipments} s where s.order_id = "orders"."id" and (s.awb like ${likePattern(awb)} or exists (select 1 from jsonb_array_elements(s.earlier) e where e->>'awb' like ${likePattern(awb)})))`
}

/** The conditions of a filter, for a query on `orders`: the list, its counts and its download share them. */
export function listConditions(filter: OrderFilter, now = new Date()): SQL | undefined {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    const number = orderNumberFromSearch(q)
    const digits = q.replace(/\D/g, '')
    const match = [
      ilike(orders.number, likePattern(q)),
      ilike(orders.email, likePattern(q)),
      sql`${orders.shippingAddress}->>'fullName' ilike ${likePattern(q)}`,
      sql`${orders.billingAddress}->>'fullName' ilike ${likePattern(q)}`,
      sql`${orders.shippingAddress}->>'city' ilike ${likePattern(q)}`,
      itemMatches(q),
    ]
    const awb = normaliseAwb(q)
    if (awb.length >= 5 && /^[A-Z0-9]+$/.test(awb)) match.push(awbMatches(awb))
    if (/^\d{3}\s?\d{3}$/.test(q)) match.push(sql`${orders.shippingAddress}->>'pin' = ${digits}`)
    if (number) match.push(eq(orders.number, number))
    // A mobile number however it is typed ("98200 41873", "+91 98200…"), from four digits.
    if (digits.length >= 4 && /^[\d\s+()-]+$/.test(q)) match.push(like(orders.mobile, likePattern(digits.length > 10 ? digits.slice(-10) : digits)))
    where.push(or(...match)!)
  }
  if (filter.status) where.push(eq(orders.status, filter.status))
  else if (filter.payment !== 'refund_due') {
    // Checkouts never paid for, whose items were released when the time to pay ran out, are not
    // orders: they are left out unless their status is asked for, or money is owed back on one (a
    // payment taken after the time ran out), which the Refund due list must show, as its count does.
    where.push(sql`not (${orders.status} = 'cancelled' and ${orders.placedAt} is null)`)
  }
  if (filter.numbers) where.push(filter.numbers.length ? inArray(orders.number, [...filter.numbers]) : sql`false`)
  if (filter.method) where.push(eq(orders.paymentMethod, filter.method))
  if (filter.delivery) where.push(eq(orders.deliveryMethod, filter.delivery))
  if (filter.courier) where.push(sql`exists (select 1 from ${shipments} s where s.order_id = "orders"."id" and s.carrier = ${filter.courier})`)
  if (filter.view === 'on_hold') where.push(onHold)
  else if (filter.view === 'coming_back') where.push(comingBack)
  else if (filter.view === 'late') where.push(runningLate(now))
  else if (filter.status === 'confirmed' || filter.status === 'packed' || filter.status === 'shipped') where.push(inStages)
  if (filter.source) where.push(eq(orders.source, filter.source))
  if (filter.payment === 'refund_due') where.push(refundOwedCondition())
  else if (filter.payment === 'with_courier') where.push(courierHoldsCash())
  else if (filter.payment) where.push(eq(orders.paymentStatus, filter.payment))
  const from = istDayStart(filter.from)
  const to = istDayStart(filter.to)
  // As ISO text: `placedAt` is an SQL expression, so the driver is not told to encode a Date here.
  if (from) where.push(gte(placedAt, from.toISOString()))
  if (to) where.push(lt(placedAt, addDays(to, 1).toISOString()))
  return where.length ? and(...where) : undefined
}

/** Newest first unless sorted otherwise. */
export function listOrder(sort: SortState<OrderSort> = { key: 'placed', dir: 'desc' }): SQL[] {
  const column = sort.key === 'total' ? orders.total : sort.key === 'arrives' ? orders.estimatedDelivery : placedAt
  return [sort.dir === 'asc' ? asc(column) : desc(column), desc(orders.number)]
}

/** One page of orders, newest first unless sorted otherwise, and how many match in all. */
export async function listOrders(filter: OrderFilter = {}): Promise<{ rows: OrderListRow[]; total: number }> {
  const where = listConditions(filter)
  const now = new Date()
  const { offset, limit } = pageWindow(filter.page ?? 1, filter.pageSize ?? ORDER_PAGE_SIZE)
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        id: orders.id,
        number: orders.number,
        placedAt,
        shippingAddress: orders.shippingAddress,
        email: orders.email,
        mobile: orders.mobile,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        paymentMethod: orders.paymentMethod,
        deliveryMethod: orders.deliveryMethod,
        total: orders.total,
        deliveryFee: orders.deliveryFee,
        codFee: orders.codFee,
        lines: sql<{ id: number; size: string; quantity: number }[]>`(select coalesce(json_agg(json_build_object('id', ol.id, 'size', ol.size, 'quantity', ol.quantity)), '[]') from order_lines ol where ol.order_id = "orders"."id")`,
        refundOwed: sql<boolean>`${refundOwedCondition()}`,
        held: sql<boolean>`${onHold}`,
        holdReason: orders.holdReason,
        source: orders.source,
        parcel: sql<ParcelState | null>`(select s.state from shipments s where s.order_id = "orders"."id" limit 1)`,
        whatsapp: sql<boolean>`(${orders.whatsappUpdates} or exists (select 1 from users u where u.id = "orders"."user_id" and u.marketing_whatsapp_consent_at is not null))`,
        estimatedDelivery: orders.estimatedDelivery,
      })
      .from(orders)
      .where(where)
      .orderBy(...listOrder(filter.sort))
      .offset(offset)
      .limit(limit),
    db.select({ total: count() }).from(orders).where(where),
  ])
  return {
    rows: rows.map((r) => ({
      id: r.id,
      number: r.number,
      placedAt: new Date(r.placedAt),
      customer: r.shippingAddress.fullName,
      email: r.email,
      mobile: r.mobile,
      city: r.shippingAddress.city,
      status: r.status,
      paymentStatus: r.paymentStatus,
      paymentMethod: r.paymentMethod,
      deliveryMethod: r.deliveryMethod,
      total: r.total,
      deliveryFee: r.deliveryFee,
      codFee: r.codFee,
      items: r.lines.reduce((sum, line) => sum + line.quantity, 0),
      refundOwed: Boolean(r.refundOwed),
      held: Boolean(r.held),
      holdReason: r.holdReason,
      source: r.source,
      parcel: r.parcel,
      whatsapp: r.whatsapp,
      estimatedDelivery: r.estimatedDelivery,
      late: isRunningLate(r, now),
      seenParcel: parcelSeen(r, r.lines),
    })),
    total: counted?.total ?? 0,
  }
}

export interface OrderQueues {
  confirmed: number
  packed: number
  shipped: number
  outForDelivery: number
  refundOwed: number
  onHold: number
  comingBack: number
  withCourier: number
  late: number
}

/** The couriers orders have gone out with, for the filter. */
export async function couriersUsed(): Promise<string[]> {
  const rows = await db.selectDistinct({ carrier: shipments.carrier }).from(shipments).orderBy(asc(shipments.carrier))
  return rows.map((r) => r.carrier)
}

/** How many orders wait at each step, for the shortcuts above the list: each counts what its link lists. */
export async function orderQueueCounts(): Promise<OrderQueues> {
  const countOf = async (filter: OrderFilter) => {
    const [row] = await db.select({ n: count() }).from(orders).where(listConditions(filter))
    return row?.n ?? 0
  }
  const [confirmed, packed, shipped, outForDelivery, refundOwed, held, back, withCourier, late] = await Promise.all([
    countOf({ status: 'confirmed' }),
    countOf({ status: 'packed' }),
    countOf({ status: 'shipped' }),
    countOf({ status: 'out_for_delivery' }),
    countOf({ payment: 'refund_due' }),
    countOf({ view: 'on_hold' }),
    countOf({ view: 'coming_back' }),
    countOf({ payment: 'with_courier' }),
    countOf({ view: 'late' }),
  ])
  return { confirmed, packed, shipped, outForDelivery, refundOwed, onHold: held, comingBack: back, withCourier, late }
}

/* ───────────────────────── One order ───────────────────────── */

export interface OrderNoteView {
  id: number
  body: string
  createdAt: Date
  staffId: string
  staffName: string
}

export interface OrderReturnSummary {
  id: string
  number: string
  status: (typeof returns.$inferSelect)['status']
  sentBy: (typeof returns.$inferSelect)['sentBy']
  resolution: 'refund' | 'exchange'
  refundAmount: Paise
  items: number
  createdAt: Date
}

export interface OrderDetail {
  order: OrderRow
  lines: (typeof orderLines.$inferSelect)[]
  payments: (typeof payments.$inferSelect)[]
  shipment: (typeof shipments.$inferSelect) | null
  returns: OrderReturnSummary[]
  refunds: RefundView[]
  /** What refunds and a cancellation took off the GST invoice, oldest first. */
  creditNotes: CreditNote[]
  /** What was paid, refunded and can still be refunded. */
  money: RefundSummary
  notes: OrderNoteView[]
  history: AuditEntry[]
  /** The customer's account, when the order was placed signed in. */
  account: { id: string; name: string | null; email: string | null; mobile: string | null; orders: number } | null
  /** For a replacement: the order it replaces. And the replacements sent for this one. */
  replaces: { number: string } | null
  replacements: { number: string; status: OrderStatus }[]
  /** The courier's payment that brought this order's cash to the shop, when it has. */
  courierPayment: { paidOn: string; reference: string } | null
  /** Each line's SKU, by variant id, while the size is still in the catalogue (for packing). */
  skus: Record<number, string>
}

/** Everything the order's page shows, or null for an unknown number. */
export async function getOrderDetail(number: string): Promise<OrderDetail | null> {
  if (!isOrderNumber(number)) return null
  const [order] = await db.select().from(orders).where(eq(orders.number, number)).limit(1)
  if (!order) return null
  const [lines, paymentRows, [shipment], returnRows, refundRows, credits, noteRows, history, account, [replaces], replacements] = await Promise.all([
    db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id)),
    db.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(asc(payments.createdAt)),
    db.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1),
    db
      .select({
        id: returns.id,
        number: returns.number,
        status: returns.status,
        sentBy: returns.sentBy,
        resolution: returns.resolution,
        refundAmount: returns.refundAmount,
        createdAt: returns.createdAt,
        items: sql<number>`(select coalesce(sum(rl.quantity), 0) from return_lines rl where rl.return_id = "returns"."id")::int`,
      })
      .from(returns)
      .where(eq(returns.orderId, order.id))
      .orderBy(desc(returns.createdAt)),
    listRefunds(order.id),
    creditNotesOf(order.id),
    db
      .select({ id: orderNotes.id, body: orderNotes.body, createdAt: orderNotes.createdAt, staffId: orderNotes.staffId, staffName: staffTable.name })
      .from(orderNotes)
      .innerJoin(staffTable, eq(staffTable.id, orderNotes.staffId))
      .where(eq(orderNotes.orderId, order.id))
      .orderBy(desc(orderNotes.createdAt), desc(orderNotes.id)),
    listActions({ entity: 'order', entityId: order.number }, { limit: 100 }),
    order.userId
      ? db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            mobile: users.mobile,
            whatsapp: users.marketingWhatsappConsentAt,
            orders: sql<number>`(select count(*) from orders o where o.user_id = "users"."id" and o.placed_at is not null and o.source <> 'replacement')::int`,
          })
          .from(users)
          .where(eq(users.id, order.userId))
          .limit(1)
          .then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
    order.replacesOrderId ? db.select({ number: orders.number }).from(orders).where(eq(orders.id, order.replacesOrderId)) : Promise.resolve([]),
    db.select({ number: orders.number, status: orders.status }).from(orders).where(eq(orders.replacesOrderId, order.id)).orderBy(asc(orders.createdAt)),
  ])
  const covered = paymentRows.find((p) => p.courierPaymentId !== null)?.courierPaymentId
  const [courierPayment] = covered
    ? await db.select({ paidOn: courierPayments.paidOn, reference: courierPayments.reference }).from(courierPayments).where(eq(courierPayments.id, covered))
    : []
  const money = refundSummary(
    paymentRows.map((p) => ({ id: p.id, amount: p.amount, method: p.method, taken: paymentTook(p), refundDue: paymentRefundDue(p) })),
    refundRows.map((r) => ({ paymentId: r.paymentId, amount: r.amount, status: r.status })),
  )
  const variantIds = lines.map((l) => l.variantId).filter((id): id is number => id !== null)
  const skuRows = variantIds.length ? await db.select({ id: variants.id, sku: variants.sku }).from(variants).where(inArray(variants.id, variantIds)) : []
  return {
    // Its updates go on WhatsApp when the customer asked for that on this order or in their account (`recipientOf` in order-step.ts).
    order: { ...order, whatsappUpdates: order.whatsappUpdates || Boolean(account?.whatsapp) },
    skus: Object.fromEntries(skuRows.map((r) => [r.id, r.sku])),
    lines,
    payments: paymentRows,
    shipment: shipment ?? null,
    returns: returnRows.map((r) => ({ ...r, items: Number(r.items) })),
    refunds: refundRows,
    creditNotes: credits,
    money,
    notes: noteRows,
    history,
    account: account ? { id: account.id, name: account.name, email: account.email, mobile: account.mobile, orders: Number(account.orders) } : null,
    replaces: replaces ?? null,
    replacements,
    courierPayment: courierPayment ?? null,
  }
}

/* ───────────────────────── Mark packed ───────────────────────── */

const packSchema = z.object({
  number: orderNumber,
  /** The parcel the page showed (parcelSeen). */
  seenParcel: seenField,
})

/** Mark packed: a confirmed order, with the items and the address the page showed, is packed and waits for the courier. Needs orders.fulfil. */
export async function markPacked(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = packSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, parsed.data.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    if (order.status === 'packed') return refused(`Order ${order.number} is already packed.`)
    if (order.status !== 'confirmed') return refused(`${orderIs(order)}, so it cannot be packed.`)
    const wrong = heldRefusal(order) ?? (await parcelChangedSince(tx, actor, order, parsed.data.seenParcel))
    if (wrong) return wrong
    await tx.update(orders).set({ status: 'packed', packedAt: new Date() }).where(eq(orders.id, order.id))
    // An order packed before keeps the invoice it was given then; a replacement has a delivery note instead.
    const invoice = order.invoiceNumber ? null : await issueInvoice(tx, order.id)
    await recordAction(tx, actor, 'order.packed', 'order', order.number, invoice ? { invoice } : {})
    return { ok: true, message: `Order ${order.number} marked as packed.` }
  })
}

/* ───────────────────────── Mark shipped ───────────────────────── */

const shipSchema = z.object({
  number: orderNumber,
  // One of the couriers that are on (Settings, Delivery), or the shop's own delivery: checked in shipOrder.
  carrier: z.string().trim().min(1, 'Choose the courier.'),
  // The shop's own delivery needs no tracking number; a courier's does.
  awb: z.string().trim().optional().transform((v) => normaliseAwb(v ?? '')),
  arrives: arrivalField,
  /** The delivery date and the parcel the page showed (parcelSeen). */
  seen: seenField,
  seenParcel: seenField,
  /** When the courier collected it, when that was earlier than now. */
  collectedAt: z.string().trim().optional(),
  // Asked for only while the courier's own delivery codes are used (Settings, Delivery).
  code: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || /^[A-Za-z0-9]{3,10}$/.test(v), 'Enter the code as the courier gave it: 3 to 10 letters and digits.'),
}).superRefine((value, ctx) => {
  if (value.carrier === OWN_DELIVERY) return
  if (!value.awb) ctx.addIssue({ code: 'custom', path: ['awb'], message: 'Enter the AWB from the courier’s label.' })
  else if (!isAwb(value.awb)) ctx.addIssue({ code: 'custom', path: ['awb'], message: 'Enter the AWB as printed on the label: 6 to 30 letters and digits.' })
})

/** The GST tax invoice's facts for the dispatch email and a stall sale's receipt (the same rows as the printed invoice). */
export function invoiceFor(order: OrderRow, lines: readonly (typeof orderLines.$inferSelect)[]): InvoiceForMessage {
  // The seller kept with the order: a GSTIN changed since applies to new orders only.
  const { seller, interState, rows, totals } = orderInvoice(order, lines)
  const billing = order.billingAddress ?? order.shippingAddress
  return {
    number: order.invoiceNumber!,
    date: formatFullDate(order.invoicedAt!),
    billedTo: `${billing.fullName}, ${townAndState(billing)}`,
    gstin: order.gstin,
    placeOfSupply: `${stateByCode(order.placeOfSupply)?.name ?? order.shippingAddress.stateName}, code ${order.placeOfSupply}`,
    interState,
    rows,
    totals,
    total: order.total,
    seller,
  }
}

/**
 * Mark shipped: the courier has collected a packed order, or the shop delivers it itself. Records the
 * courier and AWB, the delivery code when one is used (a 4-digit one made here, or the courier's own
 * as typed) and the first tracking scans, and sets the delivery date (a later one is said in the
 * message). The customer is sent the tracking number and link, the code (to the mobile only) and the
 * GST tax invoice (none for a replacement sent free of charge). An order whose parcel came back, or
 * was lost and packed again, is sent again this way: the first parcel is kept with the new one.
 * `byPhone` in the result: what staff are to give the customer by phone, when no message can reach them.
 * Needs orders.fulfil.
 */
export async function shipOrder(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult<{ byPhone?: readonly string[] }>> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = shipSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const settings = await getSettings()
  const { couriers, deliveryCode: codes } = settings.delivery
  const awb = input.carrier === OWN_DELIVERY ? null : input.awb
  if (!carriers(couriers).includes(input.carrier)) return fieldProblem('carrier', 'Choose the courier.')
  // The courier's tracking page as it is now, kept with the parcel: its link stays when the courier is renamed or removed.
  const trackingAddress = trackingAddressOf(couriers, input.carrier)

  return transact(async (tx): Promise<AdminResult<{ byPhone?: readonly string[] }>> => {
    const order = await lockOrder(tx, input.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    if (order.status === 'confirmed') return refused(`Order ${order.number} has not been packed yet. Mark it as packed first.`)
    if (order.status !== 'packed') return refused(`${orderIs(order)}, so it cannot be marked as dispatched.`)
    const held = heldRefusal(order)
    if (held) return held
    const wrong = (await parcelChangedSince(tx, actor, order, input.seenParcel)) ?? (await dateChangedSince(tx, actor, order, input)) ?? checkArrival(input.arrives, now, order.estimatedDelivery)
    if (wrong) return wrong
    const [before] = await tx.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
    if (before && isCurrentParcel(before)) return refused(`Order ${order.number} has already been dispatched. Please reload the page.`)
    if (before && awb && before.awb === awb) return fieldProblem('awb', 'This is the AWB of the first parcel. Enter the AWB of the new one.')
    // Staff often mark both steps after the courier has left, so it may be earlier than the packing was marked.
    const lastEnd = before?.events.at(-1)?.at
    const earliest = lastEnd ? { at: new Date(lastEnd), when: 'when the last parcel was closed' } : { at: order.placedAt ?? order.createdAt, when: 'when the order was placed' }
    const stamp = stampFrom(input.collectedAt, now, earliest, 'collectedAt')
    if (!stamp.ok) return stamp.result
    const [taken] = awb
      ? await tx
          .select({ number: orders.number })
          .from(shipments)
          .innerJoin(orders, eq(orders.id, shipments.orderId))
          .where(and(eq(shipments.awb, awb), ne(shipments.orderId, order.id)))
          .limit(1)
      : []
    if (taken) return fieldProblem('awb', `This AWB is already used for order ${taken.number}. Please check the label.`)

    const deliveryCode = codes === 'shop' ? String(randomInt(1000, 10_000)) : codes === 'courier' ? input.code : null
    // Packed again after the first parcel was lost; one that came back is still packed.
    const packedAt = Math.min((order.packedAt ?? order.updatedAt).getTime(), stamp.at.getTime())
    const events: TrackingEvent[] = [
      ...(lastEnd && packedAt < Date.parse(lastEnd) ? [] : [{ at: new Date(packedAt).toISOString(), label: 'Packed' }]),
      { at: stamp.at.toISOString(), label: `Dispatched with ${courierInSentence(input.carrier)}` },
    ]
    try {
      if (before) {
        const first: EarlierParcel = { carrier: before.carrier, awb: before.awb, at: before.events.at(-1)?.at ?? now.toISOString(), end: before.state === 'lost' ? 'lost' : 'back' }
        await tx
          .update(shipments)
          .set({ carrier: input.carrier, awb, trackingAddress, deliveryCode, state: 'with_courier', earlier: [...before.earlier, first], events: [...before.events, ...events] })
          .where(eq(shipments.id, before.id))
      } else {
        await tx.insert(shipments).values({ orderId: order.id, carrier: input.carrier, awb, trackingAddress, deliveryCode, events })
      }
    } catch (error) {
      // Another order was dispatched with this AWB a moment ago (shipments_carrier_awb_unique).
      if (isUniqueViolation(error)) throw new Refusal(fieldProblem('awb', 'This AWB is already used for another order. Please check the label.'))
      throw error
    }
    const moved = input.arrives !== order.estimatedDelivery
    await tx.update(orders).set({ status: 'shipped', estimatedDelivery: input.arrives }).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.shipped', 'order', order.number, {
      carrier: input.carrier,
      ...(awb ? { awb } : {}),
      arrives: input.arrives,
      ...(moved ? { estimateWas: order.estimatedDelivery } : {}),
      ...(input.collectedAt ? { at: stamp.at.toISOString() } : {}),
      ...(before ? { again: true } : {}),
    })
    const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id))
    // Issued when it was packed; an order packed before invoices were numbered then has it from now.
    await issueInvoice(tx, order.id, now)
    const [invoiced] = await tx.select().from(orders).where(eq(orders.id, order.id))
    const later = daysBetween(order.estimatedDelivery, input.arrives) > 0
    const to = await recipientOf(order, tx)
    await sendOrderDispatched(
      {
        ...to,
        ...parcelCourier({ carrier: input.carrier, awb, trackingAddress }, settings.delivery),
        carrier: input.carrier,
        deliveryCode,
        arrives: arrivalLabel(input.arrives),
        arrivesWas: later ? arrivalLabel(order.estimatedDelivery) : null,
        invoice: isReplacement(order) ? null : invoiceFor(invoiced!, lines),
        hasAccount: Boolean(order.userId),
      },
      tx,
    )
    const facts = [awb ? 'the tracking number' : null, deliveryCode ? 'the delivery code' : null, later ? 'the later delivery date' : null].filter((fact) => fact !== null)
    const reach = customerReach(to, settings)
    // The invoice goes by email only.
    const told = customerTold(reach, reach.email && !isReplacement(order) ? [...facts, 'the GST invoice'] : facts, facts)
    return {
      ok: true,
      message: `Order ${order.number} marked as dispatched with ${courierInSentence(input.carrier)}${awb ? `, AWB ${awb}` : ''}. ${told}`,
      ...(isReached(reach) ? {} : { byPhone: facts }),
    }
  })
}

/* ───────────────────────── Tracking updates ───────────────────────── */

const trackingSchema = z
  .object({
    number: orderNumber,
    kind: z.enum(TRACKING_KINDS.map((k) => k.value) as ['in_transit', 'out_for_delivery'], { message: 'Choose a status.' }),
    place: z.string().trim().max(80, 'Use 80 characters or fewer.').optional(),
    at: z.string().trim().optional(),
    arrives: optionalArrivalField,
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'in_transit' && (value.place ?? '').length < 2) {
      ctx.addIssue({ code: 'custom', path: ['place'], message: 'Enter the parcel’s location, for example Bhiwandi sorting centre.' })
    }
  })

/**
 * Add tracking update: the parcel in transit at a place, or out for delivery (which the customer is
 * told on the day, with their delivery code again when one is used). The latest update by time says
 * where the order stands (`stateAfter`): an earlier one, recorded late, only joins the tracking. A new
 * delivery date, when the courier gives one, is saved and the customer told. Needs orders.fulfil.
 */
export async function addTrackingEvent(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = trackingSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const { delivery } = await getSettings()
  return transactOnce(raw, input, async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, input.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
    if (!canMarkDelivered(order.status) || !shipment) return refused(`${orderIs(order)}, so tracking updates cannot be added.`)
    const wrong = input.arrives ? checkArrival(input.arrives, now, order.estimatedDelivery) : null
    if (wrong) return wrong
    const stamp = stampFrom(input.at, now, handedOver(shipment), 'at')
    if (!stamp.ok) return stamp.result

    const city = order.shippingAddress.city
    const moved = input.arrives && input.arrives !== order.estimatedDelivery ? input.arrives : null
    const event: TrackingEvent = {
      at: stamp.at.toISOString(),
      ...(input.kind === 'out_for_delivery' ? { label: 'Out for delivery', location: input.place || city } : { label: 'In transit', location: input.place! }),
      ...(moved ? { moved: { from: order.estimatedDelivery, to: moved } } : {}),
    }
    // Out for delivery again, the parcel is not coming back after all; back in transit, it is no longer out for delivery.
    const events = [...shipment.events, event]
    const after = stateAfter(events)
    const late = isLateScan(currentScans(events))
    await tx.update(shipments).set({ events, state: after.parcel }).where(eq(shipments.id, shipment.id))
    await tx
      .update(orders)
      .set({ status: after.status, ...(moved ? { estimatedDelivery: moved } : {}) })
      .where(eq(orders.id, order.id))
    await recordAction(tx, actor, input.kind === 'out_for_delivery' ? 'order.out_for_delivery' : 'order.tracking_added', 'order', order.number, {
      label: event.label,
      location: event.location,
      at: event.at,
      ...(moved ? { arrives: moved, estimateWas: order.estimatedDelivery } : {}),
    })
    const to = await recipientOf(order, tx)
    // The code the customer was sent when the order was dispatched, whatever Settings says since.
    const code = shipment.deliveryCode
    // The message says today.
    const outToday = input.kind === 'out_for_delivery' && !late && istDateValue(stamp.at) === istDateValue(now)
    const announced = outToday && (await sendOutForDelivery({ ...to, ...parcelCourier(shipment, delivery), carrier: shipment.carrier, deliveryCode: code, cash: cashToCollect(order) }, tx))
    if (moved) {
      await sendDeliveryDateChanged({ ...to, arrives: arrivalLabel(moved), was: arrivalLabel(order.estimatedDelivery), later: daysBetween(order.estimatedDelivery, moved) > 0 }, tx)
    }
    const told = [announced && code ? 'the delivery code' : null, moved ? 'the new delivery date' : null].filter((part) => part !== null)
    const still = late ? ` ${stillStands(after)}.` : ''
    return { ok: true, message: `Tracking update “${event.label}” added to order ${order.number}.${still}${announced || moved ? ` ${await toldAfter(to, told)}` : ''}` }
  })
}

/* ───────────────────────── Mark delivered ───────────────────────── */

const deliveredSchema = z.object({
  number: orderNumber,
  at: z.string().trim().optional(),
  /** Cash on delivery: how it was collected, and how much (left out: in cash, in full). */
  collectedAs: z.enum(COLLECTED_AS.map((c) => c.value) as [CollectedAs, ...CollectedAs[]], { message: 'Choose how the payment was collected.' }).default('cash'),
  collected: z.string().trim().optional(),
})

/**
 * Mark delivered, with the day and time the courier gave. Cash on delivery is then collected, in
 * cash or by UPI, so the order is paid; the payment holds what was collected. The customer is told, with the last day
 * to return unless it has gone by the time the delivery is recorded. Needs orders.fulfil.
 */
export async function markDelivered(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = deliveredSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)

  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, parsed.data.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    if (order.status === 'delivered') return refused(`Order ${order.number} is already marked as delivered.`)
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
    if (!canMarkDelivered(order.status) || !shipment) return refused(`${orderIs(order)}, so it cannot be marked as delivered.`)
    const stamp = stampFrom(parsed.data.at, now, handedOver(shipment), 'at')
    if (!stamp.ok) return stamp.result
    const at = stamp.at
    const cod = order.paymentMethod === 'cod'
    const amount = cod && parsed.data.collected ? parseRupees(parsed.data.collected) : order.total
    if (amount === null || (amount <= 0 && order.total > 0)) return fieldProblem('collected', 'Enter the amount collected in rupees, for example 1149 or 1,149.')
    if (cod && amount > order.total) return fieldProblem('collected', `The order total is ${formatINR(order.total)}. Enter that amount or less.`)

    const event: TrackingEvent = { at: at.toISOString(), label: 'Delivered', location: order.shippingAddress.city }
    await tx
      .update(shipments)
      .set({ events: sql`${shipments.events} || ${JSON.stringify([event])}::jsonb`, state: 'with_courier' })
      .where(eq(shipments.id, shipment.id))
    let cash = false
    const how = parsed.data.collectedAs
    if (cod) {
      const short = amount < order.total ? `, ${formatINR(order.total - amount)} less than the order total` : ''
      const collected: PaymentEvent = { at: at.toISOString(), type: 'captured', detail: !amount ? 'Nothing was due on delivery.' : `${how === 'cash' ? 'Cash collected on delivery' : 'Paid by UPI on delivery'}${short}` }
      const paid = await tx
        .update(payments)
        .set({ status: 'captured', amount, collectedAs: amount ? how : null, events: sql`${payments.events} || ${JSON.stringify([collected])}::jsonb` })
        .where(and(eq(payments.orderId, order.id), eq(payments.method, 'cod'), inArray(payments.status, ['created', 'pending'])))
        .returning({ id: payments.id })
      cash = paid.length > 0
    }
    await tx
      .update(orders)
      .set({ status: 'delivered', ...(cash ? { paymentStatus: 'paid' as const } : {}) })
      .where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.delivered', 'order', order.number, { at: at.toISOString(), ...(cash && amount ? { cashCollected: amount, collectedAs: how } : {}) })
    const to = await recipientOf(order, tx)
    // The window promised with the order (orderReturnDays: the starting one for an order placed before it was kept).
    const closes = endOfDay(addDays(at, orderReturnDays(order)))
    const told = await sendOrderDelivered(
      {
        ...to,
        deliveredOn: formatWeekdayDate(at),
        returnUntil: closes > now ? formatWeekdayDate(closes) : null,
        hasAccount: returnsFromAccount(order),
        returns: returnsOf(order, await tx.select({ noReturns: orderLines.noReturns, exchangeOnly: orderLines.exchangeOnly }).from(orderLines).where(eq(orderLines.orderId, order.id))),
      },
      tx,
    )
    return {
      ok: true,
      message: `Order ${order.number} marked as delivered${cash && amount ? `, and ${formatINR(amount)} collected ${collectedPhrase(how)}` : ''}.${closes > now ? '' : ` Its return window closed on ${formatDate(closes, now)}.`}${told ? ` ${await toldAfter(to)}` : ''}`,
    }
  })
}

/* ───────────────────────── Cancel ───────────────────────── */

const cancelSchema = z.object({
  number: orderNumber,
  reason: z.enum(CANCEL_REASONS.map((r) => r.value) as [CancelReason, ...CancelReason[]], { message: 'Choose a reason.' }),
  note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  /** The items the page listed (itemsSeen). */
  seen: seenField,
  /** The order's lines whose items go back into stock ("12,13"); left out, all of them unless they are unavailable or lost. */
  restock: z
    .string()
    .regex(/^(\d{1,9}(,\d{1,9})*)?$/, 'Please reload the page.')
    .transform((ids) => ids.split(',').filter(Boolean).map(Number))
    .optional(),
})

export interface CancelOutcome {
  /** Pieces put back into stock. */
  restocked: number
  /** What is waiting to be paid back (0 when nothing was paid). */
  refund: Paise
  /** Customers told a size is back in stock. */
  notified: number
}

/**
 * Cancel an order before the courier has it, or once its parcel is back with us or lost. The items staff tick go back into stock (sizes that
 * come back send their Notify me messages); one that cannot be sold, damaged or not on the shelf,
 * stays out, so the shop does not sell it again. Open payment attempts are closed, and money taken is recorded as
 * a refund to pay, back the way the customer paid. The customer is told why, and about the
 * refund. Needs orders.cancel (owners and managers).
 */
export async function cancelOrder(actor: Actor, raw: unknown): Promise<AdminResult<Partial<CancelOutcome>>> {
  const no = denied(actor, 'orders.cancel')
  if (no) return no
  const parsed = cancelSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data

  return transact(async (tx): Promise<AdminResult<Partial<CancelOutcome>>> => {
    const order = await lockOrder(tx, input.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    if (order.status === 'cancelled') return refused(`Order ${order.number} is already cancelled.`)
    if (order.status === 'pending_payment') return refused(`Order ${order.number} is awaiting payment. It is cancelled automatically if payment is not received in time. You can release its items on the Overview.`)
    if (!canCancelOrder(order.status)) {
      return refused(`${orderIs(order)}, so it can no longer be cancelled. Once it is delivered, the customer can return it.`)
    }
    // An item added by a change of size since is not on the list staff ticked, so it would never go back into stock.
    if (input.seen !== undefined && input.seen !== itemsSeen(await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id)))) return changedSince(tx, actor, order, ITEM_STEPS)
    return closeOrder(tx, actor, order, input)
  })
}

/**
 * Closes a locked order inside the caller's transaction: its items back into stock as asked, its open
 * payments closed, a refund recorded for what was paid, its history and the customer's message. `actor`
 * is null when the customer cancels it online (src/server/cancel-online.ts).
 */
export async function closeOrder(
  tx: Tx,
  actor: Actor | null,
  order: OrderRow,
  input: { reason: CancelReason; note?: string; restock?: readonly number[] },
): Promise<AdminResult<CancelOutcome>> {
  // The items back on sale, sizes in variant order (as the order engine takes them).
  const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.variantId))
  let restocked = 0
  const back: number[] = []
  const goesBack = ({ id }: { id: number }) => (input.restock ? input.restock.includes(id) : input.reason !== 'unavailable' && input.reason !== 'lost')
  for (const line of lines) {
    if (!line.variantId || !goesBack(line)) continue
    const moved = await moveStock(tx, {
      variantId: line.variantId,
      delta: line.quantity,
      reason: 'order_cancelled',
      orderId: order.id,
      staffId: actor?.id ?? null,
      note: cancelReasonLabel(input.reason),
    })
    if (!moved.ok) continue
    restocked += line.quantity
    if (moved.backInStock) back.push(line.variantId)
  }
  const notified = await notifyBackInStock(tx, back)

  await tx
    .update(payments)
    .set({ status: 'cancelled', failureReason: 'Order cancelled' })
    .where(and(eq(payments.orderId, order.id), inArray(payments.status, ['created', 'pending'])))
  await tx.update(orders).set({ status: 'cancelled', paymentDueBy: null, heldAt: null, holdReason: null }).where(eq(orders.id, order.id))

  // Money taken goes back: one refund to pay for each payment with something left on it.
  const state = await refundState(tx, order.id)
  let refund = 0
  const made: RefundDestinationInput[] = []
  let refundId: string | null = null
  for (const payment of state.summary.payments) {
    if (payment.refundable <= 0) continue
    const row = state.payments.find((p) => p.id === payment.id)!
    if (row.method === 'cod') continue
    const recorded = await recordRefund(tx, actor, order, {
      method: 'original',
      amount: payment.refundable,
      reason: payment.refundDue ? 'refund_due' : 'cancelled',
      payee: null,
      paymentId: payment.id,
    })
    if (!recorded.ok) throw new Refusal(recorded)
    refund += payment.refundable
    if (!payment.refundDue) refundId ??= recorded.refund.id
    made.push({ method: 'original', paidBy: row.method, cardLast4: row.cardLast4, upiId: row.upiId })
  }
  // Nothing more to record, but a refund recorded before it still to be paid: that is the one to tell of.
  const due = refund || state.summary.pending
  const earlier = refund ? [] : state.refunds.filter((r) => r.status === 'pending')
  for (const { method, payee, paymentId } of earlier) {
    const paid = state.payments.find((p) => p.id === paymentId)
    made.push({ method, payee, paidBy: paid?.method, cardLast4: paid?.cardLast4, upiId: paid?.upiId })
  }

  // An order already packed has its GST invoice: a credit note takes back all that is left of it.
  const creditNote = await creditCancelled(tx, order.id, refundId)

  await recordAction(tx, actor, 'order.cancelled', 'order', order.number, {
    from: order.status,
    reason: input.reason,
    ...(input.note ? { note: input.note } : {}),
    restocked,
    // It waited for them until now: they are neither in a parcel nor back with us in one.
    ...(canCancelOrder(order.status) && (await parcelOf(tx, order)) !== 'back' ? notPutBack(lines.filter((line) => !goesBack(line))) : {}),
    ...(refund ? { refund } : {}),
    ...(creditNote ? { creditNote } : {}),
    ...(notified ? { notified } : {}),
  })
  const to = await recipientOf(order, tx)
  await sendOrderCancelled({ ...to, reason: input.reason, refund: due ? { amount: due, ...refundRoutes(made)! } : null, refunded: state.summary.processed }, tx)
  const items = restocked ? ` and ${countLabel(restocked, 'item')} returned to stock` : ', with nothing returned to stock'
  return {
    ok: true,
    restocked,
    refund: due,
    notified,
    message: `Order ${order.number} cancelled${items}.${due ? ` A refund of ${formatINR(due)} is due. Pay it under Payment and refunds.` : ''} ${await toldAfter(to)}`,
  }
}

const releaseSchema = z.object({ number: orderNumber })

/**
 * Release the items of an order still waiting for its payment, before its time runs out or when the
 * scheduled job has not yet: the order is cancelled, its pieces go back on sale (Notify me answered)
 * and its open payment closed; money that arrives later is marked as a refund due (applyPaymentOutcome).
 * Needs orders.cancel (owners and managers).
 */
export async function releaseUnpaidOrder(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.cancel')
  if (no) return no
  const parsed = releaseSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, parsed.data.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    const restocked = await releaseWithin(tx, order.id, 'expired')
    if (!restocked) return refused(`Order ${order.number} is no longer awaiting payment. Please reload the page.`)
    const notified = await notifyBackInStock(tx, restocked)
    await recordAction(tx, actor, 'order.released', 'order', order.number, notified ? { notified } : {})
    return { ok: true, message: `Order ${order.number} cancelled and its items returned to stock.${notified ? ` ${queuedMessages(notified)}.` : ''}` }
  })
}

/* ───────────────────────── Notes ───────────────────────── */

const noteSchema = z.object({
  number: orderNumber,
  body: z.string().trim().min(1, 'Enter a note.').max(1000, 'Use 1,000 characters or fewer.'),
})

/** Add note: an internal note on the order, never shown to the customer. Needs orders.note. */
export async function addOrderNote(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.note')
  if (no) return no
  const parsed = noteSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transactOnce(raw, parsed.data, async (tx): Promise<AdminResult> => {
    const [order] = await tx.select({ id: orders.id, number: orders.number }).from(orders).where(eq(orders.number, parsed.data.number))
    if (!order) return refused(ORDER_NOT_FOUND)
    const [note] = await tx.insert(orderNotes).values({ orderId: order.id, staffId: actor.id, body: parsed.data.body }).returning({ id: orderNotes.id })
    await recordAction(tx, actor, 'order.note_added', 'order', order.number, { note: note!.id })
    return { ok: true, message: 'Note added.' }
  })
}
