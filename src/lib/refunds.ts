/**
 * Refunds as the office records them and as customers are told about them. Pure: no request, no
 * database, safe anywhere. Money in paise.
 *
 * What can be refunded is what was actually taken: each payment that was captured (including one
 * captured after its order had closed, which the order engine marks refund due), less the refunds
 * already recorded against the order, pending or paid. It is never recomputed from the order's
 * lines, and the refunds of an order never add up to more than was paid.
 */

import { formatINR, sum, type Paise } from './money'
import type { PaymentMethod } from './order-summary'
import type { Promises } from './site/settings'
import { addWorkingDays, MONDAY_TO_SATURDAY, type WorkingCalendar } from './working-days'

/** The refund times the store promises (Settings, Policies): "5 to 7 working days", "3 working days". */
export type RefundWindows = Pick<Promises, 'refundWindow' | 'fastRefundWindow'>

export type RefundMethod = 'original' | 'upi' | 'bank'
export type RefundStatus = 'pending' | 'processed'

/** Where a refund is paid when it cannot be made to the original payment method (the shape of `refunds.payee`). */
export type RefundPayee = { kind: 'upi'; upiId: string } | { kind: 'bank'; accountName: string; accountNumber: string; ifsc: string }

export interface PaymentForRefund {
  id: string
  amount: Paise
  method: PaymentMethod
  /** Money was taken (the payment was captured, perhaps after its order had closed). */
  taken: boolean
  /** Marked refund due by the order engine: money taken for an order that no longer wanted it. */
  refundDue: boolean
}

export interface RefundForSummary {
  paymentId: string | null
  amount: Paise
  status: RefundStatus
}

export interface PaymentRefundState {
  id: string
  /** What this payment took. */
  taken: Paise
  /** Refunds recorded against it, pending or paid. */
  refunded: Paise
  /** What can still be refunded against it. */
  refundable: Paise
  refundDue: boolean
  /** For a payment marked refund due: what is still owed back (0 once refunds cover it). */
  owed: Paise
}

export interface RefundSummary {
  /** Everything taken, across every payment of the order. */
  paid: Paise
  /** Refunds recorded, pending and paid. */
  refunded: Paise
  /** Refunds paid back. */
  processed: Paise
  /** Refunds recorded but not yet paid back ("To pay"). */
  pending: Paise
  /** What can still be refunded: paid less refunded, never below zero. */
  refundable: Paise
  /** Owed back on payments marked refund due. */
  due: Paise
  payments: PaymentRefundState[]
  /** The order's own payment status once refunds are paid: refund-due payments are left out, being money the order never kept. */
  paymentStatus: 'paid' | 'partially_refunded' | 'refunded' | null
}

/** What an order's payments took, what has been refunded and what can still be. */
export function refundSummary(payments: readonly PaymentForRefund[], refunds: readonly RefundForSummary[]): RefundSummary {
  const states: PaymentRefundState[] = payments.map((p) => {
    const taken = p.taken ? p.amount : 0
    const refunded = refunds.filter((r) => r.paymentId === p.id).reduce((t, r) => t + r.amount, 0)
    const refundable = Math.max(0, taken - refunded)
    return { id: p.id, taken, refunded, refundable, refundDue: p.refundDue && taken > 0, owed: p.refundDue ? refundable : 0 }
  })
  const paid = states.reduce((t, p) => t + p.taken, 0)
  const refunded = refunds.reduce((t, r) => t + r.amount, 0)
  const processed = refunds.filter((r) => r.status === 'processed').reduce((t, r) => t + r.amount, 0)

  const kept = new Set(states.filter((p) => !p.refundDue).map((p) => p.id))
  const orderPaid = states.filter((p) => kept.has(p.id)).reduce((t, p) => t + p.taken, 0)
  const orderReturned = refunds
    .filter((r) => r.status === 'processed' && (r.paymentId === null || kept.has(r.paymentId)))
    .reduce((t, r) => t + r.amount, 0)
  const paymentStatus = orderPaid <= 0 ? null : orderReturned >= orderPaid ? 'refunded' : orderReturned > 0 ? 'partially_refunded' : 'paid'

  return {
    paid,
    refunded,
    processed,
    pending: refunded - processed,
    refundable: Math.max(0, paid - refunded),
    due: states.reduce((t, p) => t + p.owed, 0),
    payments: states,
    paymentStatus,
  }
}

/* ───────────────────────── When it arrives ───────────────────────── */

export type RefundSpeed = 'fast' | 'slow'

/** UPI (paid by UPI, or refunded to a UPI ID) is fast; cards, net banking and bank transfers are slow. */
export function refundSpeed(method: RefundMethod, paidBy: PaymentMethod | null | undefined): RefundSpeed {
  if (method === 'upi') return 'fast'
  if (method === 'bank') return 'slow'
  return paidBy === 'upi' ? 'fast' : 'slow'
}

