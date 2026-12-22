import 'server-only'

import { randomInt } from 'node:crypto'
import { and, asc, count, desc, eq, gte, ilike, inArray, like, lt, ne, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import {
  canCancelOrder,
  CANCEL_REASONS,
  cancelReasonLabel,
  canMarkDelivered,
  carriers,
  daysBetween,
  isAwb,
  istDateTime,
  istDateValue,
  istDayStart,
  likePattern,
  normaliseAwb,
  orderNumberFromSearch,
  orderStands,
  TRACKING_KINDS,
  type CancelReason,
} from '@/lib/admin-orders'
import { countLabel } from '@/lib/admin-format'
import { pageWindow, type SortState } from '@/lib/admin-query'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { courierInSentence, OWN_DELIVERY, parcelCourier } from '@/lib/courier'
import { addDays, formatFullDate, formatWeekdayDate } from '@/lib/dates'
import { isOrderNumber } from '@/lib/ids'
import { invoiceNumber, isInterState, orderReturnDays, orderSeller } from '@/lib/invoice'
import { formatINR, type Paise } from '@/lib/money'
import { arrivalDate, arrivalLabel } from '@/lib/order-summary'
import { listed } from '@/lib/pay-methods'
import { noReturnsIn, refundDestination, refundSummary, type RefundSummary } from '@/lib/refunds'
import { stateByCode } from '@/lib/states'
import { invoiceRows, orderFees } from '@/lib/tax-invoice'
import { db, type Tx } from '../db/client'
import {
  orderLines,
  orderNotes,
  orders,
  payments,
  returns,
  shipments,
  staffActions,
  staff as staffTable,
  users,
  variants,
  type PaymentEvent,
  type TrackingEvent,
} from '../db/schema'
import {
  sendDeliveryDateChanged,
  sendOrderCancelled,
  sendOrderDelivered,
  sendOrderDispatched,
  sendOutForDelivery,
  type InvoiceForMessage,
  type OrderRecipient,
} from '../messages'
import { getSettings } from '../site'
import { moveStock } from '../stock-movements'
import { queuedMessages } from '../back-in-stock'
import { releaseWithin } from '../unpaid-orders'
import { listActions, recordAction, type AuditEntry } from './audit'
import { can, type Permission } from './permissions'
import { listRefunds, paymentRefundDue, paymentTook, recordRefund, refundOwedCondition, refundState, type Actor, type RefundView } from './refunds'
import { refusalFor } from './session'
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

type OrderRow = typeof orders.$inferSelect
type OrderStatus = OrderRow['status']
type PaymentStatus = OrderRow['paymentStatus']

/* ───────────────────────── The list ───────────────────────── */

export const ORDER_PAGE_SIZE = 50
export const ORDER_SORTS = ['placed', 'total'] as const
export type OrderSort = (typeof ORDER_SORTS)[number]
export const ORDER_STATUSES = orders.status.enumValues
/** The payment filter: the order's payment status, or money owed back (`refund_due`). */
export const PAYMENT_FILTERS = [...orders.paymentStatus.enumValues, 'refund_due'] as const
export type PaymentFilter = (typeof PAYMENT_FILTERS)[number]

export interface OrderFilter {
  /** Order number, customer name, mobile number or email address. */
  q?: string
  status?: OrderStatus
  payment?: PaymentFilter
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
}

const placedAt = sql<Date>`coalesce(${orders.placedAt}, ${orders.createdAt})`

function listConditions(filter: OrderFilter): SQL | undefined {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    const number = orderNumberFromSearch(q)
    const digits = q.replace(/\D/g, '')
    const match = [
      ilike(orders.number, likePattern(q)),
      ilike(orders.email, likePattern(q)),
      sql`${orders.shippingAddress}->>'fullName' ilike ${likePattern(q)}`,
    ]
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
  if (filter.payment === 'refund_due') where.push(refundOwedCondition())
  else if (filter.payment) where.push(eq(orders.paymentStatus, filter.payment))
  const from = istDayStart(filter.from)
  const to = istDayStart(filter.to)
  // As ISO text: `placedAt` is an SQL expression, so the driver is not told to encode a Date here.
  if (from) where.push(gte(placedAt, from.toISOString()))
  if (to) where.push(lt(placedAt, addDays(to, 1).toISOString()))
  return where.length ? and(...where) : undefined
}

/** One page of orders, newest first unless sorted otherwise, and how many match in all. */
export async function listOrders(filter: OrderFilter = {}): Promise<{ rows: OrderListRow[]; total: number }> {
  const where = listConditions(filter)
  const sort = filter.sort ?? { key: 'placed', dir: 'desc' }
  const column = sort.key === 'total' ? orders.total : placedAt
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
        items: sql<number>`(select coalesce(sum(ol.quantity), 0) from order_lines ol where ol.order_id = "orders"."id")::int`,
        refundOwed: sql<boolean>`${refundOwedCondition()}`,
      })
      .from(orders)
      .where(where)
      .orderBy(sort.dir === 'asc' ? asc(column) : desc(column), desc(orders.number))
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
      items: Number(r.items),
      refundOwed: Boolean(r.refundOwed),
    })),
    total: counted?.total ?? 0,
  }
}

