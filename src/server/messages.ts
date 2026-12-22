import 'server-only'

import { sql } from 'drizzle-orm'
import { courierInSentence, usualCourier, withCourier } from '@/lib/courier'
import { db } from './db/client'
import { outbox } from './db/schema'
import type { CancelReason } from '@/lib/admin-orders'
import { labelInSentence } from '@/lib/discounts'
import { amountInWords, type SellerSnapshot } from '@/lib/invoice'
import { absoluteUrl } from '@/lib/metadata'
import { formatINR, type Paise } from '@/lib/money'
import { NO_RETURNS_ORDER } from '@/lib/refunds'
import { feesPhrase } from '@/lib/order-summary'
import { mobileEnding } from '@/lib/order-status'
import { formatInvoiceAmount, halfRate, type InvoiceRow, type InvoiceTotals } from '@/lib/tax-invoice'
import { offersWhatsapp, whatsappNumber, type SiteSettings } from '@/lib/site/settings'
import { inSentence } from '@/ui/ShopTheLook/words'
import { sendAfterResponse } from './send-messages'
import { reaches, senderFor } from './senders'
import { getSettings } from './site'

/**
 * Every message to a customer goes through the outbox, written with the change it reports, and is sent
 * once the response has gone (src/server/send-messages.ts). A channel no service carries
 * (src/server/senders) keeps its messages in the office, unsent.
 * Wording follows Stitchford's standard (design/brand/voice.md, design/STITCHFORD.md §2.5,
 * design/DESIGN.md §13), as an established retailer writes to its customers: the news in the first
 * sentence, then the facts they need (number, amount, date, tracking number), what happens next and
 * how to reach customer care. No marketing in service messages, and "item" rather than "shirt", so
 * the words hold for every product. Each message names the shop; an email also ends with how to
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

async function queue(channel: Channel, recipient: string, template: string, body: string, subject?: string, via: MessageWriter = db): Promise<string | null> {
  if (!recipient) return null
  const carried = senderFor(channel) !== null
  const [row] = await via
    .insert(outbox)
    .values({ channel, recipient, template, body, subject, nextAttemptAt: carried ? sql`now()` : null })
    .returning({ id: outbox.id })
  if (carried) sendAfterResponse(via === db ? null : via)
  return row!.id
}

/**
 * How to reach customer care by telephone and on WhatsApp: "call or WhatsApp us on +91 22 4000
 * 1234", both numbers when WhatsApp has its own, and the telephone alone while WhatsApp is not
 * offered (Settings, Contact and legal).
 */
function callOrWhatsapp(s: SiteSettings, whom = 'us'): string {
  const phone = s.contact.clientServices.phone
  if (!offersWhatsapp(s)) return `call ${whom} on ${phone}`
  const whatsapp = whatsappNumber(s.contact)
  return whatsapp === phone ? `call or WhatsApp ${whom} on ${phone}` : `call ${whom} on ${phone} or WhatsApp ${whatsapp}`
}

/**
 * How every email ends: how to reach customer care, its hours and its address, then who wrote it.
 * An SMS or WhatsApp message names the shop in its text instead.
 */
function signOff(s: SiteSettings): string {
  const care = s.contact.clientServices
  return `If you have any questions, please ${callOrWhatsapp(s)} (${care.hours}) or email ${care.email}.\n\n${s.store.name} customer care`
}

/** The mobile number's channel: WhatsApp when the customer chose it, while the shop offers it; otherwise SMS. */
const mobileChannel = (s: SiteSettings, to: { whatsapp: boolean }): Channel => (to.whatsapp && offersWhatsapp(s) ? 'whatsapp' : 'sms')

/** An email: its paragraphs, then the sign-off. */
const emailOf = (s: SiteSettings, ...paragraphs: string[]) => [...paragraphs, signOff(s)].join('\n\n')

/**
 * How to exchange or return an item, with the return window from the settings (Settings, Policies):
 * the help page's words, for the order confirmation and the delivery message. `until` dates the
 * window when it has started ("until Saturday 13 November"); before delivery it is counted in days.
 * Items sold as not returnable (src/lib/refunds.ts) are said to be so.
 */
