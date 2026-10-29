/**
 * The rules of an order's and a return's progress in the office, shared by the server (which
 * enforces them), the pages (which offer only the next steps) and the customer messages. Pure:
 * no request or database. See src/server/admin/orders.ts and returns.ts.
 *
 *   confirmed → packed → shipped → out_for_delivery → delivered
 *   confirmed | packed → cancelled (restocked; a paid order gets a pending refund)
 *
 *   pickup_scheduled → picked_up → received → refunded (or exchanged, when nothing in it is refunded)
 *   requested | pickup_scheduled → cancelled
 */

import type { OrderStatus } from './order-status'

export const CARRIERS = ['Blue Dart', 'Delhivery', 'DTDC', 'India Post'] as const

/** Why an order is cancelled: the staff member's words, and what the customer is told. */
export const CANCEL_REASONS = [
  { value: 'customer', label: 'The customer asked' },
  { value: 'unavailable', label: 'An item is not available' },
  { value: 'undeliverable', label: 'We cannot deliver to the address' },
  { value: 'payment', label: 'The payment could not be confirmed' },
  { value: 'other', label: 'Another reason' },
] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]['value']

export function cancelReasonLabel(reason: string): string {
  return CANCEL_REASONS.find((r) => r.value === reason)?.label ?? 'Another reason'
}

/** What a tracking update says: the parcel moving between hubs, or with the courier on the last stretch. */
export const TRACKING_KINDS = [
  { value: 'in_transit', label: 'In transit' },
  { value: 'out_for_delivery', label: 'Out for delivery' },
] as const
export type TrackingKind = (typeof TRACKING_KINDS)[number]['value']

/** Why a refund is given outside a return or a cancellation. */
export const REFUND_REASONS = [
  { value: 'goodwill', label: 'A gesture of goodwill' },
  { value: 'late_express', label: 'Express delivery arrived late' },
  { value: 'faulty', label: 'An item was faulty' },
  { value: 'wrong_item', label: 'We sent the wrong item' },
  { value: 'duplicate_payment', label: 'The payment was taken twice' },
  { value: 'cancelled', label: 'The order was cancelled' },
  { value: 'other', label: 'Another reason' },
] as const
export type RefundReason = (typeof REFUND_REASONS)[number]['value']

export function refundReasonLabel(reason: string): string {
  return REFUND_REASONS.find((r) => r.value === reason)?.label ?? reason
}

/** The next step in fulfilling an order, which is the page's primary action; null when there is none. */
export type OrderStep = 'pack' | 'ship' | 'track' | 'deliver'

export function nextOrderStep(status: OrderStatus): OrderStep | null {
  switch (status) {
    case 'confirmed':
      return 'pack'
    case 'packed':
      return 'ship'
    case 'shipped':
      return 'track'
    case 'out_for_delivery':
      return 'deliver'
    default:
      return null
  }
}

/** Orders can be cancelled until the courier has them. */
export function canCancelOrder(status: OrderStatus): boolean {
  return status === 'confirmed' || status === 'packed'
}

/** A delivery can be recorded once the parcel is with the courier. */
export function canMarkDelivered(status: OrderStatus): boolean {
  return status === 'shipped' || status === 'out_for_delivery'
}

export type ReturnStatus = 'requested' | 'pickup_scheduled' | 'picked_up' | 'received' | 'refunded' | 'exchanged' | 'cancelled'
export type ReturnStep = 'pick_up' | 'receive' | 'refund' | 'exchange'

/**
 * The next step for a return: collect it, receive it at the atelier, then refund it (or, when
 * nothing in it is refunded, close it as exchanged).
 */
export function nextReturnStep(status: ReturnStatus, refundAmount: number): ReturnStep | null {
  switch (status) {
    case 'requested':
    case 'pickup_scheduled':
      return 'pick_up'
    case 'picked_up':
      return 'receive'
    case 'received':
      return refundAmount > 0 ? 'refund' : 'exchange'
    default:
      return null
  }
}

/** A return can be cancelled until the courier has collected it. */
export function canCancelReturn(status: ReturnStatus): boolean {
  return status === 'requested' || status === 'pickup_scheduled'
}

/** An AWB as typed ("7731 2045 881") without its spaces; letters in capitals. */
export function normaliseAwb(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase()
}

/** Carriers' tracking numbers: 8 to 20 letters and digits. */
export function isAwb(value: string): boolean {
  return /^[A-Z0-9]{8,20}$/.test(value)
}

/**
 * A time typed in a `datetime-local` field ("2026-10-29T14:15"), read as India Standard Time;
 * null when it is not one.
 */
export function istDateTime(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const date = new Date(`${value}:00+05:30`)
  return Number.isNaN(date.getTime()) ? null : date
}

/** A Date as a `datetime-local` value in India Standard Time: "2026-10-29T14:15". */
export function istDateTimeValue(date: Date): string {
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 16)
}
