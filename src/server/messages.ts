import 'server-only'

import { db } from './db/client'
import { outbox } from './db/schema'
import { standIn } from '@/content/facts'
import type { CancelReason } from '@/lib/admin-orders'
import { absoluteUrl } from '@/lib/metadata'
import { formatINR, type Paise } from '@/lib/money'
import { mobileEnding } from '@/lib/order-status'
import { store } from '@/theme/store'
import { inSentence } from '@/ui/ShopTheLook/words'

/**
 * Every message to a customer goes through the outbox. With MESSAGE_PROVIDER=outbox nothing
 * leaves the building; a real SMS, WhatsApp or email sender reads unsent rows and delivers them.
 * Wording follows design/DESIGN.md §13: plain, specific, no marketing tone in service messages.
 */

type Channel = 'sms' | 'whatsapp' | 'email'

async function queue(channel: Channel, recipient: string, template: string, body: string, subject?: string) {
  await db.insert(outbox).values({ channel, recipient, template, body, subject })
}

export async function sendSignInCode(mobile: string, code: string) {
  await queue(
    'sms',
    mobile,
    'sign-in-code',
    `${code} is your ${store.name} sign-in code. It expires in 10 minutes. Do not share it with anyone.`,
  )
}

export async function sendOrderConfirmation(input: {
  email: string
  mobile: string
  whatsapp: boolean
  name: string
  orderNumber: string
  total: Paise
  arrives: string
  /** Cash on delivery: the message asks for the amount in cash instead of confirming a payment. */
  cashOnDelivery?: boolean
}) {
  const first = input.name.split(' ')[0] ?? input.name
  const amount = formatINR(input.total)
  const confirmed = input.cashOnDelivery
    ? `Your ${store.name} order ${input.orderNumber} is confirmed. It arrives ${input.arrives}; please keep ${amount} ready in cash for the courier.`
    : `Your ${store.name} order ${input.orderNumber} is confirmed (${amount}). It arrives ${input.arrives}.`
  const text = `Thank you, ${first}. ${confirmed} We will send the tracking number as soon as ${store.delivery.carrier} collects your parcel.`
  await queue('email', input.email, 'order-confirmed', text, `Your order ${input.orderNumber} is confirmed`)
  await queue(input.whatsapp ? 'whatsapp' : 'sms', input.mobile, 'order-confirmed', text)
}

/**
 * The pickup for a return or an exchange. `newSizes` are the sizes the courier hands over at the
 * same visit (one per item exchanged); `exchangeOnly` when nothing in it is refunded, so the
 * customer reads "exchange", as on their account page.
 */
export async function sendReturnScheduled(input: {
  mobile: string
  email: string
  returnNumber: string
  pickup: string
  newSizes?: readonly string[]
  exchangeOnly?: boolean
}) {
  const sizes = input.newSizes ?? []
  const kind = input.exchangeOnly && sizes.length ? 'exchange' : 'return'
  const handOver = sizes.length === 1 ? `, and hand over size ${sizes[0]} at the same visit` : sizes.length > 1 ? ', and hand over the new sizes at the same visit' : ''
  const text = `Your ${store.name} ${kind} ${input.returnNumber} is booked. A courier will collect it on ${input.pickup}, ${standIn.pickupHours}${handOver}. Please pack each item in its original bag with the tags attached.`
  await queue('email', input.email, 'return-scheduled', text, `Your ${kind} ${input.returnNumber} is booked`)
  await queue('sms', input.mobile, 'return-scheduled', text)
}

/** "The Ink Coat in Loden, size M" (the colour is left out when the caller has none). */
function variantName(productName: string, size: string, colourName: string | null): string {
  return `${productName}${colourName ? ` in ${colourName}` : ''}, size ${size}`
}

export async function sendBackInStockRequestConfirmed(contact: string, productName: string, size: string, colourName: string | null = null) {
  const channel: Channel = contact.includes('@') ? 'email' : 'sms'
  await queue(
    channel,
    contact,
    'notify-me',
    `Thank you for asking about ${inSentence(variantName(productName, size, colourName))}. ${store.name} will let you know once, as soon as it is back in stock.`,
    channel === 'email' ? variantName(productName, size, colourName) : undefined,
  )
}

/* ───────────────────────── Delivery, cancellation, returns and refunds (sent from the office) ───────────────────────── */

/**
 * Who an order's updates go to: always by email, and to the mobile number by SMS, or on WhatsApp
 * when the customer asked for that (at checkout or on the order's confirmation page).
 */
export interface OrderRecipient {
  email: string
  /** E.164. */
  mobile: string
  whatsapp: boolean
  orderNumber: string
}

/** The same update by email and to the mobile number; the mobile's may differ (a delivery code goes only there). */
async function toCustomer(to: OrderRecipient, template: string, message: { subject: string; email: string; mobile?: string }) {
  await queue('email', to.email, template, message.email, message.subject)
  await queue(to.whatsapp ? 'whatsapp' : 'sms', to.mobile, template, message.mobile ?? message.email)
}

