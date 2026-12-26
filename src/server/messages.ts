import 'server-only'

import { sql } from 'drizzle-orm'
import { absoluteUrl } from '@/lib/metadata'
import { compose, composeMessage, isMessageOn, messageEnds, messageKind } from '@/lib/site/messages'
import type { SiteSettings } from '@/lib/site/settings'
import { db } from './db/client'
import { outbox } from './db/schema'
import * as say from './message-details'
import type { AboutReturn, OrderRecipient, Written } from './message-details'
import { sendAfterResponse } from './send-messages'
import { senderFor } from './senders'
import { mobileChannel } from './senders/updates'
import { getMessageSettings, getSettings } from './site'

/**
 * Every message to a customer goes through the outbox, written with the change it reports, and is sent
 * once the response has gone (src/server/send-messages.ts). A channel no service carries
 * (src/server/senders) keeps its messages in the office, unsent.
 *
 * The words are the owner's where the office has any (Messages, Wording) and otherwise the starting
 * words (src/content/messages.ts); what their details say is worked out in ./message-details.ts from
 * what happened and the store's live settings at the moment a message is written. `write` puts the two
 * together (src/lib/site/messages.ts), and writes nothing for a kind of message the owner has switched
 * off. An email ends with the closing words; an SMS or WhatsApp message names the shop in its text.
 */

export type { InvoiceForMessage, OrderRecipient, OrderReturns } from './message-details'
export { invoiceText, returnHelp, returnsOf } from './message-details'

type Channel = 'sms' | 'whatsapp' | 'email'

/**
 * Where a message is written: the database, or the transaction of the change it reports. The
 * office's senders take the change's transaction, so a shipment, refund or return is never saved
 * without its message, nor a message written for a change that was rolled back.
 */
export type MessageWriter = Pick<typeof db, 'insert'>

/** Writes a message. Nothing is written for a customer who gave no address for the channel: an order staff took may have no email address. */
async function queue(channel: Channel, recipient: string, template: string, body: string, subject?: string, via: MessageWriter = db, productSlug?: string): Promise<string | null> {
  if (!recipient) return null
  const carried = senderFor(channel) !== null
  const [row] = await via
    .insert(outbox)
    .values({ channel, recipient, template, body, subject, productSlug, nextAttemptAt: carried ? sql`now()` : null })
    .returning({ id: outbox.id })
  if (carried) sendAfterResponse(via === db ? null : via)
  return row!.id
}

/** Where a message goes: by email, to the mobile number, or both. */
interface Recipient {
  email?: string | null
  /** E.164. */
  mobile?: string | null
  /** The customer asked for order updates on WhatsApp. */
  whatsapp?: boolean
}

/**
 * Writes a message in the owner's words, or the starting ones, to each address given. Nothing while its
 * kind is switched off: answers whether this kind is sent, for what the office says of it.
 */
async function write(s: SiteSettings, { kind, details, mobile, product }: Written, to: Recipient, via: MessageWriter): Promise<boolean> {
  const messages = await getMessageSettings()
  if (!isMessageOn(messages, kind)) return false
  const { template, channels } = messageKind(kind)
  const all = { ...say.shopDetails(s), ...details }
  const texts = composeMessage(messages, kind, { email: all, mobile: { ...all, ...mobile } })
  if (to.email) await queue('email', to.email, template, texts.email, texts.subject, via, product)
  if (to.mobile && texts.mobile) await queue(channels.includes('whatsapp') ? mobileChannel(s, to.whatsapp ?? false) : 'sms', to.mobile, template, texts.mobile, undefined, via, product)
  return true
}

/** An email in words of its own (written by staff, a test), with the closing words of every email. */
async function signed(s: SiteSettings, text: string): Promise<string> {
  const { signOff } = messageEnds(await getMessageSettings())
  return `${text}\n\n${compose(signOff, say.shopDetails(s))}`
}

/* ───────────────────────── Signing in ───────────────────────── */

