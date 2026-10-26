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

export interface StartPaymentInput {
  paymentId: string
  orderNumber: string
  amount: Paise
  choice: PaymentChoice
  customer: { name: string; email: string; mobile: string }
}

export interface PaymentProvider {
  readonly id: string
  start(input: StartPaymentInput): Promise<{ providerRef: string; next: NextStep }>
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

export const EMI_BANKS = ['HDFC Bank', 'ICICI Bank', 'Axis Bank', 'SBI Card', 'Kotak Mahindra Bank'] as const

/** A UPI ID such as name@okicici or 9820041873@ybl. */
export function isUpiId(value: string): boolean {
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/.test(value.trim())
}
