'use server'

import { refresh } from 'next/cache'
import { isTestPayments } from '@/server/env'
import { applyPaymentOutcome, expireStaleOrders, getPaymentForViewer } from '@/server/orders'

export interface PaymentStatusView {
  status: 'created' | 'pending' | 'captured' | 'failed' | 'cancelled' | 'expired'
  orderNumber: string
  orderStatus: string
  failureReason: string | null
  expiresAt: string | null
}

/** Polled by the payment page every few seconds. Also closes payments whose time has run out. */
export async function paymentStatusAction(paymentId: string): Promise<PaymentStatusView | null> {
  await expireStaleOrders()
  const found = await getPaymentForViewer(paymentId)
  if (!found) return null
  const { payment, order } = found
  const expired = payment.status === 'pending' && payment.expiresAt && payment.expiresAt < new Date()
  return {
    status: expired ? 'expired' : payment.status,
    orderNumber: order.number,
    orderStatus: order.status,
    failureReason: payment.failureReason,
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
  const found = await getPaymentForViewer(paymentId)
  if (!found) return { ok: false }
  await applyPaymentOutcome(
    paymentId,
    outcome === 'approve'
      ? { kind: 'captured', detail: 'Test gateway', cardLast4: detail?.cardLast4 }
      : { kind: 'failed', reason: detail?.reason ?? 'Declined by the bank' },
  )
  refresh()
  return { ok: true }
}
