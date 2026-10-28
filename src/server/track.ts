import 'server-only'

import { and, asc, eq, ne } from 'drizzle-orm'
import { formatWeekdayDate } from '@/lib/dates'
import { arrivalLabel } from '@/lib/order-summary'
import { deliveryHeadline, mobileEnding, statusName, statusSentence, timelineFor, type OrderStatus } from '@/lib/order-status'
import type { TrackingEvent } from '@/lib/tracking'
import { store } from '@/theme/store'
import { normaliseMobile } from './auth'
import { db } from './db/client'
import { orderLines, orders, shipments } from './db/schema'
import { requireViewer } from './session'

/**
 * Guest order tracking (/track): an order number and the mobile number used at checkout show the
 * order's progress without signing in. The answer is the same whichever of the two is wrong, so
 * the form cannot be used to learn which order numbers exist or whose they are. Each browser
 * session may look up at most TRACK_LIMIT orders an hour.
 *
 * What is shown is deliberately narrow: progress, carrier and AWB, the items and the delivery
 * city. Never the address, the amounts or the delivery code (the courier asks for that code, so
 * it goes only to the mobile number itself and to the signed-in account).
 *
 * The attempt count is kept in this server's memory, which suits a single Node.js server. When
 * the shop runs on several instances, move it to a shared store (a table or Redis) keyed the same way.
 */

export const TRACK_LIMIT = 10
const WINDOW_MS = 60 * 60 * 1000

const holder = globalThis as unknown as { tenterTrackAttempts?: Map<string, number[]> }
const attempts = (holder.tenterTrackAttempts ??= new Map<string, number[]>())

function recent(key: string, now: number): number[] {
  const kept = (attempts.get(key) ?? []).filter((t) => now - t < WINDOW_MS)
  if (kept.length) attempts.set(key, kept)
  else attempts.delete(key)
  return kept
}

/** Forgets sessions whose last look-up is over an hour old, so the count cannot grow without end. */
function sweep(now: number) {
  if (attempts.size < 1000) return
  for (const [key, times] of attempts) {
    if (now - (times.at(-1) ?? 0) >= WINDOW_MS) attempts.delete(key)
  }
}

export const NOT_FOUND_MESSAGE =
  'We could not find an order with that order number and mobile number. Please check both and try again.'

/** "TN-0396", "tn0396", "TN 396" or "396" → "TN-0396"; anything else → null. */
export function normaliseOrderNumber(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const match = raw.trim().toUpperCase().replace(/\s+/g, '').match(/^(?:TN)?-?(\d{1,6})$/)
  if (!match) return null
  const n = Number(match[1])
  return n > 0 ? `TN-${String(n).padStart(4, '0')}` : null
}

export interface TrackedLine {
  id: number
  name: string
  fabricLine: string
  colourName: string
  sizeLabel: string
  quantity: number
  image: { src: string; alt: string }
}

export interface TrackedOrder {
  number: string
  /** "Wednesday 21 October" */
  placedOn: string
  status: OrderStatus
  /** "On its way" */
  statusName: string
  /** "Arrives Tuesday 27 October", "Delivered on Tuesday 6 October" */
  headline: string
  /** "On its way. Arrives today." */
  sentence: string
  /** "Tuesday 27 October" */
  estimated: string
  deliveryMethod: 'standard' | 'express'
  carrier: string | null
  awb: string | null
  events: TrackingEvent[]
  upcoming: string[] | null
  lines: TrackedLine[]
  /** "Mumbai, Maharashtra" */
  deliverTo: string
  /** The last three digits of the mobile number, for "the mobile number ending 873". */
  mobileEnding: string
}

export type TrackResult =
  | { ok: true; order: TrackedOrder }
  | { ok: false; message: string; fieldErrors?: { number?: string; mobile?: string }; limited?: boolean }

export async function trackOrder(rawNumber: unknown, rawMobile: unknown, now = new Date()): Promise<TrackResult> {
  const number = normaliseOrderNumber(rawNumber)
  const mobile = typeof rawMobile === 'string' ? normaliseMobile(rawMobile) : null
  if (!number || !mobile) {
    return {
      ok: false,
      message: 'Please check the highlighted details.',
      fieldErrors: {
        ...(number ? {} : { number: 'Enter the order number from your confirmation email, for example TN-0396.' }),
        ...(mobile ? {} : { mobile: 'Enter the 10-digit mobile number you gave at checkout, for example 98200 41873.' }),
      },
    }
  }

  const viewer = await requireViewer()
  const at = now.getTime()
  sweep(at)
  const tried = recent(viewer.sessionId, at)
  if (tried.length >= TRACK_LIMIT) {
    const minutes = Math.max(1, Math.ceil((tried[0]! + WINDOW_MS - at) / 60_000))
    return {
      ok: false,
      limited: true,
      message: `You have looked up ${TRACK_LIMIT} orders in the last hour. Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, or call client services on ${store.clientServices.phone}.`,
    }
  }
  attempts.set(viewer.sessionId, [...tried, at])

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.number, number), eq(orders.mobile, mobile), ne(orders.status, 'pending_payment')))
    .limit(1)
  if (!order) return { ok: false, message: NOT_FOUND_MESSAGE }

  const [lines, [shipment]] = await Promise.all([
    db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id)),
    db.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1),
  ])
  const deliveredAt = (() => {
    if (order.status !== 'delivered') return null
    const scan = shipment?.events.find((e) => e.label === 'Delivered')
    return scan ? new Date(scan.at) : new Date(`${order.estimatedDelivery}T12:00:00+05:30`)
  })()
  const state = { status: order.status, estimatedDelivery: order.estimatedDelivery, deliveredAt }
  const timeline = timelineFor({
    status: order.status,
    placedAt: order.placedAt,
    createdAt: order.createdAt,
    estimatedDelivery: order.estimatedDelivery,
    shipmentEvents: shipment?.events,
  })

  return {
    ok: true,
    order: {
      number: order.number,
      placedOn: formatWeekdayDate(order.placedAt ?? order.createdAt),
      status: order.status,
      statusName: statusName(order.status),
      headline: deliveryHeadline(state, now),
      sentence: statusSentence(state, now),
      estimated: arrivalLabel(order.estimatedDelivery),
      deliveryMethod: order.deliveryMethod,
      carrier: shipment?.carrier ?? null,
      awb: shipment?.awb ?? null,
      events: timeline?.events ?? [],
      upcoming: timeline?.upcoming ?? null,
      lines: lines.map((l) => ({
        id: l.id,
        name: l.name,
        fabricLine: l.fabricLine,
        colourName: l.colourName,
        sizeLabel: l.sizeLabel,
        quantity: l.quantity,
        image: { src: l.imageSrc, alt: l.imageAlt },
      })),
      deliverTo: `${order.shippingAddress.city}, ${order.shippingAddress.stateName}`,
      mobileEnding: mobileEnding(order.mobile),
    },
  }
}
