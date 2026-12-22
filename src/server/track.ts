import 'server-only'

import { and, asc, eq, ne } from 'drizzle-orm'
import { parcelCodeKind, parcelCourier, usualCourier, type ParcelCourier } from '@/lib/courier'
import { formatWeekdayDate } from '@/lib/dates'
import { orderReturnDays } from '@/lib/invoice'
import { noReturnsIn } from '@/lib/refunds'
import { EXAMPLE_ORDER_NUMBER, ORDER_PREFIX, orderNumberFor } from '@/lib/ids'
import { arrivalLabel } from '@/lib/order-summary'
import { deliveryHeadline, mobileEnding, statusName, statusSentence, timelineFor, type OrderStatus } from '@/lib/order-status'
import type { DeliveryCodeKind } from '@/lib/site/settings'
import type { TrackingEvent } from '@/lib/tracking'
import { normaliseMobile } from './auth'
import { db } from './db/client'
import { orderLines, orders, shipments } from './db/schema'
import { clientAddress, takeRate } from './rate-limit'
import { requireViewer } from './session'
import { getSettings } from './site'

/**
 * Guest order tracking (/track): an order number and the mobile number used at checkout show the
 * order's progress without signing in. The answer is the same whichever of the two is wrong, so
 * the form cannot be used to learn which order numbers exist or whose they are. Each browser
 * session may look up at most TRACK_LIMIT orders an hour, and each network address
 * TRACK_ADDRESS_LIMIT (counted in the database, src/server/rate-limit.ts).
 *
 * What is shown is deliberately narrow: progress, carrier and AWB, the items and the delivery
 * city. Never the address, the amounts or the delivery code (the courier asks for that code, so
 * it goes only to the mobile number itself and to the signed-in account).
 */

export const TRACK_LIMIT = 10
/** Generous, because many phones in India share one address through their carrier. */
export const TRACK_ADDRESS_LIMIT = 60
const WINDOW_SECONDS = 60 * 60

export const NOT_FOUND_MESSAGE =
  'We could not find an order with this order number and mobile number. Please check both and try again.'

/** As typed: the store's prefix (SF, fixed in code: src/server/site/README.md), then the number, with or without the hyphen. */
const TYPED_ORDER_NUMBER = new RegExp(`^(?:${ORDER_PREFIX})?-?(\\d{1,6})$`)

/** "SF-0396", "sf0396", "SF 396" or "396" → "SF-0396"; anything else → null. */
export function normaliseOrderNumber(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const match = raw.trim().toUpperCase().replace(/\s+/g, '').match(TYPED_ORDER_NUMBER)
  if (!match) return null
  const n = Number(match[1])
  return n > 0 ? orderNumberFor(n) : null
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
  /** Its courier, tracking number and the courier's own tracking page, once dispatched. */
  parcel: ParcelCourier
  /** Whether and by whom its delivery code is sent (never the code). */
  codeKind: DeliveryCodeKind
  events: TrackingEvent[]
  upcoming: string[] | null
  lines: TrackedLine[]
  /** "Mumbai, Maharashtra" */
  deliverTo: string
  /** The last three digits of the mobile number, for "the mobile number ending 873". */
  mobileEnding: string
  /** The courier named before the parcel is collected: the store's (Settings, Delivery). */
  storeCarrier: string
  /** Days it can be returned in after delivery: the window promised with the order, else the store's now. */
  returnDays: number
  /** All or some of its items are sold as not returnable. */
  noReturns?: 'all' | 'some'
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
      message: 'Some details are missing or incorrect.',
      fieldErrors: {
        ...(number ? {} : { number: `Enter the order number from your confirmation email, for example ${EXAMPLE_ORDER_NUMBER}.` }),
        ...(mobile ? {} : { mobile: 'Enter the 10-digit mobile number used at checkout, for example 98200 41873.' }),
      },
    }
  }

  const [viewer, address, settings] = await Promise.all([requireViewer(), clientAddress(), getSettings()])
  const allowed = await takeRate(
    [
      { bucket: 'track:session', key: viewer.sessionId, max: TRACK_LIMIT, windowSeconds: WINDOW_SECONDS },
      { bucket: 'track:address', key: address, max: TRACK_ADDRESS_LIMIT, windowSeconds: WINDOW_SECONDS },
    ],
    now,
  )
  if (!allowed.ok) {
    const minutes = Math.max(1, Math.ceil(allowed.retryInSeconds / 60))
    const wait = `Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, or call customer care on ${settings.contact.clientServices.phone}.`
    return {
      ok: false,
      limited: true,
      message:
        allowed.bucket === 'track:session'
          ? `You have reached the limit of ${TRACK_LIMIT} order searches in an hour. ${wait}`
          : `Too many order searches have been made from your network in the last hour. ${wait}`,
    }
  }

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
    packedAt: order.updatedAt,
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
      parcel: parcelCourier(shipment, settings.delivery),
      codeKind: parcelCodeKind(shipment, settings.delivery.deliveryCode),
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
      storeCarrier: usualCourier(settings.delivery),
      returnDays: orderReturnDays(order),
      noReturns: noReturnsIn(lines),
    },
  }
}
