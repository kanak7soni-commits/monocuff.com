import 'server-only'

import { onlineCancellation } from '@/lib/cancel-online'
import { lockOrder } from './admin/order-step'
import { closeOrder } from './admin/orders'
import { transact } from './admin/tx'
import { noticeRefundDue } from './office-notices'
import { getOrderForViewer } from './orders'
import { getSettings } from './site'
import { findTrackedOrder, trackedOrder, type TrackResult } from './track'

/*
 * A customer cancels their own order, while the shop allows it (Settings, Policies, "Customers can
 * cancel online") and until the order is packed: from the account, or in Track an order with the
 * order number and mobile number. It takes the office's own steps (closeOrder): every item back into
 * stock, open payments closed, a refund recorded for staff to pay, the message to the customer and an
 * entry in the order's history, by the customer. The office is told of the refund to pay
 * (Settings, Office notices), as nobody there took the step.
 */

export type CancelOnlineResult = { ok: true } | { ok: false; message: string }

const TOO_LATE = 'This order can no longer be cancelled online. Please contact customer care.'

/** Cancels the order if it still can be: read again under its lock, so an order being packed at that moment is not. */
async function cancelNow(number: string): Promise<CancelOnlineResult> {
  const { policies } = await getSettings()
  return transact(async (tx): Promise<CancelOnlineResult> => {
    const order = await lockOrder(tx, number)
    if (!order || !onlineCancellation(order, policies)) return { ok: false, message: order?.status === 'cancelled' ? 'This order has already been cancelled.' : TOO_LATE }
    const closed = await closeOrder(tx, null, order, { reason: 'customer' })
    if (!closed.ok) return closed
    if (closed.refund > 0) await noticeRefundDue({ amount: closed.refund, orderNumber: order.number, why: 'The customer cancelled the order.' }, tx)
    return { ok: true }
  })
}

/** From the account: only the customer who placed the order. */
export async function cancelOwnOrder(number: string): Promise<CancelOnlineResult> {
  const order = await getOrderForViewer(number)
  if (!order) return { ok: false, message: 'We could not find this order. Please reload the page and try again.' }
  return cancelNow(order.number)
}

/** In Track an order: the order number and mobile number are checked again, within the same limits. Gives the order as it is now. */
export async function cancelTrackedOrder(rawNumber: unknown, rawMobile: unknown): Promise<TrackResult> {
  const found = await findTrackedOrder(rawNumber, rawMobile)
  if (!found.ok) return found
  const done = await cancelNow(found.order.number)
  if (!done.ok) return done
  return { ok: true, order: await trackedOrder({ ...found.order, status: 'cancelled' }, found.settings) }
}
