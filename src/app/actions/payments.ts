'use server'

import { refresh } from 'next/cache'
import { isUuid } from '@/lib/ids'
import { receivedTooLate } from '@/lib/refunds'
import { isTestPayments } from '@/server/env'
import { applyPaymentOutcome, expireStaleOrders, getPaymentForViewer, newerOrder } from '@/server/orders'

export interface PaymentStatusView {
  status: 'created' | 'pending' | 'captured' | 'failed' | 'cancelled' | 'expired'
  orderNumber: string
  /** The order has been placed, by this payment or another: its confirmation tells of it. */
  placed: boolean
  /** The order still waits for its payment, by this or another method. */
  payable: boolean
  /** The number of the order the customer placed since, once this one has been given up unpaid. */
  replacedBy: string | null
  failureReason: string | null
  /** The money arrived after the order was given up, so it is refunded. */
  refundDue: boolean
  expiresAt: string | null
}

/** Polled by the payment page every few seconds. Also closes payments whose time has run out. */
export async function paymentStatusAction(paymentId: string): Promise<PaymentStatusView | null> {
  if (!isUuid(paymentId)) return null
  await expireStaleOrders()
  const found = await getPaymentForViewer(paymentId)
  if (!found) return null
  const { payment, order } = found
  const expired = payment.status === 'pending' && payment.expiresAt && payment.expiresAt < new Date()
  return {
    status: expired ? 'expired' : payment.status,
    orderNumber: order.number,
    placed: order.placedAt !== null,
    payable: order.status === 'pending_payment',
    replacedBy: await newerOrder(order),
    failureReason: payment.failureReason,
    refundDue: receivedTooLate([payment]) > 0,
    expiresAt: payment.expiresAt?.toISOString() ?? null,
  }
}

/**
 * Test gateway only: stands in for the shopper approving or declining in their UPI app or on
 * their bank's page. Refused unless PAYMENT_PROVIDER=test.
 */
export async function testPaymentOutcomeAction(
  paymentId: string,
  outcome: 'approve' | 'decline',
  detail?: { cardLast4?: string; reason?: string },
): Promise<{ ok: boolean }> {
  if (!isTestPayments) return { ok: false }
  if (!isUuid(paymentId) || (outcome !== 'approve' && outcome !== 'decline')) return { ok: false }
  const found = await getPaymentForViewer(paymentId)
  if (!found) return { ok: false }
  const cardLast4 = typeof detail?.cardLast4 === 'string' && /^\d{4}$/.test(detail.cardLast4) ? detail.cardLast4 : undefined
  const reason = typeof detail?.reason === 'string' && detail.reason.length <= 120 ? detail.reason : 'Declined by the bank'
  await applyPaymentOutcome(paymentId, outcome === 'approve' ? { kind: 'captured', detail: 'Test gateway', cardLast4 } : { kind: 'failed', reason })
  refresh()
  return { ok: true }
}
