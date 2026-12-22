import 'server-only'

import { and, eq, gt, inArray, ne, sql } from 'drizzle-orm'
import { z } from 'zod'
import { addDays, formatWeekdayDate } from '@/lib/dates'
import { paidForUnits, type DiscountedLine } from '@/lib/discounts'
import { returnNumberFor } from '@/lib/ids'
import { orderReturnDays } from '@/lib/invoice'
import { isFaultReason, NO_RETURNS_SENTENCE, RETURN_REASONS } from '@/lib/refunds'
import { addWorkingDays, istDay, type WorkingCalendar } from '@/lib/working-days'
import { db } from './db/client'
import { orders, returnLines, returns, variants } from './db/schema'
import { sendReturnScheduled } from './messages'
import { exchangeOffered } from './off-shop'
import { getOrderForViewer, type OrderView } from './orders'
import { getSettings } from './site'

// The reasons live with the refund rules they decide (src/lib/refunds.ts), so the return page can read them too.
export { RETURN_REASONS }

/** The parts of an order the return window depends on (an OrderView or an order from listOrdersForUser). */
type DeliveryFacts = Pick<OrderView, 'status' | 'estimatedDelivery'> & { shipment: Pick<NonNullable<OrderView['shipment']>, 'events'> | null }

/** The day the order was delivered (from tracking), or null if it has not been. */
export function deliveredOn(order: DeliveryFacts): Date | null {
  if (order.status !== 'delivered') return null
  const delivered = order.shipment?.events.find((e) => e.label === 'Delivered')
  return delivered ? new Date(delivered.at) : new Date(`${order.estimatedDelivery}T12:00:00+05:30`)
}

/** The days an order can be returned in: the window promised when it was placed (orderReturnDays, src/lib/invoice.ts). */
export const returnWindowOf = orderReturnDays

/** The last day an order can be returned (its own window from delivery), or null before it is delivered. */
export function returnsCloseOn(order: DeliveryFacts & { returnDays?: number | null }): Date | null {
  const d = deliveredOn(order)
  return d ? addDays(d, orderReturnDays(order)) : null
}

export interface ReturnableLine {
  orderLineId: number
  name: string
  fabricLine: string
  colourName: string
  size: string
  sizeLabel: string
  imageSrc: string
  imageAlt: string
  /** What was paid for the whole line, after the order's discount. */
  paid: number
  /** How many of this line can still be returned. */
  quantity: number
  /** What is refunded for one of them, for two, and so on up to `quantity`: what was paid for those units. */
  refunds: number[]
  /** Sold as not returnable: only a faulty or wrong item is taken back (FAULT_REASONS). */
  noReturns: boolean
  /** Set when the line is already part of a return. */
  inReturn: { number: string; status: string } | null
}

/**
 * What was paid for `count` more units of an order line, when `before` of them are already in live
 * returns worth `paid`: every return of a line together refunds exactly what was paid for it,
 * whatever order they come in and whichever are cancelled between.
 */
function refundFor(line: DiscountedLine, count: number, before: { quantity: number; paid: number }): number {
  return Math.max(0, paidForUnits(line, before.quantity + count) - before.paid)
}

const inReturns = (rows: readonly { orderLineId: number; quantity: number; paid: number }[], orderLineId: number) =>
  rows.filter((r) => r.orderLineId === orderLineId).reduce((t, r) => ({ quantity: t.quantity + r.quantity, paid: t.paid + r.paid }), { quantity: 0, paid: 0 })

export async function getReturnable(orderNumber: string, now = new Date()) {
  const order = await getOrderForViewer(orderNumber)
  if (!order) return null
  const days = returnWindowOf(order)
  const closes = returnsCloseOn(order)
  const open = !!closes && closes > now
  // A cancelled return gives its items back: they can be returned again.
  const live = order.returns.filter((r) => r.status !== 'cancelled')
  const existing = live.length ? await db.select().from(returnLines).where(inArray(returnLines.returnId, live.map((r) => r.id))) : []
  const lines: ReturnableLine[] = order.lines.map((l) => {
    const returned = existing.filter((r) => r.orderLineId === l.id)
    const ret = returned[0] ? live.find((r) => r.id === returned[0]!.returnId) : undefined
    const before = inReturns(existing, l.id)
    const quantity = l.quantity - before.quantity
    return {
      orderLineId: l.id,
      name: l.name,
      fabricLine: l.fabricLine,
      colourName: l.colourName,
      size: l.size,
      sizeLabel: l.sizeLabel,
      imageSrc: l.imageSrc,
      imageAlt: l.imageAlt,
      paid: l.unitPrice * l.quantity - l.discount,
      quantity,
      refunds: Array.from({ length: Math.max(0, quantity) }, (_, i) => refundFor(l, i + 1, before)),
      noReturns: l.noReturns,
      inReturn: ret ? { number: ret.number, status: ret.status } : null,
    }
  })
  return { order, open, closesOn: closes, returnDays: days, lines, pickupDates: pickupDates((await getSettings()).delivery, now) }
}

/** The next three days on which the courier collects (Settings, Delivery), as YYYY-MM-DD in IST. */
export function pickupDates(calendar: WorkingCalendar, now = new Date()): string[] {
  return [1, 2, 3].map((days) => istDay(addWorkingDays(now, days, 'courier', calendar)))
}

const requestSchema = z.object({
  orderNumber: z.string(),
  lines: z
    .array(
      z.object({
        orderLineId: z.coerce.number().int(),
        quantity: z.coerce.number().int().min(1),
        reason: z.enum(RETURN_REASONS),
        comment: z.string().trim().max(500).optional().nullable(),
        resolution: z.enum(['refund', 'exchange']),
        exchangeSize: z.string().optional().nullable(),
      }),
    )
    .min(1, 'Choose at least one item to return.'),
  pickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // Refunds are made to the original payment method (STITCHFORD.md §5): there is no store credit to spend, so
  // a request for it is refused. The column keeps 'credit' for returns stored before.
  refundTo: z.literal('original', { error: 'Refunds are made to your original payment method.' }),
})

