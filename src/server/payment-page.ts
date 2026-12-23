import 'server-only'

import type { Paise } from '@/lib/money'
import { orderMoney } from '@/lib/order-payment'
import {
  arrivalLabel,
  deliveryRowLabel,
  orderDiscountLabel,
  type OrderSummaryRow,
  orderSummaryRows,
  orderTotals,
  paymentMethodDetail,
} from '@/lib/order-summary'
import { codAtPin, isPayMethod, withoutCash, type PayMethod } from '@/lib/pay-methods'
import type { Totals } from '@/lib/pricing'
import { encodeQr, qrSvgPath } from '@/lib/qr'
import { receivedTooLate } from '@/lib/refunds'
import { shopRules, type ShopRules } from '@/lib/shop-rules'
import { derivedSettings } from '@/lib/site/settings'
import type { ShopStatus } from '@/lib/site/shop-status'
import { codBlockedFor } from './cod-blocks'
import { orderInCash } from './order-in-cash'
import { getPaymentForViewer, newerOrder, paymentProvider } from './orders'
import { readShopStatus } from './shop-status'
import { getSettings } from './site'

/**
 * Everything the payment page shows for one payment attempt, for the shopper who placed the
 * order (anyone else gets null, and the page a 404). Request-time: render inside Suspense.
 */

export type PaymentPageStatus = 'created' | 'pending' | 'captured' | 'failed' | 'cancelled' | 'expired'

export interface PaymentPageView {
  paymentId: string
  method: PayMethod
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
  /** The money arrived after the order was given up, so it is refunded (receivedTooLate, src/lib/refunds.ts). */
  refundDue: boolean
  /** All of it has been paid back since. */
  refunded: boolean
  cardLast4: string | null
  /** "UPI, ananyarao@okicici" */
  methodDetail: string
  /** The provider's secure page, for card and net banking. */
  hostedPageUrl: string | null
  payee: string
  /** The ways to pay and their limits now (Settings, Policies), for choosing another payment method. */
  rules: Pick<ShopRules, 'payMethods' | 'upiMaxPerTransaction' | 'codMaxOrder' | 'codMinOrder' | 'codFee' | 'codCheck'>
  /** Whether cash on delivery is available at the order's PIN code, and the order's totals if it is paid that way (with its fee, and without a discount for paying online). */
  codAtPin: boolean
  codTotals: Totals
  /** What the discount's row says then (null without one), and the sentence that a discount for paying online leaves the order (null otherwise). */
  codDiscountLabel: string | null
  codLeavesOut: string | null
  /** Why the shop is not taking orders (Settings, Shop status), or null: this payment may finish, but no other is started. */
  notTaking: ShopStatus | null
  /** The number of the order the customer placed since, once this one has been given up unpaid; null otherwise. */
  replacedBy: string | null
  /** "Need help?": customer care on WhatsApp (null while it is not offered) and by telephone. */
  help: { whatsappHref: string | null; phone: string; phoneHref: string }
  /** "5 to 7 working days": how long a bank takes to reverse a deduction for a failed payment. */
  refundWindow: string
  /** "within 3 working days": how soon this payment is refunded, when it came too late. */
  refundTime: string
  order: {
    number: string
    /** It has been placed, by this payment or another: its own page tells of it from then on. */
    placed: boolean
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
    lines: OrderSummaryRow[]
    totals: Totals
    /** What the discount's row says, when the order has one. */
    discountLabel: string | null
  }
}

export async function getPaymentPage(paymentId: string, now = new Date()): Promise<PaymentPageView | null> {
  const found = await getPaymentForViewer(paymentId)
  if (!found) return null
  const { payment, order } = found
  // A payment recorded by staff has no page of its own: there was nothing to approve.
  if (!isPayMethod(payment.method)) return null
  const provider = paymentProvider()
  const [settings, shop, noCash, replacedBy] = await Promise.all([getSettings(), readShopStatus(now), codBlockedFor(order), newerOrder(order)])
  const payee = { upiId: settings.contact.upiPayee, name: settings.contact.legalName }
  const rules = shopRules(settings)
  const { whatsappHref, phoneHref } = derivedSettings(settings)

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

  const inCash = await orderInCash(order, rules, now)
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
    refundDue: receivedTooLate([payment]) > 0,
    refunded: orderMoney(order, settings.policies.promises).refundedInFull,
    cardLast4: payment.cardLast4,
    methodDetail: paymentMethodDetail(payment),
    hostedPageUrl: payment.method === 'card' || payment.method === 'netbanking' ? (provider.hostedPageUrl?.(payment.id) ?? null) : null,
    payee: payee.name,
    rules: {
      payMethods: noCash ? withoutCash(rules.payMethods) : rules.payMethods,
      upiMaxPerTransaction: rules.upiMaxPerTransaction,
      codMaxOrder: rules.codMaxOrder,
      codMinOrder: rules.codMinOrder,
      codFee: rules.codFee,
      codCheck: rules.codCheck,
    },
    codAtPin: codAtPin(order.shippingAddress.pin, rules.codExcludedPins),
    codTotals: inCash.totals,
    codDiscountLabel: inCash.discountLabel,
    codLeavesOut: inCash.leftOut,
    notTaking: shop.mode === 'open' ? null : shop,
    replacedBy,
    help: { whatsappHref, phone: settings.contact.clientServices.phone, phoneHref },
    refundWindow: settings.policies.promises.refundWindow,
    refundTime: orderMoney({ ...order, payments: [payment], refunds: order.refunds.filter((r) => r.paymentId === payment.id) }, settings.policies.promises).refundTime,
    order: {
      number: order.number,
      placed: order.placedAt !== null,
      paymentDueBy: order.paymentDueBy?.toISOString() ?? null,
      payable: order.status === 'pending_payment' && !orderTimeUp,
      total: order.total,
      itemCount: order.lines.reduce((n, l) => n + l.quantity, 0),
      city: order.shippingAddress.city,
      pin: order.shippingAddress.pin,
      arrives,
      deliveryLabel: deliveryRowLabel(order.deliveryMethod, arrives),
      lines: orderSummaryRows(order.lines, { link: false }),
      totals: orderTotals(order, rules),
      discountLabel: orderDiscountLabel(order),
    },
  }
}
