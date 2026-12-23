/**
 * A parcel that does not reach its customer the first time: a delivery attempt that failed, a parcel
 * on its way back, back with the shop or lost by the courier, and the order sent again. Pure: the
 * office offers and records these (src/server/admin/order-parcels.ts), and the customer's pages read
 * them (src/lib/order-status.ts, tracking.ts).
 *
 *   dispatched → coming_back → back → sent again (with_courier) | cancelled
 *   dispatched → lost → sent again (with_courier) | cancelled
 */

import type { TrackingEvent } from './tracking'

export type ParcelState = 'with_courier' | 'coming_back' | 'back' | 'lost'

/** Why a delivery attempt failed: what staff choose, and how the tracking line says it to the customer. */
export const ATTEMPT_REASONS = [
  { value: 'no_one', label: 'No one was available', line: 'no one was available to receive the parcel' },
  { value: 'refused', label: 'Parcel refused at the door', line: 'the parcel was not accepted' },
  { value: 'address', label: 'Address not found', line: 'the address could not be found' },
  { value: 'phone', label: 'No answer by phone', line: 'you could not be reached by phone' },
  { value: 'other', label: 'Other reason', line: null },
] as const
export type AttemptReason = (typeof ATTEMPT_REASONS)[number]['value']

const ATTEMPTED = 'Delivery attempted'
const IN_TRANSIT = 'In transit'
const OUT_FOR_DELIVERY = 'Out for delivery'

/** "Delivery attempted: no one was available to receive the parcel". */
export function attemptLabel(reason: AttemptReason): string {
  const line = ATTEMPT_REASONS.find((r) => r.value === reason)?.line
  return line ? `${ATTEMPTED}: ${line}` : ATTEMPTED
}

/** The scans the office writes when a parcel turns back; the customer reads them on its tracking. */
export const COMING_BACK_LABEL = 'Returning to us'
export const BACK_LABEL = 'Returned to us'
export const LOST_LABEL = 'Reported lost by the courier'

const endsParcel = (label: string) => label === BACK_LABEL || label === LOST_LABEL

/** The minute a scan was made: staff type times without seconds, so scans of one minute stay in the order they were recorded. */
const minuteOf = (scan: TrackingEvent) => Math.floor(Date.parse(scan.at) / 60_000)

/** Scans oldest first: a courier's scan may be recorded after a later one. */
export function oldestFirst(events: readonly TrackingEvent[]): TrackingEvent[] {
  return [...events].sort((a, b) => minuteOf(a) - minuteOf(b))
}

/** Whether a scan (the last one recorded, unless `index` says another) was made before one already on record: it joins the history, and does not say where the parcel is now. */
export function isLateScan(scans: readonly TrackingEvent[], index = scans.length - 1): boolean {
  return scans.slice(0, index).some((recorded) => minuteOf(recorded) > minuteOf(scans[index]!))
}

/**
 * The scans of the parcel now on its way: those after the last one that ended an earlier parcel (back
 * with the shop, or lost). All of them for an order sent once.
 */
export function currentScans(events: readonly TrackingEvent[]): readonly TrackingEvent[] {
  const ended = events.findLastIndex((e) => endsParcel(e.label))
  return ended < 0 ? events : events.slice(ended + 1)
}

/** When the courier collected the parcel now on its way: its "Dispatched with…" scan ("Shipped with…" in orders sent before the wording changed); null without one. */
export function dispatchScan(events: readonly TrackingEvent[]): TrackingEvent | null {
  return currentScans(events).findLast((e) => /^(Dispatched|Shipped)\b/.test(e.label)) ?? null
}

/** When the parcel now on its way last went out for delivery; null before it has. */
export function outForDeliveryOn(events: readonly TrackingEvent[] | null | undefined): Date | null {
  const scan = oldestFirst(currentScans(events ?? [])).findLast((e) => e.label === OUT_FOR_DELIVERY)
  return scan ? new Date(scan.at) : null
}

