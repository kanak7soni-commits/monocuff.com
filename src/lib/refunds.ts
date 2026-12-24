/**
 * Refunds as the office records them and as customers are told about them. Pure: no request, no
 * database, safe anywhere. Money in paise.
 *
 * What can be refunded is what was actually taken: each payment that was captured (including one
 * for an order that no longer wanted it, which the order engine marks refund due), less the refunds
 * already recorded against the order, pending or paid. It is never recomputed from the order's
 * lines, and the refunds of an order never add up to more than was paid.
 */

import { formatINR, sum, withoutSeparators, type Paise } from './money'
import type { PaymentMethod } from './order-summary'
import { listed, onlyCash, type PayMethod } from './pay-methods'
import type { Promises } from './site/settings'
import { addWorkingDays, MONDAY_TO_SATURDAY, type WorkingCalendar } from './working-days'

/** The refund times the store promises (Settings, Policies): "5 to 7 working days", "3 working days". */
export type RefundWindows = Pick<Promises, 'refundWindow' | 'fastRefundWindow'>

export type RefundMethod = 'original' | 'upi' | 'bank'
export type RefundStatus = 'pending' | 'processed'

/** Said while the payment provider may still answer: until then nobody pays the refund by hand, or withdraws it. */
export const REFUND_BEING_PAID = 'The payment provider is being asked to pay this refund. Please reload the page in a few minutes.'

/** The box to tick before a refund the payment provider did not confirm is paid by hand, or withdrawn: it may have been made all the same. */
export const NOT_MADE_BY_PROVIDER = {
  name: 'checked',
  label: 'The payment provider has not made this refund',
  hint: 'Look it up in the provider’s dashboard first, so that the customer is not refunded twice.',
} as const

/** Where a refund is paid when it cannot be made to the original payment method (the shape of `refunds.payee`). */
export type RefundPayee = { kind: 'upi'; upiId: string } | { kind: 'bank'; accountName: string; accountNumber: string; ifsc: string }

