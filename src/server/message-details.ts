import 'server-only'

import { addressInline, type WrittenAddress } from '@/lib/address'
import { lineTitle, type CancelReason } from '@/lib/admin-orders'
import { courierInSentence, usualCourier, withCourier, type ParcelCourier } from '@/lib/courier'
import { labelInSentence } from '@/lib/discounts'
import { INVOICE_OPENS, SUMMARY_OPENS, SUMMARY_TOTAL } from '@/lib/email-html'
import { amountInWords, orderReturnDays, type SellerSnapshot } from '@/lib/invoice'
import { absoluteUrl } from '@/lib/metadata'
import { formatINR, type Paise } from '@/lib/money'
import { STAFF_DISCOUNT_LABEL } from '@/lib/office-orders'
import { COD_CHECK_NOTE } from '@/lib/pay-methods'
import { feesPhrase, howMany, itemNames, notInParcel, piecesInSentence } from '@/lib/order-summary'
import { givenName } from '@/lib/given-name'
import { mobileEnding } from '@/lib/order-status'
import { productHref } from '@/lib/product-address'
import { refundedTo, refundInWords, refundWithin, type RefundAmount, type RefundRoute } from '@/lib/refunds'
import { courierChargeSentence, limitedItemsSentence, limitedOrderSentence, limitedReturnsIn, packingFor, promisedWay, returnCostSentence, returnTerms, sentenceCase, type CourierCharge, type ItemReturns, type LimitedReturns } from '@/lib/return-terms'
import type { Details, MessageKindKey } from '@/lib/site/messages'
import { returnAddress } from '@/lib/site/parcels'
import { offersWhatsapp, whatsappNumber, type SiteSettings } from '@/lib/site/settings'
import { forNewSize, newSizeOf, newSizesHave, newSizesInWords, type Exchanged } from '@/lib/sizes'
import { formatInvoiceAmount, halfRate, type InvoiceRow, type InvoiceTotals } from '@/lib/tax-invoice'
import { inMessage } from '@/lib/typed-words'
import { inSentence } from '@/ui/ShopTheLook/words'
import { reaches } from './senders'
import { mobileChannel } from './senders/updates'

/*
 * What the details of every message say (src/lib/site/messages.ts names them): for each occasion the
 * kind of message it is written with and its details, from what happened and the store's live settings.
 * The senders (./messages.ts) and the samples of the office's preview (./admin/message-samples.ts) use the same
 * functions, so a preview says what the shop sends. A detail that does not apply is left empty, and its
 * sentence then leaves the text.
 */

/** A message ready to be written: its kind and what its details say. */
export interface Written {
  kind: MessageKindKey
  details: Details
  /** What they say in the text message instead, where that differs (the delivery code is written only there). */
  mobile?: Details
  /** The address of the product it offers, which must still be on sale when the message leaves. */
  product?: string
}

const and = (condition: unknown, words: string) => (condition ? words : '')

/**
 * How to reach customer care by telephone and on WhatsApp: "call or WhatsApp us on +91 22 4000
 * 1234", both numbers when WhatsApp has its own, and the telephone alone while WhatsApp is not
 * offered (Settings, Contact and legal).
 */
export function callOrWhatsapp(s: SiteSettings, whom = 'us'): string {
  const phone = s.contact.clientServices.phone
  if (!offersWhatsapp(s)) return `call ${whom} on ${phone}`
  const whatsapp = whatsappNumber(s.contact)
  return whatsapp === phone ? `call or WhatsApp ${whom} on ${phone}` : `call ${whom} on ${phone} or WhatsApp ${whatsapp}`
}

/** The store's own details, which any message may use. */
export function shopDetails(s: SiteSettings): Details {
  const care = s.contact.clientServices
  return {
    storeName: s.store.name,
    callUs: callOrWhatsapp(s),
    carePhone: care.phone,
    careEmail: care.email,
    careHours: care.hours,
    shopPage: absoluteUrl('/'),
    legalName: s.contact.legalName,
    registeredOffice: s.contact.registeredOffice,
  }
}

/**
 * How to exchange or return an item: the help page's words, for the order confirmation and the delivery
 * message. `until` dates the window when it has started ("until Saturday 13 November"); before delivery it
 * is counted in days. The days, the cost and the way back are those the order was sold with, whatever the
 * settings say now; items sold on other terms (src/lib/return-terms.ts) are said to be so.
 */
function sizeHelp(s: SiteSettings, until: string | undefined, returns: OrderReturns): string {
  const { limited } = returns
  if (limited?.all) return limitedOrderSentence(limited)
  const terms = { ...returnTerms(s.policies), days: returns.days, fee: returns.fee, ...promisedWay(returns.courierCap, s.policies), noAddress: returns.noAddress }
  const window = until ? `until ${until}` : `within ${terms.days} days of delivery`
  return `If an item does not fit, you can ${terms.exchanges ? 'exchange it for another size or ' : ''}return it ${window}. ${returnCostSentence(terms)}${limited ? ` ${limitedItemsSentence(limited)}` : ''}`
}