const callUs = () => `If you have any questions, please call client services on ${store.clientServices.phone}.`

/**
 * The parcel has left the atelier (help: "As soon as the courier collects it, we send you the
 * tracking number (AWB) by email, and by SMS or on WhatsApp"; the invoice page: "we will email it
 * to you"). The delivery code goes only to the mobile number, never by email.
 */
export async function sendOrderDispatched(
  input: OrderRecipient & {
    carrier: string
    awb: string
    deliveryCode: string
    /** "Thursday 29 October", or null when the day given at checkout has already passed. */
    arrives: string | null
    invoice: { number: string; total: Paise; tax: Paise }
  },
) {
  const track = absoluteUrl('/track')
  const arrives = input.arrives ? ` It arrives ${input.arrives}.` : ''
  const email = [
    `Your ${store.name} order ${input.orderNumber} is on its way with ${input.carrier}. The tracking number (AWB) is ${input.awb}.${arrives}`,
    `Follow your order at ${track} with the order number and your mobile number.`,
    `Your GST tax invoice ${input.invoice.number}, for ${formatINR(input.invoice.total)} including GST of ${formatINR(input.invoice.tax)}, is ready to view and print at ${absoluteUrl(`/invoice/${input.orderNumber}`)}`,
    `We have sent your delivery code to your mobile number ending ${mobileEnding(input.mobile)}. Please share it with the courier only when they are at your door.`,
  ].join('\n\n')
  const mobile = `Your ${store.name} order ${input.orderNumber} is on its way with ${input.carrier}, AWB ${input.awb}.${arrives} Your delivery code is ${input.deliveryCode}: share it with the courier only when they are at your door. Follow your order at ${track}`
  await toCustomer(input, 'order-dispatched', { subject: `Your order ${input.orderNumber} is on its way`, email, mobile })
}

/** On the day of delivery (help: "we send a one-time delivery code to the mobile number on your order"). */
export async function sendOutForDelivery(input: OrderRecipient & { carrier: string; awb: string; deliveryCode: string }) {
  const email = `Your ${store.name} order ${input.orderNumber} is out for delivery today with ${input.carrier} (AWB ${input.awb}). We have sent your delivery code to your mobile number ending ${mobileEnding(input.mobile)}: please share it with the courier when they are at your door. Follow your order at ${absoluteUrl('/track')}`
  const mobile = `Your ${store.name} order ${input.orderNumber} is out for delivery today with ${input.carrier}. Your delivery code is ${input.deliveryCode}: share it with the courier when they are at your door, and they will hand over your parcel.`
  await toCustomer(input, 'out-for-delivery', { subject: `Your order ${input.orderNumber} arrives today`, email, mobile })
}

/**
 * Delivered, with the return window. A customer with an account returns from it; a guest
 * books the pickup with client services (help: "If you checked out as a guest, call or message a
 * client advisor").
 */
export async function sendOrderDelivered(
  input: OrderRecipient & {
    /** "Thursday 29 October" */
    deliveredOn: string
    /** The last day to return: "Saturday 28 November". */
    returnUntil: string
    hasAccount: boolean
  },
) {
  const returns = input.hasAccount
    ? `If anything is not right, you can return it until ${input.returnUntil}, with free doorstep pickup: ${absoluteUrl(`/account/orders/${input.orderNumber}`)}`
    : `If anything is not right, you can return it until ${input.returnUntil}, with free doorstep pickup: call client services on ${store.clientServices.phone} and we will book it for you.`
  const text = `Your ${store.name} order ${input.orderNumber} was delivered on ${input.deliveredOn}. ${returns}`
  await toCustomer(input, 'order-delivered', { subject: `Your order ${input.orderNumber} has been delivered`, email: text })
}

const CANCELLED_BECAUSE: Record<CancelReason, string> = {
  customer: '',
  unavailable: ', because an item in it is no longer available',
  undeliverable: `, because ${store.delivery.carrier} cannot deliver to the address given`,
  payment: ', because we could not confirm the payment',
  other: '',
}

/** An order cancelled before it left the atelier, with the refund to come when it was paid. */
export async function sendOrderCancelled(
  input: OrderRecipient & {
    reason: CancelReason
    /** A paid order: the amount being refunded and where it goes ("your card ending 4417"). */
    refund: { amount: Paise; destination: string } | null
  },
) {
  const opening =
    input.reason === 'customer'
      ? `Your ${store.name} order ${input.orderNumber} has been cancelled, as you asked.`
      : `We are sorry: we have had to cancel your ${store.name} order ${input.orderNumber}${CANCELLED_BECAUSE[input.reason]}.`
  const money = input.refund
    ? `We are refunding ${formatINR(input.refund.amount)} to ${input.refund.destination}, and will email you when the refund is on its way.`
    : 'No payment was taken for it.'
  const text = `${opening} ${money} ${callUs()}`
  await toCustomer(input, 'order-cancelled', { subject: `Your order ${input.orderNumber} has been cancelled`, email: text })
}

