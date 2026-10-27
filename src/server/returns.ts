import 'server-only'

import { eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { addDays, formatWeekdayDate, istNoon, istParts } from '@/lib/dates'
import { store } from '@/theme/store'
import { db } from './db/client'
import { returnLines, returns } from './db/schema'
import { sendReturnScheduled } from './messages'
import { getOrderForViewer, type OrderView } from './orders'

export const RETURN_REASONS = [
  'Too big',
  'Too small',
  'Not as described',
  'Changed my mind',
  'Arrived damaged',
  'Wrong item sent',
] as const

/** The parts of an order the return window depends on (an OrderView or an order from listOrdersForUser). */
type DeliveryFacts = Pick<OrderView, 'status' | 'estimatedDelivery'> & { shipment: Pick<NonNullable<OrderView['shipment']>, 'events'> | null }

/** The day the order was delivered (from tracking), or null if it has not been. */
export function deliveredOn(order: DeliveryFacts): Date | null {
  if (order.status !== 'delivered') return null
  const delivered = order.shipment?.events.find((e) => e.label === 'Delivered')
  return delivered ? new Date(delivered.at) : new Date(`${order.estimatedDelivery}T12:00:00+05:30`)
}

export function returnsCloseOn(order: DeliveryFacts): Date | null {
  const d = deliveredOn(order)
  return d ? addDays(d, store.policies.returnDays) : null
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
  unitPrice: number
  /** How many of this line can still be returned. */
  quantity: number
  /** Set when the line is already part of a return. */
  inReturn: { number: string; status: string } | null
}

export async function getReturnable(orderNumber: string, now = new Date()) {
  const order = await getOrderForViewer(orderNumber)
  if (!order) return null
  const closes = returnsCloseOn(order)
  const open = !!closes && closes > now
  const existing = order.returns.length
    ? await db.select().from(returnLines).where(inArray(returnLines.returnId, order.returns.map((r) => r.id)))
    : []
  const lines: ReturnableLine[] = order.lines.map((l) => {
    const returned = existing.filter((r) => r.orderLineId === l.id)
    const ret = returned[0] ? order.returns.find((r) => r.id === returned[0]!.returnId) : undefined
    return {
      orderLineId: l.id,
      name: l.name,
      fabricLine: l.fabricLine,
      colourName: l.colourName,
      size: l.size,
      sizeLabel: l.sizeLabel,
      imageSrc: l.imageSrc,
      imageAlt: l.imageAlt,
      unitPrice: l.unitPrice,
      quantity: l.quantity - returned.reduce((n, r) => n + r.quantity, 0),
      inReturn: ret ? { number: ret.number, status: ret.status } : null,
    }
  })
  return { order, open, closesOn: closes, lines, pickupDates: pickupDates(now) }
}

/** The next three working days, as YYYY-MM-DD in IST. */
export function pickupDates(now = new Date()): string[] {
  const p = istParts(now)
  let d = istNoon(p.year, p.month, p.day)
  const out: string[] = []
  while (out.length < 3) {
    d = addDays(d, 1)
    if (istParts(d).weekday !== 0) out.push(d.toISOString().slice(0, 10))
  }
  return out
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
  refundTo: z.enum(['original', 'credit']),
})

export type ReturnResult = { ok: true; returnNumber: string; pickup: string } | { ok: false; message: string }

export async function requestReturn(raw: unknown, now = new Date()): Promise<ReturnResult> {
  const parsed = requestSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Please check the details.' }
  const input = parsed.data
  const info = await getReturnable(input.orderNumber, now)
  if (!info) return { ok: false, message: 'We could not find that order.' }
  if (!info.open) return { ok: false, message: 'The 30-day return window for this order has closed. We can still repair it for you.' }
  if (!info.pickupDates.includes(input.pickupDate)) return { ok: false, message: 'Choose one of the pickup dates shown.' }
  for (const line of input.lines) {
    const available = info.lines.find((l) => l.orderLineId === line.orderLineId)
    if (!available || line.quantity > available.quantity) return { ok: false, message: 'One of the items can no longer be returned.' }
    if (line.resolution === 'exchange' && !line.exchangeSize) return { ok: false, message: 'Choose the size you would like instead.' }
  }
  const refundAmount = input.lines
    .filter((l) => l.resolution === 'refund')
    .reduce((t, l) => t + info.lines.find((x) => x.orderLineId === l.orderLineId)!.unitPrice * l.quantity, 0)

  const [{ n }] = (await db.execute(sql`select nextval('return_number_seq')::int as n`)) as unknown as [{ n: number }]
  const number = `RT-${String(n).padStart(4, '0')}`
  const [ret] = await db
    .insert(returns)
    .values({
      number,
      orderId: info.order.id,
      status: 'pickup_scheduled',
      resolution: input.lines.every((l) => l.resolution === 'exchange') ? 'exchange' : 'refund',
      refundTo: input.refundTo,
      refundAmount,
      pickupDate: input.pickupDate,
      pickupAddress: info.order.shippingAddress,
    })
    .returning()
  await db.insert(returnLines).values(
    input.lines.map((l) => ({
      returnId: ret!.id,
      orderLineId: l.orderLineId,
      quantity: l.quantity,
      reason: l.reason,
      comment: l.comment || null,
      exchangeSize: l.resolution === 'exchange' ? l.exchangeSize : null,
    })),
  )
  const pickup = formatWeekdayDate(new Date(`${input.pickupDate}T12:00:00+05:30`))
  await sendReturnScheduled({ mobile: info.order.mobile, email: info.order.email, returnNumber: number, pickup })
  return { ok: true, returnNumber: number, pickup }
}

export async function getReturnByNumber(number: string) {
  const [ret] = await db.select().from(returns).where(eq(returns.number, number)).limit(1)
  return ret ?? null
}
