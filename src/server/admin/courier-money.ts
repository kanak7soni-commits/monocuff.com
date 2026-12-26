import 'server-only'

import { and, asc, count, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { countLabel } from '@/lib/admin-format'
import { istDateValue, istDayStart } from '@/lib/admin-orders'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { OWN_DELIVERY } from '@/lib/courier'
import { isOrderNumber } from '@/lib/ids'
import { formatINR, type Paise } from '@/lib/money'
import type { CollectedAs } from '@/lib/office-orders'
import { db } from '../db/client'
import { courierPayments, orders, payments, shipments, staff as staffTable } from '../db/schema'
import { recordActions } from './audit'
import { denied, fieldProblem, reasonField } from './order-step'
import type { Actor } from './refunds'
import { Refusal, transact } from './tx'

/*
 * Cash on delivery money: what a courier has collected at the door and not yet paid to the shop, and
 * the courier's payments that bring it in. How an order was collected is recorded with its delivery
 * (markDelivered). Money paid to the shop's own UPI, and collected by the shop's own delivery, is with
 * the shop at once; a delivery recorded before this was kept is left out, as nobody knows.
 */

const HELD_BY_COURIER = ['cash', 'upi'] as const satisfies readonly CollectedAs[]

/** SQL, for a query on `orders`: a courier collected this order's cash and has not paid it to the shop yet. */
export function courierHoldsCash(): SQL {
  return sql`exists (select 1 from ${payments} cp join ${shipments} cs on cs.order_id = cp.order_id where cp.order_id = "orders"."id" and cp.method = 'cod' and cp.status = 'captured' and cp.collected_as in ('cash', 'upi') and cp.amount > 0 and cp.courier_payment_id is null and cs.carrier <> ${OWN_DELIVERY})`
}

export interface CourierCashOrder {
  number: string
  customer: string
  deliveredAt: Date | null
  collectedAs: CollectedAs
  amount: Paise
}

/** The cash each courier still has, oldest delivery first: one group for each courier. */
export async function cashWithCouriers(): Promise<{ carrier: string; amount: Paise; orders: CourierCashOrder[] }[]> {
  const rows = await db
    .select({
      number: orders.number,
      address: orders.shippingAddress,
      carrier: shipments.carrier,
      events: shipments.events,
      collectedAs: payments.collectedAs,
      amount: payments.amount,
    })
    .from(orders)
    .innerJoin(shipments, eq(shipments.orderId, orders.id))
    .innerJoin(payments, and(eq(payments.orderId, orders.id), eq(payments.method, 'cod'), eq(payments.status, 'captured')))
    .where(courierHoldsCash())
    .orderBy(asc(orders.placedAt))
  const groups = new Map<string, CourierCashOrder[]>()
  for (const row of rows) {
    const scan = row.events.findLast((e) => e.label === 'Delivered')
    const list = groups.get(row.carrier) ?? []
    list.push({ number: row.number, customer: row.address.fullName, deliveredAt: scan ? new Date(scan.at) : null, collectedAs: row.collectedAs!, amount: row.amount })
    groups.set(row.carrier, list)
  }
  return [...groups]
    .map(([carrier, list]) => ({
      carrier,
      amount: list.reduce((t, o) => t + o.amount, 0),
      orders: list.sort((a, b) => (a.deliveredAt?.getTime() ?? 0) - (b.deliveredAt?.getTime() ?? 0)),
    }))
    .sort((a, b) => a.carrier.localeCompare(b.carrier, 'en-IN'))
}

const referenceField = z
  .string()
  .trim()
  .min(3, 'Enter the payment reference (UTR).')
  .max(64, 'Enter a reference of up to 64 characters.')
  .regex(/^[\w./-]+$/, 'Enter the reference as issued, using letters, digits, hyphens and slashes.')

/** The most orders one payment is recorded for at a time: a courier who collects cash pays for hundreds together. */
const MOST_ORDERS = 5000

/** The largest payment a record holds (`courier_payments.amount`, a whole number of paise), in round figures. */
const LARGEST_PAYMENT: Paise = 2_14_00_000_00

const paymentSchema = z.object({
  carrier: z.string().trim().min(1).max(80),
  paidOn: z
    .string()
    .trim()
    .refine((v) => istDayStart(v) !== null, 'Enter the date of the payment, for example 31 October.'),
  reference: referenceField,
  /** The numbers of the orders it covers: "SF-0401,SF-0402". */
  orders: z
    .string()
    .transform((v) => [...new Set(v.split(',').filter(Boolean))])
    .refine((v) => v.length > 0, 'Tick the orders this payment covers.')
    .refine((v) => v.every(isOrderNumber), 'Please reload the page.')
    .refine((v) => v.length <= MOST_ORDERS, `Tick up to ${MOST_ORDERS.toLocaleString('en-IN')} orders at a time. A payment for more is recorded in parts, each with the same reference.`),
})

/** Record the courier's payment: the transfer's date and reference, and the orders whose cash it brings. Needs orders.edit. */
export async function recordCourierPayment(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.edit')
  if (no) return no
  const parsed = paymentSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  if (input.paidOn > istDateValue(now)) return fieldProblem('paidOn', 'The date cannot be in the future.')
  return transact(async (tx): Promise<AdminResult> => {
    // The orders first, in one order for everyone, so two people recording at once cannot count an order twice.
    const locked = await tx.select({ id: orders.id, number: orders.number }).from(orders).where(inArray(orders.number, input.orders)).orderBy(asc(orders.number)).for('update')
    const rows = await tx
      .select({ orderId: orders.id, number: orders.number, paymentId: payments.id, amount: payments.amount })
      .from(orders)
      .innerJoin(shipments, and(eq(shipments.orderId, orders.id), eq(shipments.carrier, input.carrier)))
      .innerJoin(payments, and(eq(payments.orderId, orders.id), eq(payments.method, 'cod'), inArray(payments.collectedAs, [...HELD_BY_COURIER]), isNull(payments.courierPaymentId)))
      .where(and(inArray(orders.number, input.orders), courierHoldsCash()))
    if (locked.length !== input.orders.length || rows.length !== input.orders.length) {
      return refused('One of these orders is already covered by another payment. Please reload the page.')
    }
    const amount = rows.reduce((t, r) => t + r.amount, 0)
    if (amount > LARGEST_PAYMENT) return refused(`One record holds a payment of up to ${formatINR(LARGEST_PAYMENT)}. Tick fewer orders, and record the payment in parts, each with the same reference.`)
    const [payment] = await tx
      .insert(courierPayments)
      .values({ carrier: input.carrier, paidOn: input.paidOn, reference: input.reference, amount, staffId: actor.id })
      .returning({ id: courierPayments.id })
    const covered = await tx
      .update(payments)
      .set({ courierPaymentId: payment!.id })
      .where(and(inArray(payments.id, rows.map((r) => r.paymentId)), isNull(payments.courierPaymentId)))
      .returning({ id: payments.id })
    if (covered.length !== rows.length) throw new Refusal(refused('One of these orders is already covered by another payment. Please reload the page.'))
    const { carrier, reference, paidOn } = input
    await recordActions(tx, actor, 'order.courier_paid', 'order', rows.map((row) => ({ entityId: row.number, detail: { amount: row.amount, carrier, reference, paidOn } })))
    return { ok: true, message: `Payment of ${formatINR(amount)} from ${input.carrier} recorded for ${countLabel(rows.length, 'order')}.` }
  })
}

const removeSchema = z.object({ id: z.coerce.number().int().positive(), reason: reasonField })

/** Remove a courier's payment recorded by mistake: its orders are waiting for their cash again. Needs orders.edit. */
export async function removeCourierPayment(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.edit')
  if (no) return no
  const parsed = removeSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { id, reason } = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const [payment] = await tx.select().from(courierPayments).where(eq(courierPayments.id, id)).for('update')
    if (!payment) return refused('This payment has already been removed. Please reload the page.')
    const rows = await tx.select({ number: orders.number, amount: payments.amount }).from(payments).innerJoin(orders, eq(orders.id, payments.orderId)).where(eq(payments.courierPaymentId, id))
    // Its orders are waiting again (the payment's row lets go of them, on delete set null).
    await tx.delete(courierPayments).where(eq(courierPayments.id, id))
    const { carrier, reference } = payment
    await recordActions(tx, actor, 'order.courier_payment_removed', 'order', rows.map((row) => ({ entityId: row.number, detail: { amount: row.amount, carrier, reference, reason } })))
    return { ok: true, message: `Payment ${payment.reference} removed. ${countLabel(rows.length, 'order')} ${rows.length === 1 ? 'is' : 'are'} awaiting the courier’s payment again.` }
  })
}

export interface CourierPaymentRow {
  id: number
  carrier: string
  paidOn: string
  reference: string
  amount: Paise
  orders: number
  staffName: string
}

export const COURIER_PAYMENT_PAGE = 25

/** The couriers' payments recorded, newest first. */
export async function listCourierPayments(page = 1): Promise<{ rows: CourierPaymentRow[]; total: number }> {
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        id: courierPayments.id,
        carrier: courierPayments.carrier,
        paidOn: courierPayments.paidOn,
        reference: courierPayments.reference,
        amount: courierPayments.amount,
        orders: sql<number>`(select count(*) from ${payments} p where p.courier_payment_id = "courier_payments"."id")::int`,
        staffName: staffTable.name,
      })
      .from(courierPayments)
      .innerJoin(staffTable, eq(staffTable.id, courierPayments.staffId))
      .orderBy(desc(courierPayments.paidOn), desc(courierPayments.id))
      .limit(COURIER_PAYMENT_PAGE)
      .offset((page - 1) * COURIER_PAYMENT_PAGE),
    db.select({ total: count() }).from(courierPayments),
  ])
  return { rows: rows.map((r) => ({ ...r, orders: Number(r.orders) })), total: counted?.total ?? 0 }
}
