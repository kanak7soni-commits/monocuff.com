'use server'

import { setOrderWhatsappUpdates } from '@/server/order-updates'

/** The confirmation page's "Send updates on WhatsApp" choice for one order. */
export async function setOrderWhatsappAction(orderNumber: string, enabled: boolean) {
  if (typeof orderNumber !== 'string' || typeof enabled !== 'boolean') return { ok: false as const, message: 'Please try again.' }
  return setOrderWhatsappUpdates(orderNumber, enabled)
}
