import 'server-only'

import { eq } from 'drizzle-orm'
import { db } from './db/client'
import { orders } from './db/schema'
import { getOrderForViewer } from './orders'
import { sendsOnWhatsapp, whatsappUnavailable } from './senders/updates'
import { getSettings } from './site'

/**
 * Turns delivery updates on WhatsApp on or off for one order, from its confirmation page. Only
 * the shopper who placed the order can change it, and only while there are updates still to send.
 * Messages already sent are not repeated; the tracking number and the delivery code follow the
 * new choice. Off means updates by SMS (and email, which is always sent). It cannot be turned on
 * while the shop sends none there (src/server/senders/updates.ts).
 */
export async function setOrderWhatsappUpdates(
  orderNumber: string,
  enabled: boolean,
): Promise<{ ok: true; whatsappUpdates: boolean } | { ok: false; message: string }> {
  const settings = await getSettings()
  if (enabled && !sendsOnWhatsapp(settings)) return { ok: false, message: whatsappUnavailable(settings) }
  const order = await getOrderForViewer(orderNumber)
  if (!order) return { ok: false, message: 'We could not find this order. Please reload the page and try again.' }
  if (order.status === 'cancelled' || order.status === 'delivered') {
    return { ok: false, message: 'There are no further updates for this order.' }
  }
  await db.update(orders).set({ whatsappUpdates: enabled }).where(eq(orders.id, order.id))
  return { ok: true, whatsappUpdates: enabled }
}
