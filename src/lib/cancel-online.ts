import { isReplacement, type OrderSource } from './office-orders'
import type { OrderStatus } from './order-status'
import type { PaymentMethod } from './order-summary'
import type { PoliciesSettings } from './site/settings'

/**
 * Whether a customer can cancel an order themselves (Settings, Policies, off to start with), and what
 * they are told of the payment before they do: until it is packed, on hold or not. A replacement is
 * arranged with customer care. Null when it cannot be cancelled online.
 */
export function onlineCancellation(
  order: { status: OrderStatus; source: OrderSource; paymentMethod: PaymentMethod | null },
  policies: Pick<PoliciesSettings, 'customerCancelOn' | 'promises'>,
): string | null {
  if (!policies.customerCancelOn || order.status !== 'confirmed' || isReplacement(order)) return null
  return order.paymentMethod === 'cod' ? 'You have not been charged.' : `We will refund the full amount you paid within ${policies.promises.refundWindow}.`
}
