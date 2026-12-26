/**
 * The rules of an order's and a return's progress in the office, shared by the server (which
 * enforces them), the pages (which offer only the next steps) and the customer messages. Pure:
 * no request or database. See src/server/admin/orders.ts and returns.ts.
 *
 *   confirmed → packed → shipped → out_for_delivery → delivered
 *   confirmed | packed → cancelled (restocked; a paid order gets a pending refund)
 *   shipped | out_for_delivery → packed (the parcel came back: sent again or cancelled)
 *                              → confirmed (lost by the courier and sent again) | cancelled (lost)
 *
 *   pickup_scheduled → picked_up → received → refunded (or exchanged, when an item was exchanged and
 *   none refunded, or closed, when neither was); sent by the customer, it is received without a pickup
 *   received → pickup_scheduled | picked_up (marked by mistake: it is on its way again)
 *            → picked_up (its items are to be checked again, whoever sent the parcel, as it is here)
 *   requested | pickup_scheduled → cancelled
 */

import { store } from '@/theme/store'
import { countLabel } from './admin-format'
import { formatWeekdayDate } from './dates'
import { formatINR } from './money'
import { collectedPhrase, orderSourceLabel, type CollectedAs } from './office-orders'
import type { OrderStatus } from './order-status'
import { itemNames, paidBy, type PaymentMethod } from './order-summary'
import { ATTEMPT_REASONS, type ParcelState } from './parcels'
import { whyRefundDue } from './refunds'
import { sentenceCase } from './return-terms'
import { eachNewSize, forNewSize, ONE_SIZE, type Exchanged } from './sizes'
import { OWN_DELIVERY, type Courier } from './courier'

/** What staff choose from when an order is dispatched: the couriers that are on (Settings, Delivery), the usual one first, then the shop's own delivery. */
export function carriers(couriers: readonly Courier[]): string[] {
  return [...couriers.filter((c) => c.on).map((c) => c.name), OWN_DELIVERY]
}

/** Why an order is cancelled: the staff member's words, and what the customer is told. */
export const CANCEL_REASONS = [
  { value: 'customer', label: 'Customer request' },
  { value: 'unavailable', label: 'Item unavailable' },
  { value: 'undeliverable', label: 'Courier cannot deliver to this address' },
  { value: 'payment', label: 'Payment not confirmed' },
  { value: 'undelivered', label: 'Returned by the courier' },
  { value: 'lost', label: 'Lost by the courier' },
  { value: 'other', label: 'Other reason' },
] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]['value']

/** The reasons offered for an order: "Returned by the courier" only for one whose parcel came back, and first; a lost parcel has a step of its own. */
export function cancelReasonsFor(order: { parcel: ParcelState | null }): readonly { value: CancelReason; label: string }[] {
  const usual = CANCEL_REASONS.filter((r) => r.value !== 'undelivered' && r.value !== 'lost')
  return order.parcel === 'back' ? [...CANCEL_REASONS.filter((r) => r.value === 'undelivered'), ...usual] : usual
}

export function cancelReasonLabel(reason: string): string {
  return CANCEL_REASONS.find((r) => r.value === reason)?.label ?? 'Other reason'
}

/**
 * Why cancelling leaves nothing to refund, for staff about to do it: nothing was paid, the refund of it
 * is recorded and still to be paid, or it has gone back already (the order's `refundSummary`).
 */
export function nothingToRefund({ paid, pending }: { paid: number; pending: number }): string {
  if (!paid) return 'No payment was taken, so no refund is due.'
  if (pending) return `A refund of ${formatINR(pending)} is already due, so no further refund is added.`
  return 'The payment has already been refunded in full, so no further refund is due.'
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
  { value: 'late_express', label: 'Delivery arrived late' },
  { value: 'faulty', label: 'Faulty item' },
  { value: 'wrong_item', label: 'Wrong item sent' },
  { value: 'duplicate_payment', label: 'Duplicate payment' },
  { value: 'cancelled', label: 'Order cancelled' },
  { value: 'other', label: 'Other reason' },
] as const
export type RefundReason = (typeof REFUND_REASONS)[number]['value']

