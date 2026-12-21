import 'server-only'

import { randomBytes } from 'node:crypto'
import type { PaymentProvider, StartPaymentInput, UpiPayee } from './types'

/**
 * The built-in test gateway. It behaves like an Indian payment provider (UPI collect and QR,
 * a hosted page for card and net banking) but no money moves. Approval and failure are
 * triggered from clearly labelled test controls. Swap for a real provider by implementing
 * PaymentProvider and setting PAYMENT_PROVIDER.
 */

const UPI_MINUTES = 5

function upiQrPayload(input: { amount: number; orderNumber: string; providerRef: string; payee: UpiPayee }): string {
  const params = new URLSearchParams({
    pa: input.payee.upiId,
    pn: input.payee.name,
    am: (input.amount / 100).toFixed(2),
    cu: 'INR',
    tn: `Order ${input.orderNumber}`,
    tr: input.providerRef,
  })
  return `upi://pay?${params.toString()}`
}

function hostedPageUrl(paymentId: string): string {
  return `/pay/test/${paymentId}`
}

export const testGateway: PaymentProvider = {
  id: 'test',
  upiQrPayload,
  hostedPageUrl,
  async start(input: StartPaymentInput) {
    const providerRef = `pay_test_${randomBytes(9).toString('base64url')}`
    const expiresAt = new Date(Date.now() + UPI_MINUTES * 60_000).toISOString()
    const { choice } = input
    if (choice.method === 'upi' && choice.flow === 'collect') {
      return { providerRef, next: { kind: 'approve_in_upi_app', upiId: choice.upiId, expiresAt } }
    }
    if (choice.method === 'upi' && choice.flow === 'qr') {
      const qrPayload = upiQrPayload({ amount: input.amount, orderNumber: input.orderNumber, providerRef, payee: input.payee })
      return { providerRef, next: { kind: 'scan_qr', qrPayload, expiresAt } }
    }
    if (choice.method === 'cod') return { providerRef, next: { kind: 'complete' } }
    if (choice.method === 'card' || choice.method === 'netbanking') return { providerRef, next: { kind: 'redirect', url: hostedPageUrl(input.paymentId) } }
    // No other way to pay is taken (EMI is not offered, STITCHFORD.md §5): refuse it rather than open a page for it.
    throw new Error(`The test gateway does not take ${(choice as { method: string }).method} payments.`)
  },
  /** No money moves. The reference follows from the refund's id, so asking twice gives the same refund. */
  async refund(input) {
    return { providerRef: `rfnd_test_${input.refundId.replace(/-/g, '').slice(0, 16)}` }
  },
}
