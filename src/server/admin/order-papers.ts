import 'server-only'

import { asc, eq, inArray, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { hasInvoice, isReplacement, MOST_AT_ONCE } from '@/lib/office-orders'
import { pickingRows, type PickRow } from '@/lib/office-papers'
import type { OrderStatus } from '@/lib/order-status'
import { db } from '../db/client'
import { orderLines, orders, payments, shipments, variants } from '../db/schema'
import { issueMissingInvoice } from '../invoices'
import { listOrders } from './orders'

/*
 * What the office prints from the orders themselves: the packing slip that goes in a parcel, the
 * address label on it, the GST invoices of several orders, and the picking list of everything still
 * to pack. Read only, but that an order which left before invoices were numbered gets its number here,
 * as on its own page.
 */

/** An order that waits for its payment, or was cancelled, has nothing to pack. */
const PACKABLE = ['confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered'] as const

export interface OrderPaper {
  order: typeof orders.$inferSelect
  /** For a replacement: the order it replaces. */
  replaces: string | null
  /** The courier and AWB, once dispatched. */
  shipment: { carrier: string; awb: string | null } | null
  lines: { id: number; name: string; colourName: string; sizeLabel: string; sku: string | null; quantity: number; noReturns: boolean; exchangeOnly: boolean }[]
}

/** The orders to print for, in the order asked, and the numbers of those left out (not paid for, cancelled or not found). */
export async function orderPapers(numbers: readonly string[]): Promise<{ papers: OrderPaper[]; leftOut: string[] }> {
  if (!numbers.length) return { papers: [], leftOut: [] }
  const first = alias(orders, 'first')
  const found = await db
    .select({ order: orders, replaces: first.number, carrier: shipments.carrier, awb: shipments.awb, state: shipments.state })
    .from(orders)
    .leftJoin(first, eq(first.id, orders.replacesOrderId))
    .leftJoin(shipments, eq(shipments.orderId, orders.id))
    .where(inArray(orders.number, [...numbers]))
  const ready = found.filter((f) => (PACKABLE as readonly string[]).includes(f.order.status))
  const ids = ready.map((f) => f.order.id)
  const lines = ids.length
    ? await db
        .select({
          orderId: orderLines.orderId,
          id: orderLines.id,
          name: orderLines.name,
          colourName: orderLines.colourName,
          sizeLabel: orderLines.sizeLabel,
          quantity: orderLines.quantity,
          noReturns: orderLines.noReturns,
          exchangeOnly: orderLines.exchangeOnly,
          sku: variants.sku,
        })
        .from(orderLines)
        .leftJoin(variants, eq(variants.id, orderLines.variantId))
        .where(inArray(orderLines.orderId, ids))
        .orderBy(asc(orderLines.id))
    : []
  const papers = numbers.flatMap((number): OrderPaper[] => {
    const f = ready.find((r) => r.order.number === number)
    if (!f) return []
    const sent = f.carrier && f.state !== 'back' && f.state !== 'lost' ? { carrier: f.carrier, awb: f.awb } : null
    return [{ order: f.order, replaces: f.replaces, shipment: sent, lines: lines.filter((l) => l.orderId === f.order.id) }]
  })
  return { papers, leftOut: numbers.filter((n) => !papers.some((p) => p.order.number === n)) }
}

export interface InvoicePaper {
  order: typeof orders.$inferSelect
  /** For a replacement, which prints its delivery note: the order it replaces. */
  replaces: string | null
  lines: (typeof orderLines.$inferSelect)[]
  payments: (typeof payments.$inferSelect)[]
}

/** The orders whose GST invoice (or, for a replacement, delivery note) can be printed, in the order asked, and those left out with their state (null: not found). */
export async function orderInvoices(numbers: readonly string[]): Promise<{ papers: InvoicePaper[]; leftOut: { number: string; status: OrderStatus | null }[] }> {
  if (!numbers.length) return { papers: [], leftOut: [] }
  const read = () => db.select().from(orders).where(inArray(orders.number, [...numbers]))
  const printable = (o: typeof orders.$inferSelect) => (isReplacement(o) ? (PACKABLE as readonly string[]).includes(o.status) : hasInvoice(o))
  let found = await read()
  const unnumbered = found.filter((o) => hasInvoice(o) && !o.invoiceNumber)
  for (const order of unnumbered) await issueMissingInvoice(order.id)
  if (unnumbered.length) found = await read()
  const ready = found.filter(printable)
  const ids = ready.map((o) => o.id)
  const replaced = ready.flatMap((o) => o.replacesOrderId ?? [])
  const [lines, taken, firsts] = ids.length
    ? await Promise.all([
        db.select().from(orderLines).where(inArray(orderLines.orderId, ids)).orderBy(asc(orderLines.id)),
        db.select().from(payments).where(inArray(payments.orderId, ids)).orderBy(asc(payments.createdAt)),
        replaced.length ? db.select({ id: orders.id, number: orders.number }).from(orders).where(inArray(orders.id, replaced)) : [],
      ])
    : [[], [], []]
  const papers = numbers.flatMap((number): InvoicePaper[] => {
    const order = ready.find((o) => o.number === number)
    if (!order) return []
    return [
      {
        order,
        replaces: firsts.find((f) => f.id === order.replacesOrderId)?.number ?? null,
        lines: lines.filter((l) => l.orderId === order.id),
        payments: taken.filter((p) => p.orderId === order.id),
      },
    ]
  })
  return { papers, leftOut: numbers.filter((n) => !papers.some((p) => p.order.number === n)).map((number) => ({ number, status: found.find((o) => o.number === number)?.status ?? null })) }
}

/** The picking list: the orders to pack (those asked for by number, or all of them), gathered by product and size. Orders on hold are left out. */
export async function pickingList(numbers?: readonly string[]): Promise<{ orders: string[]; more: number; rows: PickRow[] }> {
  const { rows: waiting, total } = await listOrders({ status: 'confirmed', numbers, sort: { key: 'placed', dir: 'asc' }, pageSize: MOST_AT_ONCE })
  if (!waiting.length) return { orders: [], more: 0, rows: [] }
  const lines = await db
    .select({
      orderNumber: orders.number,
      variantId: orderLines.variantId,
      name: orderLines.name,
      colourName: orderLines.colourName,
      sizeLabel: orderLines.sizeLabel,
      quantity: orderLines.quantity,
      sku: variants.sku,
      sort: sql<number>`coalesce(${variants.sort}, 0)`,
    })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .leftJoin(variants, eq(variants.id, orderLines.variantId))
    .where(inArray(orderLines.orderId, waiting.map((o) => o.id)))
    .orderBy(asc(orders.placedAt), asc(orderLines.id))
  return { orders: waiting.map((o) => o.number), more: total - waiting.length, rows: pickingRows(lines) }
}