/**
 * The reasons Issue refund offers on an order's page: "Order cancelled" only once it is. The terms
 * promise a refund for any delivery that is late through our fault, so that reason is on every
 * order; its value keeps the name it had when only express orders offered it.
 */
export function refundReasonsFor(order: { status: string }) {
  return REFUND_REASONS.filter((r) => r.value !== 'cancelled' || order.status === 'cancelled')
}

/** Reasons the office records for itself: a return refunded, items cancelled, and with an order cancelled, a payment it had been placed without. */
const RECORDED_REASONS: Record<string, string> = {
  returned: 'Items returned',
  refund_due: `Payment received ${whyRefundDue(true)}`,
  items_cancelled: 'Items cancelled',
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

export type ReturnStatus = 'requested' | 'pickup_scheduled' | 'picked_up' | 'received' | 'refunded' | 'exchanged' | 'closed' | 'cancelled'
export type ReturnStep = 'pick_up' | 'receive' | 'refund' | 'send_new_size' | 'send_back' | 'exchange' | 'close'

/** The states a return ends in. One refunded can still have a parcel to send the customer (`parcelToSend`, src/server/returns.ts). */
export const RETURN_ENDS = ['refunded', 'exchanged', 'closed', 'cancelled'] as const satisfies readonly ReturnStatus[]
export const returnEnded = (status: ReturnStatus): boolean => RETURN_ENDS.some((end) => end === status)

/** What decides a return's next step. */
export interface ReturnFacts {
  status: ReturnStatus
  sentBy: 'pickup' | 'customer'
  refundAmount: number
  exchangeAt: 'pickup' | 'after'
  exchangeSentOn: string | null
  sentBackAt: Date | null
  /** The customer does not want the items not accepted, so they are not sent back. */
  notWantedAt: Date | null
  /** Each item: the size it is exchanged for, if any, whether it was accepted (null until it is received), how many are booked and came, and how many of its new size the customer has been given (null until then). */
  lines: readonly { exchangeSize: string | null; accepted: boolean | null; quantity: number; receivedQuantity: number | null; newSizeQuantity: number | null }[]
}

type ReturnedItem = ReturnFacts['lines'][number]
/** An item with the refund that paid for it, once another of its return is refunded after it. */
type RefundedItem = ReturnedItem & { refundId: string | null }

/** What is known of an item once its parcel has been checked; nothing while the return is being booked. */
type Checked = Partial<Pick<ReturnedItem, 'accepted' | 'receivedQuantity' | 'newSizeQuantity'>>

/** How many of an item came back, or are booked until its parcel has been checked. */
const came = (line: Pick<ReturnedItem, 'quantity'> & Checked) => line.receivedQuantity ?? line.quantity

/** An item the return refunds or exchanges: booked, or come back and accepted. Not one refused, nor one that was not in the parcel. */
export const inReturn = (line: Pick<ReturnedItem, 'quantity'> & Checked) => line.accepted !== false && came(line) > 0

/** What the return sends for the items it exchanges, for the words that name it (./sizes.ts): what the customer has been given, whatever the parcel then held; until then, a new size for every item booked, or come back and accepted. */
export const exchangedOf = (lines: readonly (Pick<ReturnedItem, 'exchangeSize' | 'quantity'> & Checked)[]): Exchanged[] =>
  lines.flatMap((l) => {
    const quantity = l.newSizeQuantity ?? (inReturn(l) ? came(l) : 0)
    return l.exchangeSize && quantity ? { size: l.exchangeSize, quantity } : []
  })

/** The new size of every item accepted has left stock: at the pickup, or in a parcel of its own. */
export function newSizeGone(ret: Pick<ReturnFacts, 'status' | 'exchangeAt' | 'exchangeSentOn'>): boolean {
  return ret.exchangeAt === 'pickup' ? !canCancelReturn(ret.status) && ret.status !== 'cancelled' : ret.exchangeSentOn !== null
}

/** Beside an exchange that cannot be made as it was booked: "New size L out of stock", "Only 1 of new size L in stock", "Replacement out of stock". */
export function newSizeShort({ size, stock }: { size: string; stock: number }): string {
  if (size === ONE_SIZE) return stock > 0 ? `Only ${stock} ${stock === 1 ? 'replacement' : 'replacements'} in stock` : 'Replacement out of stock'
  return stock > 0 ? `Only ${stock} of new size ${size} in stock` : `New size ${size} out of stock`
}

/** A new size is still to be sent: the old item has been collected, or received and accepted. One the customer sent waits while it is checked again. */
export function newSizesToSend(ret: ReturnFacts): boolean {
  const back = (ret.status === 'picked_up' && ret.sentBy === 'pickup') || ret.status === 'received' || ret.status === 'refunded'
  return back && ret.exchangeAt === 'after' && !ret.exchangeSentOn && ret.lines.some((l) => l.exchangeSize && inReturn(l))
}

/** Items were not accepted and are still to go back to the customer. */
export function itemsToSendBack(ret: ReturnFacts): boolean {
  return (ret.status === 'received' || ret.status === 'refunded') && !ret.sentBackAt && !ret.notWantedAt && ret.lines.some((l) => l.accepted === false && came(l) > 0)
}

/**
 * The next step for a return: collect it (unless the customer sends it), receive it, then send the
 * new size, refund it, send back what was not accepted, and complete it. The new size comes first of
 * these: until it has left stock it can sell out, and its item is then refunded with the others. It is
 * complete as an exchange when an item was exchanged; when none was, it is closed.
 */
export function nextReturnStep(ret: ReturnFacts): ReturnStep | null {
  switch (ret.status) {
    case 'requested':
    case 'pickup_scheduled':
      return ret.sentBy === 'customer' ? 'receive' : 'pick_up'
    case 'picked_up':
      return 'receive'
    case 'received':
      if (newSizesToSend(ret)) return 'send_new_size'
      if (ret.refundAmount > 0) return 'refund'
      if (itemsToSendBack(ret)) return 'send_back'
      return exchangedOf(ret.lines).length ? 'exchange' : 'close'
    case 'refunded':
      return newSizesToSend(ret) ? 'send_new_size' : itemsToSendBack(ret) ? 'send_back' : null
    default:
      return null
  }
}

/** How a return stood before it was received: collected by our courier, or on its way with the customer's own. */
export const beforeReceipt = ({ sentBy }: Pick<ReturnFacts, 'sentBy'>): ReturnStatus => (sentBy === 'customer' ? 'pickup_scheduled' : 'picked_up')

/** Whether the new size of an exchange was sent after its return was marked as received, by the return's history, newest first. */
export function newSizeSentSince(history: readonly { action: string }[]): boolean {
  const received = history.findIndex((h) => h.action === 'return.received')
  return history.slice(0, Math.max(0, received)).some((h) => h.action === 'return.new_size_sent')
}

/**
 * Why Received cannot be undone, as the return's page says in place of the button and the server when it
 * refuses; null while it can be: until a payment has been recorded for the return, or a parcel has gone to
 * its customer, because it was received.
 */
export function receiptStays(ret: { number: string; courierPaidAt: Date | null; sentBackAt: Date | null }, since: { refund: boolean; newSize: boolean }): string | null {
  if (since.refund) return `A refund has been recorded for return ${ret.number}, so it stays marked as received.`
  if (ret.courierPaidAt) return `The courier charge for return ${ret.number} has been reimbursed, so it stays marked as received.`
  if (since.newSize) return `The exchange for return ${ret.number} has been dispatched since it was received, so it stays marked as received.`
  if (ret.sentBackAt) return `The items not accepted in return ${ret.number} have been sent back, so it stays marked as received.`
  return null
}

/** What a return gives the customer, for the office's lists and files. Closed or cancelled, it gave nothing. */
export function returnOutcome({ status, resolution }: { status: ReturnStatus; resolution: 'refund' | 'exchange' }): 'Refund' | 'Exchange' | 'None' {
  if (status === 'closed' || status === 'cancelled') return 'None'
  return status === 'exchanged' || resolution === 'exchange' ? 'Exchange' : 'Refund'
}

/** The customer sent the parcel, and their courier charge can be paid back by itself. While a refund is due it is recorded with that instead. */
export function courierToReimburse(ret: Pick<ReturnFacts, 'status' | 'sentBy' | 'refundAmount'> & { courierPaidAt: Date | null }): boolean {
  const received = ret.status === 'received' ? ret.refundAmount === 0 : ret.status === 'refunded' || ret.status === 'exchanged' || ret.status === 'closed'
  return ret.sentBy === 'customer' && ret.courierPaidAt === null && received
}

/**
 * The items one refund of a return is for: those marked with it, or, for its only or latest refund and
 * for the one still due (null), those not marked with any. Never an item exchanged, not accepted or
 * that did not come.
 */
export function itemsOfRefund<L extends RefundedItem>(lines: readonly L[], refundId: string | null): L[] {
  const refunded = lines.filter((l) => !l.exchangeSize && inReturn(l))
  const marked = refunded.filter((l) => l.refundId !== null && l.refundId === refundId)
  return marked.length ? marked : refunded.filter((l) => l.refundId === null)
}

/** The items a return has refunded, by the refunds paid for it. An item to be refunded is not among them when nothing was left to refund, or when the return was closed without its refund. */
export function itemsRefunded<L extends RefundedItem>(lines: readonly L[], paid: readonly { id: string }[]): L[] {
  const refunded = new Set(paid.flatMap(({ id }) => itemsOfRefund(lines, id)))
  return lines.filter((l) => refunded.has(l))
}

/** Why a received return is closed without a refund. `not_wanted` alone closes one whose items not accepted were still to be sent back. */
export const RETURN_CLOSE_REASONS = [
  { value: 'refunded', label: 'Already refunded' },
  { value: 'refused', label: 'Items not accepted' },
  { value: 'not_wanted', label: 'Customer does not want the items back' },
  { value: 'other', label: 'Other reason' },
] as const
export type ReturnCloseReason = (typeof RETURN_CLOSE_REASONS)[number]['value']

/** Where a return stands, for the same refusals: "Return RT-0121 has been picked up, so it can no longer be cancelled." One the customer sends has no pickup. */
export function returnStands({ status, sentBy }: Pick<ReturnFacts, 'status' | 'sentBy'>): string {
  switch (status) {
    case 'requested':
    case 'pickup_scheduled':
      return sentBy === 'customer' ? 'has not arrived yet' : 'has not been picked up yet'
    case 'picked_up':
      return sentBy === 'customer' ? 'has arrived' : 'has been picked up'
    case 'received':
      return 'has been received'
    case 'refunded':
      return 'has been refunded'
    case 'exchanged':
      return 'has been exchanged'
    case 'closed':
      return 'has been closed without a refund'
    case 'cancelled':
      return 'has been cancelled'
  }
}

/** A return can be cancelled until the courier has collected it, or its parcel is here. */
export function canCancelReturn(status: ReturnStatus): boolean {
  return status === 'requested' || status === 'pickup_scheduled'
}

/** An AWB as typed ("7731 2045 881") without its spaces; letters in capitals. */
export function normaliseAwb(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase()
}

/** Couriers' tracking numbers: 6 to 30 letters and digits. */
export function isAwb(value: string): boolean {
  return /^[A-Z0-9]{6,30}$/.test(value)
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

/** "The Oxford Shirt in Sky, size M": an order line or return line for staff, and in the messages about a return. */
export function lineTitle(line: { name: string; colourName: string; size: string }): string {
  return `${line.name} in ${line.colourName}, ${line.size === ONE_SIZE ? 'one size' : `size ${line.size}`}`
}

/* ───────────────────────── The audit trail in words ───────────────────────── */

const money = (paise: unknown) => (typeof paise === 'number' ? formatINR(paise) : null)
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
/** Words typed by staff, ended as a sentence. */
const ended = (value: unknown) => (text(value) ? `${text(value)!.replace(/[.\s]+$/, '')}.` : null)

/** Customers told that a size is back by a return whose items were not in stock after all. */
const waitingAgain = (customers: unknown) => (typeof customers === 'number' ? `${countLabel(customers, 'customer')} to be told again that their size is back in stock.` : null)

/** Staff's own words as a sentence: "The customer asked us to wait." */
export function sentenceOf(value: unknown): string | null {
  const words = text(value)?.replace(/[.\s]+$/, '')
  return words ? `${words.charAt(0).toUpperCase()}${words.slice(1)}.` : null
}

/** A stored day ("2026-10-31") in a sentence: "Saturday 31 October". */
const day = (value: unknown) => formatWeekdayDate(new Date(`${value}T12:00:00+05:30`))

/** "Blue Dart, AWB 77312045881" */
const parcel = (value: { carrier?: unknown; awb?: unknown }) => `${text(value.carrier) ?? 'Courier'}${text(value.awb) ? `, AWB ${value.awb}` : ''}`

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
    case 'order.packed':
      if (text(detail.invoice)) parts.push(`GST invoice ${detail.invoice} issued.`)
      break
    case 'order.shipped':
      if (detail.again) parts.push('Sent again.')
      parts.push(`${parcel(detail)}.`)
      if (text(detail.arrives)) parts.push(`Arrives ${day(detail.arrives)}.`)
      break
    case 'order.tracking_added':
    case 'order.out_for_delivery':
      parts.push(`${text(detail.label) ?? 'Update'}${text(detail.location) ? `, ${detail.location}` : ''}.`)
      if (text(detail.arrives)) parts.push(`New delivery date ${day(detail.arrives)}.`)
      break
    case 'order.delivered':
      if (money(detail.cashCollected)) parts.push(`${money(detail.cashCollected)} collected ${collectedPhrase(detail.collectedAs as CollectedAs | undefined)}.`)
      break
    case 'order.delivery_attempted':
      parts.push(`${ATTEMPT_REASONS.find((r) => r.value === detail.reason)?.label ?? 'Other reason'}.`)
      if (detail.comingBack) parts.push('Returning to us.')
      if (text(detail.arrives)) parts.push(`New delivery date ${day(detail.arrives)}.`)
      break
    case 'order.returned_to_us':
      parts.push(`${parcel(detail)}.`)
      break
    case 'order.lost':
      parts.push(`${parcel(detail)}.`, detail.next === 'again' ? `Sent again, to arrive ${day(detail.arrives)}.` : null, sentenceOf(detail.note))
      break
    case 'order.parcel_changed':
      parts.push(`Now ${parcel(detail)}; it was ${parcel((detail.was ?? {}) as object)}.`, sentenceOf(detail.reason))
      break
    case 'order.tracking_removed':
      parts.push(`${text(detail.label) ?? 'Update'}${text(detail.location) ? `, ${detail.location}` : ''}.`, text(detail.arrives) ? `Delivery date changed back to ${day(detail.arrives)}.` : null, sentenceOf(detail.reason))
      break
    case 'order.unpacked':
    case 'order.held':
      parts.push(sentenceOf(detail.reason))
      break
    case 'order.delivery_undone':
      if (money(detail.cashCollected)) parts.push(`${money(detail.cashCollected)} is waiting to be collected again.`)
      parts.push(sentenceOf(detail.reason))
      break
    case 'order.note_removed':
      parts.push(`Written by ${text(detail.writer) ?? 'staff'}.`, sentenceOf(detail.reason))
      break
    case 'customer.downloaded':
    case 'customer.erased':
      if (detail.confirmed) parts.push('With everything held for contact details the customer had not confirmed.')
      break
    case 'order.created':
      parts.push(text(detail.source) ? `${orderSourceLabel(String(detail.source))}.` : null, detail.discount ? `Discount of ${money(detail.discount)}: ${sentenceOf(detail.discountReason)}` : null, detail.feesWaived ? 'Fees waived.' : null, text(detail.invoice) ? `GST invoice ${detail.invoice} issued.` : null)
      break
    case 'order.replacement_sent':
      parts.push(`Order ${detail.number}, free of charge.`)
      break
    case 'order.details_changed':
      // Once the customer's data has been erased, only what was changed is known.
      for (const change of Array.isArray(detail.changes) ? (detail.changes as { field: string; from?: string; to?: string }[]) : []) {
        parts.push(change.from && change.to ? `${change.field}: ${change.from} changed to ${change.to}.` : `${change.field} changed.`)
      }
      break
    case 'order.item_cancelled':
      parts.push(`${text(detail.item) ?? 'Item'}, quantity ${detail.quantity}.`, `${cancelReasonLabel(String(detail.reason ?? 'other'))}.`)
      parts.push(detail.restocked ? 'Returned to stock.' : 'Not returned to stock.')
      if (detail.total !== detail.totalWas) parts.push(`Total ${money(detail.totalWas)} changed to ${money(detail.total)}.`)
      if (money(detail.refund)) parts.push(`Refund of ${money(detail.refund)} due.`)
      break
    case 'order.size_changed':
      parts.push(`${text(detail.item) ?? 'Item'}: size ${detail.from} changed to size ${detail.to}, quantity ${detail.quantity}.`, detail.restocked ? null : `Size ${detail.from} not returned to stock.`)
      break
    case 'order.paid_another_way':
      parts.push(`${money(detail.amount) ?? ''} ${paidBy(detail.method as PaymentMethod)}${text(detail.reference) ? `, reference ${detail.reference}` : ''}.`)
      break
    case 'order.courier_paid':
      parts.push(`${money(detail.amount) ?? ''} from ${text(detail.carrier) ?? 'the courier'} on ${day(detail.paidOn)}, reference ${detail.reference}.`)
      break
    case 'order.courier_payment_removed':
      parts.push(`${money(detail.amount) ?? ''} from ${text(detail.carrier) ?? 'the courier'}, reference ${detail.reference}.`, sentenceOf(detail.reason))
      break
    case 'refund.withdrawn':
      parts.push(`${money(detail.amount) ?? ''}. ${refundReasonLabel(String(detail.reason ?? 'other'))}.`, sentenceOf(detail.note))
      break
    case 'refund.also_sent':
      parts.push(`${money(detail.amount) ?? ''}, reference ${detail.reference}.`)
      break
    case 'order.cancelled':
      parts.push(`${cancelReasonLabel(String(detail.reason ?? 'other'))}.`)
      if (typeof detail.restocked === 'number') parts.push(`${detail.restocked} ${detail.restocked === 1 ? 'item' : 'items'} returned to stock.`)
      if (money(detail.refund)) parts.push(`Refund of ${money(detail.refund)} due.`)
      if (text(detail.creditNote)) parts.push(`Credit note ${detail.creditNote} issued.`)
      parts.push(text(detail.note))
      break
    case 'refund.issued':
      parts.push(`${money(detail.amount) ?? ''} ${auditedRoute(detail.method, detail.payee)}. ${refundReasonLabel(String(detail.reason ?? 'other'))}.`)
      parts.push(text(detail.note))
      break
    case 'refund.processed':
      parts.push(`${money(detail.amount) ?? ''} refunded${detail.payee ? ` ${auditedRoute(detail.method, detail.payee)}` : ''}${text(detail.reference) ? `, reference ${detail.reference}` : ''}.`)
      if (money(detail.fees)) parts.push(`Includes ${money(detail.fees)} of the order’s fees.`)
      if (text(detail.creditNote)) parts.push(`Credit note ${detail.creditNote} issued.`)
      break
    case 'return.picked_up': {
      if (text(detail.collectedOn)) parts.push(`Collected on ${day(detail.collectedOn)}.`)
      // A size for each piece handed over.
      const handed = Array.isArray(detail.handedOver) ? (detail.handedOver as string[]).map((size) => ({ size })) : []
      if (handed.length) parts.push(`${sentenceCase(itemNames(eachNewSize(handed)))} delivered at pickup.`)
      break
    }
    case 'return.received': {
      // `restocked` was yes or no before each item was counted. Of an old return, `accepted` says that an item was refused, without the reason (src/server/old-data.ts).
      const lines = Array.isArray(detail.lines)
        ? (detail.lines as { name?: string; received?: number; booked?: number; restocked?: boolean | number; accepted?: false; refusal?: string | null; note?: string | null }[])
        : []
      for (const line of lines) {
        const counted = line.received !== undefined && line.booked !== undefined && line.received < line.booked ? `${line.received} of ${line.booked} received, ` : ''
        const stock =
          line.refusal || line.accepted === false ? 'not accepted' : typeof line.restocked === 'number' && line.restocked > 0 && line.restocked < (line.received ?? 1) ? `${line.restocked} returned to stock` : line.restocked ? 'returned to stock' : 'not returned to stock'
        parts.push(`${line.name ?? 'Item'}: ${counted}${stock}.`)
        parts.push(ended(line.refusal), ended(line.note))
      }
      if (typeof detail.gone === 'number') parts.push(`${countLabel(detail.gone, 'item')} no longer in stock.`)
      parts.push(waitingAgain(detail.waiting))
      break
    }
    case 'return.receipt_undone': {
      const count = (n: unknown) => (typeof n === 'number' ? countLabel(n, 'item') : null)
      if (detail.again) parts.push('Its items are to be checked again.')
      if (detail.outOfStock) parts.push(`${count(detail.outOfStock)} taken out of stock.`)
      if (detail.gone) parts.push(`${count(detail.gone)} no longer in stock.`)
      if (detail.counted) parts.push(`${count(detail.counted)} not taken out, as the stock has been counted since.`)
      parts.push(waitingAgain(detail.waiting), ended(detail.note))
      break
    }
    case 'return.booked':
      parts.push(detail.sentBy === 'customer' ? 'The customer sends the parcel.' : text(detail.pickup) ? `Pickup on ${formatWeekdayDate(new Date(`${detail.pickup}T12:00:00+05:30`))}.` : null)
      if (text(detail.lateReason)) parts.push(`Accepted outside the policy: ${ended(detail.lateReason)}`)
      break
    case 'return.item_changed':
      parts.push(`${text(detail.name) ?? 'Item'}: ${text(detail.size) ? `exchange${forNewSize(String(detail.size))}` : 'refund'}.`)
      if (detail.address) parts.push('Address added.')
      break
    case 'return.pickup_changed':
      if (text(detail.pickup)) parts.push(`${formatWeekdayDate(new Date(`${detail.pickup}T12:00:00+05:30`))}.`)
      if (text(detail.carrier)) parts.push(`${detail.carrier}${text(detail.awb) ? `, AWB ${detail.awb}` : ''}.`)
      if (detail.address) parts.push('Address changed.')
      break
    case 'return.sent_by_customer':
    case 'return.new_size_sent':
    case 'return.sent_back':
      if (text(detail.carrier)) parts.push(`${detail.carrier}${text(detail.awb) ? `, AWB ${detail.awb}` : ''}.`)
      break
    case 'return.closed':
    case 'return.not_sent_back':
      parts.push(`${RETURN_CLOSE_REASONS.find((r) => r.value === detail.reason)?.label ?? 'Other reason'}.`)
      parts.push(text(detail.note))
      break
    case 'return.account_saved':
      parts.push(ended(detail.account))
      break
    case 'return.courier_paid':
      parts.push(`${money(detail.amount) ?? ''}${text(detail.reference) ? `, reference ${detail.reference}` : ''}.`)
      break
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
    case 'bank':
      return 'the bank account it was paid from'
    case 'cash':
      return 'the customer in cash'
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