/** How many orders wait at each step, for the shortcuts above the list. */
export async function orderQueueCounts(): Promise<{ confirmed: number; packed: number; shipped: number; outForDelivery: number; refundOwed: number }> {
  const [byStatus, [owed]] = await Promise.all([
    db
      .select({ status: orders.status, n: count() })
      .from(orders)
      .where(inArray(orders.status, ['confirmed', 'packed', 'shipped', 'out_for_delivery']))
      .groupBy(orders.status),
    db.select({ n: count() }).from(orders).where(refundOwedCondition()),
  ])
  const of = (status: OrderStatus) => byStatus.find((r) => r.status === status)?.n ?? 0
  return { confirmed: of('confirmed'), packed: of('packed'), shipped: of('shipped'), outForDelivery: of('out_for_delivery'), refundOwed: owed?.n ?? 0 }
}

/* ───────────────────────── One order ───────────────────────── */

export interface OrderNoteView {
  id: number
  body: string
  createdAt: Date
  staffName: string
}

export interface OrderReturnSummary {
  id: string
  number: string
  status: (typeof returns.$inferSelect)['status']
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
  /** What was paid, refunded and can still be refunded. */
  money: RefundSummary
  notes: OrderNoteView[]
  history: AuditEntry[]
  /** The customer's account, when the order was placed signed in. */
  account: { id: string; name: string | null; email: string | null; mobile: string | null; orders: number } | null
  /** Each line's SKU, by variant id, while the size is still in the catalogue (for packing). */
  skus: Record<number, string>
}

/** Everything the order's page shows, or null for an unknown number. */
export async function getOrderDetail(number: string): Promise<OrderDetail | null> {
  if (!isOrderNumber(number)) return null
  const [order] = await db.select().from(orders).where(eq(orders.number, number)).limit(1)
  if (!order) return null
  const [lines, paymentRows, [shipment], returnRows, refundRows, noteRows, history, account] = await Promise.all([
    db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id)),
    db.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(asc(payments.createdAt)),
    db.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1),
    db
      .select({
        id: returns.id,
        number: returns.number,
        status: returns.status,
        resolution: returns.resolution,
        refundAmount: returns.refundAmount,
        createdAt: returns.createdAt,
        items: sql<number>`(select coalesce(sum(rl.quantity), 0) from return_lines rl where rl.return_id = "returns"."id")::int`,
      })
      .from(returns)
      .where(eq(returns.orderId, order.id))
      .orderBy(desc(returns.createdAt)),
    listRefunds(order.id),
    db
      .select({ id: orderNotes.id, body: orderNotes.body, createdAt: orderNotes.createdAt, staffName: staffTable.name })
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
            orders: sql<number>`(select count(*) from orders o where o.user_id = "users"."id" and o.placed_at is not null)::int`,
          })
          .from(users)
          .where(eq(users.id, order.userId))
          .limit(1)
          .then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
  ])
  const money = refundSummary(
    paymentRows.map((p) => ({ id: p.id, amount: p.amount, method: p.method, taken: paymentTook(p), refundDue: paymentRefundDue(p) })),
    refundRows.map((r) => ({ paymentId: r.paymentId, amount: r.amount, status: r.status })),
  )
  const variantIds = lines.map((l) => l.variantId).filter((id): id is number => id !== null)
  const skuRows = variantIds.length ? await db.select({ id: variants.id, sku: variants.sku }).from(variants).where(inArray(variants.id, variantIds)) : []
  return {
    order,
    skus: Object.fromEntries(skuRows.map((r) => [r.id, r.sku])),
    lines,
    payments: paymentRows,
    shipment: shipment ?? null,
    returns: returnRows.map((r) => ({ ...r, items: Number(r.items) })),
    refunds: refundRows,
    money,
    notes: noteRows,
    history,
    account: account ? { ...account, orders: Number(account.orders) } : null,
  }
}