export async function sendSignInCode(mobile: string, code: string) {
  await write(await getSettings(), say.signInCode(code), { mobile }, db)
}

export async function sendSignInCodeByEmail(email: string, code: string) {
  await write(await getSettings(), say.signInCode(code), { email }, db)
}

/* ───────────────────────── Orders and their delivery ───────────────────────── */

/** `email` is empty when the customer gave none (an order staff took). */
export async function sendOrderConfirmation(input: say.Confirmed & { email: string; mobile: string; whatsapp: boolean }, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.orderConfirmed(s, input), input, via)
}

/** A sale at a stall, paid for and handed over there: the receipt, with the GST tax invoice in the email. */
export async function sendStallReceipt(input: OrderRecipient & say.StallSale, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.stallReceipt(s, input), input, via)
}

/**
 * The order has been dispatched (help: "When your order is dispatched, we will send you the tracking
 * number (AWB) by email."; the invoice page: "we will also send it to you by email"). The email carries the GST tax invoice itself, so a guest without an account has it
 * too; a customer with an account also gets the link to view and print it. The link is the courier's
 * own tracking page when Settings, Delivery has one, in the mobile message in place of the shop's. The
 * delivery code, when one is used, goes only to the mobile number while a service carries it.
 */
export async function sendOrderDispatched(input: say.Dispatched, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.orderDispatched(s, input), input, via)
}

/**
 * A new delivery date (help: "If your delivery date changes, we will notify you."; terms: "If your
 * order is going to arrive later than this date, we will notify you.").
 */
export async function sendDeliveryDateChanged(input: OrderRecipient & say.DateChanged, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.deliveryDateChanged(s, input), input, via)
}

/** On the day of delivery (answers whether this message is sent), with the cash to keep ready and the delivery code, when one is used, sent again to the mobile number on the order. */
export async function sendOutForDelivery(input: say.OutForDelivery, via: MessageWriter = db): Promise<boolean> {
  const s = await getSettings()
  return write(s, say.outForDelivery(s, input), input, via)
}

/**
 * Delivered, with the return window. A customer with an account requests a return from it; a guest
 * contacts customer care, or adds the order to an account first (help, Returning or exchanging an
 * item). Answers whether this message is sent.
 */
export async function sendOrderDelivered(input: OrderRecipient & say.Delivered, via: MessageWriter = db): Promise<boolean> {
  const s = await getSettings()
  return write(s, say.orderDelivered(s, input), input, via)
}

/** An order cancelled (before it was dispatched, or once its parcel came back or was lost), with what becomes of its payment. */
export async function sendOrderCancelled(input: OrderRecipient & say.Cancelled, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.orderCancelled(s, input), input, via)
}

/**
 * The courier could not deliver the parcel: why, in the words of its tracking, and what happens next
 * (another attempt, perhaps on a new day, or the parcel comes back and customer care gets in touch).
 */
export async function sendDeliveryAttempted(input: OrderRecipient & say.Attempted, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.deliveryAttempted(s, input), input, via)
}

/** The courier lost the parcel, and the order's items are being sent again, free of charge. */
export async function sendOrderSentAgain(input: OrderRecipient & { arrives: string }, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.orderSentAgain(s, input), input, via)
}

/** The parcel's courier or tracking number was recorded wrongly, or it moved to another courier: the ones to track it with. */
export async function sendParcelChanged(input: OrderRecipient & say.MessageParcel, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.parcelChanged(s, input), input, via)
}

/** An order marked as delivered by mistake: still on its way, or on its way back to the shop. */
export async function sendDeliveredWithdrawn(input: OrderRecipient & { comingBack: boolean }, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.deliveryCorrected(s, input), input, via)
}

/** Staff corrected the order's details before it was dispatched: what now applies, one sentence for each change. */
export async function sendOrderUpdated(input: OrderRecipient & { changes: readonly string[] }, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.orderUpdated(s, input), input, via)
}

/**
 * Items left the order, or changed size, before it was dispatched: what changed, the new total, and
 * what becomes of the money (a refund on its way, or less to pay on delivery).
 */
