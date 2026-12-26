import 'server-only'

import { asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { addressInline } from '@/lib/address'
import { arrivalDate, orderDiscountLabel, paymentChoice } from '@/lib/order-summary'
import { istDateValue, returnOutcome } from '@/lib/admin-orders'
import { freeOfCharge, grouped, orderSourceLabel } from '@/lib/office-orders'
import type { OrderCells, ReturnCells } from '@/lib/office-downloads'
import { returnStatus, statusChip } from '@/ui/admin/StatusChip'
import { db } from '../db/client'
import { orderLines, orders, payments, returnLines, returns, shipments, variants } from '../db/schema'
import { longList, type LongList } from './download'
import { listConditions, listOrder, type OrderFilter } from './orders'
import { paymentTook, refundedOffTotals } from './refunds'
import { listConditions as returnConditions, type ReturnFilter } from './returns'

/** `rows` in the order of `keys`: a statement that names its rows gives them in any order. */
function inOrder<Key, Row>(keys: readonly Key[], rows: readonly Row[], keyOf: (row: Row) => Key): Row[] {
  const byKey = new Map(rows.map((row) => [keyOf(row), row]))
  return keys.flatMap((key) => byKey.get(key) ?? [])
}

/** Every order a filter finds (not one page of them), in the order of the list, for the Orders download. */
export async function exportOrders(filter: OrderFilter): Promise<LongList<OrderCells>> {
  const found = await db
    .select({ id: orders.id })
    .from(orders)
    .where(listConditions(filter))
    .orderBy(...listOrder(filter.sort))
  return longList(found.map(({ id }) => id), orderCells)
}

async function orderCells(ids: string[]): Promise<OrderCells[]> {
  const [found, lines, parcels, paid, refunded] = await Promise.all([
    db.select().from(orders).where(inArray(orders.id, ids)),
    db.select({ line: orderLines, sku: variants.sku }).from(orderLines).leftJoin(variants, eq(variants.id, orderLines.variantId)).where(inArray(orderLines.orderId, ids)).orderBy(asc(orderLines.id)),
    db.select().from(shipments).where(inArray(shipments.orderId, ids)),
    db.select().from(payments).where(inArray(payments.orderId, ids)),
    refundedOffTotals(ids),
  ])
  const linesOf = grouped(lines, (l) => l.line.orderId)
  const parcelOf = new Map(parcels.map((p) => [p.orderId, p]))
  const paymentsOf = grouped(paid, (p) => p.orderId)
  return inOrder(ids, found, (o) => o.id).map((o) => {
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
      paymentMethod: o.paymentMethod ? paymentChoice(o.paymentMethod) : freeOfCharge(o) ? 'Free of charge' : '',
      paymentStatus: o.source === 'replacement' ? '' : statusChip('payment', o.paymentStatus).label,
      test: isTestPaid(paymentsOf.get(o.id) ?? []),
      refunded: refunded.get(o.id) ?? 0,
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

/** Every return a filter finds, newest first, with its items, for the Returns download. */
export async function exportReturns(filter: ReturnFilter): Promise<LongList<ReturnCells>> {
  const found = await db
    .select({ id: returns.id })
    .from(returns)
    .innerJoin(orders, eq(orders.id, returns.orderId))
    .where(returnConditions(filter))
    .orderBy(desc(returns.createdAt), desc(returns.id))
  return longList(found.map(({ id }) => id), returnCells)
}

async function returnCells(ids: string[]): Promise<ReturnCells[]> {
  const [found, lines] = await Promise.all([
    db.select({ ret: returns, order: orders }).from(returns).innerJoin(orders, eq(orders.id, returns.orderId)).where(inArray(returns.id, ids)),
    db
      .select({ item: returnLines, line: orderLines })
      .from(returnLines)
      .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
      .where(inArray(returnLines.returnId, ids))
      .orderBy(asc(returnLines.id)),
  ])
  const linesOf = grouped(lines, (l) => l.item.returnId)
  return inOrder(ids, found, ({ ret }) => ret.id).map(({ ret, order }) => ({
    number: ret.number,
    order: order.number,
    requestedAt: ret.createdAt,
    status: returnStatus(ret).label,
    outcome: returnOutcome(ret),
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
