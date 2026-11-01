import 'server-only'

import type { Paise } from '@/lib/money'
import {
  arrivalLabel,
  deliveryRowLabel,
  orderSummaryRows,
  orderTotals,
  paymentMethodDetail,
  type OrderSummaryRow,
  type PaymentMethod,
} from '@/lib/order-summary'
import type { Totals } from '@/lib/pricing'
import { encodeQr, qrSvgPath } from '@/lib/qr'
import { shopRules, type ShopRules } from '@/lib/shop-rules'
import { whatsappHref } from '@/lib/site/settings'
import { getPaymentForViewer, paymentProvider } from './orders'
import { getSettings } from './site'

/**
 * Everything the payment page shows for one payment attempt, for the shopper who placed the
 * order (anyone else gets null, and the page a 404). Request-time: render inside Suspense.
 */

export type PaymentPageStatus = 'created' | 'pending' | 'captured' | 'failed' | 'cancelled' | 'expired'

export interface PaymentPageView {
  paymentId: string
  method: PaymentMethod
  /** UPI only: a request to the shopper's UPI ID, or a QR code to scan. */
  flow: 'collect' | 'qr' | null
  status: PaymentPageStatus
  amount: Paise
  upiId: string | null
  /** The QR code for a UPI QR payment, drawn as one SVG path in a square of `viewBox` units. */
  qr: { path: string; viewBox: number; payload: string } | null
  /** When the shopper's time to approve runs out (ISO), from the provider. */
  expiresAt: string | null
  /** The server's clock when the page was drawn (ISO), so countdowns do not depend on the device's clock. */
  serverNow: string
  failureReason: string | null
  emi: { bank: string; months: number } | null
  cardLast4: string | null
  /** "UPI, ananyarao@okicici" */
  methodDetail: string
  /** The provider's secure page, for card, EMI and net banking. */
  hostedPageUrl: string | null
  payee: string
  /** The store's payment limits and EMI terms now (Settings, Policies), for choosing another way to pay. */
  rules: Pick<ShopRules, 'upiMaxPerTransaction' | 'codMaxOrder' | 'emiMinOrder' | 'emiNoCostMonths' | 'emiInterestMonths' | 'emiAnnualInterestRate'>
  /** Client services on WhatsApp ("Need help? Chat on WhatsApp"). */
  whatsappHref: string
  /** "5 to 7 working days": how long a bank takes to reverse a deduction for a failed payment. */
  refundWindow: string
  order: {
    number: string
    status: string
    /** The stock is held until then (ISO); null once paid or cancelled. */
    paymentDueBy: string | null
    /** The order is unpaid and there is still time to pay, by this or another method. */
    payable: boolean
    total: Paise
    itemCount: number
    city: string
    pin: string
    /** "Thursday 29 October" */
    arrives: string
    deliveryLabel: string
    giftWrap: boolean
    lines: OrderSummaryRow[]
    totals: Totals
  }
}

export async function getPaymentPage(paymentId: string, now = new Date()): Promise<PaymentPageView | null> {
  const found = await getPaymentForViewer(paymentId)
  if (!found) return null
  const { payment, order } = found
  const provider = paymentProvider()
  const settings = await getSettings()
  const payee = { upiId: settings.contact.upiPayee, name: settings.contact.legalName }
  const rules = shopRules(settings)

  const expired = payment.status === 'pending' && payment.expiresAt !== null && payment.expiresAt < now
  const orderTimeUp = order.status === 'pending_payment' && order.paymentDueBy !== null && order.paymentDueBy < now
  const status: PaymentPageStatus = expired || (orderTimeUp && ['created', 'pending'].includes(payment.status)) ? 'expired' : payment.status
  const flow = payment.method === 'upi' ? (payment.upiId ? 'collect' : 'qr') : null

  let qr: PaymentPageView['qr'] = null
  if (flow === 'qr' && payment.providerRef && provider.upiQrPayload) {
    const payload = provider.upiQrPayload({ amount: payment.amount, orderNumber: order.number, providerRef: payment.providerRef, payee })
    const code = encodeQr(payload, 'M')
    qr = { path: qrSvgPath(code), viewBox: code.size + 8, payload }
  }

  const arrives = arrivalLabel(order.estimatedDelivery)
  return {
    paymentId: payment.id,
    method: payment.method,
    flow,
    status,
    amount: payment.amount,
    upiId: payment.upiId,
    qr,
    expiresAt: payment.expiresAt?.toISOString() ?? null,
    serverNow: now.toISOString(),
    failureReason: payment.failureReason,
    emi: payment.emiBank && payment.emiMonths ? { bank: payment.emiBank, months: payment.emiMonths } : null,
    cardLast4: payment.cardLast4,
    methodDetail: paymentMethodDetail(payment),
    hostedPageUrl: ['card', 'emi', 'netbanking'].includes(payment.method) ? (provider.hostedPageUrl?.(payment.id) ?? null) : null,
    payee: payee.name,
    rules: {
      upiMaxPerTransaction: rules.upiMaxPerTransaction,
      codMaxOrder: rules.codMaxOrder,
      emiMinOrder: rules.emiMinOrder,
      emiNoCostMonths: rules.emiNoCostMonths,
      emiInterestMonths: rules.emiInterestMonths,
      emiAnnualInterestRate: rules.emiAnnualInterestRate,
    },
    whatsappHref: whatsappHref(settings.contact.clientServices.phone),
    refundWindow: settings.policies.promises.refundWindow,
    order: {
      number: order.number,
      status: order.status,
      paymentDueBy: order.paymentDueBy?.toISOString() ?? null,
      payable: order.status === 'pending_payment' && !orderTimeUp,
      total: order.total,
      itemCount: order.lines.reduce((n, l) => n + l.quantity, 0),
      city: order.shippingAddress.city,
      pin: order.shippingAddress.pin,
      arrives,
      deliveryLabel: deliveryRowLabel(order.deliveryMethod, arrives),
      giftWrap: order.giftWrap,
      lines: orderSummaryRows(order.lines, { link: false }),
      totals: orderTotals({ ...order, lines: order.lines }, rules),
    },
  }
}
