import 'server-only'

import { isMessageOn, type MessageKindKey } from '@/lib/site/messages'
import { offersWhatsapp, type SiteSettings } from '@/lib/site/settings'
import { deliveryMobileHint, updatesPhrase, type ByMobile } from '@/lib/updates'
import { getMessageSettings } from '../site'
import { reaches } from './index'

/*
 * Where an order's messages to a mobile number go, for the messages themselves (src/server/messages.ts)
 * and for every page that says so.
 */

/** Whether order updates go out on WhatsApp: the shop offers it (Settings, Contact and legal) and its messages are carried there. */
export function sendsOnWhatsapp(settings: Pick<SiteSettings, 'contact'>): boolean {
  return offersWhatsapp(settings) && reaches('whatsapp')
}

/** The channel of a message to a mobile number: WhatsApp for a customer who asked for it, otherwise SMS. */
export function mobileChannel(settings: Pick<SiteSettings, 'contact'>, whatsapp: boolean): 'whatsapp' | 'sms' {
  return whatsapp && sendsOnWhatsapp(settings) ? 'whatsapp' : 'sms'
}

/** How such a message reaches the customer, for a sentence; null while no service carries it. */
export function byMobile(settings: Pick<SiteSettings, 'contact'>, whatsapp: boolean): ByMobile {
  const channel = mobileChannel(settings, whatsapp)
  return reaches(channel) ? (channel === 'whatsapp' ? 'on WhatsApp' : 'by SMS') : null
}

/** The hint of a mobile number asked for with an order or a saved address. */
export function mobileNumberHint(settings: Pick<SiteSettings, 'contact' | 'delivery'>): string {
  return deliveryMobileHint({ updates: reaches('sms') || sendsOnWhatsapp(settings), codeUsed: settings.delivery.deliveryCode === 'shop' })
}

/** Whether the shop sends a kind of message (Messages, Wording switches some off), for a page that promises it. */
export async function sendsMessage(kind: MessageKindKey): Promise<boolean> {
  return isMessageOn(await getMessageSettings(), kind)
}

/** Refuses the choice of updates on WhatsApp while none are sent there, and says how they go instead. */
export function whatsappUnavailable(settings: Pick<SiteSettings, 'contact'>): string {
  const instead = updatesPhrase(byMobile(settings, false), reaches('email'))
  return `Order updates on WhatsApp are currently unavailable.${instead ? ` We will send your updates ${instead}.` : ''}`
}
