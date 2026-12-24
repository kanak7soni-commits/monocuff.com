/**
 * Words and rules for what staff do with an order in the office beyond its usual steps: how an order
 * came, how cash on delivery was collected, and payments recorded by hand. Pure, and without the
 * schema, so client components can use it. src/server/admin/README.md says what each step does.
 */

import { isOrderNumber } from './ids'
import { isComingBack, isDispatched, type OrderStatus } from './order-status'
import type { PaymentMethod } from './order-summary'
import type { ParcelState } from './parcels'

/** How an order came: through the shop, or taken by staff on New order. */
export const ORDER_SOURCES = [
  { value: 'shop', label: 'Online' },
  { value: 'phone', label: 'Phone' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'stall', label: 'Stall' },
  { value: 'replacement', label: 'Replacement' },
] as const
export type OrderSource = (typeof ORDER_SOURCES)[number]['value']

export function orderSourceLabel(source: string): string {
  return ORDER_SOURCES.find((s) => s.value === source)?.label ?? 'Online'
}

/** An order's place in a sentence about how it came: "Placed today, 10:12 am by phone, taken by Priya". */
export function orderSourcePhrase(source: OrderSource): string | null {
  switch (source) {
    case 'shop':
      return null
    case 'phone':
      return 'by phone'
    case 'whatsapp':
      return 'on WhatsApp'
    case 'stall':
      return 'at a stall'
    case 'replacement':
      return 'as a replacement'
  }
}

/** A replacement is sent free of charge for an earlier order: nothing is paid for it, and it has a delivery note in place of a GST invoice. */
export function isReplacement(order: { source: OrderSource }): boolean {
  return order.source === 'replacement'
}

/** Nothing is paid for it: a replacement, or an order that a discount covers in full. */
export function freeOfCharge(order: { source: OrderSource; total: number }): boolean {
  return isReplacement(order) || order.total === 0
}

/** What the courier collects at the door: the total of a cash on delivery order until it is delivered; null when nothing is due. */
export function cashToCollect(order: { paymentMethod: PaymentMethod | null; status: OrderStatus; total: number }): number | null {
  return order.paymentMethod === 'cod' && order.status !== 'delivered' && order.total > 0 ? order.total : null
}

/** What the customer reads for an amount staff took off an order they took; why is kept for the office. */
export const STAFF_DISCOUNT_LABEL = 'Discount on this order'

/** How the money of a cash on delivery order was collected at the door. */
export const COLLECTED_AS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI to the courier' },
  { value: 'upi_shop', label: 'UPI to the shop' },
] as const
export type CollectedAs = (typeof COLLECTED_AS)[number]['value']

export function collectedAsLabel(value: CollectedAs): string {
  return COLLECTED_AS.find((c) => c.value === value)!.label
}

/** "in cash", "by UPI": inside a sentence about money collected at the door. */
export function collectedPhrase(value: CollectedAs | null | undefined): string {
  return value === 'upi' || value === 'upi_shop' ? 'by UPI' : 'in cash'
}

/** "in cash on delivery", "by UPI on delivery": how a cash on delivery order is paid, or was. */
export function paidOnDelivery(payments: readonly { status: string; collectedAs?: CollectedAs | null }[]): string {
  return `${collectedPhrase(payments.find((p) => p.status === 'captured')?.collectedAs)} on delivery`
}

/** Bought at a stall and handed over there: it never needed a courier. */
export function handedOverAtStall(order: { source: OrderSource; status: string; shipment: unknown }): boolean {
  return order.source === 'stall' && order.status === 'delivered' && !order.shipment
}

/**
 * Returns of these orders are arranged with customer care, not requested online: a replacement has
 * no price to refund, and one handed over at a stall has no address to collect from.
 */
export function returnsThroughCare(order: { source: OrderSource; shippingAddress: { line1: string } }): boolean {
  return isReplacement(order) || !order.shippingAddress.line1
}

/** Whether the customer can ask for a return of an order in their account, which its messages and packing slip then send them to. */
export function returnsFromAccount(order: { userId: string | null } & Parameters<typeof returnsThroughCare>[0]): boolean {
  return order.userId !== null && !returnsThroughCare(order)
}

/** Why an order paid in cash on delivery waits on hold when the shop confirms them first (Settings, Policies): releasing it is the confirmation. */
export const CONFIRM_FIRST = 'Confirm the order with the customer'

/** Whether an order waits for staff to confirm it with the customer. */
export function awaitsConfirming(order: { heldAt: Date | null; holdReason: string | null }): boolean {
  return order.heldAt !== null && order.holdReason === CONFIRM_FIRST
}

/** The provider kept with a payment staff recorded themselves (UPI, bank transfer, cash): no gateway took it, and none can send it back. */
export const OFFICE_PROVIDER = 'office'

/** What staff record as already paid: money that reached the shop outside its checkout. */
export const OFFICE_PAYMENTS = [
  { value: 'upi', label: 'UPI' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'cash', label: 'Cash' },
] as const satisfies readonly { value: PaymentMethod; label: string }[]
export type OfficePayment = (typeof OFFICE_PAYMENTS)[number]['value']

/** Cash has no reference; a transfer is recorded with the one the bank or UPI app gave. */
export function needsReference(method: OfficePayment): boolean {
  return method !== 'cash'
}

/** The most orders handled at once: a full page of the list, twice over. */
export const MOST_AT_ONCE = 100

/** The orders an address names ("?orders=SF-0419,SF-0421"), each once and in its order; undefined when it names none. */
export function numbersFrom(value: string | string[] | null | undefined): string[] | undefined {
  const text = Array.isArray(value) ? value.join(',') : value
  if (!text?.trim()) return undefined
  return [...new Set(text.split(',').map((n) => n.trim()).filter(isOrderNumber))].slice(0, MOST_AT_ONCE)
}

/** The address of a page about the orders ticked: "/admin/orders/packing-slips?orders=SF-0419,SF-0421". */
export function hrefForOrders(path: string, numbers: readonly string[]): string {
  return `${path}?orders=${numbers.join(',')}`
}

/** Rows gathered by a key, each group in the order given. */
export function grouped<Row, Key>(rows: readonly Row[], keyOf: (row: Row) => Key): Map<Key, Row[]> {
  const groups = new Map<Key, Row[]>()
  for (const row of rows) {
    const group = groups.get(keyOf(row))
    if (group) group.push(row)
    else groups.set(keyOf(row), [row])
  }
  return groups
}

/**
 * Whether the office has a tax invoice to print for an order: from Packed, when it gets its number
 * (src/server/invoices.ts), so it can go in the parcel, and for good, as an order moved back or
 * cancelled keeps the one it had. A replacement has none.
 */
export function hasInvoice(order: { source: OrderSource; status: OrderStatus; invoiceNumber: string | null }): boolean {
  return !isReplacement(order) && (order.invoiceNumber !== null || order.status === 'packed' || isDispatched(order.status))
}

/**
 * Whether the customer has it: from the day the order is dispatched, for good, also while a parcel that
 * came back or was lost waits to be sent again, and with its credit note when it was cancelled after its
 * invoice was issued.
 */
export function customerHasInvoice(order: { source: OrderSource; status: OrderStatus; invoiceNumber: string | null; parcel?: ParcelState | null }): boolean {
  return !isReplacement(order) && (isDispatched(order.status) || isComingBack(order) || (order.invoiceNumber !== null && (order.status === 'cancelled' || order.parcel === 'lost')))
}
