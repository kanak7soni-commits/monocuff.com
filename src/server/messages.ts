import 'server-only'

import { asc, isNull } from 'drizzle-orm'
import { getProductSlugs } from './catalog'
import { db } from './db/client'
import { outbox } from './db/schema'
import type { CancelReason } from '@/lib/admin-orders'
import { amountInWords, type SellerSnapshot } from '@/lib/invoice'
import { absoluteUrl } from '@/lib/metadata'
import { formatINR, type Paise } from '@/lib/money'
import { feesPhrase } from '@/lib/order-summary'
import { mobileEnding } from '@/lib/order-status'
import { formatInvoiceAmount, halfRate, type InvoiceRow, type InvoiceTotals } from '@/lib/tax-invoice'
import type { SiteSettings } from '@/lib/site/settings'
import { inSentence } from '@/ui/ShopTheLook/words'
import { getSettings } from './site'

/**
 * Every message to a customer goes through the outbox. With MESSAGE_PROVIDER=outbox nothing
 * leaves the building; a real SMS, WhatsApp or email sender reads unsent rows and delivers them.
 * Wording follows Stitchford's voice (design/STITCHFORD.md §2.5, design/DESIGN.md §13): plain, warm and
 * specific, the facts of the order first, help with size before anything else, no marketing tone in
 * service messages. Each message names the shop in its first words; an email also ends with how to
 * reach customer care and who wrote it (`signOff`), while an SMS or WhatsApp message stays short.
 * The store's name, courier, telephone, return window and promises are its live settings at the
 * moment a message is written (Settings in the office), read with getSettings().
 */

type Channel = 'sms' | 'whatsapp' | 'email'

/**
 * Where a message is written: the database, or the transaction of the change it reports. The
 * office's senders take the change's transaction, so a shipment, refund or return is never saved
 * without its message, nor a message written for a change that was rolled back.
 */
export type MessageWriter = Pick<typeof db, 'insert'>

async function queue(channel: Channel, recipient: string, template: string, body: string, subject?: string, via: MessageWriter = db) {
  await via.insert(outbox).values({ channel, recipient, template, body, subject })
}

/**
 * How every email ends: customer care's telephone (WhatsApp is the same number), its hours and its
 * address, then who wrote it. An SMS or WhatsApp message names the shop in its first words instead.
 */
function signOff(s: SiteSettings): string {
  const care = s.contact.clientServices
  return `If you have a question, call or WhatsApp us on ${care.phone} (${care.hours}), or write to ${care.email}.\n\n${s.store.name} customer care`
}

/** An email: its paragraphs, then the sign-off. */
const emailOf = (s: SiteSettings, ...paragraphs: string[]) => [...paragraphs, signOff(s)].join('\n\n')

/**
 * Help with size, then the return window from the settings (Settings, Policies): what a customer
 * most wants to know once a shirt is ordered or delivered. `until` dates the window when it has
 * started ("until Saturday 13 November"); before delivery it is counted in days.
 */
function sizeHelp(s: SiteSettings, until?: string): string {
  const window = until ? `until ${until}` : `within ${s.policies.returnDays} days of delivery`
  return `If a shirt does not fit, you can exchange it for another size or return it ${window}. Both are free, with doorstep pickup.`
}

export async function sendSignInCode(mobile: string, code: string) {
  const s = await getSettings()
  await queue(
    'sms',
    mobile,
    'sign-in-code',
    `${code} is your ${s.store.name} sign-in code. It expires in 10 minutes. Do not share it with anyone.`,
  )
}