/** How an order's items can be returned: the days, the fee and the way back it was sold with, as it keeps them, and its items sold on other terms. */
export interface OrderReturns {
  limited?: LimitedReturns
  /** Counted from delivery. */
  days: number
  fee: Paise
  /** `orders.return_courier_cap`: none for doorstep pickup. */
  courierCap?: Paise | null
  /** Handed over at a stall, with no address to collect from. */
  noAddress?: boolean
}

/** The same, of an order and its items. */
export function returnsOf(
  order: { returnDays: number | null; returnFee: Paise; returnCourierCap: Paise | null; shippingAddress: { line1: string } },
  lines: readonly ItemReturns[],
): OrderReturns {
  return { limited: limitedReturnsIn(lines), days: orderReturnDays(order), fee: order.returnFee, courierCap: order.returnCourierCap, noAddress: !order.shippingAddress.line1 }
}

/**
 * How to send something back and how to ask for it, in the delivery message, on the packing slip and
 * on a stall's receipt: from the account (`returnsFromAccount`, src/lib/office-orders.ts), or with
 * customer care.
 */
export function returnHelp(s: SiteSettings, order: { orderNumber: string; hasAccount: boolean; returnUntil?: string; returns: OrderReturns }): string {
  return `${sizeHelp(s, order.returnUntil, order.returns)} ${requestSentence(s, order)}`
}

function requestSentence(s: SiteSettings, order: { orderNumber: string; hasAccount: boolean; returns: OrderReturns }): string {
  const request = `To request a return${s.policies.exchangesOn ? ' or exchange' : ''}`
  const pickup = promisedWay(order.returns.courierCap, s.policies).by === 'pickup' && !order.returns.noAddress
  return order.hasAccount
    ? `${request}, visit your account at ${absoluteUrl(`/account/orders/${order.orderNumber}`)}`
    : `${request}, please ${callOrWhatsapp(s, 'customer care')} with your order number, and we will ${pickup ? 'arrange the pickup' : 'book it'} for you.`
}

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

/** What becomes of an amount paid: how much of it goes back, where ("your card ending 4417"), and how soon it arrives there. */
interface Refund extends RefundRoute, Pick<RefundAmount, 'amount' | 'returnFee'> {}

/** The same of a return, until it is paid. It is never promised in cash: a customer who paid in cash is asked for an account. */
interface ReturnRefund extends Refund {
  destination: string
}

/** What a message says of the delivery code. */
const SHARE_CODE = 'Please share it with the courier only at the time of delivery.'

/** The delivery code itself, for the message to the mobile number; empty without one. */
const codeSentence = (code: string | null): string => and(code, `Your delivery code is ${code}. ${SHARE_CODE}`)

/**
 * What an email says of the delivery code: that it is in the message to the mobile number, the only place
 * it is written, so that whoever has it is the customer. While no service carries that message the email
 * gives the code itself, as the courier does not hand over the parcel without it.
 */
function codeByEmail(s: SiteSettings, to: Pick<OrderRecipient, 'mobile' | 'whatsapp'>, code: string | null, sent: string): string {
  if (!code || !reaches(mobileChannel(s, to.whatsapp))) return codeSentence(code)
  return `${sent} to your mobile number ending ${mobileEnding(to.mobile)}. ${SHARE_CODE}`
}

/** For money still to be paid back; "notify you", as this is read in an email, an SMS and on WhatsApp alike. */
const willRefund = (s: SiteSettings, refund: Refund) =>
  `We will refund ${refundInWords(refund)} ${refundedTo(refund)} ${refundWithin(refund.timing, s.policies.promises)}, and notify you when the refund has been issued.`

/* ───────────────────────── Signing in ───────────────────────── */

export const signInCode = (code: string): Written => ({ kind: 'sign-in-code', details: { code } })

/* ───────────────────────── Orders ───────────────────────── */

/** An item of an order, for its summary: "The Oxford Shirt", "Sky", "Size M", at the price it was ordered at, and its own return terms. */
export interface OrderedItem extends ItemReturns {
  name: string
  colourName: string
  sizeLabel: string
  quantity: number
  unitPrice: Paise
}

export interface Confirmed {
  name: string
  orderNumber: string
  /** What was ordered. */
  items: readonly OrderedItem[]
  /** Where it goes; an order handed over at a stall has a state of sale and no address. */
  address: WrittenAddress & { fullName: string; landmark?: string | null }
  express?: boolean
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
  /** It waits for staff to confirm it with the customer, by phone (Settings, Policies, Confirm before packing). */
  mayCall?: boolean
  returns: OrderReturns
}

/** The name a customer reads for a discount, for the middle of a sentence; none for an amount staff took off. */
const discountName = (label: string): string => (label === STAFF_DISCOUNT_LABEL ? '' : labelInSentence(label))