function sizeHelp(s: SiteSettings, until: string | undefined, noReturns: 'all' | 'some' | undefined): string {
  if (noReturns === 'all') return NO_RETURNS_ORDER
  const window = until ? `until ${until}` : `within ${s.policies.returnDays} days of delivery`
  return `If an item does not fit, you can exchange it for another size or return it ${window}. Both are free, with doorstep pickup.${noReturns ? ' Items marked as not returnable can be returned only if they are faulty or not what you ordered.' : ''}`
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

export async function sendSignInCodeByEmail(email: string, code: string) {
  const s = await getSettings()
  await queue(
    'email',
    email,
    'sign-in-code',
    emailOf(
      s,
      `Your sign-in code is ${code}.`,
      `Enter it on the sign-in page within 10 minutes. Please do not share it with anyone: we will never ask you for this code.`,
      `If you did not request a code, you can ignore this email.`,
    ),
    `Your ${s.store.name} sign-in code`,
  )
}

export async function sendOrderConfirmation(input: {
  email: string
  mobile: string
  whatsapp: boolean
  name: string
  orderNumber: string
  /** The order's total, its discount and the fees inside it, as stored when it was placed. */
  total: Paise
  /** The discount in words and what it took off: "Any 2 shirts for ₹1,799"; none for most orders. */
  discount?: { label: string; amount: Paise } | null
  deliveryFee: Paise
  codFee: Paise
  arrives: string
  /** Cash on delivery: the message asks for the amount in cash instead of confirming a payment. */
  cashOnDelivery?: boolean
  /** All or some of its items are sold as not returnable (noReturnsIn). */
  noReturns?: 'all' | 'some'
}) {
  const s = await getSettings()
  const first = input.name.split(' ')[0] ?? input.name
  const amount = formatINR(input.total)
  const fees = feesPhrase(input)
  const confirmed = `Your ${s.store.name} order ${input.orderNumber} is confirmed and will arrive on ${input.arrives}.`
  const total = input.cashOnDelivery ? `Please keep ${amount} ready in cash for the courier (${fees}).` : `The total is ${amount}, ${fees}.`
  const saved = input.discount ? ` A discount of ${formatINR(input.discount.amount)} has been applied (${labelInSentence(input.discount.label)}).` : ''
  const text = `Thank you, ${first}. ${confirmed} ${total}${saved} We will send your tracking number as soon as ${usualCourier(s.delivery)} collects your parcel.`
  await queue('email', input.email, 'order-confirmed', emailOf(s, text, sizeHelp(s, undefined, input.noReturns)), `Your order ${input.orderNumber} is confirmed`)
  await queue(mobileChannel(s, input), input.mobile, 'order-confirmed', text)
}

/**
 * The pickup for a return or an exchange. `newSizes` are the sizes the courier delivers at the same
 * time (one per item exchanged); `exchangeOnly` when nothing in it is refunded, so the customer
 * reads "exchange", as on their account page.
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
  const handOver = sizes.length === 1 ? `, and deliver size ${sizes[0]} at the same time` : sizes.length > 1 ? ', and deliver your new sizes at the same time' : ''
  const text = `Your ${s.store.name} ${kind} ${input.returnNumber} is booked. The courier will collect your parcel on ${input.pickup}, ${s.policies.promises.pickupHours}${handOver}. Please pack each item in its original bag with all tags attached.${kind === 'return' ? ` We will check the items within ${checkTime(s)} of receiving them, and then issue your refund.` : ''}`
  await queue('email', input.email, 'return-scheduled', emailOf(s, text), `Your ${kind} ${input.returnNumber} is booked`)
  await queue('sms', input.mobile, 'return-scheduled', text)
}

/** How long the check of a return takes, from the settings: "2 working days", "1 working day". */
function checkTime(s: SiteSettings): string {
  const days = s.policies.promises.returnCheckDays
  return `${days} working ${days === 1 ? 'day' : 'days'}`
}

/** "The Oxford Shirt in Sky, size M" (the colour is left out when the caller has none). */
function variantName(productName: string, size: string, colourName: string | null): string {
  return `${productName}${colourName ? ` in ${colourName}` : ''}, ${size === 'One size' ? 'one size' : `size ${size}`}`
}

export async function sendBackInStockRequestConfirmed(contact: string, productName: string, size: string, colourName: string | null = null) {
  const s = await getSettings()
  const channel: Channel = contact.includes('@') ? 'email' : 'sms'
  const item = inSentence(variantName(productName, size, colourName))
  const text = `Thank you for your request. We will notify you when ${item}, is back in stock at ${s.store.name}.`
  await queue(channel, contact, 'notify-me', channel === 'email' ? emailOf(s, text) : text, channel === 'email' ? `Your back-in-stock request for ${item}` : undefined)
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
  await queue(mobileChannel(s, to), to.mobile, template, message.mobile ?? message.email, undefined, via)
}

/** How an SMS or WhatsApp message offers help; an email has its sign-off instead. */
const callUs = (s: SiteSettings) => `If you have any questions, please ${callOrWhatsapp(s)}.`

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
      `${row.description}${row.detail ? `, ${row.detail}` : ''}. ${row.codeKind} ${row.code}, quantity ${row.quantity}.${row.discount ? ` Discount before GST ${formatInvoiceAmount(row.discount)}.` : ''} Taxable value ${formatInvoiceAmount(row.taxable)}; ${rowTax(row, invoice.interState)}; total ${formatInvoiceAmount(row.total)}.`,
  )
  const tax = invoice.interState
    ? `IGST ${formatInvoiceAmount(invoice.totals.igst)}`
    : `CGST ${formatInvoiceAmount(invoice.totals.cgst)} and SGST ${formatInvoiceAmount(invoice.totals.sgst)}`
  return [
    `GST tax invoice ${invoice.number}, dated ${invoice.date}`,
    `Sold by ${invoice.seller.legalName}, ${invoice.seller.registeredOffice}. GSTIN ${invoice.seller.gstin}.${invoice.seller.cin ? ` CIN ${invoice.seller.cin}.` : ''}`,
    `Billed to ${invoice.billedTo}${invoice.gstin ? `, GSTIN ${invoice.gstin}` : ''}. Place of supply: ${invoice.placeOfSupply}.`,
    ...rows,
    `Taxable value ${formatInvoiceAmount(invoice.totals.taxable)}, ${tax}. Total ${formatInvoiceAmount(invoice.total)} (${amountInWords(invoice.total).toLowerCase()}), GST included.`,
  ].join('\n')
}