/** "3 working days", "5 to 7 working days" (the Returns & exchanges page's table). */
export function refundWindow(speed: RefundSpeed, windows: RefundWindows): string {
  return speed === 'fast' ? windows.fastRefundWindow : windows.refundWindow
}

/** The longest a window can take, in working days: "5 to 7 working days" → 7. */
export function windowDays(phrase: string): number {
  const days = /(\d+) working days?$/.exec(phrase.trim())?.[1]
  if (!days) throw new Error(`Not a window in working days: "${phrase}"`)
  return Number(days)
}

/** The banks' working days, Monday to Saturday: a refund on its way does not wait for the shop's dispatch days or holidays. */
const BANK_DAYS: WorkingCalendar = { dispatchDays: MONDAY_TO_SATURDAY, courierDays: MONDAY_TO_SATURDAY, holidays: [] }

/** The day a refund made at `from` reaches the customer at the latest (noon IST on that day). */
export function refundExpectedBy(from: Date, speed: RefundSpeed, windows: RefundWindows): Date {
  return addWorkingDays(from, windowDays(refundWindow(speed, windows)), 'shop', BANK_DAYS)
}

/* ───────────────────────── Where it goes, in words ───────────────────────── */

export interface RefundDestinationInput {
  method: RefundMethod
  /** How the order was paid. */
  paidBy: PaymentMethod | null | undefined
  cardLast4?: string | null
  /** The UPI ID the customer paid from. */
  upiId?: string | null
  payee?: RefundPayee | null
}

/** "•••• 9012": the end of a bank account number, for screens and the audit log. */
export function maskAccount(accountNumber: string): string {
  const digits = accountNumber.replace(/\s+/g, '')
  return `•••• ${digits.slice(-4)}`
}

/**
 * Where the money goes, for the middle of a sentence to the customer: "your card ending 4417",
 * "the UPI account you paid from (ananyarao@okicici)", "UPI ID ananya@okaxis", "your bank account ending 9012".
 */
export function refundDestination(input: RefundDestinationInput): string {
  if (input.method === 'upi') return input.payee?.kind === 'upi' ? `UPI ID ${input.payee.upiId}` : 'the UPI ID you provided'
  if (input.method === 'bank') {
    return input.payee?.kind === 'bank' ? `your bank account ending ${input.payee.accountNumber.replace(/\s+/g, '').slice(-4)}` : 'the bank account you provided'
  }
  switch (input.paidBy) {
    case 'card':
      return input.cardLast4 ? `your card ending ${input.cardLast4}` : 'the card you paid with'
    case 'upi':
      return input.upiId ? `the UPI account you paid from (${input.upiId})` : 'the UPI account you paid from'
    case 'netbanking':
      return 'the bank account you paid from'
    default:
      return 'your original payment method'
  }
}

/** The refund's route for staff, in a table cell: "Original payment", "UPI ID ananya@okaxis", "Bank account •••• 9012". */
export function refundRouteForStaff(method: RefundMethod, payee: RefundPayee | null | undefined): string {
  if (method === 'upi') return payee?.kind === 'upi' ? `UPI ID ${payee.upiId}` : 'UPI ID'
  if (method === 'bank') return payee?.kind === 'bank' ? `Bank account ${maskAccount(payee.accountNumber)}, ${payee.ifsc}` : 'Bank account'
  return 'Original payment method'
}

/* ───────────────────────── Returns and the order's fees ───────────────────────── */

/** Why an item is sent back: the choices on the return page, stored with each returned item. */
export const RETURN_REASONS = ['Too big', 'Too small', 'Not as described', 'Changed my mind', 'Arrived damaged', 'Wrong item sent'] as const

export type ReturnReason = (typeof RETURN_REASONS)[number]

/**
 * The reasons that put the fault with us: the item arrived damaged, is not as the product page
 * described it, or is not what was ordered. A return refunds what was paid for the items sent
 * back, never the order's delivery and cash on delivery fees (STITCHFORD.md §5). For these reasons
 * the returns help page and the terms promise the fees back as well, so the return page tells the
 * customer they will be refunded, and the office's return page asks staff to refund them by hand
 * (Issue refund on the order) once the item has been checked.
 */
export const FAULT_REASONS: readonly ReturnReason[] = ['Not as described', 'Arrived damaged', 'Wrong item sent']

export function isFaultReason(reason: string | null | undefined): boolean {
  return (FAULT_REASONS as readonly string[]).includes(reason ?? '')
}

/* Items sold as not returnable (Catalogue, Products, Edit details): a faulty or wrong item can always come back. */

/** On the product page, and the refusal of any other reason on the return page. */
export const NO_RETURNS_SENTENCE = 'This item cannot be returned or exchanged, unless it is faulty or not what you ordered.'