/** "The Linen Shirt in White, size L (42), quantity 2, not returnable": marked as its order's page marks it, as the message's words on returns refer to it. */
const itemLine = (item: OrderedItem): string =>
  [
    `${item.name} in ${item.colourName}`,
    `${item.sizeLabel.charAt(0).toLowerCase()}${item.sizeLabel.slice(1)}`,
    ...(item.quantity > 1 ? [`quantity ${item.quantity}`] : []),
    ...(item.noReturns ? ['not returnable'] : item.exchangeOnly ? ['exchange only'] : []),
  ].join(', ')

/** The order as its page sums it up, one line for each amount (src/lib/email-html.ts sets them in a column), then where it goes. */
function orderSummaryText({ items, discount, deliveryFee, codFee, total, express, address }: Confirmed): string {
  const amounts: [string, Paise][] = items.map((item) => [itemLine(item), item.unitPrice * item.quantity])
  if (items.length > 1) amounts.push(['Subtotal', amounts.reduce((sum, [, amount]) => sum + amount, 0)])
  if (discount) amounts.push([`Discount${and(discountName(discount.label), ` (${discountName(discount.label)})`)}`, -discount.amount])
  amounts.push([express ? 'Express delivery' : 'Delivery', deliveryFee])
  if (codFee) amounts.push(['Cash on delivery fee', codFee])
  amounts.push([SUMMARY_TOTAL, total])
  return [
    SUMMARY_OPENS,
    ...amounts.map(([label, amount]) => `${label}: ${amount === 0 ? 'Free' : formatINR(amount)}`),
    ...(address.line1 ? [`Delivery address: ${inMessage(`${address.fullName}, ${addressInline(address)}${and(address.landmark, ` (landmark: ${address.landmark})`)}`)}`] : []),
  ].join('\n')
}

export function orderConfirmed(s: SiteSettings, input: Confirmed): Written {
  const sending = { firstName: givenName(input.name) ?? '', orderNumber: input.orderNumber, deliveryDate: input.arrives, usualCourier: usualCourier(s.delivery) }
  if (input.replaces) return { kind: 'replacement-confirmed', details: { ...sending, replacedOrder: input.replaces } }
  const total = formatINR(input.total)
  const fees = feesPhrase(input)
  const { discount } = input
  return {
    kind: 'order-confirmed',
    details: {
      ...sending,
      total,
      totalSentence: input.cashOnDelivery && input.total > 0 ? `The total is ${total}, ${fees}. Please keep this amount ready in cash for the courier.${input.mayCall ? ` ${COD_CHECK_NOTE}` : ''}` : `The total is ${total}, ${fees}.`,
      discount: discount ? formatINR(discount.amount) : '',
      discountName: discount ? discountName(discount.label) : '',
      orderSummary: orderSummaryText(input),
      howToReturn: sizeHelp(s, undefined, input.returns),
    },
  }
}

export interface StallSale {
  name: string
  orderNumber: string
  total: Paise
  /** "by UPI", "in cash"; empty when nothing was due. */
  paid: string
  /** The last day to return: "Saturday 28 November". */
  returnUntil: string
  returns: OrderReturns
  invoice: InvoiceForMessage
}

export const stallReceipt = (s: SiteSettings, input: StallSale): Written => ({
  kind: 'stall-receipt',
  details: {
    firstName: givenName(input.name) ?? '',
    orderNumber: input.orderNumber,
    total: formatINR(input.total),
    paidBy: input.paid,
    howToReturn: returnHelp(s, { ...input, hasAccount: false, returns: { ...input.returns, noAddress: true } }),
    invoiceSentence: 'Your GST tax invoice is included below.',
    invoice: invoiceText(input.invoice),
  },
})

/** Staff corrected the order's details: what now applies, one sentence for each change. */
export const orderUpdated = (_: SiteSettings, input: { orderNumber: string; changes: readonly string[] }): Written => ({
  kind: 'order-updated',
  details: { orderNumber: input.orderNumber, changes: input.changes.join(' ') },
})

export interface ItemsChanged {
  orderNumber: string
  /** "You will now receive the Oxford Shirt in Sky in size L instead of size M." */
  change: string
  /** Null while the total stays the same. */
  total: Paise | null
  refund: Refund | null
  cashOnDelivery: boolean
}

export function orderItemsChanged(s: SiteSettings, input: ItemsChanged): Written {
  const total = input.total === null ? '' : `The new total is ${formatINR(input.total)}`
  const newTotalSentence = total && (input.refund ? `${total}. ${willRefund(s, input.refund)}` : `${total}${and(input.cashOnDelivery && input.total, ', payable on delivery')}.`)
  return { kind: 'order-items-changed', details: { orderNumber: input.orderNumber, changes: input.change, newTotalSentence } }
}