/* ───────────────────────── Shared pieces of the steps ───────────────────────── */

const orderNumber = z.string().trim().refine(isOrderNumber, 'This order could not be found. Please reload the page.')

/** The permission check every step starts with, as a refusal to return. */
function denied(actor: Actor, permission: Permission): AdminResult | null {
  return can(actor.role, permission) ? null : refused(refusalFor(permission))
}

async function lockOrder(tx: Tx, number: string): Promise<OrderRow | null> {
  const [order] = await tx.select().from(orders).where(eq(orders.number, number)).for('update')
  return order ?? null
}

/** "Order SF-0421 has been delivered", for refusals. */
function orderIs(order: OrderRow): string {
  return `Order ${order.number} ${orderStands(order.status)}`
}

/** Updates go by email, and by WhatsApp when the customer chose it for this order or for their account, otherwise by SMS. */
async function recipientOf(order: OrderRow, tx: Tx | typeof db = db): Promise<OrderRecipient> {
  let whatsapp = order.whatsappUpdates
  if (!whatsapp && order.userId) {
    const [user] = await tx.select({ consent: users.marketingWhatsappConsentAt }).from(users).where(eq(users.id, order.userId)).limit(1)
    whatsapp = Boolean(user?.consent)
  }
  return { email: order.email, mobile: order.mobile, whatsapp, orderNumber: order.number }
}

/** A time typed by staff (IST), or now; refused when it is in the future or before `notBefore`. */
function stampFrom(raw: string | undefined, now: Date, notBefore: Date | null, field: string): { ok: true; at: Date } | { ok: false; result: AdminResult } {
  if (!raw) return { ok: true, at: now }
  const at = istDateTime(raw)
  if (!at) return { ok: false, result: { ok: false, message: 'Please check the details.', fieldErrors: { [field]: 'Enter the date and time, for example 29 October at 2:15 pm.' } } }
  // A few minutes' grace for a clock that runs a little fast.
  if (at.getTime() > now.getTime() + 5 * 60_000) {
    return { ok: false, result: { ok: false, message: 'Please check the details.', fieldErrors: { [field]: 'The time cannot be in the future.' } } }
  }
  if (notBefore && at.getTime() < notBefore.getTime() - 60_000) {
    return {
      ok: false,
      result: { ok: false, message: 'Please check the details.', fieldErrors: { [field]: `Enter a time after ${formatWeekdayDate(notBefore)}, when the parcel was handed to the courier.` } },
    }
  }
  return { ok: true, at }
}

/** A delivery date typed by staff (checkArrival says how far ahead it may be). */
const arrivalField = z
  .string()
  .trim()
  .refine((v) => istDayStart(v) !== null, 'Enter the delivery date, for example 31 October.')

/** The most days staff may put a delivery date ahead: after today, or after the date the customer was given when that is later. */
const ARRIVAL_DAYS = 30

/** Why a delivery date typed by staff cannot be saved for an order due on `estimated` ("2026-10-29"), or null when it can. */
function checkArrival(value: string, now: Date, estimated: string, field = 'arrives'): AdminResult | null {
  const wrong = (message: string): AdminResult => ({ ok: false, message: 'Please check the details.', fieldErrors: { [field]: message } })
  const today = istDateValue(now)
  if (daysBetween(today, value) < 0) return wrong('The delivery date cannot be in the past.')
  const toCome = daysBetween(today, estimated) > 0
  const from = toCome ? estimated : today
  if (daysBetween(from, value) <= ARRIVAL_DAYS) return null
  return wrong(toCome ? `Enter a date no later than ${formatWeekdayDate(addDays(arrivalDate(from), ARRIVAL_DAYS))}.` : `Enter a date within the next ${ARRIVAL_DAYS} days.`)
}

