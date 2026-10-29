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
}) {
  const first = input.name.split(' ')[0] ?? input.name
  const text = `Thank you, ${first}. Your ${store.name} order ${input.orderNumber} is confirmed (${formatINR(input.total)}). It arrives ${input.arrives}. We will send the tracking number as soon as ${store.delivery.carrier} collects your parcel.`
  await queue('email', input.email, 'order-confirmed', text, `Your order ${input.orderNumber} is confirmed`)
  await queue(input.whatsapp ? 'whatsapp' : 'sms', input.mobile, 'order-confirmed', text)
}

export async function sendReturnScheduled(input: { mobile: string; email: string; returnNumber: string; pickup: string }) {
  const text = `Your ${store.name} return ${input.returnNumber} is booked. A courier will collect it on ${input.pickup}, ${standIn.pickupHours}. Please pack each item in its original bag with the tags attached.`
  await queue('email', input.email, 'return-scheduled', text, `Your return ${input.returnNumber} is booked`)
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