/** Why the order was cancelled, for the middle of the sentence (the courier is the store's now). */
function cancelledBecause(reason: CancelReason, s: SiteSettings): string {
  const because: Record<CancelReason, string> = {
    customer: '',
    unavailable: 'because an item in it is no longer available',
    undeliverable: `because ${usualCourier(s.delivery)} cannot deliver to the address provided`,
    payment: 'because of a problem with your payment',
    undelivered: 'because the courier could not deliver it',
    lost: 'because the courier has lost the parcel',
    other: '',
  }
  return because[reason]
}

export interface Cancelled {
  orderNumber: string
  reason: CancelReason
  /** A paid order: the amount being refunded and where it goes. */
  refund: Refund | null
  /** What was already refunded, once nothing more is to be. */
  refunded: Paise
}

/** What becomes of the money of a cancelled order: a refund to come, one already paid, or nothing taken. */
function cancelledRefundSentence(s: SiteSettings, { refund, refunded }: Pick<Cancelled, 'refund' | 'refunded'>): string {
  if (refund) return willRefund(s, refund)
  return refunded > 0 ? `Your payment of ${formatINR(refunded)} has been refunded in full.` : 'You have not been charged.'
}

export const orderCancelled = (s: SiteSettings, input: Cancelled): Written => ({
  kind: input.reason === 'customer' ? 'order-cancelled' : 'order-cancelled-by-shop',
  details: {
    orderNumber: input.orderNumber,
    cancelReason: cancelledBecause(input.reason, s),
    refundSentence: cancelledRefundSentence(s, input),
  },
})

/* ───────────────────────── Delivery ───────────────────────── */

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
    `${INVOICE_OPENS} ${invoice.number}, dated ${invoice.date}`,
    `Sold by ${invoice.seller.legalName}, ${invoice.seller.registeredOffice}. GSTIN ${invoice.seller.gstin}.${invoice.seller.cin ? ` CIN ${invoice.seller.cin}.` : ''}`,
    `Billed to ${inMessage(invoice.billedTo)}${invoice.gstin ? `, GSTIN ${invoice.gstin}` : ''}. Place of supply: ${invoice.placeOfSupply}.`,
    ...rows,
    `Taxable value ${formatInvoiceAmount(invoice.totals.taxable)}, ${tax}. Total ${formatInvoiceAmount(invoice.total)} (${amountInWords(invoice.total).toLowerCase()}), GST included.`,
  ].join('\n')
}

/** The parcel a message names. */
export interface MessageParcel {
  carrier: string
  /** Null for the shop's own delivery. */
  awb: string | null
  /** The courier's own tracking page for this parcel, when it has one. */
  trackingUrl: string | null
}

/** The parcel's courier, number and tracking pages: the courier's own page where there is one, else the shop's. */
function parcelDetails({ carrier, awb, trackingUrl }: MessageParcel): Details {
  const trackingPage = absoluteUrl('/track')
  return {
    courier: courierInSentence(carrier),
    trackingNumber: awb ?? '',
    trackingPage,
    trackingLink: trackingUrl ?? trackingPage,
    courierPage: and(trackingUrl, `${carrier} at ${trackingUrl}`),
    courierLink: trackingUrl ?? '',
  }
}

export interface Dispatched extends OrderRecipient, MessageParcel {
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
}

export const orderDispatched = (s: SiteSettings, input: Dispatched): Written => ({
  kind: 'order-dispatched',
  details: {
    orderNumber: input.orderNumber,
    ...parcelDetails(input),
    arrivalSentence: and(
      input.arrives,
      input.arrivesWas ? `It will now arrive on ${input.arrives} instead of ${input.arrivesWas}. We are sorry for the delay.` : `It will arrive on ${input.arrives}.`,
    ),
    deliveryCodeSentence: codeByEmail(s, input, input.deliveryCode, 'We have sent a delivery code'),
    invoiceSentence: and(
      input.invoice,
      `Your GST tax invoice is included below.${and(input.hasAccount, ` You can also view and print it from your account at ${absoluteUrl(`/invoice/${input.orderNumber}`)}`)}`,
    ),
    invoice: input.invoice ? invoiceText(input.invoice) : '',
  },
  mobile: { deliveryCodeSentence: codeSentence(input.deliveryCode) },
})

export interface DateChanged {
  orderNumber: string
  /** "Saturday 31 October" */
  arrives: string
  /** The day given before: "Thursday 29 October". */
  was: string
  later: boolean
}

export const deliveryDateChanged = (_: SiteSettings, input: DateChanged): Written => ({
  kind: input.later ? 'delivery-date-changed' : 'delivery-date-earlier',
  details: { orderNumber: input.orderNumber, deliveryDate: input.arrives, previousDate: input.was, trackingPage: absoluteUrl('/track') },
})

export interface OutForDelivery extends OrderRecipient, MessageParcel {
  deliveryCode: string | null
  /** What the courier collects at the door (cashToCollect in src/lib/office-orders.ts). */
  cash: Paise | null
}

