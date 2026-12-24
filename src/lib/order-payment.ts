/**
 * An order's money as its customer reads it, on its page in the account and on its confirmation page:
 * what its payments really took, whatever the order comes to since, and each refund from the day it is
 * recorded, in the words its messages use. Pure; money in paise.
 */

import { formatShortDate } from './dates'
import { formatINR, sum, type Paise } from './money'
import { bankReversal, type PaymentMethod } from './order-summary'
import { receivedTooLate, refundedTo, refundRoute, refundRoutes, refundWithin, type RefundMethod, type RefundPayee, type RefundRoute, type RefundStatus, type RefundWindows } from './refunds'

interface PaymentRow {
  id: string
  amount: Paise
  method: PaymentMethod
  status: string
  cardLast4: string | null
  upiId: string | null
  events: readonly { type: string }[]
}

interface RefundRow {
  paymentId: string | null
  amount: Paise
  method: RefundMethod
  payee: RefundPayee | null
  reason: string
  status: RefundStatus
  processedAt: Date | null
  /** The return it is for; null for any other refund. */
  returnNumber: string | null
}

export interface OrderMoney {
  /** What was paid for the order; 0 until it has been. */
  paid: Paise
  /** What was received after the order was given up or had been paid another way (receivedTooLate), and whether its refund has still to be recorded. */
  late: Paise
  lateOwed: boolean
  /** The sentences that follow what was paid: what was received on top of it, then each refund, the first recorded first. */
  notes: string[]
  /** What was received and has not been paid back yet. */
  left: Paise
  /** All that was received has been paid back. */
  refundedInFull: boolean
  /** How what is left is paid back: "to your original payment method", "in cash". */
  refundWay: string
  /** How soon it reaches the customer, by how it was paid and where it is refunded: "within 3 working days". */
  refundTime: string
}

/** Why, where the customer would otherwise wonder: the items cancelled, or the return. The office's other reasons are its own. */
function refundFor(refund: RefundRow): string {
  if (refund.returnNumber) return `, for return ${refund.returnNumber}`
  return refund.reason === 'items_cancelled' ? ', for the cancelled part of your order' : ''
}

/** "We will refund ₹849 to your card ending 1111 within 5 to 7 working days, for the cancelled part of your order.", with the time for how it was paid, then "₹849 refunded to … on 27 October, for …"; in cash, "₹849 refunded in cash on 27 October." */
function refundSentence(refund: RefundRow, payment: PaymentRow | undefined, windows: RefundWindows): string {
  const route = refundRoute({ method: refund.method, paidBy: payment?.method, cardLast4: payment?.cardLast4, upiId: payment?.upiId, payee: refund.payee })
  const [amount, to] = [formatINR(refund.amount), refundedTo(route)]
  return refund.status === 'processed'
    ? `${amount} refunded ${to}${refund.processedAt ? ` on ${formatShortDate(refund.processedAt)}` : ''}${refundFor(refund)}.`
    : `We will refund ${amount} ${to} ${refundWithin(route.timing, windows)}${refundFor(refund)}.`
}

/** How what is still to be refunded goes back, and how soon: both times when parts of it differ, or while nothing says how it was paid. */
function routeLeft(order: Parameters<typeof orderMoney>[0]): RefundRoute {
  const back = (payment: PaymentRow) => sum(order.refunds.filter((r) => r.paymentId === payment.id).map((r) => r.amount))
  const parts = [
    ...order.refunds.filter((r) => r.status === 'pending').map((r) => ({ method: r.method, paidBy: order.payments.find((p) => p.id === r.paymentId)?.method })),
    ...order.payments.filter((p) => (p.status === 'captured' || receivedTooLate([p]) > 0) && p.amount > back(p)).map((p) => ({ method: 'original' as const, paidBy: p.method })),
  ]
  return refundRoutes(parts) ?? refundRoute({ method: 'original', paidBy: order.paymentMethod })
}

/** `windows`: the refund times the store promises now (Settings, Policies). */
export function orderMoney(order: { paymentMethod: PaymentMethod | null; payments: readonly PaymentRow[]; refunds: readonly RefundRow[] }, windows: RefundWindows): OrderMoney {
  const paid = sum(order.payments.filter((p) => p.status === 'captured').map((p) => p.amount))
  const late = receivedTooLate(order.payments)
  const lateIds = new Set(order.payments.filter((p) => receivedTooLate([p]) > 0).map((p) => p.id))
  const lateOwed = late > sum(order.refunds.filter((r) => r.paymentId && lateIds.has(r.paymentId)).map((r) => r.amount))
  const left = Math.max(0, paid + late - sum(order.refunds.filter((r) => r.status === 'processed').map((r) => r.amount)))
  const { destination, timing } = routeLeft(order)
  return {
    paid,
    late,
    lateOwed,
    notes: [
      ...(late && (paid || order.paymentMethod === 'cod') ? [`We also received ${formatINR(late)} for this order${lateOwed ? ', which will be refunded in full' : ''}.`] : []),
      ...order.refunds.map((r) => refundSentence(r, order.payments.find((p) => p.id === r.paymentId), windows)),
    ],
    left,
    refundedInFull: paid + late > 0 && !left,
    refundWay: destination === null ? 'in cash' : 'to your original payment method',
    refundTime: refundWithin(timing, windows),
  }
}

/**
 * What a cancelled order's page says of its money, before anything else about it. It names no amount: Track an order
 * says it too. Of an order that was never placed (`placedAt` null), given up before its payment, nothing was taken.
 */
export function cancelledRefund(
  order: { paymentMethod: PaymentMethod | null; total?: Paise; placedAt?: Date | null },
  { paid, late, refundedInFull, refundWay, refundTime }: Pick<OrderMoney, 'paid' | 'late' | 'refundedInFull' | 'refundWay' | 'refundTime'>,
  { refundWindow }: Pick<RefundWindows, 'refundWindow'>,
): string {
  if (refundedInFull) return 'Your payment has been refunded in full.'
  if (paid || late) return `Your payment will be refunded ${refundWay} ${refundTime}.`
  if (order.paymentMethod === 'cod' || order.total === 0) return 'You have not been charged.'
  if (order.placedAt === null) return `You have not been charged. ${bankReversal({ refundWindow })}`
  return `Any payment made will be refunded ${refundWay} ${refundTime}.`
}
