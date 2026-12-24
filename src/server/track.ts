import 'server-only'

import { and, asc, eq, ne } from 'drizzle-orm'
import { townAndState } from '@/lib/address'
import { parcelCodeKind, parcelCourier, usualCourier, type ParcelCourier } from '@/lib/courier'
import { formatDate } from '@/lib/dates'
import { orderReturnTerms } from '@/lib/invoice'
import type { RefundWindows } from '@/lib/refunds'
import { limitedReturnsIn, type LimitedReturns, type ReturnTerms } from '@/lib/return-terms'
import { EXAMPLE_ORDER_NUMBER, ORDER_PREFIX, orderNumberFor } from '@/lib/ids'
import { handedOverAtStall, returnsThroughCare } from '@/lib/office-orders'
import { arrivalLabel } from '@/lib/order-summary'
import { deliveryHeadline, mobileEnding, packedOn, statusName, statusSentence, timelineFor, type OrderStatus } from '@/lib/order-status'
import { cancelWithCare, onlineCancellation } from '@/lib/cancel-online'
import { cancelledRefund, orderMoney, type OrderMoney } from '@/lib/order-payment'
import { outForDeliveryOn } from '@/lib/parcels'
import type { DeliveryCodeKind, SiteSettings } from '@/lib/site/settings'
import type { TrackingEvent } from '@/lib/tracking'
import { trackingNumberNote, type Reach } from '@/lib/updates'
import { normaliseMobile } from './auth'
import { customerReach } from './customer-reach'
import { db } from './db/client'
import { orderLines, orders, payments, refunds, shipments } from './db/schema'
import { clientAddress, takeRate } from './rate-limit'
import { returnsOver } from './returns'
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

export const NUMBER_PROBLEM = `Enter the order number from your confirmation email, for example ${EXAMPLE_ORDER_NUMBER}.`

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
  /** Whether and by whom its delivery code is sent (never the code), and which of its messages reach the customer. */
  codeKind: DeliveryCodeKind
  reach: Reach
  events: TrackingEvent[]
  upcoming: string[] | null
  lines: TrackedLine[]
  /** "Mumbai, Maharashtra"; null for a sale handed over at our stall. */
  deliverTo: string | null
  /** The last three digits of the mobile number, for "the mobile number ending 873". */
  mobileEnding: string
  /** Before the courier has the parcel: "We will send your tracking number as soon as Delhivery collects your parcel." */
  trackingNote: string
  /** The return promise the order was sold with, whether its returns are arranged with customer care alone, and its items sold on other terms. */
  returnTerms: ReturnTerms
  returnsByCare: boolean
  limitedReturns?: LimitedReturns
  /** Once no other return can be asked for, said in place of the promise: every item is back or in a return, or the window has closed. */
  noMoreReturns: string | null
  /** It can be cancelled here: what happens to the payment. Null when it cannot. */
  cancel: string | null
  /** Until it is dispatched, when it cannot: how to change or cancel it with customer care. */
  cancelNote: string | null
  /** Once it is cancelled: what becomes of the payment, without its amount. */
  refund: string | null
}

export type TrackResult =
  | { ok: true; order: TrackedOrder }
  | { ok: false; message: string; fieldErrors?: { number?: string; mobile?: string }; limited?: boolean }

/**
 * Counts one search for an order by its number, by whom (a browser session, or an account adding an
 * order: ./account.ts) and by network address. The refusal once either is used up, else null.
 */
export async function searchLimit(who: { bucket: string; key: string }, settings: Pick<SiteSettings, 'contact'>, now: Date): Promise<string | null> {
  const allowed = await takeRate(
    [
      { ...who, max: TRACK_LIMIT, windowSeconds: WINDOW_SECONDS },
      { bucket: 'track:address', key: await clientAddress(), max: TRACK_ADDRESS_LIMIT, windowSeconds: WINDOW_SECONDS },
    ],
    now,
  )
  if (allowed.ok) return null
  const minutes = Math.max(1, Math.ceil(allowed.retryInSeconds / 60))
  const wait = `Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, or call customer care on ${settings.contact.clientServices.phone}.`
  return allowed.bucket === who.bucket
    ? `You have reached the limit of ${TRACK_LIMIT} order searches in an hour. ${wait}`
    : `Too many order searches have been made from your network in the last hour. ${wait}`
}

type Lookup = { ok: true; order: typeof orders.$inferSelect; settings: SiteSettings } | Extract<TrackResult, { ok: false }>