export const outForDelivery = (s: SiteSettings, input: OutForDelivery): Written => ({
  kind: 'out-for-delivery',
  details: {
    orderNumber: input.orderNumber,
    ...parcelDetails(input),
    cashSentence: input.cash ? `Please keep ${formatINR(input.cash)} ready in cash for the courier.` : '',
    deliveryCodeSentence: codeByEmail(s, input, input.deliveryCode, 'We have sent your delivery code'),
  },
  mobile: { deliveryCodeSentence: codeSentence(input.deliveryCode) },
})

export const parcelChanged = (_: SiteSettings, input: MessageParcel & { orderNumber: string }): Written => ({
  kind: 'parcel-changed',
  details: { orderNumber: input.orderNumber, ...parcelDetails(input) },
})

/** What a customer reads of a parcel that has turned back. */
const COMING_BACK = 'is being returned to us, and we will contact you to arrange another delivery or, if you have paid, a full refund.'

export interface Attempted {
  orderNumber: string
  /** "no one was available to receive the parcel"; null when there is nothing to say. */
  because: string | null
  comingBack: boolean
  /** The new delivery date, when it moved: "Saturday 31 October". */
  arrives: string | null
}

export const deliveryAttempted = (_: SiteSettings, input: Attempted): Written => ({
  kind: 'delivery-attempted',
  details: {
    orderNumber: input.orderNumber,
    attemptReason: input.because ?? '',
    nextStep: input.comingBack
      ? `The parcel ${COMING_BACK}`
      : `The courier will try again${and(input.arrives, ` on ${input.arrives}`)}. Please keep your phone nearby.`,
  },
})

export const orderSentAgain = (_: SiteSettings, input: { orderNumber: string; arrives: string }): Written => ({
  kind: 'order-sent-again',
  details: { orderNumber: input.orderNumber, deliveryDate: input.arrives },
})

export interface Delivered {
  orderNumber: string
  /** "Thursday 29 October" */
  deliveredOn: string
  /** The last day to return: "Saturday 28 November"; null once it has gone, for a delivery recorded late. */
  returnUntil: string | null
  returns: OrderReturns
  hasAccount: boolean
}

export const orderDelivered = (s: SiteSettings, input: Delivered): Written => ({
  kind: 'order-delivered',
  details: {
    orderNumber: input.orderNumber,
    deliveredOn: input.deliveredOn,
    howToReturn: input.returnUntil ? sizeHelp(s, input.returnUntil, input.returns) : '',
    returnRequestSentence: input.returnUntil ? requestSentence(s, input) : '',
  },
})

export const deliveryCorrected = (_: SiteSettings, input: { orderNumber: string; comingBack: boolean }): Written => ({
  kind: 'delivery-corrected',
  details: {
    orderNumber: input.orderNumber,
    nextStep: input.comingBack ? `Your parcel ${COMING_BACK}` : 'Your order is still on its way.',
    trackingPage: input.comingBack ? '' : absoluteUrl('/track'),
  },
})

/* ───────────────────────── Refunds and returns ───────────────────────── */

export type Refunded = RefundAmount & {
  orderNumber: string
  returnNumber?: string | null
  /** Why it is less than the price of the items, as staff wrote it for the customer. */
  lowerBecause?: string | null
  /** The customer's own courier charge, paid back apart from the refund. */
  courierPaid?: Paise
} & (
    | {
        /** "your card ending 4417" */
        destination: string
        /** "Monday 2 November" */
        expectedBy: string
        /** Card, net banking and bank transfers depend on the customer's bank; UPI does not. */
        dependsOnBank: boolean
      }
    // Paid in cash: the customer already has it.
    | { destination: null }
  )

export function refundIssued(_: SiteSettings, input: Refunded): Written {
  const order = { orderNumber: input.orderNumber, refundAmount: refundInWords(input) }
  const ofReturn = { ...order, returnNumber: input.returnNumber ?? '', lowerReason: input.lowerBecause ?? '', courierCharge: input.courierPaid ? formatINR(input.courierPaid) : '' }
  if (input.destination === null) return input.returnNumber ? { kind: 'return-refunded-in-cash', details: ofReturn } : { kind: 'refund-issued-in-cash', details: order }
  return {
    kind: input.returnNumber ? 'return-refunded' : 'refund-issued',
    details: { ...ofReturn, refundTo: input.destination, refundDate: `${input.expectedBy}${and(input.dependsOnBank, ', depending on your bank')}` },
  }
}

/** How long the check of a return takes, from the settings: "2 working days", "1 working day". */
function checkTime(s: SiteSettings): string {
  const days = s.policies.promises.returnCheckDays
  return `${days} working ${days === 1 ? 'day' : 'days'}`
}

/** "return" or "exchange", as the customer's account page calls it. */
const kindOf = (newSizes: readonly unknown[], exchangeOnly: boolean): 'return' | 'exchange' => (exchangeOnly && newSizes.length ? 'exchange' : 'return')