export interface PaymentForRefund {
  id: string
  amount: Paise
  method: PaymentMethod
  /** Money was taken (the payment was captured, perhaps for an order that no longer wanted it). */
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

/** How soon a refund arrives as far as it is known: `account` for one to a UPI ID or bank account still to be given, `either` while the payment method is not known. */
export type RefundTiming = RefundSpeed | 'account' | 'either'

export function refundTiming(method: RefundMethod, paidBy: PaymentMethod | null | undefined): RefundTiming {
  if (method !== 'original') return refundSpeed(method, paidBy)
  return paidBy ? (paidBy === 'cod' ? 'account' : refundSpeed(method, paidBy)) : 'either'
}

/** Both times, each with what it is for: "within 3 working days for UPI", "within 5 to 7 working days for cards and net banking"; one time alone while they are the same. */
export function refundTimes(windows: RefundWindows, slowly = 'cards and net banking'): string[] {
  const { fastRefundWindow: fast, refundWindow: slow } = windows
  return fast === slow ? [`within ${fast}`] : [`within ${fast} for UPI`, `within ${slow} for ${slowly}`]
}

/** "within 3 working days", and both times where it depends on what is not known yet. */
export function refundWithin(timing: RefundTiming, windows: RefundWindows): string {
  if (timing === 'either') return refundTimes(windows).join(' and ')
  if (timing === 'account') return refundTimes(windows, 'bank accounts').join(' and ')
  return `within ${refundWindow(timing, windows)}`
}

/** The timing of several refunds together: their own where it is the same for all, otherwise both. Null for none. */
export function timingTogether(timings: readonly RefundTiming[]): RefundTiming | null {
  return timings.every((t) => t === timings[0]) ? (timings[0] ?? null) : 'either'
}

/** The days a window names, as it names them: "3 working days" → [3], "5 to 7 working days" → [5, 7]. */
export function windowRange(phrase: string): number[] {
  const found = /(?:(\d+)\s*(?:to|or|[-–—])\s*)?(\d+) working days?$/.exec(phrase.trim())
  if (!found) throw new Error(`Not a window in working days: "${phrase}"`)
  return found.slice(1).filter(Boolean).map(Number)
}

/** The longest a window can take, in working days: "5 to 7 working days" → 7. */
export function windowDays(phrase: string): number {
  return windowRange(phrase).at(-1)!
}

/** The banks' working days, Monday to Saturday: a refund on its way does not wait for the shop's dispatch days or holidays. */
const BANK_DAYS: WorkingCalendar = { dispatchDays: MONDAY_TO_SATURDAY, courierDays: MONDAY_TO_SATURDAY, holidays: [] }

/** The day a refund made at `from` reaches the customer at the latest (noon IST on that day). */
export function refundExpectedBy(from: Date, speed: RefundSpeed, windows: RefundWindows): Date {
  return addWorkingDays(from, windowDays(refundWindow(speed, windows)), 'shop', BANK_DAYS)
}

/* ───────────────────────── Where it goes, in words ───────────────────────── */

/** To complete "Refunds are made to …" where the ways to pay are told: cash cannot go back the way it came, so while it is the only one the customer gives an account. */
export function refundPlace(offered: readonly PayMethod[]): string {
  return onlyCash(offered) ? 'a UPI ID or bank account in your name' : 'your original payment method'
}

/** Paid in cash and refunded in cash: staff hand the money to the customer, so it goes to no account, and none of it is on its way once the refund is recorded. */
export function refundedInCash(method: RefundMethod, paidBy: PaymentMethod | null | undefined): boolean {
  return method === 'original' && paidBy === 'cash'
}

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

/** "an••••@okaxis": enough of a UPI ID to know it by, for screens, messages and the audit log. */
export function maskUpiId(upiId: string): string {
  const [name = '', bank = ''] = upiId.split('@')
  return `${name.slice(0, 2)}••••@${bank}`
}

/**
 * The account the money goes to, for the middle of a sentence to the customer: "your card ending 4417",
 * "the UPI account you paid from (ananyarao@okicici)", "UPI ID an••••@okaxis", "your bank account ending 9012". An
 * account given for the refund is never written in full, as these words go into messages.
 */
export function refundDestination(input: RefundDestinationInput): string {
  if (input.method === 'upi') return input.payee?.kind === 'upi' ? `UPI ID ${maskUpiId(input.payee.upiId)}` : 'the UPI ID you provided'
  if (input.method === 'bank') {
    return input.payee?.kind === 'bank' ? `your bank account ending ${input.payee.accountNumber.replace(/\s+/g, '').slice(-4)}` : 'the bank account you provided'
  }
  switch (input.paidBy) {
    case 'card':
      return input.cardLast4 ? `your card ending ${input.cardLast4}` : 'the card you paid with'
    case 'upi':
      return input.upiId ? `the UPI account you paid from (${input.upiId})` : 'the UPI account you paid from'
    case 'netbanking':
    case 'bank':
      return 'the bank account you paid from'
    default:
      return 'your original payment method'
  }
}

/** Where a refund goes and how soon it is there, for a message that promises it. */
export interface RefundRoute {
  /** "your card ending 4417"; null for one paid in cash. */
  destination: string | null
  timing: RefundTiming
}

export const refundRoute = (input: RefundDestinationInput): RefundRoute => ({
  destination: refundedInCash(input.method, input.paidBy) ? null : refundDestination(input),
  timing: refundTiming(input.method, input.paidBy),
})

/** Refunds told of in one amount, when an order was paid more than once: every place it goes, each once, "your card ending 4417 and the UPI account you paid from", "your card ending 4417 and in cash". Null for none. */
export function refundRoutes(refunds: readonly RefundDestinationInput[]): RefundRoute | null {
  const routes = refunds.map(refundRoute)
  const timing = timingTogether(routes.map((r) => r.timing))
  const accounts = [...new Set(routes.flatMap((r) => r.destination ?? []))]
  const cash = routes.some((r) => r.destination === null)
  return timing && { destination: accounts.length ? listed([...accounts, ...(cash ? ['in cash'] : [])], 'and') : null, timing }
}

/** Where a refund goes, after its amount: "to your card ending 4417", "in cash". */
export function refundedTo({ destination }: Pick<RefundRoute, 'destination'>): string {
  return destination === null ? 'in cash' : `to ${destination}`
}

/** An account kept for a refund, as staff see it once saved: "UPI ID an••••@okaxis", "Bank account •••• 9012, HDFC0000123". */
export function maskedAccount(payee: RefundPayee): string {
  if (payee.kind === 'bank') return `Bank account ${maskAccount(payee.accountNumber)}, ${payee.ifsc}`
  return `UPI ID ${maskUpiId(payee.upiId)}`
}

/** The same in full, for the staff who make the transfer: "UPI ID ananya@okaxis", "Ananya Rao, account 123456789012, IFSC HDFC0000123". */
export function accountInFull(payee: RefundPayee): string {
  return payee.kind === 'upi' ? `UPI ID ${payee.upiId}` : `${payee.accountName}, account ${payee.accountNumber}, IFSC ${payee.ifsc}`
}

/** The refund's route for staff, in a table cell: "Original payment", "UPI ID ananya@okaxis", "Bank account •••• 9012". */
export function refundRouteForStaff(method: RefundMethod, payee: RefundPayee | null | undefined): string {
  if (method === 'upi') return payee?.kind === 'upi' ? `UPI ID ${payee.upiId}` : 'UPI ID'
  if (method === 'bank') return payee?.kind === 'bank' ? `Bank account ${maskAccount(payee.accountNumber)}, ${payee.ifsc}` : 'Bank account'
  return 'Original payment method'
}

/** Said while the refund of an order paid in cash has no account to go to yet. */
export function refundCall(mobile: string, when = ''): string {
  return `We will call you on ${mobile} for your account details${when}.`
}

/* ───────────────────────── Returns and the order's fees ───────────────────────── */

/** The delivery and cash on delivery fees an order was charged (paise; 0 for a fee not charged). */
export interface OrderFees {
  delivery: Paise
  cod: Paise
}

/** The order's fees that can be given back with a return's refund: all of them, or none when less than that is left to refund on the order. */
export function feesBeside(fees: OrderFees, refund: Paise, left: Paise): OrderFees {
  return refund + fees.delivery + fees.cod > left ? { delivery: 0, cod: 0 } : fees
}

/** What can still be given back of the fees an order was charged, after its refunds so far. */
export function feesLeft(charged: OrderFees, refunded: readonly OrderFees[]): OrderFees {
  const left = (fee: keyof OrderFees) => Math.max(0, charged[fee] - refunded.reduce((t, r) => t + r[fee], 0))
  return { delivery: left('delivery'), cod: left('cod') }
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
 * What the return page says under the refund about the order's fees. A return refunds what was paid
 * for the items sent back, never the order's delivery and cash on delivery fees (STITCHFORD.md §5),
 * unless the fault is ours, as the help page and the terms of sale say. `faulty` counts the items to be
 * refunded whose reason puts it with us, a late delivery included (an exchange leaves the fees as they
 * are). With none: "The ₹79 delivery charge is not refunded on a return, unless an item is damaged,
 * faulty, not as described or not what you ordered, or the order arrived late for a reason within our
 * control." With one: "We will also refund the ₹79 delivery charge once we have checked the item." Null
 * when the order was charged no fees, or has had them back (`feesLeft`).
 */
export function returnFeesNote(fees: OrderFees, faulty: number): string | null {
  const list = feeList(fees)
  if (!list) return null
  if (faulty) return `We will also refund ${list.words} once we have checked the ${faulty > 1 ? 'items' : 'item'}.`
  const sentence = `${list.words} ${list.count > 1 ? 'are' : 'is'} not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered, or the order arrived late for a reason within our control.`
  return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}

/** The order's fees in words, for the refund of a return: "the ₹79 delivery charge and the ₹49 cash on delivery fee"; null for none. */
export function feesInWords(fees: OrderFees): string | null {
  return feeList(fees)?.words ?? null
}

/** An amount to refund or refunded, and what makes it other than the price of its items. */
export interface RefundAmount {
  amount: Paise
  /** The order's fees given back inside it, in words (`feesInWords`). */
  fees?: string | null
  /** The return fee taken from it. */
  returnFee?: Paise
}

/** "after deducting the ₹100 return fee": said beside every refund that is less by it. */
export const afterReturnFee = (fee: Paise) => `after deducting the ${formatINR(fee)} return fee`

/** For the middle of a sentence, ended with a comma where it says more than the amount: "₹1,099", "₹1,248, including the ₹49 cash on delivery fee,", "₹1,099, after deducting the ₹100 return fee,". */
export function refundInWords({ amount, fees, returnFee }: RefundAmount): string {
  const besides = [fees ? `including ${fees}` : null, returnFee ? afterReturnFee(returnFee) : null].filter(Boolean)
  return `${formatINR(amount)}${besides.length ? `, ${besides.join(' and ')},` : ''}`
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

/**
 * Why such a payment goes back, as the office says it after "Payment received": its order had been
 * placed already (by another payment, or to be paid on delivery), or was cancelled before it was placed.
 */
export function whyRefundDue(placed: boolean): string {
  return placed ? 'for an order already placed' : 'after the order was cancelled'
}

/* ───────────────────────── Amounts typed by staff ───────────────────────── */

/**
 * An amount typed in rupees ("68,500", "₹68,500", "1,48,000", "750.50") as paise; null for
 * anything else (no amount, a negative one, more than two decimal places, letters).
 */
export function parseRupees(text: unknown): Paise | null {
  if (typeof text !== 'string') return null
  const clean = withoutSeparators(text.trim().replace(/^₹\s*/, ''))
  if (!clean || !/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null
  const [whole, fraction = ''] = clean.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

/** Paise as staff type rupees: 68_500_00 → "68500", 750_50 → "750.50". */
export function rupeesInput(amount: Paise): string {
  const whole = Math.floor(amount / 100)
  const paise = amount % 100
  return paise ? `${whole}.${String(paise).padStart(2, '0')}` : String(whole)
}