export async function sendOrderItemsChanged(input: OrderRecipient & say.ItemsChanged, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.orderItemsChanged(s, input), input, via)
}

/* ───────────────────────── Refunds and returns: by email and by SMS ───────────────────────── */

/** Who a return's messages go to, and its number. */
export interface ReturnRecipient extends AboutReturn {
  email: string
  mobile: string
}
type ByEmailAndSms = Pick<ReturnRecipient, 'email' | 'mobile'>

/**
 * A refund has been issued (help: we "will email you when your refund has been issued"): the amount,
 * where it goes and the day it should arrive by, or that it was paid in cash. For a return, the return's number leads.
 */
export async function sendRefundIssued(input: ByEmailAndSms & say.Refunded, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.refundIssued(s, input), input, via)
}

/**
 * A return or an exchange just booked. `newSizes` is what is sent for each item exchanged: handed
 * over by the courier at the pickup, or dispatched on its own once the parcel has left the
 * customer (`exchangeAt`). Without a `pickup` the customer sends the parcel: the message says where,
 * or names the courier when it is on its way already. `exchangeOnly` when nothing in it is refunded,
 * so the customer reads "exchange", as on their account page.
 */
export async function sendReturnScheduled(input: ByEmailAndSms & say.ReturnBooked, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.returnBooked(s, input), input, via)
}

/** The courier has collected the return (and delivered any new sizes at the same time). Answers whether this message is sent. */
export async function sendReturnPickedUp(input: ByEmailAndSms & say.PickedUp, via: MessageWriter = db): Promise<boolean> {
  const s = await getSettings()
  return write(s, say.returnPickedUp(s, input), input, via)
}

/**
 * The return has been received. When everything is as it should be, the refund follows the check.
 * When fewer items came than were booked, or some are not accepted, the message says which and why,
 * and that they are sent back. Answers whether this message is sent.
 */
export async function sendReturnReceived(input: ByEmailAndSms & say.Received, via: MessageWriter = db): Promise<boolean> {
  const s = await getSettings()
  return write(s, say.returnReceived(s, input), input, via)
}

/** A return marked as received by mistake: its parcel has not arrived. */
export async function sendReceiptWithdrawn(to: ReturnRecipient, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.receiptWithdrawn(s, to), to, via)
}

/** The outcome of one item changed by staff: a refund instead of an exchange, or another size. */
export async function sendReturnChanged(to: ReturnRecipient, input: say.OutcomeChanged, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.returnChanged(s, to, input), to, via)
}

/** A new day, address or mobile number for the pickup, or a pickup in place of the customer's own courier. */
export async function sendPickupChanged(to: ReturnRecipient, input: { pickup: string; address: string; booked: boolean }, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.pickupChanged(s, to, input), to, via)
}

/** The customer sends the parcel: where to, or with which courier it is on its way. */
export async function sendCustomerSends(to: ReturnRecipient, input: say.CustomerSends, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.customerSends(s, to, input), to, via)
}

/** The new size of an exchange, or items not accepted, dispatched to the customer. */
export async function sendReturnParcel(to: ReturnRecipient, input: say.ReturnParcel, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.returnParcel(s, to, input), to, via)
}

/**
 * A return cancelled before the courier collected it, and its pickup with it: at the customer's
 * request, or by the shop. The items can still be returned or exchanged within the window.
 */
export async function sendReturnCancelled(input: ByEmailAndSms & say.ReturnCancelled, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.returnCancelled(s, input), input, via)
}

/* ───────────────────────── Back in stock: to the address or number given ───────────────────────── */

const byContact = (contact: string): Recipient => (contact.includes('@') ? { email: contact } : { mobile: contact })

export async function sendBackInStockRequestConfirmed(contact: string, productName: string, size: string, colourName: string | null = null) {
  await write(await getSettings(), say.notifyRequest({ productName, size, colourName }), byContact(contact), db)
}