/** "We will dispatch size L and send you the tracking details.", of new sizes still to come. */
const sizesFollowing = (sizes: string) => `We will dispatch ${sizes} and send you the tracking details.`

export interface ReturnBooked {
  returnNumber: string
  /** What is returned, and how many of each. */
  items: readonly ReturnedItem[]
  /** "Thursday 29 October"; null when the customer sends it. */
  pickup: string | null
  /** The customer's own courier, once known. */
  parcel?: { carrier: string; awb: string | null } | null
  /** What is repaid of its charge, when the customer sends the parcel. */
  courierCharge?: CourierCharge
  newSizes?: readonly Exchanged[]
  exchangeOnly?: boolean
  exchangeAt?: 'pickup' | 'after'
  /** What it is to refund: 0 for an exchange, and for a return with no refund due. */
  refundAmount: Paise
  /** The return fee to be taken from that; 0 for none. */
  returnFee?: Paise
}

const chargeInWords = (s: SiteSettings, charge: CourierCharge) => courierChargeSentence(charge, s.contact.clientServices.email)

export function returnBooked(s: SiteSettings, input: ReturnBooked): Written {
  const sizes = input.newSizes ?? []
  const refund = input.refundAmount > 0
  const later = sizes.length > 0 && (input.exchangeAt === 'after' || !input.pickup)
  const handOver = later || !sizes.length ? '' : `, and deliver ${newSizesInWords(sizes)} at the same time`
  const pack = packingFor(s.policies, input.pickup ? 'pickup' : 'customer')
  const charge = input.courierCharge ? ` ${chargeInWords(s, input.courierCharge)}` : ''
  const booked = itemsBooked(input.items)
  const handover = input.pickup
    ? `The courier will collect ${booked} on ${input.pickup}, ${s.policies.promises.pickupHours}${handOver}.${and(pack, ` ${pack}`)}`
    : input.parcel
      ? `Your parcel with ${booked} is on its way to us ${withCourier(input.parcel.carrier, input.parcel.awb)}.${charge}`
      : `Please send ${booked} by tracked courier to ${returnAddress(s)}, with the return number inside the parcel.${and(pack, ` ${pack}`)}${charge}`
  return {
    kind: 'return-scheduled',
    details: {
      returnNumber: input.returnNumber,
      returnKind: kindOf(sizes, Boolean(input.exchangeOnly)),
      // With the detail that every text of this message keeps, so that the fee is told in the owner's own words too.
      handoverSentence: `${handover}${refund && input.returnFee ? ` The ${formatINR(input.returnFee)} return fee will be deducted from your refund.` : ''}`,
      newSizeSentence: and(later, `We will dispatch ${newSizesInWords(sizes)} once ${input.pickup ? 'the courier has collected' : 'we have received'} your parcel.`),
      // Its sentence ends with the refund, so it is left out when none is due.
      checkTime: and(refund, checkTime(s)),
    },
  }
}

export interface PickedUp {
  returnNumber: string
  newSizes: readonly Exchanged[]
  /** The new sizes were not handed over: they are dispatched now that the parcel is collected. */
  sizesFollow: boolean
  exchangeOnly: boolean
  refund: ReturnRefund | null
}

export function returnPickedUp(s: SiteSettings, input: PickedUp): Written {
  const kind = kindOf(input.newSizes, input.exchangeOnly)
  const sizes = input.sizesFollow ? [] : input.newSizes
  const newSizeSentence = and(input.sizesFollow && input.newSizes.length, sizesFollowing(newSizesInWords(input.newSizes)))
  return {
    // Nothing is left to come: the exchange is complete, as the customer's account page says.
    kind: kind === 'exchange' && !newSizeSentence ? 'exchange-completed' : 'return-picked-up',
    details: {
      returnNumber: input.returnNumber,
      returnKind: kind,
      andDelivered: and(sizes.length, `and delivered ${newSizesInWords(sizes)}`),
      newSizeSentence,
      checkTime: checkTime(s),
      refundSentence: input.refund ? `We will check the items within ${checkTime(s)} of receiving them, and then refund ${refundInWords(input.refund)} to ${input.refund.destination}.` : '',
    },
  }
}

/** An item of a return, which its messages name in full: "The Oxford Shirt in Sky, size M". */
export interface ReturnedItem {
  name: string
  colourName: string
  size: string
  /** How many of it, where several items are counted together, and how many the order holds. One when they are left out. */
  quantity?: number
  ordered?: number
}

const itemInFull = (item: ReturnedItem) => piecesInSentence([lineTitle(item)])

/**
 * The items for the middle of a sentence, ended with a comma for the words after them: "the Oxford Shirt in Sky,
 * size M,", "the Oxford Shirt in Sky, size M, and the Linen Shirt in White, size L,", "3 items" (counted in pieces).
 */
