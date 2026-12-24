import 'server-only'

import { and, eq, isNotNull } from 'drizzle-orm'
import { countLabel } from '@/lib/admin-format'
import { normaliseAwb } from '@/lib/admin-orders'
import { refused, type AdminResult, type AdminSuccess } from '@/lib/admin-result'
import { OWN_DELIVERY } from '@/lib/courier'
import { cashToCollect, MOST_AT_ONCE } from '@/lib/office-orders'
import type { Paise } from '@/lib/money'
import { isCurrentParcel } from '@/lib/parcels'
import { customersTold, isReached } from '@/lib/updates'
import { customerReach } from '../customer-reach'
import { db } from '../db/client'
import { orders, shipments } from '../db/schema'
import { getSettings } from '../site'
import { denied, recipientOf } from './order-step'
import { listOrders, markPacked, shipOrder } from './orders'
import type { Actor } from './refunds'

/*
 * Several orders at once: those ticked on the Orders list are marked as packed together, and packed
 * orders are dispatched from one table with an AWB for each. Each order takes the step it takes on its
 * own page (markPacked, shipOrder), in its own transaction, with its own history and message, so one
 * that is refused never holds up the others.
 */

export type TogetherResult = AdminResult<{
  /** The orders the step was refused for, and why. */
  notDone: { number: string; why: string }[]
}>

/** Mark packed, for each order ticked. `seen`: the parcel of each as the list was read (parcelSeen, by order number). Needs orders.fulfil. */
export async function markManyPacked(actor: Actor, numbers: readonly string[], seen: Readonly<Record<string, string>> = {}): Promise<TogetherResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  if (!numbers.length) return refused('Tick the orders to mark as packed.')
  const notDone: { number: string; why: string }[] = []
  for (const number of numbers.slice(0, MOST_AT_ONCE)) {
    const result = await markPacked(actor, { number, seenParcel: seen[number] })
    if (!result.ok) notDone.push({ number, why: result.conflict ? `Order ${number} has been changed since you opened this page. Please check its items and address first.` : result.message })
  }
  const done = numbers.length - notDone.length
  if (!done) return refused(notDone.map((n) => n.why).join(' '))
  return { ok: true, message: `${countLabel(done, 'order')} marked as packed.`, notDone }
}

/** An order on the dispatch table. */
export interface OrderToDispatch {
  number: string
  customer: string
  city: string
  items: number
  express: boolean
  /** The amount the courier collects; null for an order already paid, or free of charge. */
  collect: Paise | null
  estimatedDelivery: string
  /** What is in its parcel and on its label (parcelSeen). */
  seenParcel: string
  /** Whether a message can reach its customer: staff give the others the tracking number by phone. */
  reached: boolean
}

/** The packed orders waiting for the courier, the first placed at the top: those asked for by number, or all of them. */
export async function ordersToDispatch(numbers?: readonly string[]): Promise<OrderToDispatch[]> {
  const [{ rows }, settings] = await Promise.all([listOrders({ status: 'packed', numbers, sort: { key: 'placed', dir: 'asc' }, pageSize: MOST_AT_ONCE }), getSettings()])
  return rows.map((o) => ({
    number: o.number,
    customer: o.customer,
    city: o.city,
    items: o.items,
    express: o.deliveryMethod === 'express',
    collect: cashToCollect(o),
    estimatedDelivery: o.estimatedDelivery,
    seenParcel: o.seenParcel,
    reached: isReached(customerReach(o, settings)),
  }))
}

export interface DispatchRow {
  number: string
  carrier: string
  awb: string
  arrives: string
  /** The delivery date and the parcel the table was read with: a row someone else has changed since is not dispatched with the old date, or an old address or size. */
  seen?: string
  seenParcel?: string
  code?: string
}

/** An order not dispatched because it had left the table before the table was sent: put on hold (`onHold`), cancelled, or dispatched with another AWB. */
export interface OrderGone {
  number: string
  why: string
  onHold: boolean
}

/** What became of the orders not dispatched: `errors` for those still on the table, with the problem of each field, and `gone` for the others. */
export type DispatchResult = AdminResult & { errors?: Record<string, Record<string, string>>; gone?: OrderGone[] }

/** The packed orders on hold, which are not on the table until they are released. */
export async function ordersOnHold(): Promise<string[]> {
  const rows = await db.select({ number: orders.number }).from(orders).where(and(eq(orders.status, 'packed'), isNotNull(orders.heldAt)))
  return rows.map((o) => o.number)
}

/**
 * An order that has left already, exactly as the row says: the table was sent before, and the connection was lost,
 * or the time was up, before it was answered. With what staff are to give its customer by phone when no message
 * can reach them; null when it has not left so.
 */
async function leftAlready({ number, carrier, awb }: DispatchRow): Promise<AdminSuccess<{ byPhone?: readonly string[] }> | null> {
  const [found] = await db.select({ order: orders, parcel: shipments }).from(orders).innerJoin(shipments, eq(shipments.orderId, orders.id)).where(eq(orders.number, number))
  if (found?.order.status !== 'shipped') return null
  const { order, parcel } = found
  if (!isCurrentParcel(parcel) || parcel.carrier !== carrier || parcel.awb !== (carrier === OWN_DELIVERY ? null : normaliseAwb(awb))) return null
  if (isReached(customerReach(await recipientOf(order), await getSettings()))) return { ok: true }
  return { ok: true, byPhone: [...(parcel.awb ? ['the tracking number'] : []), ...(parcel.deliveryCode ? ['the delivery code'] : [])] }
}

/**
 * Mark dispatched, for each row with an AWB (or going by the shop's own delivery); a row left without
 * one stays packed. A problem with a row is given back beside that row's field; the others are
 * dispatched, and those whose customer no message can reach are named, to be told by phone. Needs
 * orders.fulfil.
 */
export async function dispatchMany(actor: Actor, rows: readonly DispatchRow[], now = new Date()): Promise<DispatchResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const ready = rows.slice(0, MOST_AT_ONCE).filter((r) => r.awb.trim() || r.carrier === OWN_DELIVERY)
  if (!ready.length) return refused('Enter the AWB of each order the courier has collected.')
  const errors: Record<string, Record<string, string>> = {}
  let done = 0
  const unreached: string[] = []
  const byPhone = new Set<string>()
  for (const row of ready) {
    const shipped = await shipOrder(actor, row, now)
    const result = shipped.ok ? shipped : ((await leftAlready(row)) ?? shipped)
    if (!result.ok) {
      errors[row.number] = result.fieldErrors ?? { awb: result.conflict ? 'This order has been changed since you opened this page. Please check the items and the label first.' : result.message }
      continue
    }
    done += 1
    if (!result.byPhone) continue
    unreached.push(row.number)
    for (const fact of result.byPhone) byPhone.add(fact)
  }
  const notDone = Object.keys(errors)
  const [waiting, onHold] = notDone.length ? await Promise.all([ordersToDispatch(notDone), ordersOnHold()]) : [[], []]
  const gone = notDone
    .filter((number) => !waiting.some((o) => o.number === number))
    .map((number) => ({ number, why: Object.values(errors[number]!).join(' '), onHold: onHold.includes(number) }))
  for (const { number } of gone) delete errors[number]
  if (!done) return { ok: false, message: 'No orders were marked as dispatched. Please check the details marked.', errors, gone }
  return { ok: true, message: `${countLabel(done, 'order')} marked as dispatched. ${customersTold(done, unreached, [...byPhone])}`, errors, gone }
}
