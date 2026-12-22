'use server'

import { isOrderNumber } from '@/lib/ids'
import { setOrderWhatsappUpdates } from '@/server/order-updates'

/** The confirmation page's "Send updates on WhatsApp" choice for one order. */
export async function setOrderWhatsappAction(orderNumber: string, enabled: boolean) {
  if (!isOrderNumber(orderNumber) || typeof enabled !== 'boolean') return { ok: false as const, message: 'We could not update your preference. Please try again.' }
  return setOrderWhatsappUpdates(orderNumber, enabled)
}
