import 'server-only'

import { sql } from 'drizzle-orm'
import { courierInSentence, usualCourier, withCourier, type ParcelCourier } from '@/lib/courier'
import { db } from './db/client'
import { outbox } from './db/schema'
import type { CancelReason } from '@/lib/admin-orders'
import { labelInSentence } from '@/lib/discounts'
import { amountInWords, type SellerSnapshot } from '@/lib/invoice'
import { absoluteUrl } from '@/lib/metadata'
import { formatINR, type Paise } from '@/lib/money'
import { STAFF_DISCOUNT_LABEL } from '@/lib/office-orders'
import { limitedItemsSentence, limitedOrderSentence, returnCostSentence, returnTerms, sentenceCase, type LimitedReturns } from '@/lib/return-terms'
import { feesPhrase, piecesInSentence } from '@/lib/order-summary'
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

/** Writes a message. Nothing is written for a customer who gave no address for the channel: an order staff took may have no email address. */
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
 * The cost is the one the order was sold with; items sold on other terms (src/lib/return-terms.ts)
 * are said to be so.
 */
function sizeHelp(s: SiteSettings, until: string | undefined, returns: OrderReturns): string {
  const { limited } = returns
  if (limited?.all) return limitedOrderSentence(limited)
  const terms = { ...returnTerms(s.policies), fee: returns.fee }
  const window = until ? `until ${until}` : `within ${terms.days} days of delivery`
  return `If an item does not fit, you can ${terms.exchanges ? 'exchange it for another size or ' : ''}return it ${window}. ${returnCostSentence(terms)}${limited ? ` ${limitedItemsSentence(limited)}` : ''}`
}

/** How an order's items can be returned: the fee it was sold with, and its items sold on other terms (limitedReturnsIn). */
export interface OrderReturns {
  limited?: LimitedReturns
  fee: Paise
}

/**
 * How to send something back and how to ask for it, in the delivery message and on the packing slip:
 * from the account, or with customer care for an order placed without one.
 */