const SHARE_CODE = 'Please share it with the courier only at the time of delivery.'

/** " Your delivery code is 4821. Please share it…", for the mobile message; nothing without a code. */
function codeSentence(code: string | null): string {
  return code ? ` Your delivery code is ${code}. ${SHARE_CODE}` : ''
}

/**
 * What an email says of the delivery code: that it is in the message to the mobile number, the only place
 * it is written, so that whoever has it is the customer. While no service carries that message the email
 * gives the code itself, as the courier does not hand over the parcel without it.
 */
function codeByEmail(s: SiteSettings, to: OrderRecipient, code: string | null, sent: string): string | null {
  if (!code) return null
  return reaches(mobileChannel(s, to)) ? `${sent} to your mobile number ending ${mobileEnding(to.mobile)}. ${SHARE_CODE}` : codeSentence(code).trim()
}

/**
 * The order has been dispatched (help: "When your order is dispatched, we will send the tracking
 * number (AWB) to your email address and mobile number"; the invoice page: "we will also send it to
 * you by email"). The email carries the GST tax invoice itself, so a guest without an account has it
 * too; a customer with an account also gets the link to view and print it. The link is the courier's
 * own tracking page when Settings, Delivery has one, in the mobile message in place of the shop's. The
 * delivery code, when one is used, goes only to the mobile number (`codeByEmail` has the exception).
 */
