/**
 * How an order's progress reads to the customer, in the account, on the order page and on guest
 * tracking: "Arrives Tuesday 27 October", "Delivered on Tuesday 6 October", "Confirmed". Pure:
 * pass `now` for "today".
 */

import { formatWeekdayDate, istParts } from './dates'
import { arrivalDate } from './order-summary'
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
}

/** The headline of an order still on its way after its delivery date. The pages add the date it was expected. */
export const DELIVERY_DELAYED = 'Delivery delayed'

/**
 * The headline for an order's delivery: "Arrives Tuesday 27 October", "Arrives today",
 * "Delivered on Tuesday 6 October", "Cancelled". An order still on its way after its delivery date
 * reads "Delivery delayed" rather than showing a date that has passed.
 */
export function deliveryHeadline(order: DeliveryState, now: Date = new Date()): string {
  if (order.status === 'cancelled') return 'Cancelled'
  if (order.status === 'delivered') {
    return order.deliveredAt ? `Delivered on ${formatWeekdayDate(order.deliveredAt)}` : 'Delivered'
  }
  if (order.status === 'out_for_delivery') return 'Arrives today'
  if (order.status === 'pending_payment') return 'Awaiting payment'
  const arrives = arrivalDate(order.estimatedDelivery)
  if (sameIstDay(arrives, now)) return 'Arrives today'
  if (arrives.getTime() < now.getTime()) return DELIVERY_DELAYED
  return `Arrives ${formatWeekdayDate(arrives)}`
}

/**
 * One sentence for a row in the account: "Confirmed. Arrives Thursday 29 October.",
 * "On its way. Arrives today.", "Delivered on Tuesday 6 October.", "On its way. Delivery was
 * expected on Friday 23 October and has been delayed."
 */
export function statusSentence(order: DeliveryState, now: Date = new Date()): string {
  const headline = deliveryHeadline(order, now)
  if (order.status === 'delivered' || order.status === 'cancelled' || order.status === 'pending_payment') return `${headline}.`
  if (headline === DELIVERY_DELAYED) {
    return `${statusName(order.status)}. Delivery was expected on ${formatWeekdayDate(arrivalDate(order.estimatedDelivery))} and has been delayed.`
  }
  return `${statusName(order.status)}. ${headline}.`
}

export interface TimelineInput {
  status: OrderStatus
  placedAt: Date | null
  createdAt: Date
  estimatedDelivery: string
  /** The carrier's scans, when the order has shipped. */
  shipmentEvents: readonly TrackingEvent[] | null | undefined
  /**
   * When a packed order was packed, while it waits for the courier (the order's `updated_at`:
   * packing is the last change made to a packed order). Shown as done, not as a step to come.
   */
  packedAt?: Date | null
}

/**
 * What the tracking timeline shows for an order: the carrier's scans, led by "Order placed", and
 * the steps still to come. Before dispatch the steps ahead are packing and shipping. An order
 * delivered without a delivery scan on record ends on its delivery day. Null for orders that are
 * cancelled or not yet paid for.
 */
export function timelineFor(order: TimelineInput): { events: TrackingEvent[]; upcoming: string[] | undefined } | null {
  if (order.status === 'cancelled' || order.status === 'pending_payment') return null
  const events: TrackingEvent[] = [...(order.shipmentEvents ?? [])]
  const has = (label: string) => events.some((e) => e.label.toLowerCase().startsWith(label.toLowerCase()))
  if (!has('Order placed')) events.unshift({ at: (order.placedAt ?? order.createdAt).toISOString(), label: 'Order placed' })
  if (order.status === 'delivered' && !has('Delivered')) {
    events.push({ at: arrivalDate(order.estimatedDelivery).toISOString(), label: 'Delivered' })
  }
  if (order.status === 'packed' && order.packedAt && !has('Packed')) {
    events.push({ at: order.packedAt.toISOString(), label: 'Packed' })
  }
  const upcoming =
    order.status === 'confirmed'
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