/** Under the item in the bag, at checkout and on the order. */
export const NO_RETURNS_NOTE = 'Not returnable unless faulty or not what you ordered.'

/** For an order of such items only: on the order's pages and in its messages. */
export const NO_RETURNS_ORDER = 'The items in this order can be returned only if they are faulty or not what you ordered.'

/** Whether all, or some, of an order's or a bag's items are sold as not returnable. */
export function noReturnsIn(lines: readonly { noReturns?: boolean }[]): 'all' | 'some' | undefined {
  const kept = lines.filter((l) => l.noReturns).length
  return kept === 0 ? undefined : kept === lines.length ? 'all' : 'some'
}

/** The bag's and checkout's line on returns, for the items in it: "Free returns within 15 days, with doorstep pickup". */
export function returnsLine(days: number, lines: readonly { noReturns?: boolean }[]): string {
  const kept = noReturnsIn(lines)
  if (kept === 'all') return 'Returns are accepted if an item is faulty or not what you ordered'
  return `Free returns within ${days} days, with doorstep pickup${kept ? ', except where stated' : ''}`
}

/** The delivery and cash on delivery fees an order was charged (paise; 0 for a fee not charged). */
export interface OrderFees {
  delivery: Paise
  cod: Paise
}

/** "the ₹79 delivery charge and the ₹49 cash on delivery fee", with how many fees it names; null for none. */
function feeList(fees: OrderFees): { words: string; count: number } | null {
  const named = [
    fees.delivery > 0 ? `the ${formatINR(fees.delivery)} delivery charge` : null,
    fees.cod > 0 ? `the ${formatINR(fees.cod)} cash on delivery fee` : null,
  ].filter((f): f is string => f !== null)
  return named.length ? { words: named.join(' and '), count: named.length } : null
}

/**
 * What the return page says under the refund about the order's fees, from the reasons given for
 * the items sent back for a refund (an exchange leaves the fees as they are). Until a reason puts
 * the fault with us: "The ₹79 delivery charge is not refunded on a return, unless an item is
 * damaged, faulty, not as described or not what you ordered." Once one does: "We will also refund the ₹79 delivery charge
 * once we have checked the item." Null when the order was charged no fees.
 */
export function returnFeesNote(fees: OrderFees, refundReasons: readonly string[]): string | null {
  const list = feeList(fees)
  if (!list) return null
  const faulty = refundReasons.filter(isFaultReason).length
  if (faulty) return `We will also refund ${list.words} once we have checked the ${faulty > 1 ? 'items' : 'item'}.`
  const sentence = `${list.words} ${list.count > 1 ? 'are' : 'is'} not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered.`
  return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}

/**
 * The fees staff refund by hand once a return is checked: the order's delivery and cash on
 * delivery fees, when an item sent back for a refund came back for a reason that puts the fault
 * with us (the return's own refund covers only the items). Null when there is nothing to add.
 */
export function feesToRefundByHand(
  fees: OrderFees,
  lines: readonly { reason: string; exchange: boolean }[],
): { amount: Paise; words: string; reasons: string[] } | null {
  const list = feeList(fees)
  const reasons = [...new Set(lines.filter((l) => !l.exchange && isFaultReason(l.reason)).map((l) => l.reason))]
  if (!list || !reasons.length) return null
  return { amount: fees.delivery + fees.cod, words: list.words, reasons }
}

/* ───────────────────────── Payments that came too late ───────────────────────── */

/** Payment event marking money taken for an order that no longer wanted it: it is refunded. */
export const REFUND_DUE = 'refund_due'

/**
 * What was received on payments that came too late (the time to pay had run out, a new order had
 * replaced this one, or another payment had covered it), in paise: the customer's pages say it will be
 * refunded, in place of "You have not been charged".
 */
export function receivedTooLate(payments: readonly { amount: Paise; events: readonly { type: string }[] }[]): Paise {
  return sum(payments.filter((p) => p.events.some((e) => e.type === REFUND_DUE)).map((p) => p.amount))
}

/* ───────────────────────── Amounts typed by staff ───────────────────────── */

/**
 * An amount typed in rupees ("68,500", "₹68,500", "1,48,000", "750.50") as paise; null for
 * anything else (no amount, a negative one, more than two decimal places, letters).
 */
export function parseRupees(text: unknown): Paise | null {
  if (typeof text !== 'string') return null
  const clean = text.trim().replace(/^₹\s*/, '').replace(/,/g, '')
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null
  const [whole, fraction = ''] = clean.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

/** Paise as staff type rupees: 68_500_00 → "68500", 750_50 → "750.50". */
export function rupeesInput(amount: Paise): string {
  const whole = Math.floor(amount / 100)
  const paise = amount % 100
  return paise ? `${whole}.${String(paise).padStart(2, '0')}` : String(whole)
}
