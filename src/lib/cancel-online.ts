import { formatINR } from './money'
import { isReplacement, type OrderSource } from './office-orders'
import type { OrderMoney } from './order-payment'
import { isComingBack, type OrderStatus } from './order-status'
import type { PaymentMethod } from './order-summary'
import type { ParcelState } from './parcels'
import { refundTiming, refundWithin } from './refunds'
import type { PoliciesSettings } from './site/settings'

/**
 * Whether a customer can cancel an order themselves (Settings, Policies, off to start with), and what
 * they are told of the payment before they do: until it is packed, on hold or not. A replacement is
 * arranged with customer care. Null when it cannot be cancelled online. `money`, where the page has read
 * it (orderMoney), says what is left once some of the payment has been refunded: by its amount, or without it
 * (`amounts`) in Track an order, which names none.
 */
export function onlineCancellation(
  order: { status: OrderStatus; source: OrderSource; paymentMethod: PaymentMethod | null },
  policies: Pick<PoliciesSettings, 'customerCancelOn' | 'promises'>,
  money?: Pick<OrderMoney, 'paid' | 'late' | 'left' | 'refundedInFull' | 'refundTime'>,
  { amounts = true }: { amounts?: boolean } = {},
): string | null {
  if (!policies.customerCancelOn || order.status !== 'confirmed' || isReplacement(order)) return null
  if (money?.refundedInFull) return 'Your payment has already been refunded in full.'
  const charged = money ? money.left > 0 : order.paymentMethod !== 'cod'
  if (!charged) return 'You have not been charged.'
  const some = money && money.left < money.paid + money.late
  const amount = some ? `the remaining ${amounts ? formatINR(money.left) : 'amount'} of your payment` : 'the full amount you paid'
  return `We will refund ${amount} ${money?.refundTime ?? refundWithin(refundTiming('original', order.paymentMethod), policies.promises)}.`
}

/**
 * How to change or cancel an order that has no button for it, on the order's own page and in Track an order:
 * with customer care, until it is dispatched (the terms of sale and the FAQs say the same). Null once it has
 * been dispatched or cancelled, for a replacement, and while the page offers to cancel it (`online`). An order
 * whose parcel came back (`parcel`) is packed again but was dispatched: the page says what happens to it.
 */
export function cancelWithCare(order: { status: OrderStatus; source: OrderSource; parcel?: ParcelState | null }, online: string | null): string | null {
  if (online || (order.status !== 'confirmed' && order.status !== 'packed') || isComingBack(order) || isReplacement(order)) return null
  return 'To change or cancel this order, please contact customer care before it is dispatched. Cancellation is free of charge.'
}
