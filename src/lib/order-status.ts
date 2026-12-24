/**
 * How an order's progress reads to the customer, in the account, on the order page and on guest
 * tracking: "Arrives Tuesday 27 October", "Delivered on Tuesday 6 October", "Confirmed". Pure:
 * pass `now` for "today".
 */

import { formatDate, formatWeekdayDate, istParts } from './dates'
import { arrivalDate, arrivalLabel, deliveryRowLabel } from './order-summary'
import { currentScans, type ParcelState } from './parcels'
import { FINAL_STEPS, type TrackingEvent } from './tracking'

export type OrderStatus = 'pending_payment' | 'confirmed' | 'packed' | 'shipped' | 'out_for_delivery' | 'delivered' | 'cancelled'

/** Statuses after the parcel has been dispatched: tracking exists and the GST invoice is issued. */
export function isDispatched(status: OrderStatus): boolean {
  return status === 'shipped' || status === 'out_for_delivery' || status === 'delivered'
}

/** Placed and paid (or cash on delivery), not yet delivered or cancelled. */
export function isInProgress(status: OrderStatus): boolean {
  return status === 'confirmed' || status === 'packed' || status === 'shipped' || status === 'out_for_delivery'
}

/** On its way with the courier. */
export function isInTransit(status: OrderStatus): boolean {
  return status === 'shipped' || status === 'out_for_delivery'
}

/** The status in a word or two, for a table cell: "Confirmed", "On its way", "Delivered". */
export function statusName(status: OrderStatus): string {
  switch (status) {
    case 'pending_payment':
      return 'Awaiting payment'
    case 'confirmed':
      return 'Confirmed'
    case 'packed':
      return 'Packed'
    case 'shipped':
      return 'On its way'
    case 'out_for_delivery':
      return 'Out for delivery'
    case 'delivered':
      return 'Delivered'
    case 'cancelled':
      return 'Cancelled'
  }
}

function sameIstDay(a: Date, b: Date): boolean {
  const x = istParts(a)
  const y = istParts(b)
  return x.year === y.year && x.month === y.month && x.day === y.day
}

export interface DeliveryState {
  status: OrderStatus
  /** The stored estimate, "2026-10-27". */
  estimatedDelivery: string
  /** When it was delivered, if it has been. */
  deliveredAt?: Date | null
  /** When it last went out for delivery (`outForDeliveryOn`), if it has: it arrives today on that day alone. */
  outOn?: Date | null
  /** Where its parcel is (src/lib/parcels.ts), when it has one: one coming back, or back with the shop, no longer arrives on a day. */
  parcel?: ParcelState | null
}

/** The headline of an order whose parcel is coming back to the shop, or is back with it. */
export const NOT_DELIVERED = 'Delivery not completed'

/** Whether an order's parcel is coming back, or is back and waits for the shop to send it again or refund it. */
export function isComingBack(order: { status: OrderStatus; parcel?: ParcelState | null }): boolean {
  return (order.parcel === 'coming_back' && isInTransit(order.status)) || (order.parcel === 'back' && order.status === 'packed')
}

/**
 * Whether an order's delivery date has passed in India and it has not been delivered: its customer reads "Delivery
 * delayed", and "Arrives today" on the day it is out for delivery at last. One whose parcel is coming back is
 * not late but undelivered.
 */
export function isRunningLate(order: { status: OrderStatus; parcel?: ParcelState | null; estimatedDelivery: string }, now: Date = new Date()): boolean {
  const end = arrivalDate(order.estimatedDelivery)
  return isInProgress(order.status) && !isComingBack(order) && end.getTime() < now.getTime() && !sameIstDay(end, now)
}

/** The headline of an order still on its way after its delivery date. The pages add the date it was expected. */
export const DELIVERY_DELAYED = 'Delivery delayed'

/** Whether an order arrives today: today is its delivery date in India, or its parcel went out for delivery today. */
function arrivesToday(order: DeliveryState, now: Date): boolean {
  if (sameIstDay(arrivalDate(order.estimatedDelivery), now)) return true
  return order.status === 'out_for_delivery' && Boolean(order.outOn && sameIstDay(order.outOn, now))
}

/**
 * The headline for an order's delivery: "Arrives Tuesday 27 October", "Arrives today",
 * "Delivered on Tuesday 6 October" (with the year when it is not this one), "Cancelled". An order still on its way after its delivery date
 * reads "Delivery delayed" rather than showing a date that has passed. One out for delivery arrives today, on the
 * day it went out: without another update the next day, it reads as any other on its way.
 */
export function deliveryHeadline(order: DeliveryState, now: Date = new Date()): string {
  if (order.status === 'cancelled') return 'Cancelled'
  if (order.status === 'delivered') {
    return order.deliveredAt ? `Delivered on ${formatDate(order.deliveredAt, now)}` : 'Delivered'
  }
  if (isComingBack(order)) return NOT_DELIVERED
  if (order.status === 'pending_payment') return 'Awaiting payment'
  if (arrivesToday(order, now)) return 'Arrives today'
  const arrives = arrivalDate(order.estimatedDelivery)
  if (arrives.getTime() < now.getTime()) return DELIVERY_DELAYED
  return `Arrives ${formatWeekdayDate(arrives)}`
}

