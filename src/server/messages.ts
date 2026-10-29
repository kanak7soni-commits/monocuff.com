import 'server-only'

import { db } from './db/client'
import { outbox } from './db/schema'
import { standIn } from '@/content/facts'
import { formatINR, type Paise } from '@/lib/money'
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