/** When the courier collected the parcel: the "Dispatched with…" scan ("Shipped with…" in orders sent before the wording changed). */
function shippedAt(shipment: { events: readonly TrackingEvent[]; createdAt: Date }): Date {
  const scan = shipment.events.find((e) => /^(Dispatched|Shipped)\b/.test(e.label))
  return scan ? new Date(scan.at) : shipment.createdAt
}

/* ───────────────────────── Mark packed ───────────────────────── */

const packSchema = z.object({ number: orderNumber })

/** Mark packed: a confirmed order is packed and waits for the courier. Needs orders.fulfil. */
export async function markPacked(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = packSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, parsed.data.number)
    if (!order) return refused('This order could not be found. Please reload the page.')
    if (order.status === 'packed') return refused(`Order ${order.number} is already packed.`)
    if (order.status !== 'confirmed') return refused(`${orderIs(order)}, so it cannot be packed.`)
    // updated_at says when it was packed, for the customer's tracking (timelineFor's packedAt).
    await tx.update(orders).set({ status: 'packed', updatedAt: new Date() }).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.packed', 'order', order.number)
    return { ok: true, message: `Order ${order.number} marked as packed.` }
  })
}

/* ───────────────────────── Mark shipped ───────────────────────── */

const shipSchema = z.object({
  number: orderNumber,
  // One of the couriers that are on (Settings, Delivery), or the shop's own delivery: checked in shipOrder.
  carrier: z.string().trim().min(1, 'Choose the courier.'),
  // The shop's own delivery needs no tracking number; a courier's does.
  awb: z.string().trim().max(60).optional().transform((v) => normaliseAwb(v ?? '')),
  arrives: arrivalField,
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

/** The GST tax invoice's facts for the dispatch email (the same rows as the printed invoice). */
function invoiceFor(order: OrderRow, lines: readonly (typeof orderLines.$inferSelect)[]): InvoiceForMessage {
  // The seller kept with the order: a GSTIN changed since applies to new orders only.
  const seller = orderSeller(order)
  const interState = isInterState(order, seller)
  const { rows, totals } = invoiceRows({
    lines: lines.map((l) => ({
      description: l.name,
      detail: `${l.colourName}, ${l.sizeLabel.charAt(0).toLowerCase()}${l.sizeLabel.slice(1)}`,
      hsn: l.hsn,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: l.discount,
      taxable: l.taxable,
      tax: l.tax,
      gstRate: l.gstRate,
    })),
    fees: orderFees(order),
    interState,
    cgst: order.cgst,
  })
  const billing = order.billingAddress ?? order.shippingAddress
  const placed = order.placedAt ?? order.createdAt
  return {
    number: invoiceNumber(order.number, placed),
    date: formatFullDate(placed),
    billedTo: `${billing.fullName}, ${billing.city}, ${billing.stateName}`,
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
 * GST tax invoice. Needs orders.fulfil.
 */
export async function shipOrder(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = shipSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const settings = await getSettings()
  const { couriers, deliveryCode: codes } = settings.delivery
  const awb = input.carrier === OWN_DELIVERY ? null : input.awb
  if (!carriers(couriers).includes(input.carrier)) return { ok: false, message: 'Please check the details.', fieldErrors: { carrier: 'Choose the courier.' } }
  // The courier's tracking page as it is now, kept with the parcel: its link stays when the courier is renamed or removed.
  const trackingAddress = couriers.find((c) => c.name === input.carrier)?.trackingUrl || null

  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, input.number)
    if (!order) return refused('This order could not be found. Please reload the page.')
    if (order.status === 'confirmed') return refused(`Order ${order.number} has not been packed yet. Mark it as packed first.`)
    if (order.status !== 'packed') return refused(`${orderIs(order)}, so it cannot be marked as dispatched.`)
    const wrong = checkArrival(input.arrives, now, order.estimatedDelivery)
    if (wrong) return wrong
    const [existing] = await tx.select({ id: shipments.id }).from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
    if (existing) return refused(`Order ${order.number} has already been dispatched. Please reload the page.`)
    const [taken] = awb
      ? await tx
          .select({ number: orders.number })
          .from(shipments)
          .innerJoin(orders, eq(orders.id, shipments.orderId))
          .where(and(eq(shipments.awb, awb), ne(shipments.orderId, order.id)))
          .limit(1)
      : []
    if (taken) return { ok: false, message: 'Please check the details.', fieldErrors: { awb: `This AWB is already used for order ${taken.number}. Please check the label.` } }

    const [packed] = (await listActionsWithin(tx, order.number, 'order.packed')).slice(-1)
    const deliveryCode = codes === 'shop' ? String(randomInt(1000, 10_000)) : codes === 'courier' ? input.code : null
    const events: TrackingEvent[] = [
      { at: (packed ?? now).toISOString(), label: 'Packed' },
      { at: now.toISOString(), label: `Dispatched with ${courierInSentence(input.carrier)}` },
    ]
    try {
      await tx.insert(shipments).values({ orderId: order.id, carrier: input.carrier, awb, trackingAddress, deliveryCode, events })
    } catch (error) {
      // Another order was shipped with this AWB a moment ago (shipments_carrier_awb_unique).
      if (isUniqueViolation(error)) {
        throw new Refusal({ ok: false, message: 'Please check the details.', fieldErrors: { awb: 'This AWB is already used for another order. Please check the label.' } })
      }
      throw error
    }
    const moved = input.arrives !== order.estimatedDelivery
    await tx.update(orders).set({ status: 'shipped', estimatedDelivery: input.arrives }).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.shipped', 'order', order.number, {
      carrier: input.carrier,
      ...(awb ? { awb } : {}),
      arrives: input.arrives,
      ...(moved ? { estimateWas: order.estimatedDelivery } : {}),
    })
    const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id))
    await sendOrderDispatched(
      {
        ...(await recipientOf(order, tx)),
        ...parcelCourier({ carrier: input.carrier, awb, trackingAddress }, settings.delivery),
        carrier: input.carrier,
        deliveryCode,
        arrives: arrivalLabel(input.arrives),
        arrivesWas: daysBetween(order.estimatedDelivery, input.arrives) > 0 ? arrivalLabel(order.estimatedDelivery) : null,
        invoice: invoiceFor(order, lines),
        hasAccount: Boolean(order.userId),
      },
      tx,
    )
    const sent = [awb ? 'the tracking number' : null, deliveryCode ? 'the delivery code' : null, 'the GST invoice', daysBetween(order.estimatedDelivery, input.arrives) > 0 ? 'the later delivery date' : null].filter((part) => part !== null)
    return {
      ok: true,
      message: `Order ${order.number} marked as dispatched with ${courierInSentence(input.carrier)}${awb ? `, AWB ${awb}` : ''}. A message to the customer has been queued, with ${listed(sent, 'and')}.`,
    }
  })
}