export async function sendOrderDispatched(
  input: OrderRecipient & {
    carrier: string
    /** Null for the shop's own delivery. */
    awb: string | null
    /** The courier's own tracking page for this parcel, when it has one. */
    trackingUrl: string | null
    /** Null while delivery codes are not used, or the courier gave none. */
    deliveryCode: string | null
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
      ? ` It will now arrive on ${input.arrives} instead of ${input.arrivesWas}. We are sorry for the delay.`
      : ` It will arrive on ${input.arrives}.`
    : ''
  const code = codeByEmail(s, input, input.deliveryCode, 'We have sent a delivery code')
  const email = [
    `Your ${s.store.name} order ${input.orderNumber} has been dispatched with ${courierInSentence(input.carrier)}.${arrives}${input.awb ? ` Your tracking number (AWB) is ${input.awb}.` : ''}`,
    `To track your order, visit ${track} and enter your order number and mobile number.${input.trackingUrl ? ` You can also track it with ${input.carrier} at ${input.trackingUrl}` : ''}`,
    ...(code ? [code] : []),
    `Your GST tax invoice is included below.${input.hasAccount ? ` You can also view and print it from your account at ${absoluteUrl(`/invoice/${input.orderNumber}`)}` : ''}`,
    invoiceText(input.invoice),
  ].join('\n\n')
  const mobile = `Your ${s.store.name} order ${input.orderNumber} has been dispatched ${withCourier(input.carrier, input.awb)}.${arrives}${codeSentence(input.deliveryCode)} Track your order at ${input.trackingUrl ?? track}`
  await toCustomer(s, input, 'order-dispatched', { subject: `Your order ${input.orderNumber} is on its way`, email, mobile }, via)
}

/**
 * A new delivery date (help: "If your delivery date changes, we will notify you by SMS or on
 * WhatsApp."; terms: "If your order is going to arrive later than this date, we will notify you.").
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
    ? `We are sorry, but your ${s.store.name} order ${input.orderNumber} has been delayed. It will now arrive on ${input.arrives} instead of ${input.was}. Track your order at ${absoluteUrl('/track')}`
    : `Your ${s.store.name} order ${input.orderNumber} will arrive earlier than expected, on ${input.arrives} instead of ${input.was}. Track your order at ${absoluteUrl('/track')}`
  await toCustomer(s, input, 'delivery-date-changed', { subject: `New delivery date for your order ${input.orderNumber}`, email: text }, via)
}

/** On the day of delivery, with the delivery code, when one is used, sent again to the mobile number on the order. */
export async function sendOutForDelivery(input: OrderRecipient & { carrier: string; awb: string | null; trackingUrl: string | null; deliveryCode: string | null }, via: MessageWriter = db) {
  const s = await getSettings()
  const code = codeByEmail(s, input, input.deliveryCode, 'We have sent your delivery code')
  const email = `Your ${s.store.name} order ${input.orderNumber} is out for delivery today ${withCourier(input.carrier, input.awb)}.${code ? ` ${code}` : ''} Track your order at ${input.trackingUrl ?? absoluteUrl('/track')}`
  const mobile = `Your ${s.store.name} order ${input.orderNumber} is out for delivery today with ${courierInSentence(input.carrier)}.${codeSentence(input.deliveryCode)}`
  await toCustomer(s, input, 'out-for-delivery', { subject: `Your order ${input.orderNumber} is out for delivery`, email, mobile }, via)
}

/**
 * Delivered, with the return window. A customer with an account requests a return from it; a guest
 * contacts customer care (help: "If you checked out as a guest, please call or message customer care
 * with your order number, and we will arrange the pickup for you.").
 */
export async function sendOrderDelivered(
  input: OrderRecipient & {
    /** "Thursday 29 October" */
    deliveredOn: string
    /** The last day to return: "Saturday 28 November". */
    returnUntil: string
    /** All or some of its items are sold as not returnable (noReturnsIn). */
    noReturns?: 'all' | 'some'
    hasAccount: boolean
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const book = input.hasAccount
    ? `To request a return or exchange, visit your account at ${absoluteUrl(`/account/orders/${input.orderNumber}`)}`
    : `To request a return or exchange, please ${callOrWhatsapp(s, 'customer care')} with your order number, and we will arrange the pickup for you.`
  const text = `Your ${s.store.name} order ${input.orderNumber} was delivered on ${input.deliveredOn}. ${sizeHelp(s, input.returnUntil, input.noReturns)} ${book}`
  await toCustomer(s, input, 'order-delivered', { subject: `Your order ${input.orderNumber} has been delivered`, email: text }, via)
}

/** Why the order was cancelled, for the middle of the sentence (the courier is the store's now). */
function cancelledBecause(reason: CancelReason, s: SiteSettings): string {
  const because: Record<CancelReason, string> = {
    customer: '',
    unavailable: ' because an item in it is no longer available',
    undeliverable: ` because ${usualCourier(s.delivery)} cannot deliver to the address provided`,
    payment: ' because we could not confirm your payment',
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
      ? `Your ${s.store.name} order ${input.orderNumber} has been cancelled at your request.`
      : `We are sorry, but we have had to cancel your ${s.store.name} order ${input.orderNumber}${cancelledBecause(input.reason, s)}.`
  const money = input.refund
    ? `We will refund ${formatINR(input.refund.amount)} to ${input.refund.destination} within ${s.policies.promises.refundWindow}, and email you when the refund has been issued.`
    : 'You have not been charged.'
  const text = `${opening} ${money}`
  await toCustomer(s, input, 'order-cancelled', { subject: `Your order ${input.orderNumber} has been cancelled`, email: text, mobile: `${text} ${callUs(s)}` }, via)
}

/**
 * A refund has been issued (help: we "will email you when your refund has been issued"): the amount,
 * where it goes and the day it should arrive by. For a return, the return's number leads.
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
  /** Card, net banking and bank transfers depend on the customer's bank; UPI does not. */
  dependsOnBank: boolean
}, via: MessageWriter = db) {
  const s = await getSettings()
  const what = input.returnNumber ? `${s.store.name} return ${input.returnNumber} (order ${input.orderNumber})` : `${s.store.name} order ${input.orderNumber}`
  const text = `We have refunded ${formatINR(input.amount)} for your ${what} to ${input.destination}. It should reach you by ${input.expectedBy}${input.dependsOnBank ? ', depending on your bank' : ''}.`
  const template = input.returnNumber ? 'return-refunded' : 'refund-issued'
  const subject = input.returnNumber ? `Your refund for return ${input.returnNumber} has been issued` : `Your refund for order ${input.orderNumber} has been issued`
  await queue('email', input.email, template, emailOf(s, text), subject, via)
  await queue('sms', input.mobile, template, `${text} ${callUs(s)}`, undefined, via)
}

/** "return" or "exchange", as the customer's account page calls it. */
function returnKind(newSizes: readonly string[], exchangeOnly: boolean): 'return' | 'exchange' {
  return exchangeOnly && newSizes.length ? 'exchange' : 'return'
}

/**
 * The courier has collected the return (and delivered any new sizes at the same time). An exchange is
 * then complete for the customer, as their account page says.
 */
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
  const handedOver = sizes.length === 1 ? ` and delivered size ${sizes[0]}` : sizes.length > 1 ? ' and delivered your new sizes' : ''
  const next = input.refund
    ? ` We will check the items within ${checkTime(s)} of receiving them, and then refund ${formatINR(input.refund.amount)} to ${input.refund.destination}.`
    : ''
  const collected =
    kind === 'exchange'
      ? `Your ${s.store.name} exchange ${input.returnNumber} is complete. We have collected your parcel${handedOver}.`
      : `We have collected your ${s.store.name} return ${input.returnNumber}${handedOver}.`
  const text = `${collected}${next}`
  const subject = kind === 'exchange' ? `Your exchange ${input.returnNumber} is complete` : `We have collected your return ${input.returnNumber}`
  await queue('email', input.email, 'return-picked-up', emailOf(s, text), subject, via)
  await queue('sms', input.mobile, 'return-picked-up', text, undefined, via)
}

