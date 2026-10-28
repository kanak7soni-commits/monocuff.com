import 'server-only'

import { db } from './db/client'
import { outbox } from './db/schema'
import { formatINR, type Paise } from '@/lib/money'
import { store } from '@/theme/store'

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
  const text = `Thank you, ${first}. Your ${store.name} order ${input.orderNumber} is confirmed (${formatINR(input.total)}). It arrives ${input.arrives}. We will send the tracking number when it ships.`
  await queue('email', input.email, 'order-confirmed', text, `Your order ${input.orderNumber} is confirmed`)
  await queue(input.whatsapp ? 'whatsapp' : 'sms', input.mobile, 'order-confirmed', text)
}

export async function sendReturnScheduled(input: { mobile: string; email: string; returnNumber: string; pickup: string }) {
  const text = `Your return ${input.returnNumber} is booked. A courier will collect it on ${input.pickup}, between 10 am and 6 pm. Please pack the item in its original bag with the tags attached.`
  await queue('email', input.email, 'return-scheduled', text, `Your return ${input.returnNumber} is booked`)
  await queue('sms', input.mobile, 'return-scheduled', text)
}

export async function sendBackInStockRequestConfirmed(contact: string, productName: string, size: string) {
  const channel: Channel = contact.includes('@') ? 'email' : 'sms'
  await queue(
    channel,
    contact,
    'notify-me',
    `We will let you know as soon as ${productName} is back in size ${size}.`,
    channel === 'email' ? `${productName} in size ${size}` : undefined,
  )
}