/** When an audit action happened to an order, oldest first, read inside the caller's transaction. */
async function listActionsWithin(tx: Tx, number: string, action: string): Promise<Date[]> {
  const rows = await tx
    .select({ at: staffActions.createdAt })
    .from(staffActions)
    .where(and(eq(staffActions.entity, 'order'), eq(staffActions.entityId, number), eq(staffActions.action, action)))
    .orderBy(asc(staffActions.createdAt))
  return rows.map((r) => r.at)
}

/* ───────────────────────── Tracking updates ───────────────────────── */

const trackingSchema = z
  .object({
    number: orderNumber,
    kind: z.enum(TRACKING_KINDS.map((k) => k.value) as ['in_transit', 'out_for_delivery'], { message: 'Choose a status.' }),
    place: z.string().trim().max(80, 'Use 80 characters or fewer.').optional(),
    at: z.string().trim().optional(),
    arrives: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || undefined)
      .refine((v) => v === undefined || istDayStart(v) !== null, 'Enter the new delivery date, for example 31 October.'),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'in_transit' && (value.place ?? '').length < 2) {
      ctx.addIssue({ code: 'custom', path: ['place'], message: 'Enter the parcel’s location, for example Bhiwandi sorting centre.' })
    }
  })

/**
 * Add tracking update: the parcel in transit at a place, or out for delivery today (which the
 * customer is told, with their delivery code again when one is used). A new delivery date, when the courier gives one, is
 * saved and the customer told. Needs orders.fulfil.
 */