const itemsInFull = (items: readonly ReturnedItem[], inFull = itemInFull) =>
  items.length > 2 ? `${items.reduce((sum, item) => sum + (item.quantity ?? 1), 0)} items` : `${items.map(inFull).join(', and ')},`

/** The same for the items a return is booked for, each with how many when several were ordered: "the Oxford Shirt in Sky, size M, quantity 1 of 2,". */
const itemsBooked = (items: readonly ReturnedItem[]) =>
  itemsInFull(items, (item) => {
    const { quantity = 1, ordered = quantity } = item
    return [itemInFull(item), howMany(quantity, ordered)].filter(Boolean).join(', ')
  })

export interface Received {
  returnNumber: string
  /** The items accepted for exchange, each with its new size. */
  newSizes: readonly (Exchanged & { name: string })[]
  /** Those sizes are still to be dispatched. */
  sizesFollow: boolean
  exchangeOnly: boolean
  refund: ReturnRefund | null
  /** The items of which fewer came than were booked. */
  missing: readonly (ReturnedItem & { received: number; booked: number })[]
  refused: readonly (ReturnedItem & { reason: string })[]
}

export function returnReceived(s: SiteSettings, input: Received): Written {
  const { newSizes, refund, missing, refused } = input
  const pieces = refused.reduce((sum, item) => sum + (item.quantity ?? 1), 0)
  const following = input.sizesFollow && newSizes.length
  const newSizeSentence = and(following, sizesFollowing(newSizesInWords(newSizes)))
  const about = { returnNumber: input.returnNumber, returnKind: kindOf(newSizes, input.exchangeOnly), newSizeSentence }
  if (missing.length || refused.length) {
    const notAccepted = [
      ...missing.map((m) => notInParcel(itemInFull(m), m.received, m.booked)),
      ...refused.map((r) => `We could not accept ${itemInFull(r)}: ${sentenceOf(r.reason)}`),
      ...(refused.length ? [`We will send ${refused.length > 1 ? 'these items' : pieces > 1 ? `the ${pieces} items` : 'this item'} back to you and share the tracking details.`] : []),
    ].join(' ')
    const refundSentence = refund ? willRefund(s, refund) : ''
    // Named with its item, a new size is not taken for that of one missing or not accepted.
    const items = `${itemNames(newSizes.map((n) => newSizeOf(piecesInSentence([n.name]), n)))}${and(newSizes.length > 1, ',')}`
    return { kind: 'return-not-accepted', details: { ...about, notAccepted, refundSentence, newSizeSentence: and(following, sizesFollowing(items)) } }
  }
  if (!refund) return { kind: 'exchange-received', details: { ...about, nextStep: newSizeSentence || 'No further action is needed.' } }
  return { kind: 'return-received', details: { ...about, checkTime: checkTime(s), refundAmount: refundInWords(refund), refundTo: refund.destination } }
}

/** A return marked as received by mistake: its parcel has not reached the shop. */
export const receiptWithdrawn = (s: SiteSettings, to: AboutReturn): Written => ({ kind: 'return-corrected', details: { ...about(to), checkTime: checkTime(s) } })