export async function sendOrderConfirmation(input: {
  email: string
  mobile: string
  whatsapp: boolean
  name: string
  orderNumber: string
  /** The order's total and the fees inside it, as stored when it was placed. */
  total: Paise
  deliveryFee: Paise
  codFee: Paise
  arrives: string
  /** Cash on delivery: the message asks for the amount in cash instead of confirming a payment. */
  cashOnDelivery?: boolean
}) {
  const s = await getSettings()
  const first = input.name.split(' ')[0] ?? input.name
  const amount = formatINR(input.total)
  const fees = feesPhrase(input)
  const confirmed = input.cashOnDelivery
    ? `Your ${s.store.name} order ${input.orderNumber} is confirmed. It arrives ${input.arrives}; please keep ${amount} ready in cash for the courier (${fees}).`
    : `Your ${s.store.name} order ${input.orderNumber} is confirmed (${amount}, ${fees}). It arrives ${input.arrives}.`
  const text = `Thank you, ${first}. ${confirmed} We will send the tracking number as soon as ${s.delivery.carrier} collects your parcel.`
  await queue('email', input.email, 'order-confirmed', emailOf(s, text, sizeHelp(s)), `Your order ${input.orderNumber} is confirmed`)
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
  const s = await getSettings()
  const sizes = input.newSizes ?? []
  const kind = input.exchangeOnly && sizes.length ? 'exchange' : 'return'
  const handOver = sizes.length === 1 ? `, and hand over size ${sizes[0]} at the same visit` : sizes.length > 1 ? ', and hand over the new sizes at the same visit' : ''
  const text = `Your ${s.store.name} ${kind} ${input.returnNumber} is booked. A courier will collect it on ${input.pickup}, ${s.policies.promises.pickupHours}${handOver}. Please pack each item in its original bag with the tags attached.`
  await queue('email', input.email, 'return-scheduled', emailOf(s, text), `Your ${kind} ${input.returnNumber} is booked`)
  await queue('sms', input.mobile, 'return-scheduled', text)
}

/** "The Oxford Shirt in Sky, size M" (the colour is left out when the caller has none). */
function variantName(productName: string, size: string, colourName: string | null): string {
  return `${productName}${colourName ? ` in ${colourName}` : ''}, size ${size}`
}