export async function addTrackingEvent(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = trackingSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const { delivery } = await getSettings()
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, input.number)
    if (!order) return refused('This order could not be found. Please reload the page.')
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
    if (!canMarkDelivered(order.status) || !shipment) return refused(`${orderIs(order)}, so tracking updates cannot be added.`)
    const wrong = input.arrives ? checkArrival(input.arrives, now, order.estimatedDelivery) : null
    if (wrong) return wrong
    const stamp = stampFrom(input.at, now, shippedAt(shipment), 'at')
    if (!stamp.ok) return stamp.result

    const city = order.shippingAddress.city
    const event: TrackingEvent =
      input.kind === 'out_for_delivery'
        ? { at: stamp.at.toISOString(), label: 'Out for delivery', location: input.place || city }
        : { at: stamp.at.toISOString(), label: 'In transit', location: input.place! }
    await tx
      .update(shipments)
      .set({ events: sql`${shipments.events} || ${JSON.stringify([event])}::jsonb` })
      .where(eq(shipments.id, shipment.id))
    // Back in transit (a missed delivery returned to the hub) is shipped again, not out for delivery.
    const status: OrderStatus = input.kind === 'out_for_delivery' ? 'out_for_delivery' : 'shipped'
    const moved = input.arrives && input.arrives !== order.estimatedDelivery ? input.arrives : null
    await tx
      .update(orders)
      .set({ status, ...(moved ? { estimatedDelivery: moved } : {}) })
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
    if (input.kind === 'out_for_delivery') {
      await sendOutForDelivery({ ...to, ...parcelCourier(shipment, delivery), carrier: shipment.carrier, deliveryCode: code }, tx)
    }
    if (moved) {
      await sendDeliveryDateChanged({ ...to, arrives: arrivalLabel(moved), was: arrivalLabel(order.estimatedDelivery), later: daysBetween(order.estimatedDelivery, moved) > 0 }, tx)
    }
    const told = [input.kind === 'out_for_delivery' && code ? 'the delivery code' : null, moved ? 'the new delivery date' : null].filter(Boolean)
    const sent = input.kind === 'out_for_delivery' || moved
    return {
      ok: true,
      message: `Tracking update “${event.label}” added to order ${order.number}.${sent ? ` A message to the customer has been queued${told.length ? `, with ${told.join(' and ')}` : ''}.` : ''}`,
    }
  })
}

/* ───────────────────────── Mark delivered ───────────────────────── */

const deliveredSchema = z.object({ number: orderNumber, at: z.string().trim().optional() })

/**
 * Mark delivered, with the day and time the courier gave. Cash on delivery is then collected, so
 * the order is paid. The customer is told, with the last day to return. Needs orders.fulfil.
 */
export async function markDelivered(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = deliveredSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)

  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, parsed.data.number)
    if (!order) return refused('This order could not be found. Please reload the page.')
    if (order.status === 'delivered') return refused(`Order ${order.number} is already marked as delivered.`)
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
    if (!canMarkDelivered(order.status) || !shipment) return refused(`${orderIs(order)}, so it cannot be marked as delivered.`)
    const stamp = stampFrom(parsed.data.at, now, shippedAt(shipment), 'at')
    if (!stamp.ok) return stamp.result
    const at = stamp.at

    const event: TrackingEvent = { at: at.toISOString(), label: 'Delivered', location: order.shippingAddress.city }
    await tx
      .update(shipments)
      .set({ events: sql`${shipments.events} || ${JSON.stringify([event])}::jsonb` })
      .where(eq(shipments.id, shipment.id))
    let cash = false
    if (order.paymentMethod === 'cod') {
      const collected: PaymentEvent = { at: at.toISOString(), type: 'captured', detail: 'Cash collected on delivery' }
      const paid = await tx
        .update(payments)
        .set({ status: 'captured', events: sql`${payments.events} || ${JSON.stringify([collected])}::jsonb` })
        .where(and(eq(payments.orderId, order.id), eq(payments.method, 'cod'), inArray(payments.status, ['created', 'pending'])))
        .returning({ id: payments.id })
      cash = paid.length > 0
    }
    await tx
      .update(orders)
      .set({ status: 'delivered', ...(cash ? { paymentStatus: 'paid' as const } : {}) })
      .where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.delivered', 'order', order.number, { at: at.toISOString(), ...(cash ? { cashCollected: order.total } : {}) })
    await sendOrderDelivered(
      {
        ...(await recipientOf(order, tx)),
        deliveredOn: formatWeekdayDate(at),
        // The window promised with the order (orderReturnDays: the starting one for an order placed before it was kept).
        returnUntil: formatWeekdayDate(addDays(at, orderReturnDays(order))),
        hasAccount: Boolean(order.userId),
        noReturns: noReturnsIn(await tx.select({ noReturns: orderLines.noReturns }).from(orderLines).where(eq(orderLines.orderId, order.id))),
      },
      tx,
    )
    return {
      ok: true,
      message: `Order ${order.number} marked as delivered${cash ? `, and ${formatINR(order.total)} collected in cash` : ''}. A message to the customer has been queued.`,
    }
  })
}