/** Words typed by staff, ended as a sentence. */
const sentenceOf = (words: string) => (/[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`)

/** The return a message is about. */
export interface AboutReturn {
  returnNumber: string
  /** Nothing in it is refunded: the customer reads "exchange". */
  kind: 'return' | 'exchange'
}
const about = (to: AboutReturn): Details => ({ returnNumber: to.returnNumber, returnKind: to.kind })

export interface OutcomeChanged {
  item: ReturnedItem
  exchangeSize: string | null
  received: boolean
  /** What the return is to refund now; null when nothing is due. */
  refund: ReturnRefund | null
}

export const returnChanged = (_: SiteSettings, to: AboutReturn, input: OutcomeChanged): Written => ({
  kind: 'return-changed',
  details: {
    ...about(to),
    changes: `${sentenceCase(itemsInFull([input.item]))} will ${input.exchangeSize ? `be exchanged${forNewSize(input.exchangeSize)}` : input.refund ? 'be refunded instead of exchanged' : 'no longer be exchanged'}.`,
    refundSentence: input.refund ? `${input.received ? 'We' : 'Once we have received and checked your parcel, we'} will refund ${refundInWords(input.refund)} to ${input.refund.destination}.` : '',
  },
})

export const pickupChanged = (s: SiteSettings, to: AboutReturn, input: { pickup: string; address: string; booked: boolean }): Written => ({
  kind: input.booked ? 'return-pickup-booked' : 'return-pickup-changed',
  details: { ...about(to), pickupDate: input.pickup, pickupHours: s.policies.promises.pickupHours, pickupAddress: input.address },
})

export interface CustomerSends {
  parcel: { carrier: string; awb: string | null } | null
  courierCharge: CourierCharge
}

/** The customer sends the parcel: where to, and what is repaid of the courier's charge, or with which courier it is on its way. */
export const customerSends = (s: SiteSettings, to: AboutReturn, { parcel, courierCharge }: CustomerSends): Written =>
  parcel
    ? { kind: 'return-sent-by-customer', details: { ...about(to), courier: courierInSentence(parcel.carrier), trackingNumber: parcel.awb ?? '', checkTime: checkTime(s) } }
    : { kind: 'return-to-send', details: { ...about(to), returnAddress: returnAddress(s), courierChargeSentence: chargeInWords(s, courierCharge) } }

export type ReturnParcel = ({ what: 'new-size'; sizes: readonly Exchanged[] } | { what: 'sent-back'; items: readonly ReturnedItem[] }) & { parcel: ParcelCourier & { carrier: string } }

export function returnParcel(_: SiteSettings, to: AboutReturn, input: ReturnParcel): Written {
  const details = { ...about(to), ...parcelDetails(input.parcel) }
  if (input.what === 'sent-back') return { kind: 'return-sent-back', details: { ...details, item: itemsInFull(input.items) } }
  return { kind: 'return-new-size-sent', details: { ...details, newSizes: newSizesInWords(input.sizes), newSizeHas: newSizesHave(input.sizes) } }
}

export interface ReturnCancelled {
  returnNumber: string
  newSizes: readonly Exchanged[]
  exchangeOnly: boolean
  askedByCustomer: boolean
  /** False when the customer was to send the parcel: there is no pickup to cancel. */
  pickup: boolean
  /** The last day the items can be returned ("Saturday 28 November"), or null once the window has closed. */
  returnUntil: string | null
}

export const returnCancelled = (s: SiteSettings, input: ReturnCancelled): Written => ({
  kind: input.askedByCustomer ? 'return-cancelled' : 'return-cancelled-by-shop',
  details: {
    returnNumber: input.returnNumber,
    returnKind: kindOf(input.newSizes, input.exchangeOnly),
    andPickupHave: input.pickup ? 'and its pickup have' : 'has',
    andPickup: and(input.pickup, 'and its pickup'),
    returnWindowSentence: input.returnUntil
      ? `You can still request a return${and(s.policies.exchangesOn, ' or exchange')} until ${input.returnUntil}.`
      : 'The return window for this order has now closed.',
  },
})

/* ───────────────────────── Back in stock ───────────────────────── */

export interface NotifyItem {
  productName: string
  size: string
  colourName: string | null
}

/** "The Oxford Shirt in Sky, size M," (the colour is left out when the caller has none): ended with a comma, for the words after it. */
const itemName = ({ productName, colourName }: NotifyItem, size: string) => `${inSentence(productName)}${and(colourName, ` in ${colourName}`)}${and(size, `, ${size},`)}`

export const notifyRequest = (input: NotifyItem): Written => ({
  kind: 'notify-me',
  details: { item: itemName(input, input.size === 'One size' ? 'one size' : `size ${input.size}`) },
})

export const backInStock = (input: NotifyItem & { slug: string }): Written => ({
  kind: 'back-in-stock',
  details: { item: itemName(input, input.size === 'One size' ? '' : `size ${input.size}`), productLink: absoluteUrl(productHref(input.slug, input.colourName ? { name: input.colourName } : null)) },
  product: input.slug,
})

/* ───────────────────────── Accounts ───────────────────────── */

/** How long after its notice an unused account is closed (./unused-accounts.ts). */
export const CLOSING_NOTICE_HOURS = 48

/** `added`: the number is new to who reads it, or the account had none before. */
export const mobileNumberChanged = (input: { now: string; added: boolean }): Written => ({ kind: input.added ? 'mobile-added' : 'mobile-changed', details: { mobileEnding: mobileEnding(input.now) } })

export const emailAddressChanged = (): Written => ({ kind: 'email-changed', details: {} })
/** `signsIn`: the customer signs in with it, and has been signed out. */
export const emailAddressAdded = (input: { signsIn: boolean }): Written => ({
  kind: 'email-added',
  details: { signInSentence: and(input.signsIn, 'Please use it to sign in. You have been signed out on all devices.') },
})

export const accountClosing = (input: { years: number; hours: number }): Written => ({
  kind: 'account-closing',
  details: { unusedYears: `${input.years} ${input.years === 1 ? 'year' : 'years'}`, noticeTime: `${input.hours} hours`, signInPage: absoluteUrl('/sign-in') },
})

export const accountClosed = (input: { hadAccount: boolean }): Written => ({ kind: input.hadAccount ? 'account-closed' : 'data-deleted', details: {} })

/* ───────────────────────── Complaints ───────────────────────── */

export const complaintAcknowledged = (input: { number: string; answerBy: string | null; words: string }): Written => ({
  kind: 'complaint-acknowledged',
  details: { complaintNumber: input.number, answerDate: input.answerBy ?? '', complaint: input.words },
})

export const complaintAnswered = (input: { number: string; answer: string }): Written => ({ kind: 'complaint-answered', details: { complaintNumber: input.number, answer: input.answer } })
