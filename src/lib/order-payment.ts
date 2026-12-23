/**
 * An order's money as its customer reads it, on its page in the account and on its confirmation page:
 * what its payments really took, whatever the order comes to since, and each refund from the day it is
 * recorded, in the words its messages use. Pure; money in paise.
 */

import { formatDayMonth } from './dates'
import { formatINR, sum, type Paise } from './money'
import type { PaymentMethod } from './order-summary'
import { receivedTooLate, refundDestination, refundTiming, refundWithin, type RefundMethod, type RefundPayee, type RefundStatus, type RefundTiming, type RefundWindows } from './refunds'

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
  /** How soon what is left reaches the customer, by how it was paid and where it is refunded: "within 3 working days". */
  refundTime: string
}

/** Why, where the customer would otherwise wonder: the items cancelled, or the return. The office's other reasons are its own. */
function refundFor(refund: RefundRow): string {
  if (refund.returnNumber) return `, for return ${refund.returnNumber}`
  return refund.reason === 'items_cancelled' ? ', for the cancelled part of your order' : ''
}

/** "We will refund ₹849 to your card ending 1111 within 5 to 7 working days, for the cancelled part of your order.", with the time for how it was paid, then "₹849 refunded to … on 27 October, for …" */
function refundSentence(refund: RefundRow, payment: PaymentRow | undefined, windows: RefundWindows): string {
  const to = refundDestination({ method: refund.method, paidBy: payment?.method, cardLast4: payment?.cardLast4, upiId: payment?.upiId, payee: refund.payee })
  const amount = formatINR(refund.amount)
  return refund.status === 'processed'
    ? `${amount} refunded to ${to}${refund.processedAt ? ` on ${formatDayMonth(refund.processedAt)}` : ''}${refundFor(refund)}.`
    : `We will refund ${amount} to ${to} ${refundWithin(refundTiming(refund.method, payment?.method), windows)}${refundFor(refund)}.`
}

/** How soon what is still to be refunded arrives: both times when parts of it differ, or while nothing says how it was paid. */
function timingLeft(order: Parameters<typeof orderMoney>[0]): RefundTiming {
  const back = (payment: PaymentRow) => sum(order.refunds.filter((r) => r.paymentId === payment.id).map((r) => r.amount))
  const timings = new Set([
    ...order.refunds.filter((r) => r.status === 'pending').map((r) => refundTiming(r.method, order.payments.find((p) => p.id === r.paymentId)?.method)),
    ...order.payments.filter((p) => (p.status === 'captured' || receivedTooLate([p]) > 0) && p.amount > back(p)).map((p) => refundTiming('original', p.method)),
  ])
  if (!timings.size) return refundTiming('original', order.paymentMethod)
  return timings.size === 1 ? [...timings][0]! : 'either'
}

/** `windows`: the refund times the store promises now (Settings, Policies). */
export function orderMoney(order: { paymentMethod: PaymentMethod | null; payments: readonly PaymentRow[]; refunds: readonly RefundRow[] }, windows: RefundWindows): OrderMoney {
  const paid = sum(order.payments.filter((p) => p.status === 'captured').map((p) => p.amount))
  const late = receivedTooLate(order.payments)
  const lateIds = new Set(order.payments.filter((p) => receivedTooLate([p]) > 0).map((p) => p.id))
  const lateOwed = late > sum(order.refunds.filter((r) => r.paymentId && lateIds.has(r.paymentId)).map((r) => r.amount))
  const left = Math.max(0, paid + late - sum(order.refunds.filter((r) => r.status === 'processed').map((r) => r.amount)))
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
    refundTime: refundWithin(timingLeft(order), windows),
  }
}

/** What a cancelled order's page says of its money, before anything else about it. It names no amount: Track an order says it too. */
export function cancelledRefund(order: { paymentMethod: PaymentMethod | null }, { paid, late, refundedInFull, refundTime }: Pick<OrderMoney, 'paid' | 'late' | 'refundedInFull' | 'refundTime'>): string {
  if (refundedInFull) return 'Your payment has been refunded in full.'
  if (order.paymentMethod === 'cod' && !paid && !late) return 'You have not been charged.'
  return `${paid || late ? 'Your payment' : 'Any payment made'} will be refunded to your original payment method ${refundTime}.`
}