/* ───────────────────────── Cancel ───────────────────────── */

const cancelSchema = z.object({
  number: orderNumber,
  reason: z.enum(CANCEL_REASONS.map((r) => r.value) as [CancelReason, ...CancelReason[]], { message: 'Choose a reason.' }),
  note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  /** The order's lines whose items go back into stock ("12,13"); left out, all of them unless the reason is that an item is unavailable. */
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
 * Cancel an order before the courier has it. The items staff tick go back into stock (sizes that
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
    if (!order) return refused('This order could not be found. Please reload the page.')
    if (order.status === 'cancelled') return refused(`Order ${order.number} is already cancelled.`)
    if (order.status === 'pending_payment') return refused(`Order ${order.number} is awaiting payment. It is cancelled automatically if payment is not received in time. You can release its items on the Overview.`)
    if (!canCancelOrder(order.status)) {
      return refused(`${orderIs(order)}, so it can no longer be cancelled. Once it is delivered, the customer can return it.`)
    }

    // The items back on sale, sizes in variant order (as the order engine takes them).
    const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.variantId))
    let restocked = 0
    const back: number[] = []
    for (const line of lines) {
      if (!line.variantId || !(input.restock ? input.restock.includes(line.id) : input.reason !== 'unavailable')) continue
      const moved = await moveStock(tx, {
        variantId: line.variantId,
        delta: line.quantity,
        reason: 'order_cancelled',
        orderId: order.id,
        staffId: actor.id,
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
    await tx.update(orders).set({ status: 'cancelled', paymentDueBy: null }).where(eq(orders.id, order.id))

    // Money taken goes back: one refund to pay for each payment with something left on it.
    const state = await refundState(tx, order.id)
    let refund = 0
    let destination: string | null = null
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
      destination ??= refundDestination({ method: 'original', paidBy: row.method, cardLast4: row.cardLast4, upiId: row.upiId })
    }

    await recordAction(tx, actor, 'order.cancelled', 'order', order.number, {
      from: order.status,
      reason: input.reason,
      ...(input.note ? { note: input.note } : {}),
      restocked,
      ...(refund ? { refund } : {}),
      ...(notified ? { notified } : {}),
    })
    await sendOrderCancelled({ ...(await recipientOf(order, tx)), reason: input.reason, refund: refund ? { amount: refund, destination: destination! } : null }, tx)
    const items = restocked ? ` and ${countLabel(restocked, 'item')} returned to stock` : ', with nothing returned to stock'
    return {
      ok: true,
      restocked,
      refund,
      notified,
      message: `Order ${order.number} cancelled${items}.${refund ? ` A refund of ${formatINR(refund)} is due. Pay it under Payment and refunds.` : ''} A message to the customer has been queued.`,
    }
  })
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
    if (!order) return refused('This order could not be found. Please reload the page.')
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
  return transact(async (tx): Promise<AdminResult> => {
    const [order] = await tx.select({ id: orders.id, number: orders.number }).from(orders).where(eq(orders.number, parsed.data.number))
    if (!order) return refused('This order could not be found. Please reload the page.')
    const [note] = await tx.insert(orderNotes).values({ orderId: order.id, staffId: actor.id, body: parsed.data.body }).returning({ id: orderNotes.id })
    await recordAction(tx, actor, 'order.note_added', 'order', order.number, { note: note!.id })
    return { ok: true, message: 'Note added.' }
  })
}

/** True for PostgreSQL's unique-violation error (23505), as thrown by the driver or wrapped by Drizzle. */
function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null
  return e?.code === '23505' || e?.cause?.code === '23505'
}
