import 'server-only'

import type { SiteSettings } from '@/lib/site/settings'
import type { Reach } from '@/lib/updates'
import { reaches } from './senders'
import { byMobile } from './senders/updates'

/**
 * Which of an order's messages reach its customer (src/lib/updates.ts has the words): the emails, when it
 * has an address and they are sent, and those to its mobile number. `whatsapp`: the customer asked for
 * updates there, on the order or in their account.
 */
export function customerReach(to: { email: string; whatsapp: boolean }, settings: Pick<SiteSettings, 'contact'>): Reach {
  return { email: Boolean(to.email) && reaches('email'), mobile: byMobile(settings, to.whatsapp) }
}

/** Which of the messages about a complaint reach its customer: they go by email when there is an address, and by SMS when there is none. */
export const complaintReach = (complaint: { email: string | null }, settings: Pick<SiteSettings, 'contact'>): Reach =>
  complaint.email ? { email: reaches('email'), mobile: null } : { email: false, mobile: byMobile(settings, false) }

/** Which messages about an order's return or refund reach its customer: they go by email and SMS. */
export const returnReach = (order: { email: string }, settings: Pick<SiteSettings, 'contact'>): Reach => customerReach({ email: order.email, whatsapp: false }, settings)