export async function sendBackInStockRequestConfirmed(contact: string, productName: string, size: string, colourName: string | null = null) {
  const s = await getSettings()
  const channel: Channel = contact.includes('@') ? 'email' : 'sms'
  const text = `Thank you for asking about ${inSentence(variantName(productName, size, colourName))}. ${s.store.name} will let you know once, as soon as it is back in stock.`
  await queue(channel, contact, 'notify-me', channel === 'email' ? emailOf(s, text) : text, channel === 'email' ? variantName(productName, size, colourName) : undefined)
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

/**
 * The same update by email and to the mobile number. The mobile's may differ (a delivery code goes
 * only there, and it may end with `callUs`); the email ends with the sign-off.
 */
async function toCustomer(s: SiteSettings, to: OrderRecipient, template: string, message: { subject: string; email: string; mobile?: string }, via: MessageWriter) {
  await queue('email', to.email, template, emailOf(s, message.email), message.subject, via)
  await queue(to.whatsapp ? 'whatsapp' : 'sms', to.mobile, template, message.mobile ?? message.email, undefined, via)
}

/** How an SMS or WhatsApp message offers help; an email has its sign-off instead. */
const callUs = (s: SiteSettings) => `If you have a question, call or WhatsApp us on ${s.contact.clientServices.phone}.`

/** The GST tax invoice as the dispatch email carries it: the facts of the printed invoice, in plain text. */
export interface InvoiceForMessage {
  /** "SF/2026-27/0421" */
  number: string
  /** "29 October 2026" */
  date: string
  /** "Ananya Rao, Mumbai, Maharashtra" */
  billedTo: string
  gstin: string | null
  /** "Maharashtra, code 27" */
  placeOfSupply: string
  interState: boolean
  rows: readonly InvoiceRow[]
  totals: InvoiceTotals
  /** The order's total, GST included. */
  total: Paise
  /** Who sold it, as kept with the order (src/lib/invoice.ts orderSeller). */
  seller: SellerSnapshot
}

/** "CGST 9% ₹5,224.58, SGST 9% ₹5,224.57" or "IGST 18% ₹10,449.15". */
function rowTax(row: InvoiceRow, interState: boolean): string {
  return interState
    ? `IGST ${row.rate}% ${formatInvoiceAmount(row.igst)}`
    : `CGST ${halfRate(row.rate)} ${formatInvoiceAmount(row.cgst)}, SGST ${halfRate(row.rate)} ${formatInvoiceAmount(row.sgst)}`
}

/** The invoice block of the dispatch email: seller, invoice number and date, each row with its HSN and GST, the totals. */
export function invoiceText(invoice: InvoiceForMessage): string {
  const rows = invoice.rows.map(
    (row) =>
      `${row.description}${row.detail ? `, ${row.detail}` : ''}. ${row.codeKind} ${row.code}, quantity ${row.quantity}. Taxable value ${formatInvoiceAmount(row.taxable)}; ${rowTax(row, invoice.interState)}; total ${formatInvoiceAmount(row.total)}.`,
  )
  const tax = invoice.interState
    ? `IGST ${formatInvoiceAmount(invoice.totals.igst)}`
    : `CGST ${formatInvoiceAmount(invoice.totals.cgst)} and SGST ${formatInvoiceAmount(invoice.totals.sgst)}`
  return [
    `GST tax invoice ${invoice.number}, dated ${invoice.date}`,
    `Sold by ${invoice.seller.legalName}, ${invoice.seller.registeredOffice}. GSTIN ${invoice.seller.gstin}.`,
    `Billed to ${invoice.billedTo}${invoice.gstin ? `, GSTIN ${invoice.gstin}` : ''}. Place of supply: ${invoice.placeOfSupply}.`,
    ...rows,
    `Taxable value ${formatInvoiceAmount(invoice.totals.taxable)}, ${tax}. Total ${formatInvoiceAmount(invoice.total)} (${amountInWords(invoice.total).toLowerCase()}), GST included.`,
  ].join('\n')
}

/**
 * The parcel has left us (help: "As soon as the courier collects it, we send you the
 * tracking number (AWB) by email, and by SMS or on WhatsApp"; the invoice page: "we will email it
 * to you"). The email carries the GST tax invoice itself, so a guest without an account has it
 * too; a customer with an account also gets the link to view and print it. The delivery code goes
 * only to the mobile number, never by email.
 */
export async function sendOrderDispatched(
  input: OrderRecipient & {
    carrier: string
    awb: string
    deliveryCode: string
    /** "Thursday 29 October", or null when the day given at checkout has already passed. */
    arrives: string | null
    /** The day given before, when the parcel now arrives later than that: "Thursday 29 October". */
    arrivesWas?: string | null
    invoice: InvoiceForMessage
    /** The order belongs to an account, where the invoice can be viewed and printed. */
    hasAccount: boolean
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const track = absoluteUrl('/track')
  const arrives = input.arrives
    ? input.arrivesWas
      ? ` It arrives ${input.arrives}, later than the ${input.arrivesWas} we first gave you; we are sorry for the delay.`
      : ` It arrives ${input.arrives}.`
    : ''
  const email = [
    `Your ${s.store.name} order ${input.orderNumber} is on its way with ${input.carrier}. The tracking number (AWB) is ${input.awb}.${arrives}`,
    `Follow your order at ${track} with the order number and your mobile number.`,
    `We have sent your delivery code to your mobile number ending ${mobileEnding(input.mobile)}. Please share it with the courier only when they are at your door.`,
    `Your GST tax invoice is below.${input.hasAccount ? ` You can also view and print it in your account: ${absoluteUrl(`/invoice/${input.orderNumber}`)}` : ''}`,
    invoiceText(input.invoice),
  ].join('\n\n')
  const mobile = `Your ${s.store.name} order ${input.orderNumber} is on its way with ${input.carrier}, AWB ${input.awb}.${arrives} Your delivery code is ${input.deliveryCode}: share it with the courier only when they are at your door. Follow your order at ${track}`
  await toCustomer(s, input, 'order-dispatched', { subject: `Your order ${input.orderNumber} is on its way`, email, mobile }, via)
}

/**
 * A new delivery date (help: "if your date changes, we tell you by SMS or on WhatsApp"; terms:
 * "if your order is going to arrive later, we will tell you").
 */
export async function sendDeliveryDateChanged(
  input: OrderRecipient & {
    /** "Saturday 31 October" */
    arrives: string
    /** The day given before: "Thursday 29 October". */
    was: string
    later: boolean
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const text = input.later
    ? `We are sorry: your ${s.store.name} order ${input.orderNumber} will arrive later than we said. It now arrives ${input.arrives}, not ${input.was}. Follow your order at ${absoluteUrl('/track')}`
    : `Your ${s.store.name} order ${input.orderNumber} now arrives ${input.arrives}, earlier than the ${input.was} we gave you. Follow your order at ${absoluteUrl('/track')}`
  await toCustomer(s, input, 'delivery-date-changed', { subject: `A new delivery date for your order ${input.orderNumber}`, email: text }, via)
}

/** On the day of delivery (help: "we send a one-time delivery code to the mobile number on your order"). */
export async function sendOutForDelivery(input: OrderRecipient & { carrier: string; awb: string; deliveryCode: string }, via: MessageWriter = db) {
  const s = await getSettings()
  const email = `Your ${s.store.name} order ${input.orderNumber} is out for delivery today with ${input.carrier} (AWB ${input.awb}). We have sent your delivery code to your mobile number ending ${mobileEnding(input.mobile)}: please share it with the courier when they are at your door. Follow your order at ${absoluteUrl('/track')}`
  const mobile = `Your ${s.store.name} order ${input.orderNumber} is out for delivery today with ${input.carrier}. Your delivery code is ${input.deliveryCode}: share it with the courier when they are at your door, and they will hand over your parcel.`
  await toCustomer(s, input, 'out-for-delivery', { subject: `Your order ${input.orderNumber} arrives today`, email, mobile }, via)
}

/**
 * Delivered, with the return window. A customer with an account returns from it; a guest
 * books the pickup with customer care (help: "If you checked out as a guest, call or message us
 * with your order number").
 */
export async function sendOrderDelivered(
  input: OrderRecipient & {
    /** "Thursday 29 October" */
    deliveredOn: string
    /** The last day to return: "Saturday 28 November". */
    returnUntil: string
    hasAccount: boolean
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const book = input.hasAccount
    ? `Book the pickup from your account: ${absoluteUrl(`/account/orders/${input.orderNumber}`)}`
    : `To book the pickup, call customer care on ${s.contact.clientServices.phone} and we will arrange it for you.`
  const text = `Your ${s.store.name} order ${input.orderNumber} was delivered on ${input.deliveredOn}. ${sizeHelp(s, input.returnUntil)} ${book}`
  await toCustomer(s, input, 'order-delivered', { subject: `Your order ${input.orderNumber} has been delivered`, email: text }, via)
}

/** Why the order was cancelled, for the middle of the sentence (the courier is the store's now). */
function cancelledBecause(reason: CancelReason, s: SiteSettings): string {
  const because: Record<CancelReason, string> = {
    customer: '',
    unavailable: ', because an item in it is no longer available',
    undeliverable: `, because ${s.delivery.carrier} cannot deliver to the address given`,
    payment: ', because we could not confirm the payment',
    other: '',
  }
  return because[reason]
}

/** An order cancelled before it was dispatched, with the refund to come when it was paid. */
export async function sendOrderCancelled(
  input: OrderRecipient & {
    reason: CancelReason
    /** A paid order: the amount being refunded and where it goes ("your card ending 4417"). */
    refund: { amount: Paise; destination: string } | null
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const opening =
    input.reason === 'customer'
      ? `Your ${s.store.name} order ${input.orderNumber} has been cancelled, as you asked.`
      : `We are sorry: we have had to cancel your ${s.store.name} order ${input.orderNumber}${cancelledBecause(input.reason, s)}.`
  const money = input.refund
    ? `We are refunding ${formatINR(input.refund.amount)} to ${input.refund.destination}, and will email you when the refund is on its way.`
    : 'No payment was taken for it.'
  const text = `${opening} ${money}`
  await toCustomer(s, input, 'order-cancelled', { subject: `Your order ${input.orderNumber} has been cancelled`, email: text, mobile: `${text} ${callUs(s)}` }, via)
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
}, via: MessageWriter = db) {
  const s = await getSettings()
  const what = input.returnNumber ? `your return ${input.returnNumber} (order ${input.orderNumber})` : `order ${input.orderNumber}`
  const text = `We have refunded ${formatINR(input.amount)} for ${what} to ${input.destination}. It should reach you by ${input.expectedBy}, within ${input.window}${input.dependsOnBank ? ' depending on your bank' : ''}.`
  const template = input.returnNumber ? 'return-refunded' : 'refund-issued'
  const subject = input.returnNumber ? `Your refund for return ${input.returnNumber} is on its way` : `Your refund for order ${input.orderNumber} is on its way`
  await queue('email', input.email, template, emailOf(s, text), subject, via)
  await queue('sms', input.mobile, template, `${text} ${callUs(s)}`, undefined, via)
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
}, via: MessageWriter = db) {
  const s = await getSettings()
  const kind = returnKind(input.newSizes, input.exchangeOnly)
  const sizes = input.newSizes
  const handedOver = sizes.length === 1 ? ` and handed over size ${sizes[0]}` : sizes.length > 1 ? ' and handed over the new sizes' : ''
  const next = input.refund
    ? ` Once it reaches us, we check it within ${s.policies.promises.returnCheckDays} working days and refund ${formatINR(input.refund.amount)} to ${input.refund.destination}.`
    : ''
  const text = `We have collected your ${s.store.name} ${kind} ${input.returnNumber}${handedOver}.${next}`
  await queue('email', input.email, 'return-picked-up', emailOf(s, text), `We have collected your ${kind} ${input.returnNumber}`, via)
  await queue('sms', input.mobile, 'return-picked-up', text, undefined, via)
}

/** The return has reached us; the refund follows the check. */
export async function sendReturnReceived(input: {
  email: string
  mobile: string
  returnNumber: string
  newSizes: readonly string[]
  exchangeOnly: boolean
  refund: { amount: Paise; destination: string } | null
}, via: MessageWriter = db) {
  const s = await getSettings()
  const kind = returnKind(input.newSizes, input.exchangeOnly)
  const text = input.refund
    ? `Your ${s.store.name} return ${input.returnNumber} has reached us. We check it within ${s.policies.promises.returnCheckDays} working days, then refund ${formatINR(input.refund.amount)} to ${input.refund.destination} and email you when the refund is on its way.`
    : `Your ${s.store.name} ${kind} ${input.returnNumber} has reached us. Thank you for sending it back.`
  await queue('email', input.email, 'return-received', emailOf(s, text), `Your ${kind} ${input.returnNumber} has reached us`, via)
  await queue('sms', input.mobile, 'return-received', text, undefined, via)
}

/**
 * A return cancelled before the courier collected it: the pickup is called off. When the customer
 * did not ask for it, the reason is given; the items can still be returned within the window.
 */
export async function sendReturnCancelled(input: {
  email: string
  mobile: string
  returnNumber: string
  newSizes: readonly string[]
  exchangeOnly: boolean
  askedByCustomer: boolean
  /** The last day the items can be returned ("Saturday 28 November"), or null once the window has closed. */
  returnUntil: string | null
}, via: MessageWriter = db) {
  const s = await getSettings()
  const kind = returnKind(input.newSizes, input.exchangeOnly)
  const opening = input.askedByCustomer
    ? `Your ${s.store.name} ${kind} ${input.returnNumber} has been cancelled, as you asked, and the courier will not call.`
    : `We have cancelled your ${s.store.name} ${kind} ${input.returnNumber}, and the courier will not call.`
  const again = input.returnUntil ? ` You can still return the items until ${input.returnUntil}.` : ''
  const text = `${opening}${again}`
  await queue('email', input.email, 'return-cancelled', emailOf(s, text), `Your ${kind} ${input.returnNumber} has been cancelled`, via)
  await queue('sms', input.mobile, 'return-cancelled', `${text} ${callUs(s)}`, undefined, via)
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
  const s = await getSettings()
  const channel: Channel = input.contact.includes('@') ? 'email' : 'sms'
  const name = input.size === 'One size' ? `${input.productName}${input.colourName ? ` in ${input.colourName}` : ''}` : variantName(input.productName, input.size, input.colourName)
  const separator = input.size === 'One size' ? '' : ','
  const text = `${name}${separator} is back in stock at ${s.store.name}. You can order it at ${absoluteUrl(`/products/${input.slug}`)}. As promised, this is the only message we will send about it.`
  await tx.insert(outbox).values({
    channel,
    recipient: input.contact,
    template: 'back-in-stock',
    body: channel === 'email' ? emailOf(s, text) : text,
    subject: channel === 'email' ? `${name}${separator} is back in stock` : undefined,
  })
}

/* ───────────────────────── For the sender ───────────────────────── */

/**
 * The messages a sender may deliver now, oldest first: every unsent row, except a back-in-stock
 * message for a shirt that is not on sale any more (it was archived after the message was
 * written). That message stays queued, unsent, and goes once the shirt is on sale again
 * (spec/SIDES.md §16). A real SMS, WhatsApp or email sender reads its work here and
 * marks each row's `sent_at` once it has gone.
 */
export async function messagesReadyToSend(limit = 100): Promise<(typeof outbox.$inferSelect)[]> {
  const rows = await db.select().from(outbox).where(isNull(outbox.sentAt)).orderBy(asc(outbox.createdAt)).limit(Math.min(Math.max(limit, 1), 500))
  const slugs = [...new Set(rows.filter((r) => r.template === 'back-in-stock').map((r) => productSlugIn(r.body)).filter((s): s is string => Boolean(s)))]
  if (!slugs.length) return rows
  const onSale = new Set(await getProductSlugs())
  return rows.filter((row) => {
    if (row.template !== 'back-in-stock') return true
    const slug = productSlugIn(row.body)
    return !slug || onSale.has(slug)
  })
}

/** The product a message links to ("…order it at https://…/products/the-oxford-shirt."), or null. */
function productSlugIn(body: string): string | null {
  return /\/products\/([a-z0-9-]+)/.exec(body)?.[1] ?? null
}
