import 'server-only'

import { asc, eq, inArray, sql } from 'drizzle-orm'
import { addressInline } from '@/lib/address'
import { arrivalDate, orderDiscountLabel, paymentChoice } from '@/lib/order-summary'
import { istDateValue } from '@/lib/admin-orders'
import { grouped, orderSourceLabel } from '@/lib/office-orders'
import type { OrderCells, ReturnCells } from '@/lib/office-downloads'
import { returnStatus, statusChip } from '@/ui/admin/StatusChip'
import { db } from '../db/client'
import { orderLines, orders, payments, refunds, returnLines, returns, shipments, variants } from '../db/schema'
import { listConditions, listOrder, type OrderFilter } from './orders'
import { paymentTook } from './refunds'
import { listConditions as returnConditions, type ReturnFilter } from './returns'

/** The most rows one file holds: narrow the dates for more. */
export const MOST_IN_A_FILE = 5000

/** Every order a filter finds (not one page of them), for the Orders download. */
export async function exportOrders(filter: OrderFilter): Promise<OrderCells[]> {
  const found = await db
    .select()
    .from(orders)
    .where(listConditions(filter))
    .orderBy(...listOrder(filter.sort))
    .limit(MOST_IN_A_FILE)
  if (!found.length) return []
  const ids = found.map((o) => o.id)
  const [lines, parcels, paid, given] = await Promise.all([
    db.select({ line: orderLines, sku: variants.sku }).from(orderLines).leftJoin(variants, eq(variants.id, orderLines.variantId)).where(inArray(orderLines.orderId, ids)).orderBy(asc(orderLines.id)),
    db.select().from(shipments).where(inArray(shipments.orderId, ids)),
    db.select().from(payments).where(inArray(payments.orderId, ids)),
    db
      .select({ orderId: refunds.orderId, amount: sql<number>`sum(${refunds.amount})::int` })
      .from(refunds)
      .where(sql`${inArray(refunds.orderId, ids)} and ${refunds.status} = 'processed'`)
      .groupBy(refunds.orderId),
  ])
  const linesOf = grouped(lines, (l) => l.line.orderId)
  const parcelOf = new Map(parcels.map((p) => [p.orderId, p]))
  const paymentsOf = grouped(paid, (p) => p.orderId)
  const refundedOf = new Map(given.map((g) => [g.orderId, Number(g.amount)]))
  return found.map((o) => {
    const parcel = parcelOf.get(o.id)
    const delivered = parcel?.events.findLast((e) => e.label === 'Delivered')
    const address = o.shippingAddress
    return {
      number: o.number,
      placedAt: o.placedAt ?? o.createdAt,
      status: statusChip('order', o.status).label,
      source: orderSourceLabel(o.source),
      customer: address.fullName,
      mobile: o.mobile,
      email: o.email,
      address: address.line1 ? addressInline(address) : '',
      city: address.city,
      state: address.stateName,
      pin: address.pin,
      items: (linesOf.get(o.id) ?? []).map(({ line, sku }) => ({ name: line.name, colourName: line.colourName, size: line.size, sku, quantity: line.quantity })),
      subtotal: o.subtotal,
      discount: o.discount,
      discountLabel: orderDiscountLabel(o),
      deliveryFee: o.deliveryFee,
      codFee: o.codFee,
      total: o.total,
      gst: o.taxTotal,
      paymentMethod: o.source === 'replacement' ? 'Free of charge' : o.paymentMethod ? paymentChoice(o.paymentMethod) : '',
      paymentStatus: o.source === 'replacement' ? '' : statusChip('payment', o.paymentStatus).label,
      test: isTestPaid(paymentsOf.get(o.id) ?? []),
      refunded: refundedOf.get(o.id) ?? 0,
      deliveryMethod: o.deliveryMethod === 'express' ? 'Express' : 'Standard',
      courier: parcel?.carrier ?? null,
      awb: parcel?.awb ?? null,
      deliveryDate: o.status === 'cancelled' ? '' : istDateValue(arrivalDate(o.estimatedDelivery)),
      deliveredAt: delivered && o.status === 'delivered' ? new Date(delivered.at) : null,
    }
  })
}

/** Paid through the payment provider's test mode: no money moved, so it is not a sale. Cash on delivery never goes through the provider. */
export function isTestPaid(rows: readonly (typeof payments.$inferSelect)[]): boolean {
  return rows.some((p) => p.provider === 'test' && p.method !== 'cod' && paymentTook(p))
}

/** SQL: the orders `isTestPaid` is true of, as a table of `order_id` to join. */
export const testPaidOrders = sql`(select distinct order_id from payments where provider = 'test' and method <> 'cod' and (status = 'captured' or events @> '[{"type":"captured"}]'::jsonb))`

/** Every return a filter finds, with its items, for the Returns download. */
export async function exportReturns(filter: ReturnFilter): Promise<ReturnCells[]> {
  const found = await db
    .select({ ret: returns, order: orders })
    .from(returns)
    .innerJoin(orders, eq(orders.id, returns.orderId))
    .where(returnConditions(filter))
    .orderBy(sql`${returns.createdAt} desc`)
    .limit(MOST_IN_A_FILE)
  if (!found.length) return []
  const lines = await db
    .select({ item: returnLines, line: orderLines })
    .from(returnLines)
    .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
    .where(inArray(returnLines.returnId, found.map((f) => f.ret.id)))
    .orderBy(asc(returnLines.id))
  const linesOf = grouped(lines, (l) => l.item.returnId)
  return found.map(({ ret, order }) => ({
    number: ret.number,
    order: order.number,
    requestedAt: ret.createdAt,
    status: returnStatus(ret).label,
    outcome: ret.resolution === 'exchange' ? 'Exchange' : 'Refund',
    customer: order.shippingAddress.fullName,
    mobile: order.mobile,
    city: order.shippingAddress.city,
    items: (linesOf.get(ret.id) ?? []).map(({ item, line }) => ({
      name: line.name,
      colourName: line.colourName,
      size: line.size,
      quantity: item.quantity,
      reason: item.reason,
      comment: item.comment,
      exchangeSize: item.exchangeSize,
      paid: item.paid,
    })),
    pickupDate: ret.pickupDate,
    refundAmount: ret.status === 'cancelled' ? 0 : ret.refundAmount,
    // Received again for one more item to be refunded, the amount is what is still due.
    refundedAt: ret.status === 'refunded' ? ret.refundedAt : null,
  }))
}
