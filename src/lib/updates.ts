import { listed } from './pay-methods'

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

/** Which of the messages about an order, or a complaint, reach its customer: those to its email address, and those to its mobile number (src/server/customer-reach.ts). */
export interface Reach {
  email: boolean
  mobile: ByMobile
}

/** Whether any does. None does for an order taken without an email address while only emails are sent. */
export const isReached = (reach: Reach): boolean => reach.email || reach.mobile !== null

/**
 * Whether the customer is told of a step, for staff: in the dialog before it and in the office's answer
 * after it. "A message is queued for the customer, with the reason." (`message`: what it says of note);
 * when none can reach them, that staff are to tell them by phone, or to give them `byPhone` there.
 * `about`: what the message is about, an order, a complaint or the customer's own details.
 */
export function customerTold(reach: Reach, message: readonly string[] = [], byPhone: readonly string[] = [], about: 'order' | 'complaint' | 'customer' = 'order'): string {
  if (isReached(reach)) return `A message is queued for the customer${message.length ? `, with ${listed(message, 'and')}` : ''}.`
  return `This ${about} has no email address. ${givenByPhone(about === 'customer' ? 'them' : 'the customer', byPhone)}`
}

/** The same before a refund is paid. Of an order paid in cash it may be paid in cash too, and is then not on its way anywhere. */
export function refundTold(reach: Reach, byHand: 'transfer' | 'cash' | null): string {
  return customerTold(reach, ['the amount', ...(byHand === 'cash' ? ['how it is paid'] : ['where it will be paid', 'when to expect it'])])
}

/** The same for several orders dispatched together: `unreached`, the numbers of those no message can reach, of `count` in all. */
export function customersTold(count: number, unreached: readonly string[], byPhone: readonly string[]): string {
  if (!unreached.length) return `A message is queued for ${count === 1 ? 'the' : 'each'} customer.`
  const several = unreached.length > 1
  const others = count - unreached.length
  return [
    `${several ? 'Orders' : 'Order'} ${listed(unreached, 'and')} ${several ? 'have' : 'has'} no email address. ${givenByPhone(several ? 'these customers' : 'the customer', byPhone)}`,
    ...(others ? [`A message is queued for ${others === 1 ? 'the other customer' : 'each of the other customers'}.`] : []),
  ].join(' ')
}

function givenByPhone(whom: string, what: readonly string[]): string {
  return `Please ${what.length ? `give ${whom} ${listed(what, 'and')}` : `tell ${whom}`} by phone.`
}

/** Before the courier has the parcel, on the order's page: whether its tracking number is sent, or only shown there. */
export function trackingNumberNote(reach: Reach, courier: string): string {
  return `${isReached(reach) ? 'We will send your tracking number' : 'Your tracking number will be shown here'} as soon as ${courier} collects your parcel.`
}

/** The hint of a delivery address's mobile number: what the shop sends to it, or the courier's calls while it sends nothing there. */
export function deliveryMobileHint({ updates, codeUsed }: { updates: boolean; codeUsed: boolean }): string {
  if (!updates) return 'For the courier to call you about your delivery'
  return codeUsed ? 'For delivery updates and your delivery code' : 'For delivery updates'
}
