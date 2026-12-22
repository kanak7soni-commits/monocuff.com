import { formatINR } from './money'
import { isReplacement, type OrderSource } from './office-orders'
import type { OrderMoney } from './order-payment'
import type { OrderStatus } from './order-status'
import type { PaymentMethod } from './order-summary'
import type { PoliciesSettings } from './site/settings'

/**
 * Whether a customer can cancel an order themselves (Settings, Policies, off to start with), and what
 * they are told of the payment before they do: until it is packed, on hold or not. A replacement is
 * arranged with customer care. Null when it cannot be cancelled online. `money`, where the page has read
 * it (orderMoney), names what is left once some of the payment has been refunded.
 */
export function onlineCancellation(
  order: { status: OrderStatus; source: OrderSource; paymentMethod: PaymentMethod | null },
  policies: Pick<PoliciesSettings, 'customerCancelOn' | 'promises'>,
  money?: Pick<OrderMoney, 'paid' | 'late' | 'left' | 'refundedInFull'>,
): string | null {
  if (!policies.customerCancelOn || order.status !== 'confirmed' || isReplacement(order)) return null
  if (money?.refundedInFull) return 'Your payment has already been refunded in full.'
  const charged = money ? money.left > 0 : order.paymentMethod !== 'cod'
  if (!charged) return 'You have not been charged.'
  const amount = money && money.left < money.paid + money.late ? `the remaining ${formatINR(money.left)} of your payment` : 'the full amount you paid'
  return `We will refund ${amount} within ${policies.promises.refundWindow}.`
}