/** The tracking updates staff add by hand: the latest one recorded can be removed. The steps of the order itself have their own ways back. */
const REMOVABLE = [IN_TRANSIT, OUT_FOR_DELIVERY, ATTEMPTED, COMING_BACK_LABEL, BACK_LABEL]

/** The latest update recorded for a parcel, when staff may remove it: null when it is a step of the order (dispatched, delivered, lost), or there is none. */
export function removableScan(events: readonly TrackingEvent[]): TrackingEvent | null {
  const last = events.at(-1)
  return last && REMOVABLE.some((label) => last.label.startsWith(label)) ? last : null
}

/**
 * Where a parcel on its way is, read from its scans: once an update is added, or the latest one, or
 * Delivered, is taken back. A courier's scan recorded late says nothing of it (`isLateScan`); an
 * attempt or a parcel turned back, which staff record with what happens next, always does. A parcel that
 * has turned back is still coming back, whatever hubs it has passed since, until the courier takes it
 * out for delivery or tries again.
 */
export function stateAfter(events: readonly TrackingEvent[]): { status: 'shipped' | 'out_for_delivery'; parcel: ParcelState } {
  const byCourier = (scan: TrackingEvent) => scan.label === IN_TRANSIT || scan.label === OUT_FOR_DELIVERY
  const scans = currentScans(events).filter((scan, i, all) => !byCourier(scan) || !isLateScan(all, i))
  const turnedBack = scans.findLastIndex((e) => e.label === COMING_BACK_LABEL)
  const triedAgain = scans.findLastIndex((e) => e.label === OUT_FOR_DELIVERY || e.label.startsWith(ATTEMPTED))
  return { status: scans.at(-1)?.label === OUT_FOR_DELIVERY ? 'out_for_delivery' : 'shipped', parcel: turnedBack > triedAgain ? 'coming_back' : 'with_courier' }
}

/** The delivery date an update replaced, to put back when the update is removed; null when it moved none, or the order has been given another date since. */
export function dateToPutBack(event: TrackingEvent, estimatedDelivery: string): string | null {
  return event.moved?.to === estimatedDelivery ? event.moved.from : null
}

/** How long after an order is marked as delivered the step can be undone. */
const UNDO_DELIVERED_HOURS = 24

/** What decides whether Delivered can still be undone. */
export interface DeliveredOrder {
  number: string
  /** When staff marked it as delivered (the last time they did); null when that is not on record. */
  markedAt: Date | null
  /** When each refund was recorded. */
  refundedAt: readonly Date[]
  /** A return of it that has not been cancelled: "RT-0121". */
  returnNumber: string | null
  /** Its cash on delivery has been paid to the shop by the courier. */
  courierPaid: boolean
}

/**
 * Why Delivered cannot be undone, as its order's page says in place of the button and the server when
 * it refuses; null while it can be. A refund recorded before the delivery (an item cancelled) says
 * nothing about the delivery, so it does not count.
 */
export function deliveryStays({ number, markedAt, refundedAt, returnNumber, courierPaid }: DeliveredOrder, now: Date): string | null {
  if (!markedAt || now.getTime() - markedAt.getTime() > UNDO_DELIVERED_HOURS * 3_600_000) return `Order ${number} was marked as delivered more than a day ago, so its delivery can no longer be undone.`
  if (refundedAt.some((at) => at > markedAt)) return `A refund has been recorded on order ${number} since it was marked as delivered, so its delivery cannot be undone.`
  if (returnNumber) return `Return ${returnNumber} has been requested for order ${number}, so its delivery cannot be undone.`
  if (courierPaid) return `The courier’s payment for order ${number} has been recorded, so its delivery cannot be undone until that payment is removed.`
  return null
}

/** Whether a parcel's courier and AWB are the ones its order is with now: not while the order waits to be sent again. */
export function isCurrentParcel(shipment: { state?: ParcelState | null }): boolean {
  return shipment.state !== 'back' && shipment.state !== 'lost'
}