/** The order an order number and its mobile number name, within the limits on looking orders up. */
export async function findTrackedOrder(rawNumber: unknown, rawMobile: unknown, now = new Date()): Promise<Lookup> {
  const number = normaliseOrderNumber(rawNumber)
  const mobile = typeof rawMobile === 'string' ? normaliseMobile(rawMobile) : null
  if (!number || !mobile) {
    return {
      ok: false,
      message: 'Some details are missing or incorrect.',
      fieldErrors: {
        ...(number ? {} : { number: NUMBER_PROBLEM }),
        ...(mobile ? {} : { mobile: 'Enter the 10-digit mobile number used at checkout, for example 98200 41873.' }),
      },
    }
  }

  const [viewer, settings] = await Promise.all([requireViewer(), getSettings()])
  const limited = await searchLimit({ bucket: 'track:session', key: viewer.sessionId }, settings, now)
  if (limited) return { ok: false, limited: true, message: limited }

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.number, number), eq(orders.mobile, mobile), ne(orders.status, 'pending_payment')))
    .limit(1)
  if (!order) return { ok: false, message: NOT_FOUND_MESSAGE }
  return { ok: true, order, settings }
}

export async function trackOrder(rawNumber: unknown, rawMobile: unknown, now = new Date()): Promise<TrackResult> {
  const found = await findTrackedOrder(rawNumber, rawMobile, now)
  return found.ok ? { ok: true, order: await trackedOrder(found.order, found.settings, now) } : found
}

/** What tracking shows of an order whose number and mobile number were given. */
export async function trackedOrder(order: typeof orders.$inferSelect, settings: SiteSettings, now = new Date()): Promise<TrackedOrder> {
  const [lines, [shipment]] = await Promise.all([
    db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id)),
    db.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1),
  ])
  const deliveredAt = (() => {
    if (order.status !== 'delivered') return null
    const scan = shipment?.events.findLast((e) => e.label === 'Delivered')
    return scan ? new Date(scan.at) : new Date(`${order.estimatedDelivery}T12:00:00+05:30`)
  })()
  const state = { status: order.status, estimatedDelivery: order.estimatedDelivery, deliveredAt, outOn: outForDeliveryOn(shipment?.events), parcel: shipment?.state }
  const reach = customerReach({ email: order.email, whatsapp: order.whatsappUpdates }, settings)
  const money = order.status === 'confirmed' || order.status === 'cancelled' ? await moneyOf(order, settings.policies.promises) : undefined
  const cancel = onlineCancellation(order, settings.policies, money, { amounts: false })
  const timeline = timelineFor({
    status: order.status,
    placedAt: order.placedAt,
    createdAt: order.createdAt,
    estimatedDelivery: order.estimatedDelivery,
    shipmentEvents: shipment?.events,
    packedAt: packedOn(order),
    parcel: shipment?.state,
  })

  return {
    number: order.number,
    placedOn: formatDate(order.placedAt ?? order.createdAt, now),
    status: order.status,
    statusName: statusName(order.status),
    headline: deliveryHeadline(state, now),
    sentence: statusSentence(state, now),
    estimated: arrivalLabel(order.estimatedDelivery),
    deliveryMethod: order.deliveryMethod,
    parcel: parcelCourier(shipment, settings.delivery),
    codeKind: parcelCodeKind(shipment, settings.delivery.deliveryCode),
    reach,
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
    deliverTo: handedOverAtStall({ ...order, shipment }) ? null : townAndState(order.shippingAddress),
    mobileEnding: mobileEnding(order.mobile),
    trackingNote: trackingNumberNote(reach, usualCourier(settings.delivery)),
    returnTerms: orderReturnTerms(order, settings.policies),
    returnsByCare: returnsThroughCare(order),
    limitedReturns: limitedReturnsIn(lines),
    noMoreReturns: await returnsOver({ ...order, shipment: shipment ?? null, lines }, now),
    cancel,
    cancelNote: cancelWithCare({ ...order, parcel: shipment?.state }, cancel),
    refund: order.status === 'cancelled' && money ? cancelledRefund(order, money, settings.policies.promises) : null,
  }
}

/** What was paid for an order and refunded of it, for what the page says of the payment. */
async function moneyOf(order: typeof orders.$inferSelect, windows: RefundWindows): Promise<OrderMoney> {
  const [taken, back] = await Promise.all([db.select().from(payments).where(eq(payments.orderId, order.id)), db.select().from(refunds).where(eq(refunds.orderId, order.id))])
  return orderMoney({ ...order, payments: taken, refunds: back.map((refund) => ({ ...refund, returnNumber: null })) }, windows)
}