export function returnHelp(s: SiteSettings, order: { orderNumber: string; hasAccount: boolean; returnUntil?: string; returns: OrderReturns }): string {
  const request = `To request a return${s.policies.exchangesOn ? ' or exchange' : ''}`
  const book = order.hasAccount
    ? `${request}, visit your account at ${absoluteUrl(`/account/orders/${order.orderNumber}`)}`
    : `${request}, please ${callOrWhatsapp(s, 'customer care')} with your order number, and we will arrange the pickup for you.`
  return `${sizeHelp(s, order.returnUntil, order.returns)} ${book}`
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

export async function sendOrderConfirmation(
  input: {
    /** Empty when the customer gave none (an order staff took). */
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
    /** A replacement sent free of charge, and the order it replaces. */
    replaces?: string | null
    /** Cash on delivery: the message asks for the amount in cash instead of confirming a payment. */
    cashOnDelivery?: boolean
    returns: OrderReturns
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  if (input.replaces) return sendReplacementConfirmed({ ...input, replaces: input.replaces }, via)
  const first = input.name.split(' ')[0] ?? input.name
  const amount = formatINR(input.total)
  const fees = feesPhrase(input)
  const confirmed = `Your ${s.store.name} order ${input.orderNumber} is confirmed and will arrive on ${input.arrives}.`
  const total = input.cashOnDelivery ? `Please keep ${amount} ready in cash for the courier (${fees}).` : `The total is ${amount}, ${fees}.`
  const saved = input.discount ? ` A discount of ${formatINR(input.discount.amount)} has been applied${input.discount.label === STAFF_DISCOUNT_LABEL ? '' : ` (${labelInSentence(input.discount.label)})`}.` : ''
  const text = `Thank you, ${first}. ${confirmed} ${total}${saved} We will send your tracking number as soon as ${usualCourier(s.delivery)} collects your parcel.`
  await queue('email', input.email, 'order-confirmed', emailOf(s, text, sizeHelp(s, undefined, input.returns)), `Your order ${input.orderNumber} is confirmed`, via)
  await queue(mobileChannel(s, input), input.mobile, 'order-confirmed', text, undefined, via)
}

/** A replacement for an order, free of charge, on its way to being packed. */
async function sendReplacementConfirmed(input: { email: string; mobile: string; whatsapp: boolean; name: string; orderNumber: string; replaces: string; arrives: string }, via: MessageWriter) {
  const s = await getSettings()
  const first = input.name.split(' ')[0] ?? input.name
  const text = `${first}, we are sending you a replacement for your ${s.store.name} order ${input.replaces}, free of charge. Its order number is ${input.orderNumber}, and it will arrive on ${input.arrives}. We will send your tracking number as soon as ${usualCourier(s.delivery)} collects your parcel.`
  await toCustomer(s, input, 'replacement-confirmed', { subject: `A replacement for your order ${input.replaces}`, email: text }, via)
}

/** A sale at a stall, paid for and handed over there: the receipt, with the GST tax invoice in the email. */
export async function sendStallReceipt(
  input: OrderRecipient & {
    name: string
    total: Paise
    /** "by UPI", "in cash" */
    paid: string
    /** The last day to return: "Saturday 28 November". */
    returnUntil: string
    returns: OrderReturns
    invoice: InvoiceForMessage
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const first = input.name.split(' ')[0] ?? input.name
  const text = `Thank you for shopping with ${s.store.name}, ${first}. Your order number is ${input.orderNumber}, and we have received ${formatINR(input.total)} ${input.paid}.`
  await toCustomer(
    s,
    input,
    'stall-receipt',
    {
      subject: `Your receipt for order ${input.orderNumber}`,
      email: [text, sizeHelp(s, input.returnUntil, input.returns), 'Your GST tax invoice is included below.', invoiceText(input.invoice)].join('\n\n'),
      mobile: `${text} ${callUs(s)}`,
    },
    via,
  )
}

/**
 * A return or an exchange just booked. `newSizes` are the sizes it exchanges (one per item): handed
 * over by the courier at the pickup, or dispatched on their own once the parcel has left the
 * customer (`exchangeAt`). Without a `pickup` the customer sends the parcel: the message says where,
 * or names the courier when it is on its way already. `exchangeOnly` when nothing in it is refunded,
 * so the customer reads "exchange", as on their account page.
 */
export async function sendReturnScheduled(input: {
  mobile: string
  email: string
  returnNumber: string
  /** "Thursday 29 October"; null when the customer sends it. */
  pickup: string | null
  /** The customer's own courier, once known. */
  parcel?: { carrier: string; awb: string | null } | null
  newSizes?: readonly string[]
  exchangeOnly?: boolean
  exchangeAt?: 'pickup' | 'after'
}, via: MessageWriter = db) {
  const s = await getSettings()
  const sizes = input.newSizes ?? []
  const kind = returnKind(sizes, Boolean(input.exchangeOnly))
  const later = sizes.length > 0 && (input.exchangeAt === 'after' || !input.pickup)
  const handOver = later || !sizes.length ? '' : sizes.length === 1 ? `, and deliver size ${sizes[0]} at the same time` : ', and deliver your new sizes at the same time'
  const how = input.pickup
    ? `The courier will collect your parcel on ${input.pickup}, ${s.policies.promises.pickupHours}${handOver}. Please pack each item in its original bag with all tags attached.`
    : input.parcel
      ? `Your parcel is on its way to us ${withCourier(input.parcel.carrier, input.parcel.awb)}.`
      : `${sendItTo(s)} Please pack each item in its original bag with all tags attached.`
  const newSizes = later ? ` We will dispatch ${sizesInWords(sizes)} once ${input.pickup ? 'the courier has collected' : 'we have received'} your parcel.` : ''
  const check = kind === 'return' ? ` We will check the items within ${checkTime(s)} of receiving them, and then issue your refund.` : ''
  const text = `Your ${s.store.name} ${kind} ${input.returnNumber} is booked. ${how}${newSizes}${check}`
  await queue('email', input.email, 'return-scheduled', emailOf(s, text), `Your ${kind} ${input.returnNumber} is booked`, via)
  await queue('sms', input.mobile, 'return-scheduled', text, undefined, via)
}

/** Where a customer sends a return themselves: the shop's legal name and registered office, as the returns policy says. */
const sendItTo = (s: SiteSettings) => `Please send your parcel by tracked courier to ${s.contact.legalName}, ${s.contact.registeredOffice}, with the return number inside the parcel.`

/** "size M", "your new sizes" */
const sizesInWords = (sizes: readonly string[]) => (sizes.length === 1 ? `size ${sizes[0]}` : 'your new sizes')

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
    /** Null for a replacement sent free of charge, which has none. */
    invoice: InvoiceForMessage | null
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
    ...(input.invoice
      ? [
          `Your GST tax invoice is included below.${input.hasAccount ? ` You can also view and print it from your account at ${absoluteUrl(`/invoice/${input.orderNumber}`)}` : ''}`,
          invoiceText(input.invoice),
        ]
      : []),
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
    returns: OrderReturns
    hasAccount: boolean
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const text = `Your ${s.store.name} order ${input.orderNumber} was delivered on ${input.deliveredOn}. ${returnHelp(s, input)}`
  await toCustomer(s, input, 'order-delivered', { subject: `Your order ${input.orderNumber} has been delivered`, email: text }, via)
}

/** Why the order was cancelled, for the middle of the sentence (the courier is the store's now). */
function cancelledBecause(reason: CancelReason, s: SiteSettings): string {
  const because: Record<CancelReason, string> = {
    customer: '',
    unavailable: ' because an item in it is no longer available',
    undeliverable: ` because ${usualCourier(s.delivery)} cannot deliver to the address provided`,
    payment: ' because we could not confirm your payment',
    undelivered: ' because the courier could not deliver it',
    lost: ' because the courier has lost the parcel',
    other: '',
  }
  return because[reason]
}

/** An order cancelled (before it was dispatched, or once its parcel came back or was lost), with the refund to come when it was paid. */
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
 * The courier could not deliver the parcel: why, in the words of its tracking, and what happens next
 * (another attempt, perhaps on a new day, or the parcel comes back and customer care gets in touch).
 */
export async function sendDeliveryAttempted(
  input: OrderRecipient & {
    /** "no one was available to receive the parcel"; null when there is nothing to say. */
    because: string | null
    comingBack: boolean
    /** The new delivery date, when it moved: "Saturday 31 October". */
    arrives: string | null
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const attempted = `The courier could not deliver your ${s.store.name} order ${input.orderNumber}${input.because ? `: ${input.because}` : ''}.`
  const next = input.comingBack
    ? ' The parcel is returning to us, and we will contact you about the next step.'
    : ` The courier will try again${input.arrives ? ` on ${input.arrives}` : ''}. Please keep your phone nearby.`
  const text = `${attempted}${next}`
  await toCustomer(s, input, 'delivery-attempted', { subject: `We could not deliver your order ${input.orderNumber}`, email: text, mobile: `${text} ${callUs(s)}` }, via)
}

/** The courier lost the parcel, and the order's items are being sent again, free of charge. */
export async function sendOrderSentAgain(input: OrderRecipient & { arrives: string }, via: MessageWriter = db) {
  const s = await getSettings()
  const text = `We are sorry, but the courier has lost the parcel for your ${s.store.name} order ${input.orderNumber}. We are sending your items again at no extra cost, and they will arrive on ${input.arrives}. We will send your new tracking number as soon as the courier collects your parcel.`
  await toCustomer(s, input, 'order-sent-again', { subject: `We are sending your order ${input.orderNumber} again`, email: text }, via)
}

/** The parcel's courier or tracking number was recorded wrongly, or it moved to another courier: the ones to track it with. */
export async function sendParcelChanged(input: OrderRecipient & { carrier: string; awb: string | null; trackingUrl: string | null }, via: MessageWriter = db) {
  const s = await getSettings()
  const text = `The tracking details of your ${s.store.name} order ${input.orderNumber} have changed. Your parcel is ${withCourier(input.carrier, input.awb)}. Track your order at ${input.trackingUrl ?? absoluteUrl('/track')}`
  await toCustomer(s, input, 'parcel-changed', { subject: `New tracking details for your order ${input.orderNumber}`, email: text }, via)
}

/** An order marked as delivered by mistake, still on its way. */
export async function sendDeliveredWithdrawn(input: OrderRecipient, via: MessageWriter = db) {
  const s = await getSettings()
  const text = `We informed you that your ${s.store.name} order ${input.orderNumber} had been delivered. This was incorrect, and we apologise. Your order is still on its way. Track your order at ${absoluteUrl('/track')}`
  await toCustomer(s, input, 'delivery-corrected', { subject: `Your order ${input.orderNumber} is still on its way`, email: text }, via)
}

/** Staff corrected the order's details before it was dispatched: what now applies, one sentence for each change. */
export async function sendOrderUpdated(input: OrderRecipient & { changes: readonly string[] }, via: MessageWriter = db) {
  const s = await getSettings()
  const text = `Your ${s.store.name} order ${input.orderNumber} has been updated. ${input.changes.join(' ')}`
  await toCustomer(s, input, 'order-updated', { subject: `Your order ${input.orderNumber} has been updated`, email: text, mobile: `${text} ${callUs(s)}` }, via)
}

/**
 * Items left the order, or changed size, before it was dispatched: what changed, the new total, and
 * what becomes of the money (a refund on its way, or less to pay on delivery).
 */
export async function sendOrderItemsChanged(
  input: OrderRecipient & {
    /** "Size M has been changed to size L for the Oxford Shirt in Sky." */
    change: string
    /** Null while the total stays the same. */
    total: Paise | null
    refund: { amount: Paise; destination: string } | null
    cashOnDelivery: boolean
  },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const money =
    input.total === null
      ? ''
      : input.refund
        ? ` The new total is ${formatINR(input.total)}. We will refund ${formatINR(input.refund.amount)} to ${input.refund.destination} within ${s.policies.promises.refundWindow}, and email you when the refund has been issued.`
        : input.cashOnDelivery
          ? ` The new total is ${formatINR(input.total)}, to pay on delivery.`
          : ` The new total is ${formatINR(input.total)}.`
  const text = `Your ${s.store.name} order ${input.orderNumber} has been changed. ${input.change}${money}`
  await toCustomer(s, input, 'order-items-changed', { subject: `Your order ${input.orderNumber} has been changed`, email: text, mobile: `${text} ${callUs(s)}` }, via)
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
  /** The order's fees inside the amount, in words: "the ₹79 delivery charge"; null for none. */
  fees?: string | null
  /** Why it is less than the price of the items, as staff wrote it for the customer. */
  lowerBecause?: string | null
  /** The customer's own courier charge, paid back apart from the refund. */
  courierPaid?: Paise
}, via: MessageWriter = db) {
  const s = await getSettings()
  const what = input.returnNumber ? `${s.store.name} return ${input.returnNumber} (order ${input.orderNumber})` : `${s.store.name} order ${input.orderNumber}`
  const text = [
    `We have refunded ${formatINR(input.amount)}${input.fees ? `, including ${input.fees},` : ''} for your ${what} to ${input.destination}. It should reach you by ${input.expectedBy}${input.dependsOnBank ? ', depending on your bank' : ''}.`,
    ...(input.lowerBecause ? [`The refund is lower than the price of the items for this reason: ${sentenceOf(input.lowerBecause)}`] : []),
    ...(input.courierPaid ? [`We have also reimbursed your courier charge of ${formatINR(input.courierPaid)} separately.`] : []),
  ].join(' ')
  const template = input.returnNumber ? 'return-refunded' : 'refund-issued'
  const subject = input.returnNumber ? `Your refund for return ${input.returnNumber} has been issued` : `Your refund for order ${input.orderNumber} has been issued`
  await queue('email', input.email, template, emailOf(s, text), subject, via)
  await queue('sms', input.mobile, template, `${text} ${callUs(s)}`, undefined, via)
}

/** Words typed by staff, ended as a sentence. */
const sentenceOf = (words: string) => (/[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`)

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
  /** The new sizes were not handed over: they are dispatched now that the parcel is collected. */
  sizesFollow: boolean
  exchangeOnly: boolean
  refund: { amount: Paise; destination: string } | null
}, via: MessageWriter = db) {
  const s = await getSettings()
  const kind = returnKind(input.newSizes, input.exchangeOnly)
  const sizes = input.sizesFollow ? [] : input.newSizes
  const handedOver = sizes.length === 1 ? ` and delivered size ${sizes[0]}` : sizes.length > 1 ? ' and delivered your new sizes' : ''
  const next = input.refund
    ? ` We will check the items within ${checkTime(s)} of receiving them, and then refund ${formatINR(input.refund.amount)} to ${input.refund.destination}.`
    : ''
  const follow = input.sizesFollow && input.newSizes.length ? ` We will dispatch ${sizesInWords(input.newSizes)} and send you the tracking details.` : ''
  const complete = kind === 'exchange' && !follow
  const collected =
    complete
      ? `Your ${s.store.name} exchange ${input.returnNumber} is complete. We have collected your parcel${handedOver}.`
      : `We have collected your ${s.store.name} ${kind} ${input.returnNumber}${handedOver}.`
  const text = `${collected}${follow}${next}`
  const subject = complete ? `Your exchange ${input.returnNumber} is complete` : `We have collected your ${kind} ${input.returnNumber}`
  await queue('email', input.email, 'return-picked-up', emailOf(s, text), subject, via)
  await queue('sms', input.mobile, 'return-picked-up', text, undefined, via)
}

/**
 * The return has been received. When everything is as it should be, the refund follows the check.
 * When fewer items came than were booked, or some are not accepted, the message says which and why,
 * and that they are sent back.
 */
export async function sendReturnReceived(input: {
  email: string
  mobile: string
  returnNumber: string
  /** The new sizes of the items accepted for exchange. */
  newSizes: readonly string[]
  /** Those sizes are still to be dispatched. */
  sizesFollow: boolean
  exchangeOnly: boolean
  refund: { amount: Paise; destination: string } | null
  /** The items of which fewer came than were booked. */
  missing: readonly { name: string; received: number; booked: number }[]
  refused: readonly { name: string; reason: string }[]
}, via: MessageWriter = db) {
  const s = await getSettings()
  const kind = returnKind(input.newSizes, input.exchangeOnly)
  const follow = input.sizesFollow && input.newSizes.length ? ` We will dispatch ${sizesInWords(input.newSizes)} and send you the tracking details.` : ''
  const changed = input.missing.length > 0 || input.refused.length > 0
  let text: string
  if (changed) {
    const missing = input.missing.map((m) => (m.received ? ` We received ${m.received} of ${m.booked} for ${piecesInSentence([m.name])}.` : ` ${sentenceCase(piecesInSentence([m.name]))} was not in the parcel.`)).join('')
    const refused = input.refused.map((r) => ` We could not accept ${piecesInSentence([r.name])}: ${sentenceOf(r.reason)}`).join('')
    const back = input.refused.length ? ` We will send ${input.refused.length > 1 ? 'these items' : 'this item'} back to you and share the tracking details.` : ''
    const refund = input.refund ? ` We will refund ${formatINR(input.refund.amount)} to ${input.refund.destination} and email you when the refund has been issued.` : ''
    text = `We have received and checked your ${s.store.name} ${kind} ${input.returnNumber}.${missing}${refused}${back}${refund}${follow}`
  } else {
    text = input.refund
      ? `We have received your ${s.store.name} return ${input.returnNumber} and will check the items within ${checkTime(s)}. We will then refund ${formatINR(input.refund.amount)} to ${input.refund.destination} and email you when the refund has been issued.${follow}`
      : `We have received the parcel for your ${s.store.name} ${kind} ${input.returnNumber}.${follow || ' No further action is needed.'} Thank you for shopping with us.`
  }
  await queue('email', input.email, 'return-received', emailOf(s, text), `We have received your ${kind} ${input.returnNumber}`, via)
  await queue('sms', input.mobile, 'return-received', changed ? `${text} ${callUs(s)}` : text, undefined, via)
}

/** Who a return's messages go to, and its number. */
export interface ReturnRecipient {
  email: string
  mobile: string
  returnNumber: string
  /** Nothing in it is refunded: the customer reads "exchange". */
  kind: 'return' | 'exchange'
}

async function aboutReturn(s: SiteSettings, to: ReturnRecipient, template: string, subject: string, text: string, via: MessageWriter) {
  await queue('email', to.email, template, emailOf(s, text), subject, via)
  await queue('sms', to.mobile, template, `${text} ${callUs(s)}`, undefined, via)
}

/** The outcome of one item changed by staff: a refund instead of an exchange, or another size. */
export async function sendReturnChanged(to: ReturnRecipient, input: { item: string; exchangeSize: string | null; received: boolean; refund: { amount: Paise; destination: string } | null }, via: MessageWriter = db) {
  const s = await getSettings()
  const outcome = input.exchangeSize ? `${sentenceCase(input.item)} will be exchanged for size ${input.exchangeSize}.` : `${sentenceCase(input.item)} will be refunded instead of exchanged.`
  const refund = input.refund ? ` ${input.received ? 'We' : 'Once we have received and checked your parcel, we'} will refund ${formatINR(input.refund.amount)} to ${input.refund.destination}.` : ''
  await aboutReturn(s, to, 'return-changed', `Your ${to.kind} ${to.returnNumber} has been updated`, `Your ${s.store.name} ${to.kind} ${to.returnNumber} has been updated. ${outcome}${refund}`, via)
}

/** A new day, address or mobile number for the pickup, or a pickup in place of the customer's own courier. */
export async function sendPickupChanged(to: ReturnRecipient, input: { pickup: string; address: string; booked: boolean }, via: MessageWriter = db) {
  const s = await getSettings()
  const text = `The pickup for your ${s.store.name} ${to.kind} ${to.returnNumber} has been ${input.booked ? 'booked' : 'changed'}. The courier will collect your parcel on ${input.pickup}, ${s.policies.promises.pickupHours}, from ${input.address}.`
  await aboutReturn(s, to, 'return-pickup-changed', `The pickup for your ${to.kind} ${to.returnNumber} has been ${input.booked ? 'booked' : 'changed'}`, text, via)
}

/** The customer sends the parcel: where to, or with which courier it is on its way. */
export async function sendCustomerSends(to: ReturnRecipient, parcel: { carrier: string; awb: string | null } | null, via: MessageWriter = db) {
  const s = await getSettings()
  const text = parcel
    ? `Thank you for sending your ${s.store.name} ${to.kind} ${to.returnNumber}. Your parcel is on its way to us ${withCourier(parcel.carrier, parcel.awb)}. We will check the items within ${checkTime(s)} of receiving them.`
    : `The pickup for your ${s.store.name} ${to.kind} ${to.returnNumber} has been cancelled, as you will send the parcel yourself. ${sendItTo(s)}`
  await aboutReturn(s, to, 'return-sent-by-customer', `Your ${to.kind} ${to.returnNumber}: ${parcel ? 'your parcel is on its way to us' : 'where to send your parcel'}`, text, via)
}

/** The new size of an exchange, or items not accepted, dispatched to the customer. */
export async function sendReturnParcel(
  to: ReturnRecipient,
  input: { what: 'new-size'; sizes: readonly string[]; parcel: ParcelCourier & { carrier: string } } | { what: 'sent-back'; items: string; parcel: ParcelCourier & { carrier: string } },
  via: MessageWriter = db,
) {
  const s = await getSettings()
  const { carrier, awb, trackingUrl } = input.parcel
  const track = trackingUrl ? ` You can track it at ${trackingUrl}` : ''
  const news =
    input.what === 'new-size'
      ? `We have dispatched ${sizesInWords(input.sizes)} for your ${s.store.name} ${to.kind} ${to.returnNumber} ${withCourier(carrier, awb)}.${track}`
      : `We have dispatched ${input.items} from your ${s.store.name} ${to.kind} ${to.returnNumber} back to you ${withCourier(carrier, awb)}.${track}`
  const subject = input.what === 'new-size' ? `Your ${input.sizes.length > 1 ? 'new sizes have' : 'new size has'} been dispatched` : `Items from your ${to.kind} ${to.returnNumber} are on their way back to you`
  await aboutReturn(s, to, input.what === 'new-size' ? 'return-new-size-sent' : 'return-sent-back', subject, news, via)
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
  /** False when the customer was to send the parcel: there is no pickup to cancel. */
  pickup: boolean
  /** The last day the items can be returned ("Saturday 28 November"), or null once the window has closed. */
  returnUntil: string | null
}, via: MessageWriter = db) {
  const s = await getSettings()
  const kind = returnKind(input.newSizes, input.exchangeOnly)
  const opening = input.askedByCustomer
    ? `Your ${s.store.name} ${kind} ${input.returnNumber}${input.pickup ? ' and its pickup have' : ' has'} been cancelled at your request.`
    : `We have cancelled your ${s.store.name} ${kind} ${input.returnNumber}${input.pickup ? ' and its pickup' : ''}.`
  const again = input.returnUntil ? ` You can still request a return${s.policies.exchangesOn ? ' or exchange' : ''} until ${input.returnUntil}.` : ' The return window for this order has now closed.'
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

/* ───────────────────────── The customer's account (changed or closed by the office) ───────────────────────── */

/**
 * Word of an account, to where the customer signs in: by email to an address they confirmed, and
 * otherwise by SMS, and to the address they gave as well (it may have been mistyped).
 */
type AccountContact = { email: string | null; emailSignsIn: boolean; mobile: string | null }
async function toAccount(to: AccountContact, template: string, subject: string, email: string, sms: string, via: MessageWriter) {
  if (to.email) await queue('email', to.email, template, email, subject, via)
  if (to.mobile && !(to.email && to.emailSignsIn)) await queue('sms', to.mobile, template, sms, undefined, via)
}

/** A new mobile number for signing in: both numbers are told, so a change the customer did not ask for is noticed. */
export async function sendMobileChanged(input: { was: string | null; now: string; email: string | null }, via: MessageWriter = db) {
  const s = await getSettings()
  const ending = mobileEnding(input.now)
  const wrong = `If you did not request this, please ${callOrWhatsapp(s)}.`
  if (input.was) await queue('sms', input.was, 'mobile-changed', `The mobile number for your ${s.store.name} account has been changed to one ending ${ending}. ${wrong}`, undefined, via)
  await queue('sms', input.now, 'mobile-changed', `This is now the mobile number for your ${s.store.name} account. Please use it to sign in. ${wrong}`, undefined, via)
  if (input.email) {
    const change = input.was ? `The mobile number for your ${s.store.name} account has been changed to one ending ${ending}.` : `A mobile number ending ${ending} has been added to your ${s.store.name} account.`
    await queue('email', input.email, 'mobile-changed', emailOf(s, `${change} You have been signed out on all devices.`, 'If you did not request this, please contact us immediately.'), input.was ? 'Your mobile number has been changed' : 'A mobile number has been added to your account', via)
  }
}

/** A new email address on an account: both addresses are told. `signsIn`: the customer signs in with it, and has been signed out. */
export async function sendEmailChanged(input: { was: string | null; now: string; signsIn: boolean }, via: MessageWriter = db) {
  const s = await getSettings()
  const subject = 'Your email address has been changed'
  if (input.was) await queue('email', input.was, 'email-changed', emailOf(s, `The email address for your ${s.store.name} account has been changed, and this address is no longer used for it.`, 'If you did not request this, please contact us immediately.'), subject, via)
  await queue('email', input.now, 'email-changed', emailOf(s, `This is now the email address for your ${s.store.name} account.${input.signsIn ? ' Please use it to sign in. You have been signed out on all devices.' : ''}`), subject, via)
}

/** An account not used for years (Settings, Policies): the notice before it is closed. */
export async function sendClosingNotice(input: AccountContact & { years: number; hours: number }, via: MessageWriter = db) {
  const s = await getSettings()
  const years = `${input.years} ${input.years === 1 ? 'year' : 'years'}`
  const text = `You have not used your ${s.store.name} account for ${years}. It will be closed, and your personal data deleted, ${input.hours} hours after this message. To keep your account, please sign in at ${absoluteUrl('/sign-in')}`
  await toAccount(input, 'account-closing', `Your ${s.store.name} account will be closed`, emailOf(s, text), text, via)
}

/** The account is closed and the data erased: the last message, to the address or number it had. A guest's address is the one their orders were confirmed to. */
export async function sendAccountClosed(input: AccountContact & { hadAccount: boolean }, via: MessageWriter = db) {
  const s = await getSettings()
  const text = `${input.hadAccount ? `Your ${s.store.name} account has been closed and your` : 'Your'} personal data has been deleted. We keep only order and invoice records, as required by law.`
  await toAccount({ ...input, emailSignsIn: input.emailSignsIn || !input.hadAccount }, 'account-closed', 'Your personal data has been deleted', emailOf(s, text), `${s.store.name}: ${text}`, via)
}

/* ───────────────────────── Written by the office ───────────────────────── */

/** An email a member of staff writes to a customer, in their own words, signed as every email is. */
export async function sendWritten(input: { email: string; subject: string; body: string }, via: MessageWriter = db) {
  await queue('email', input.email, 'written', emailOf(await getSettings(), input.body), input.subject, via)
}

/* ───────────────────────── Complaints ───────────────────────── */

type ComplaintContact = { email: string | null; mobile: string | null; number: string }

/** By email when there is an address, and otherwise by SMS. */
async function toComplainant(to: ComplaintContact, template: string, subject: string, email: string, sms: string, via: MessageWriter) {
  const s = await getSettings()
  if (to.email) await queue('email', to.email, template, emailOf(s, email), subject, via)
  else if (to.mobile) await queue('sms', to.mobile, template, `${sms} ${callUs(s)}`, undefined, via)
}

/** A complaint acknowledged with its reference number, the day it will be answered by, and a copy as it was recorded (/legal/grievance). */
export async function sendComplaintAcknowledged(to: ComplaintContact, input: { answerBy: string; words: string }, via: MessageWriter = db) {
  const s = await getSettings()
  const text = `We have received your complaint to ${s.store.name}. Your reference number is ${to.number}. We will answer it by ${input.answerBy}.`
  await toComplainant(to, 'complaint-acknowledged', `Your complaint ${to.number}`, `${text} To check its status, please quote this number.\n\nYour complaint, as we recorded it:\n${input.words}`, text, via)
}

/** The answer to a complaint: the action taken and the reasons, in writing. */
export async function sendComplaintAnswered(to: ComplaintContact, input: { answer: string }, via: MessageWriter = db) {
  const s = await getSettings()
  await toComplainant(
    to,
    'complaint-answered',
    `Our answer to your complaint ${to.number}`,
    `Our answer to your complaint ${to.number}:\n\n${input.answer}\n\nIf you are not satisfied, you may contact the National Consumer Helpline on 1915.`,
    `${s.store.name}, complaint ${to.number}: ${input.answer}`,
    via,
  )
}

/* ───────────────────────── To the office ───────────────────────── */

/** A notice to one of the addresses in Settings, Office notices (./office-notices.ts). It names the order or size, never the customer. */
export async function sendOfficeNotice(input: { email: string; kind: 'order' | 'return' | 'refund' | 'sold-out'; subject: string; text: string; href: string }, via: MessageWriter = db) {
  await queue('email', input.email, `office-${input.kind}`, `${input.text}\n\nOpen it in the office: ${absoluteUrl(input.href)}`, input.subject, via)
}

/* ───────────────────────── To staff ───────────────────────── */

/** A test of the email service, to a member of staff (Messages). Returns the message's id in the outbox. */
export async function writeTestEmail(to: string): Promise<string> {
  const s = await getSettings()
  const id = await queue('email', to, 'test-email', emailOf(s, `This is a test email from ${s.store.name}. If you have received it, emails to customers are being delivered.`), `Test email from ${s.store.name}`)
  return id!
}