/**
 * A size someone asked about with Notify me is back in stock: one message, to the email address
 * or mobile number they gave. It is written with `tx`, the transaction that marks their request
 * notified (src/server/admin/stock.ts), so a request is never marked without its message.
 */
export async function sendBackInStock(tx: MessageWriter, input: say.NotifyItem & { contact: string; slug: string }) {
  await write(await getSettings(), say.backInStock(input), byContact(input.contact), tx)
}

/* ───────────────────────── The customer's account (changed or closed by the office) ───────────────────────── */

/**
 * Word of an account, to where the customer signs in: by email to an address they confirmed, and
 * otherwise by SMS, and to the address they gave as well (it may have been mistyped).
 */
type AccountContact = { email: string | null; emailSignsIn: boolean; mobile: string | null }
const toAccount = ({ email, emailSignsIn, mobile }: AccountContact): Recipient => ({ email, mobile: email && emailSignsIn ? null : mobile })

/** A new mobile number for signing in: both numbers are told, so a change the customer did not ask for is noticed. */
export async function sendMobileChanged(input: { was: string | null; now: string; email: string | null }, via: MessageWriter = db) {
  const s = await getSettings()
  const { now, was, email } = input
  if (was) await write(s, say.mobileNumberChanged({ now, added: false }), { mobile: was }, via)
  await write(s, say.mobileNumberChanged({ now, added: true }), { mobile: now }, via)
  await write(s, say.mobileNumberChanged({ now, added: !was }), { email }, via)
}

/** A new email address on an account: both addresses are told. `signsIn`: the customer signs in with it, and has been signed out. */
export async function sendEmailChanged(input: { was: string | null; now: string; signsIn: boolean }, via: MessageWriter = db) {
  const s = await getSettings()
  await write(s, say.emailAddressChanged(), { email: input.was }, via)
  await write(s, say.emailAddressAdded(input), { email: input.now }, via)
}

/** An account not used for years (Settings, Policies): the notice before it is closed. */
export async function sendClosingNotice(input: AccountContact & { years: number; hours: number }, via: MessageWriter = db) {
  await write(await getSettings(), say.accountClosing(input), toAccount(input), via)
}

/** The account is closed and the data erased: the last message, to the address or number it had. A guest's address is the one their orders were confirmed to. */
export async function sendAccountClosed(input: AccountContact & { hadAccount: boolean }, via: MessageWriter = db) {
  await write(await getSettings(), say.accountClosed(input), toAccount({ ...input, emailSignsIn: input.emailSignsIn || !input.hadAccount }), via)
}

/* ───────────────────────── Written by the office ───────────────────────── */

/** An email a member of staff writes to a customer, in their own words, signed as every email is. */
export async function sendWritten(input: { email: string; subject: string; body: string }, via: MessageWriter = db) {
  await queue('email', input.email, 'written', await signed(await getSettings(), input.body), input.subject, via)
}

/* ───────────────────────── Complaints ───────────────────────── */

type ComplaintContact = { email: string | null; mobile: string | null; number: string }
/** By email when there is an address, and otherwise by SMS. */
const toComplainant = ({ email, mobile }: ComplaintContact): Recipient => (email ? { email } : { mobile })

/** A complaint acknowledged with its reference number, the day it will be answered by (null once that has gone), and a copy as it was recorded (/legal/grievance). */
export async function sendComplaintAcknowledged(to: ComplaintContact, input: { answerBy: string | null; words: string }, via: MessageWriter = db) {
  await write(await getSettings(), say.complaintAcknowledged({ number: to.number, ...input }), toComplainant(to), via)
}

/** The answer to a complaint: the action taken and the reasons, in writing. */
export async function sendComplaintAnswered(to: ComplaintContact, input: { answer: string }, via: MessageWriter = db) {
  await write(await getSettings(), say.complaintAnswered({ number: to.number, ...input }), toComplainant(to), via)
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
  const text = `This is a test email from ${s.store.name}. If you have received it, emails to customers are being delivered.`
  const id = await queue('email', to, 'test-email', await signed(s, text), `Test email from ${s.store.name}`)
  return id!
}
