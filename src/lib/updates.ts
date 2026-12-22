/*
 * How a customer is told about an order, in words. Emails, SMS and WhatsApp messages are each carried
 * by a service of their own, and a shop may have only one of them (src/server/senders): a page says
 * where to look for a message only while it goes there. Pure, so the pages' client components use it.
 */

/** How a message reaches a mobile number; null while none does. */
export type ByMobile = 'on WhatsApp' | 'by SMS' | null

/** "by SMS and email", "on WhatsApp and by email", "by email"; null when neither reaches the customer. */
export function updatesPhrase(byMobile: ByMobile, byEmail: boolean): string | null {
  if (!byMobile) return byEmail ? 'by email' : null
  if (!byEmail) return byMobile
  return byMobile === 'by SMS' ? 'by SMS and email' : `${byMobile} and by email`
}

/** The hint of a delivery address's mobile number: what the shop sends to it, or the courier's calls while it sends nothing there. */
export function deliveryMobileHint({ updates, codeUsed }: { updates: boolean; codeUsed: boolean }): string {
  if (!updates) return 'For the courier to call you about your delivery'
  return codeUsed ? 'For delivery updates and your delivery code' : 'For delivery updates'
}
