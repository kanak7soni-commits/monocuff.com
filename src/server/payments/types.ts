import type { Paise } from '@/lib/money'

/**
 * Card numbers are never entered on the shop's own pages: card, EMI and net banking details
 * are taken on the payment provider's secure page (the shop stays out of PCI scope). UPI asks
 * only for a UPI ID or shows a QR code.
 */
export type PaymentChoice =
  | { method: 'upi'; flow: 'collect'; upiId: string }
  | { method: 'upi'; flow: 'qr' }
  | { method: 'card' }
  | { method: 'netbanking'; bank: string }
  | { method: 'emi'; bank: string; months: number }
  | { method: 'cod' }

export type NextStep =
  /** Shopper approves a collect request in their UPI app; the page waits. */
  | { kind: 'approve_in_upi_app'; upiId: string; expiresAt: string }
  /** Desktop: shopper scans a QR code with any UPI app; the page waits. */
  | { kind: 'scan_qr'; qrPayload: string; expiresAt: string }
  /** Card, EMI and net banking continue on the provider's secure page. */
  | { kind: 'redirect'; url: string }
  /** Nothing more to pay now (cash on delivery). */
  | { kind: 'complete' }

/** Who a UPI payment is made to: the store's UPI ID and legal name (Settings, Contact and legal). */
export interface UpiPayee {
  upiId: string
  name: string
}

export interface StartPaymentInput {
  paymentId: string
  orderNumber: string
  amount: Paise
  choice: PaymentChoice
  customer: { name: string; email: string; mobile: string }
  payee: UpiPayee
}

export interface RefundPaymentInput {
  /** The office's refund (src/server/admin/refunds.ts), sent as the idempotency key: a retry never refunds twice. */
  refundId: string
  /** The payment being refunded, and the provider's reference for it. */
  paymentId: string
  paymentRef: string | null
  amount: Paise
}

export interface PaymentProvider {
  readonly id: string
  start(input: StartPaymentInput): Promise<{ providerRef: string; next: NextStep }>
  /**
   * Sends money back the way the customer paid and returns the provider's reference for the
   * refund. A provider without it leaves refunds to be made in its own dashboard; the office then
   * records the reference by hand.
   */
  refund?(input: RefundPaymentInput): Promise<{ providerRef: string }>
  /**
   * The UPI link a QR code payment encodes, so the payment page can draw the code again after a
   * reload. The same value `start` returned as `qrPayload`.
   */
  upiQrPayload?(input: { amount: Paise; orderNumber: string; providerRef: string; payee: UpiPayee }): string
  /** The provider's secure page for a card, EMI or net banking payment (the `redirect` step's URL). */
  hostedPageUrl?(paymentId: string): string
}

export const NETBANKING_BANKS = [
  'HDFC Bank',
  'ICICI Bank',
  'State Bank of India',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Yes Bank',
  'IndusInd Bank',
  'Bank of Baroda',
] as const

/**
 * Credit cards offered for EMI (PaymentStates board): what the payment provider supports, so fixed in
 * code. No-cost EMI is offered on every one of them, so the banks the store's words name (Settings,
 * Policies: "Banks offering no-cost EMI", the {{noCostEmiBanks}} fact in the terms and FAQs) should be
 * these; the Policies screen lists them beside that field.
 */
export const EMI_BANKS = ['HDFC Bank', 'ICICI Bank', 'Axis Bank', 'SBI Card'] as const

/** A UPI ID such as name@okicici or 9820041873@ybl. */
export function isUpiId(value: string): boolean {
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/.test(value.trim())
}
