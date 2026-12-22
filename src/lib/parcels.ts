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
  { value: 'address', label: 'Address not found', line: 'the courier could not find the address' },
  { value: 'phone', label: 'No answer by phone', line: 'the courier could not reach you by phone' },
  { value: 'other', label: 'Other reason', line: null },
] as const
export type AttemptReason = (typeof ATTEMPT_REASONS)[number]['value']

const ATTEMPTED = 'Delivery attempted'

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

/** The tracking updates staff add by hand: the latest one can be removed. The steps of the order itself have their own ways back. */
const REMOVABLE = ['In transit', 'Out for delivery', ATTEMPTED, COMING_BACK_LABEL, BACK_LABEL]

/** The latest update of a parcel, when staff may remove it: null when it is a step of the order (dispatched, delivered, lost), or there is none. */
export function removableScan(events: readonly TrackingEvent[]): TrackingEvent | null {
  const last = events.at(-1)
  return last && REMOVABLE.some((label) => last.label.startsWith(label)) ? last : null
}

/** Where the parcel is once its latest update is removed: read from the updates left. */
export function stateAfter(events: readonly TrackingEvent[]): { status: 'shipped' | 'out_for_delivery'; parcel: ParcelState } {
  const label = events.at(-1)?.label
  return { status: label === 'Out for delivery' ? 'out_for_delivery' : 'shipped', parcel: label === COMING_BACK_LABEL ? 'coming_back' : 'with_courier' }
}

/** Whether a parcel's courier and AWB are the ones its order is with now: not while the order waits to be sent again. */
export function isCurrentParcel(shipment: { state?: ParcelState | null }): boolean {
  return shipment.state !== 'back' && shipment.state !== 'lost'
}