/** The delivery row of an order's summary: with the day it arrives while one is still to come, as the headline says it, else the method alone. */
export function deliveryRow(order: DeliveryState & { deliveryMethod: 'standard' | 'express' }, now: Date = new Date()): string {
  if (isInProgress(order.status) && !isComingBack(order)) {
    if (arrivesToday(order, now)) return deliveryRowLabel(order.deliveryMethod, 'today')
    if (!isRunningLate(order, now)) return deliveryRowLabel(order.deliveryMethod, arrivalLabel(order.estimatedDelivery))
  }
  return order.deliveryMethod === 'express' ? 'Express delivery' : 'Delivery'
}

/**
 * One sentence for a row in the account: "Confirmed. Arrives Thursday 29 October.",
 * "On its way. Arrives today.", "Delivered on Tuesday 6 October.", "On its way. Delivery was
 * expected on Friday 23 October and has been delayed."
 */
export function statusSentence(order: DeliveryState, now: Date = new Date()): string {
  const headline = deliveryHeadline(order, now)
  if (order.status === 'delivered' || order.status === 'cancelled' || order.status === 'pending_payment') return `${headline}.`
  if (headline === NOT_DELIVERED) {
    return `${headline}. ${order.parcel === 'back' ? 'Your parcel has been returned to us' : 'Your parcel is being returned to us'}, and we will contact you to arrange another delivery or, if you have paid, a full refund.`
  }
  if (headline === DELIVERY_DELAYED) {
    return `${statusName(order.status)}. Delivery was expected on ${formatWeekdayDate(arrivalDate(order.estimatedDelivery))} and has been delayed.`
  }
  return `${statusName(order.status)}. ${headline}.`
}

/** Under "Delivery not completed" where a customer follows a parcel: where it is, and that the shop will be in touch. */
export function notDeliveredNote(returning: boolean): string {
  return `Your parcel ${returning ? 'is being returned' : 'has been returned'} to us. We will contact you to arrange another delivery or, if you have paid, a full refund.`
}

export interface TimelineInput {
  status: OrderStatus
  placedAt: Date | null
  createdAt: Date
  estimatedDelivery: string
  /** The carrier's scans, when the order has shipped. */
  shipmentEvents: readonly TrackingEvent[] | null | undefined
  /** When a packed order was packed, while it waits for the courier. Shown as done, not as a step to come. */
  packedAt?: Date | null
  /** Where its parcel is, when it has one. */
  parcel?: ParcelState | null
}

/** When a packed order was packed (orders packed before the time was kept: their last change); null at any other step. */
export function packedOn(order: { status: OrderStatus; packedAt: Date | null; updatedAt: Date }): Date | null {
  return order.status === 'packed' ? (order.packedAt ?? order.updatedAt) : null
}

/**
 * What the tracking timeline shows for an order: the carrier's scans, led by "Order placed", and
 * the steps still to come. Before dispatch the steps ahead are packing and shipping. An order
 * delivered without a delivery scan on record ends on its delivery day. An order sent again keeps the
 * scans of its first parcel, and its steps ahead are the new parcel's; while its parcel comes back
 * there are none. Null for orders that are cancelled or not yet paid for.
 */
export function timelineFor(order: TimelineInput): { events: TrackingEvent[]; upcoming: string[] | undefined } | null {
  if (order.status === 'cancelled' || order.status === 'pending_payment') return null
  // The delivery date an update replaced (`moved`) is for the office alone, so it is not sent to a browser.
  const events: TrackingEvent[] = (order.shipmentEvents ?? []).map(({ at, label, location }) => ({ at, label, ...(location ? { location } : {}) }))
  const has = (label: string) => events.some((e) => e.label.toLowerCase().startsWith(label.toLowerCase()))
  if (!has('Order placed')) events.unshift({ at: (order.placedAt ?? order.createdAt).toISOString(), label: 'Order placed' })
  if (order.status === 'delivered' && !has('Delivered')) {
    // Handed over at a stall in the afternoon, it was delivered as it was placed, not at noon.
    const placed = order.placedAt ?? order.createdAt
    const arrival = arrivalDate(order.estimatedDelivery)
    events.push({ at: (arrival < placed && sameIstDay(arrival, placed) ? placed : arrival).toISOString(), label: 'Delivered' })
  }
  const comingBack = isComingBack(order)
  const current = currentScans(events)
  if (order.status === 'packed' && !comingBack && order.packedAt && !current.some((e) => e.label === 'Packed')) {
    events.push({ at: order.packedAt.toISOString(), label: 'Packed' })
  }
  const upcoming = comingBack
    ? []
    : order.status === 'confirmed'
      ? ['Packed', 'Dispatched', ...FINAL_STEPS]
      : order.status === 'packed'
        ? ['Dispatched', ...FINAL_STEPS]
        : undefined
  return { events, upcoming }
}

/** "+919820041873" → "873", for "the mobile number ending 873". */
export function mobileEnding(e164: string): string {
  return e164.replace(/\D/g, '').slice(-3)
}