export type ReturnResult = { ok: true; returnNumber: string; pickup: string } | { ok: false; message: string }

export async function requestReturn(raw: unknown, now = new Date()): Promise<ReturnResult> {
  const parsed = requestSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Please check your return details and try again.' }
  const input = parsed.data
  const info = await getReturnable(input.orderNumber, now)
  if (!info) return { ok: false, message: 'We could not find this order. Please reload the page and try again.' }
  if (!info.open) return { ok: false, message: `The ${info.returnDays}-day return window for this order has closed. If an item has a manufacturing defect, please contact customer care.` }
  if (!info.pickupDates.includes(input.pickupDate)) return { ok: false, message: 'This pickup date is no longer available. Please reload the page and choose another date.' }
  // One entry per item: the same item twice could otherwise return more than was bought.
  if (new Set(input.lines.map((l) => l.orderLineId)).size !== input.lines.length) {
    return { ok: false, message: 'One of the items can no longer be returned. Please reload the page and try again.' }
  }
  for (const line of input.lines) {
    const available = info.lines.find((l) => l.orderLineId === line.orderLineId)
    if (!available || line.quantity > available.quantity) return { ok: false, message: 'One of the items can no longer be returned. Please reload the page and try again.' }
    if (available.noReturns && !isFaultReason(line.reason)) return { ok: false, message: NO_RETURNS_SENTENCE.replace('This item', available.name) }
    if (line.resolution === 'exchange') {
      if (!line.exchangeSize) return { ok: false, message: 'Choose the new size you would like.' }
      if (!(await exchangeInStock(info.order, line.orderLineId, line.exchangeSize))) {
        return { ok: false, message: `Size ${line.exchangeSize} is no longer in stock. Please choose another size or a refund.` }
      }
    }
  }
  const number = await db.transaction(async (tx) => {
    // One return request for an order at a time. A second sent at the same moment (a double click,
    // another tab) waits here, then finds the items already in this one and is refused, so the
    // same piece is never booked for collection twice.
    await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, info.order.id)).for('update')
    const live = await tx
      .select({ id: returns.id })
      .from(returns)
      .where(and(eq(returns.orderId, info.order.id), ne(returns.status, 'cancelled')))
    const taken = live.length
      ? await tx
          .select({ orderLineId: returnLines.orderLineId, quantity: returnLines.quantity, paid: returnLines.paid })
          .from(returnLines)
          .where(inArray(returnLines.returnId, live.map((r) => r.id)))
      : []
    // What was paid for each item sent back, after the order's discount: refunded unless it is exchanged.
    const paid = new Map<number, number>()
    for (const line of input.lines) {
      const bought = info.order.lines.find((l) => l.id === line.orderLineId)
      const before = inReturns(taken, line.orderLineId)
      if (!bought || line.quantity > bought.quantity - before.quantity) return null
      paid.set(line.orderLineId, refundFor(bought, line.quantity, before))
    }
    const refundAmount = input.lines.reduce((t, l) => (l.resolution === 'refund' ? t + paid.get(l.orderLineId)! : t), 0)

    const [{ n }] = (await tx.execute(sql`select nextval('return_number_seq')::int as n`)) as unknown as [{ n: number }]
    const returnNumber = returnNumberFor(n)
    const [ret] = await tx
      .insert(returns)
      .values({
        number: returnNumber,
        orderId: info.order.id,
        status: 'pickup_scheduled',
        resolution: input.lines.every((l) => l.resolution === 'exchange') ? 'exchange' : 'refund',
        refundTo: input.refundTo,
        refundAmount,
        pickupDate: input.pickupDate,
        pickupAddress: info.order.shippingAddress,
      })
      .returning()
    await tx.insert(returnLines).values(
      input.lines.map((l) => ({
        returnId: ret!.id,
        orderLineId: l.orderLineId,
        quantity: l.quantity,
        paid: paid.get(l.orderLineId)!,
        reason: l.reason,
        comment: l.comment || null,
        exchangeSize: l.resolution === 'exchange' ? l.exchangeSize : null,
      })),
    )
    return returnNumber
  })
  if (!number) return { ok: false, message: 'One of the items can no longer be returned. Please reload the page and try again.' }
  const pickup = formatWeekdayDate(new Date(`${input.pickupDate}T12:00:00+05:30`))
  const exchanges = input.lines.filter((l) => l.resolution === 'exchange')
  await sendReturnScheduled({
    mobile: info.order.mobile,
    email: info.order.email,
    returnNumber: number,
    pickup,
    newSizes: exchanges.map((l) => l.exchangeSize!),
    exchangeOnly: exchanges.length === input.lines.length,
  })
  return { ok: true, returnNumber: number, pickup }
}

/** Another size of the same piece in the same colour, in stock now: what an exchange can send. */
async function exchangeInStock(order: OrderView, orderLineId: number, size: string): Promise<boolean> {
  const line = order.lines.find((l) => l.id === orderLineId)
  if (!line?.productId || !line.variantId || size === line.size) return false
  const [bought] = await db.select({ colourId: variants.colourId }).from(variants).where(eq(variants.id, line.variantId)).limit(1)
  if (!bought) return false
  const [other] = await db
    .select({ id: variants.id })
    .from(variants)
    .where(and(eq(variants.productId, line.productId), eq(variants.colourId, bought.colourId), eq(variants.size, size), gt(variants.stock, 0), exchangeOffered))
    .limit(1)
  return Boolean(other)
}
