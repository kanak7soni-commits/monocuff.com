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

import { store } from '@/theme/store'
import { formatWeekdayDate } from './dates'
import { formatINR } from './money'
import type { OrderStatus } from './order-status'

/** The couriers the store can use besides its own. */
export const OTHER_CARRIERS: readonly string[] = ['Blue Dart', 'Delhivery', 'DTDC', 'India Post']

/**
 * The couriers staff choose from when an order leaves: the store's own (Settings, Delivery) first,
 * the default, then the others it can use.
 */
export function carriers(storeCarrier: string): string[] {
  return [...new Set([storeCarrier, ...OTHER_CARRIERS])]
}

/** Why an order is cancelled: the staff member's words, and what the customer is told. */
export const CANCEL_REASONS = [
  { value: 'customer', label: 'Customer request' },
  { value: 'unavailable', label: 'Item unavailable' },
  { value: 'undeliverable', label: 'Courier cannot deliver to this address' },
  { value: 'payment', label: 'Payment not confirmed' },
  { value: 'other', label: 'Other reason' },
] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]['value']

export function cancelReasonLabel(reason: string): string {
  return CANCEL_REASONS.find((r) => r.value === reason)?.label ?? 'Other reason'
}

/** What a tracking update says: the parcel moving between hubs, or with the courier on the last stretch. */
export const TRACKING_KINDS = [
  { value: 'in_transit', label: 'In transit' },
  { value: 'out_for_delivery', label: 'Out for delivery' },
] as const
export type TrackingKind = (typeof TRACKING_KINDS)[number]['value']

/** Why a refund is given, as staff choose it on an order's page (Issue refund). */
export const REFUND_REASONS = [
  { value: 'goodwill', label: 'Goodwill gesture' },
  { value: 'late_express', label: 'Late express delivery' },
  { value: 'faulty', label: 'Faulty item' },
  { value: 'wrong_item', label: 'Wrong item sent' },
  { value: 'duplicate_payment', label: 'Duplicate payment' },
  { value: 'cancelled', label: 'Order cancelled' },
  { value: 'other', label: 'Other reason' },
] as const
export type RefundReason = (typeof REFUND_REASONS)[number]['value']

/**
 * The reasons Issue refund offers on an order's page: "Order cancelled" once it is, and
 * "Late express delivery" only for an order sent by express, which is switched off to
 * start with (STITCHFORD.md §5).
 */
export function refundReasonsFor(order: { status: string; deliveryMethod: string }) {
  return REFUND_REASONS.filter((r) => (r.value !== 'cancelled' || order.status === 'cancelled') && (r.value !== 'late_express' || order.deliveryMethod === 'express'))
}

/** Reasons the office records for itself: a return refunded, and a payment taken after its order had closed. */
const RECORDED_REASONS: Record<string, string> = {
  returned: 'Items returned',
  refund_due: 'Payment received after the order was closed',
}

export function refundReasonLabel(reason: string): string {
  return REFUND_REASONS.find((r) => r.value === reason)?.label ?? RECORDED_REASONS[reason] ?? 'Other reason'
}

/** Why a return is cancelled before the courier collects it. */
export const RETURN_CANCEL_REASONS = [
  { value: 'customer', label: 'Customer request' },
  { value: 'outside_window', label: 'Outside the return window' },
  { value: 'other', label: 'Other reason' },
] as const
export type ReturnCancelReason = (typeof RETURN_CANCEL_REASONS)[number]['value']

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

/** Where an order stands, as the office's refusals say it: "Order SF-0421 has been delivered, so it cannot be packed." */
export function orderStands(status: OrderStatus): string {
  switch (status) {
    case 'pending_payment':
      return 'is awaiting payment'
    case 'confirmed':
      return 'has not been packed yet'
    case 'packed':
      return 'has not been dispatched yet'
    case 'shipped':
      return 'has been dispatched'
    case 'out_for_delivery':
      return 'is out for delivery'
    case 'delivered':
      return 'has been delivered'
    case 'cancelled':
      return 'has been cancelled'
  }
}