/**
 * Money on its way back (help: "We email you when your refund is on its way"): the amount, where
 * it goes and the day it arrives by. For a return, the return's number leads.
 */
export async function sendRefundIssued(input: {
  email: string
  mobile: string
  orderNumber: string
  returnNumber?: string | null
  amount: Paise
  /** "your card ending 4417" */
  destination: string
  /** "Monday 2 November" */
  expectedBy: string
  /** "5 to 7 working days" */
  window: string
  /** Card, net banking and bank transfers depend on the customer's bank; UPI does not. */
  dependsOnBank: boolean
}) {
  const what = input.returnNumber ? `your return ${input.returnNumber} (order ${input.orderNumber})` : `order ${input.orderNumber}`
  const text = `We have refunded ${formatINR(input.amount)} for ${what} to ${input.destination}. It should reach you by ${input.expectedBy}, within ${input.window}${input.dependsOnBank ? ' depending on your bank' : ''}. ${callUs()}`
  const template = input.returnNumber ? 'return-refunded' : 'refund-issued'
  await queue('email', input.email, template, text, 'Your refund is on its way')
  await queue('sms', input.mobile, template, text)
}

/** "return" or "exchange", as the customer's account page calls it. */
function returnKind(newSizes: readonly string[], exchangeOnly: boolean): 'return' | 'exchange' {
  return exchangeOnly && newSizes.length ? 'exchange' : 'return'
}

/** The courier has collected the return (and handed over any new sizes at the same visit). */
export async function sendReturnPickedUp(input: {
  email: string
  mobile: string
  returnNumber: string
  newSizes: readonly string[]
  exchangeOnly: boolean
  refund: { amount: Paise; destination: string } | null
}) {
  const kind = returnKind(input.newSizes, input.exchangeOnly)
  const sizes = input.newSizes
  const handedOver = sizes.length === 1 ? ` and handed over size ${sizes[0]}` : sizes.length > 1 ? ' and handed over the new sizes' : ''
  const next = input.refund
    ? ` Once it reaches us, we check it within ${standIn.returnCheckDays} working days and refund ${formatINR(input.refund.amount)} to ${input.refund.destination}.`
    : ''
  const text = `We have collected your ${store.name} ${kind} ${input.returnNumber}${handedOver}.${next}`
  await queue('email', input.email, 'return-picked-up', text, `We have collected your ${kind} ${input.returnNumber}`)
  await queue('sms', input.mobile, 'return-picked-up', text)
}

/** The return has reached the atelier; the refund follows the check. */
export async function sendReturnReceived(input: {
  email: string
  mobile: string
  returnNumber: string
  newSizes: readonly string[]
  exchangeOnly: boolean
  refund: { amount: Paise; destination: string } | null
}) {
  const kind = returnKind(input.newSizes, input.exchangeOnly)
  const text = input.refund
    ? `Your ${store.name} return ${input.returnNumber} has reached us. We check it within ${standIn.returnCheckDays} working days, then refund ${formatINR(input.refund.amount)} to ${input.refund.destination} and email you when the refund is on its way.`
    : `Your ${store.name} ${kind} ${input.returnNumber} has reached us. Thank you for sending it back.`
  await queue('email', input.email, 'return-received', text, `Your ${kind} ${input.returnNumber} has reached us`)
  await queue('sms', input.mobile, 'return-received', text)
}

/* ───────────────────────── Back in stock (sent from the office) ───────────────────────── */

/**
 * A size someone asked about with Notify me is back in stock: one message, to the email address
 * or mobile number they gave. It is written with `tx`, the transaction that marks their request
 * notified (src/server/admin/stock.ts), so a request is never marked without its message.
 */
export async function sendBackInStock(
  tx: Pick<typeof db, 'insert'>,
  input: { contact: string; productName: string; size: string; colourName: string | null; slug: string },
) {
  const channel: Channel = input.contact.includes('@') ? 'email' : 'sms'
  const name = input.size === 'One size' ? `${input.productName}${input.colourName ? ` in ${input.colourName}` : ''}` : variantName(input.productName, input.size, input.colourName)
  const separator = input.size === 'One size' ? '' : ','
  const body = `${name}${separator} is back in stock at ${store.name}, as you asked us to tell you. You can order it at ${absoluteUrl(`/products/${input.slug}`)}. This is the only message we will send about it.`
  await tx.insert(outbox).values({
    channel,
    recipient: input.contact,
    template: 'back-in-stock',
    body,
    subject: channel === 'email' ? `${name}${separator} is back in stock` : undefined,
  })
}