/** The return has been received; the refund follows the check. */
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
    ? `We have received your ${s.store.name} return ${input.returnNumber} and will check the items within ${checkTime(s)}. We will then refund ${formatINR(input.refund.amount)} to ${input.refund.destination} and email you when the refund has been issued.`
    : `We have received the parcel for your ${s.store.name} ${kind} ${input.returnNumber}. No further action is needed. Thank you for shopping with us.`
  await queue('email', input.email, 'return-received', emailOf(s, text), `We have received your ${kind} ${input.returnNumber}`, via)
  await queue('sms', input.mobile, 'return-received', text, undefined, via)
}

/**
 * A return cancelled before the courier collected it, and its pickup with it: at the customer's
 * request, or by the shop. The items can still be returned or exchanged within the window.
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
    ? `Your ${s.store.name} ${kind} ${input.returnNumber} and its pickup have been cancelled at your request.`
    : `We have cancelled your ${s.store.name} ${kind} ${input.returnNumber} and its pickup.`
  const again = input.returnUntil ? ` You can still request a return or exchange until ${input.returnUntil}.` : ' The return window for this order has now closed.'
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
  const text = `${name}${separator} is back in stock at ${s.store.name}. You can now order it at ${absoluteUrl(`/products/${input.slug}`)}`
  const reason = 'You are receiving this email because you asked to be notified when this item is back in stock.'
  const email = channel === 'email'
  await queue(channel, input.contact, 'back-in-stock', email ? emailOf(s, text, reason) : text, email ? `${name}${separator} is back in stock` : undefined, tx)
}

/* ───────────────────────── To staff ───────────────────────── */

/** A test of the email service, to a member of staff (Messages). Returns the message's id in the outbox. */
export async function writeTestEmail(to: string): Promise<string> {
  const s = await getSettings()
  const id = await queue('email', to, 'test-email', emailOf(s, `This is a test email from ${s.store.name}. If you have received it, emails to customers are being delivered.`), `Test email from ${s.store.name}`)
  return id!
}