export type ReturnStatus = 'requested' | 'pickup_scheduled' | 'picked_up' | 'received' | 'refunded' | 'exchanged' | 'cancelled'
export type ReturnStep = 'pick_up' | 'receive' | 'refund' | 'exchange'

/**
 * The next step for a return: collect it, receive it, then refund it (or, when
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

/** Where a return stands, for the same refusals: "Return RT-0121 has been picked up, so it can no longer be cancelled." */
export function returnStands(status: ReturnStatus): string {
  switch (status) {
    case 'requested':
    case 'pickup_scheduled':
      return 'has not been picked up yet'
    case 'picked_up':
      return 'has been picked up'
    case 'received':
      return 'has been received'
    case 'refunded':
      return 'has been refunded'
    case 'exchanged':
      return 'has been exchanged'
    case 'cancelled':
      return 'has been cancelled'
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

/** A Date as a `date` field's value in India Standard Time: "2026-10-29". */
export function istDateValue(date: Date): string {
  return istDateTimeValue(date).slice(0, 10)
}

/** A `date` field's value ("2026-10-29") as midnight at the start of that day in India; null when it is not a real day. */
export function istDayStart(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00+05:30`)
  return Number.isNaN(date.getTime()) || istDateValue(date) !== value ? null : date
}

/** Whole days from one IST calendar day to another ("2026-10-29" to "2026-10-31" is 2). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

const RETURN_NUMBER = new RegExp(`^${store.returnPrefix}-\\d{4,9}$`)

/** A return number as the shop writes it: "RT-0120". */
export function isReturnNumber(value: unknown): value is string {
  return typeof value === 'string' && RETURN_NUMBER.test(value)
}

/**
 * What staff type in an order search, read as an order number when it can be one: "SF-0421",
 * "sf0421", "421" → "SF-0421". Null otherwise.
 */
export function orderNumberFromSearch(raw: string): string | null {
  const match = raw.trim().toUpperCase().replace(/\s+/g, '').match(new RegExp(`^(?:${store.orderPrefix})?-?(\\d{1,6})$`))
  if (!match) return null
  const n = Number(match[1])
  return n > 0 ? `${store.orderPrefix}-${String(n).padStart(4, '0')}` : null
}

/** The same for returns: "RT-0120", "rt120", "120" → "RT-0120". */
export function returnNumberFromSearch(raw: string): string | null {
  const match = raw.trim().toUpperCase().replace(/\s+/g, '').match(new RegExp(`^(?:${store.returnPrefix})?-?(\\d{1,6})$`))
  if (!match) return null
  const n = Number(match[1])
  return n > 0 ? `${store.returnPrefix}-${String(n).padStart(4, '0')}` : null
}

/** A search term inside a LIKE pattern, with its own % and _ taken literally. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/** "The Oxford Shirt in Sky, size M": an order line or return line for staff. */
export function lineTitle(line: { name: string; colourName: string; size: string }): string {
  return `${line.name} in ${line.colourName}, size ${line.size}`
}

/* ───────────────────────── The audit trail in words ───────────────────────── */

const money = (paise: unknown) => (typeof paise === 'number' ? formatINR(paise) : null)
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)

/** Where an audited refund went, from the masked payee the log keeps. */
function auditedRoute(method: unknown, payee: unknown): string {
  const p = (payee ?? {}) as { upiId?: string; account?: string; ifsc?: string }
  if (method === 'upi') return p.upiId ? `to UPI ID ${p.upiId}` : 'to a UPI ID'
  if (method === 'bank') return p.account ? `to bank account ${p.account}${p.ifsc ? `, ${p.ifsc}` : ''}` : 'to a bank account'
  return 'to the original payment method'
}

/**
 * A line of detail for an audit entry about an order or a return, in words: "Delhivery, AWB
 * 77312045881. Arrives Saturday 31 October.", "₹12,800 to UPI ID meera@okaxis. Goodwill
 * gesture." Null when there is nothing to add to the entry's label.
 */
export function auditDetail(action: string, detail: Record<string, unknown>): string | null {
  const parts: (string | null)[] = []
  switch (action) {
    case 'order.shipped':
      parts.push(`${text(detail.carrier) ?? 'Courier'}, AWB ${text(detail.awb) ?? ''}.`)
      if (text(detail.arrives)) parts.push(`Arrives ${formatWeekdayDate(new Date(`${detail.arrives}T12:00:00+05:30`))}.`)
      break
    case 'order.tracking_added':
    case 'order.out_for_delivery':
      parts.push(`${text(detail.label) ?? 'Update'}${text(detail.location) ? `, ${detail.location}` : ''}.`)
      if (text(detail.arrives)) parts.push(`New delivery date ${formatWeekdayDate(new Date(`${detail.arrives}T12:00:00+05:30`))}.`)
      break
    case 'order.delivered':
      if (money(detail.cashCollected)) parts.push(`${money(detail.cashCollected)} collected in cash.`)
      break
    case 'order.cancelled':
      parts.push(`${cancelReasonLabel(String(detail.reason ?? 'other'))}.`)
      if (typeof detail.restocked === 'number') parts.push(`${detail.restocked} ${detail.restocked === 1 ? 'item' : 'items'} returned to stock.`)
      if (money(detail.refund)) parts.push(`Refund of ${money(detail.refund)} due.`)
      parts.push(text(detail.note))
      break
    case 'refund.issued':
      parts.push(`${money(detail.amount) ?? ''} ${auditedRoute(detail.method, detail.payee)}. ${refundReasonLabel(String(detail.reason ?? 'other'))}.`)
      parts.push(text(detail.note))
      break
    case 'refund.processed':
      parts.push(`${money(detail.amount) ?? ''} refunded${text(detail.reference) ? `, reference ${detail.reference}` : ''}.`)
      break
    case 'return.picked_up': {
      const sizes = Array.isArray(detail.handedOver) ? (detail.handedOver as string[]) : []
      if (sizes.length) parts.push(sizes.length === 1 ? `Size ${sizes[0]} delivered at pickup.` : `Sizes ${sizes.join(', ')} delivered at pickup.`)
      break
    }
    case 'return.received': {
      const lines = Array.isArray(detail.lines) ? (detail.lines as { name?: string; restocked?: boolean; note?: string | null }[]) : []
      for (const line of lines) {
        const note = line.note?.trim().replace(/[.\s]+$/, '')
        parts.push(`${line.name ?? 'Item'}: ${line.restocked ? 'returned to stock' : 'not returned to stock'}.${note ? ` ${note}.` : ''}`)
      }
      break
    }
    case 'return.refunded':
      parts.push(money(detail.amount) ? `${money(detail.amount)} refunded.` : null)
      break
    case 'return.cancelled':
      parts.push(`${RETURN_CANCEL_REASONS.find((r) => r.value === detail.reason)?.label ?? 'Other reason'}.`)
      parts.push(text(detail.note))
      break
    default:
      return null
  }
  const line = parts.filter(Boolean).join(' ').trim()
  return line || null
}

/**
 * Where a refund back the way the customer paid goes, for staff: "the card ending 1111", "the UPI
 * account ananyarao@okicici", "the bank account it was paid from".
 */
export function refundBackTo(payment: { method: string; cardLast4?: string | null; upiId?: string | null } | null | undefined): string {
  switch (payment?.method) {
    case 'card':
      return payment.cardLast4 ? `the card ending ${payment.cardLast4}` : 'the card it was paid with'
    case 'upi':
      return payment.upiId ? `the UPI account ${payment.upiId}` : 'the UPI account it was paid from'
    case 'netbanking':
      return 'the bank account it was paid from'
    case 'cod':
      return 'a UPI ID or bank account in the customer’s name'
    default:
      return 'the original payment method'
  }
}

/** The same at the start of a line: "The card ending 1111". */
export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** A stamp inside a sentence: "Today, 10:12 am" → "today, 10:12 am" ("Placed today, 10:12 am by …"). */
export function inSentence(stamp: string): string {
  return stamp.replace(/^(Today|Yesterday)\b/, (word) => word.toLowerCase())
}
