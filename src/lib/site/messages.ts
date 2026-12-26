/**
 * The words of the shop's messages (Messages, Wording; the `messages` document): every kind of message with
 * its group, when it is sent, its channels, the details it may hold and whether it may be switched off;
 * what the owner has changed; and how a text is put together from words and details. Pure, so the office's
 * preview writes exactly what the shop sends (src/server/messages.ts).
 *
 * The stored document holds only what differs from the starting words (src/content/messages.ts), so new
 * starting words reach every shop that has not changed them.
 *
 * A text names its details in double braces ({{orderNumber}}). `compose` fills them in, and leaves out a
 * sentence, or words in brackets, with a detail that does not apply to the order. A detail that must stay
 * is therefore kept apart from one that does not always apply (`messageTextProblem`).
 */

import { z } from 'zod'
import { MESSAGE_ENDS, MESSAGE_WORDS, type MessageWords } from '@/content/messages'
import type { MessageChannel } from '@/lib/admin-messages'
import { NO_LINKS_IN_MESSAGES, whereWrittenAsLink } from '@/lib/written-links'
import { line, prose } from './fields'
import type { SiteSettings } from './settings'

/* ───────────────────────── Details ───────────────────────── */

export interface DetailDefinition {
  /** What the office calls it: "Order number". */
  label: string
  /** A whole sentence, or several, worked out for the order; empty when there is nothing to say. */
  sentence?: true
  /** An address: a sentence may end with it, without a full stop. */
  link?: true
  /** Not for the subject, and why: several lines, or a secret the office must not read in its list of messages. */
  textOnly?: true
  /** Words that join a sentence without carrying it: when there are none, the sentence stays without them. */
  joins?: true
  /** Written with a small letter within a sentence and a capital at the start of one: "the Oxford Shirt". */
  phrase?: true
  /** Lines that belong together: always a paragraph of their own, wherever a text puts them, so that an email can set them in columns. */
  apart?: true
}

/** The store's own details, for any message, the closing words and the line at the foot of every email. */
export const SHOP_DETAILS = {
  storeName: { label: 'Store name' },
  callUs: { label: 'How to call or WhatsApp customer care' },
  carePhone: { label: 'Customer care telephone' },
  careEmail: { label: 'Customer care email address' },
  careHours: { label: 'Opening hours' },
  shopPage: { label: 'Web address of the shop', link: true },
  legalName: { label: 'Legal name' },
  registeredOffice: { label: 'Registered office' },
} as const satisfies Record<string, DetailDefinition>

/** The details of single messages. A name means the same in every message that has it. */
const MESSAGE_DETAILS = {
  code: { label: 'Sign-in code', textOnly: true },
  firstName: { label: 'Customer’s first name', joins: true },

  orderNumber: { label: 'Order number' },
  replacedOrder: { label: 'Number of the order replaced' },
  deliveryDate: { label: 'Delivery date' },
  previousDate: { label: 'Previous delivery date' },
  deliveredOn: { label: 'Day of delivery' },
  usualCourier: { label: 'Your usual courier', phrase: true },
  total: { label: 'Order total' },
  totalSentence: { label: 'The total, or the cash to keep ready', sentence: true },
  orderSummary: { label: 'Order summary, with the delivery address', textOnly: true, apart: true },
  discount: { label: 'Discount amount' },
  discountName: { label: 'Discount name' },
  paidBy: { label: 'How it was paid', joins: true },
  howToReturn: { label: 'How to return or exchange an item', sentence: true },
  returnRequestSentence: { label: 'Where to request a return', sentence: true },
  invoiceSentence: { label: 'Introduction to the GST invoice', sentence: true },
  invoice: { label: 'GST invoice', textOnly: true, apart: true },
  changes: { label: 'What has changed', sentence: true },
  newTotalSentence: { label: 'New total and any refund', sentence: true },
  cancelReason: { label: 'Reason for the cancellation', joins: true },

  courier: { label: 'Courier', phrase: true },
  trackingNumber: { label: 'Tracking number (AWB)' },
  trackingLink: { label: 'Tracking link', link: true },
  trackingPage: { label: 'Web address of Track an order', link: true },
  courierPage: { label: 'Courier and its tracking page', link: true },
  courierLink: { label: 'Courier’s tracking page', link: true },
  arrivalSentence: { label: 'When it will arrive, and any delay', sentence: true },
  cashSentence: { label: 'Cash to keep ready', sentence: true },
  deliveryCodeSentence: { label: 'Delivery code', sentence: true, textOnly: true },
  attemptReason: { label: 'Why it could not be delivered', joins: true },
  nextStep: { label: 'What happens next', sentence: true },

  refundAmount: { label: 'Refund amount' },
  refundTo: { label: 'Where the refund is paid', phrase: true },
  refundDate: { label: 'When the refund arrives' },
  refundSentence: { label: 'Refund, or that nothing was charged', sentence: true },
  lowerReason: { label: 'Reason for a lower refund' },
  courierCharge: { label: 'Courier charge reimbursed' },

  returnKind: { label: '“return” or “exchange”' },
  returnNumber: { label: 'Return number' },
  handoverSentence: { label: 'When the parcel is collected, or where to send it', sentence: true },
  newSizeSentence: { label: 'When an exchange is dispatched', sentence: true },
  checkTime: { label: 'Time to check a return' },
  pickupDate: { label: 'Pickup date' },
  pickupHours: { label: 'Pickup hours', phrase: true },
  pickupAddress: { label: 'Pickup address' },
  returnAddress: { label: 'Address for returns' },
  courierChargeSentence: { label: 'What you reimburse of the courier charge', sentence: true },
  andDelivered: { label: '“and delivered” with the new size or replacement', joins: true },
  notAccepted: { label: 'Items missing or not accepted', sentence: true },
  newSizes: { label: 'New size or replacement', phrase: true },
  newSizeHas: { label: 'New size or replacement, with “has” or “have”' },
  andPickupHave: { label: '“has” or “and its pickup have”', joins: true },
  andPickup: { label: '“and its pickup”, when there was one', joins: true },
  returnWindowSentence: { label: 'Last day to request a return', sentence: true },

  item: { label: 'Item, with its colour and size', phrase: true },
  productLink: { label: 'Web address of the product', link: true },

  mobileEnding: { label: 'Last digits of the mobile number' },
  signInSentence: { label: 'Signing in with the new address', sentence: true },
  unusedYears: { label: 'How long the account has been unused' },
  noticeTime: { label: 'Time until the account is closed' },
  signInPage: { label: 'Web address of the sign-in page', link: true },

  complaintNumber: { label: 'Complaint number' },
  answerDate: { label: 'Date of the answer' },
  complaint: { label: 'Complaint as recorded', textOnly: true },
  answer: { label: 'Your answer', textOnly: true },
} as const satisfies Record<string, DetailDefinition>

export type ShopDetailName = keyof typeof SHOP_DETAILS
export type DetailName = ShopDetailName | keyof typeof MESSAGE_DETAILS
const DETAILS: Readonly<Record<string, DetailDefinition>> = { ...SHOP_DETAILS, ...MESSAGE_DETAILS }
const SHOP_DETAIL_NAMES = Object.keys(SHOP_DETAILS) as ShopDetailName[]

export const detailDefinition = (name: DetailName): DetailDefinition => DETAILS[name]!

/** What the details of one message say; one that is absent or empty does not apply. */
export type Details = Partial<Record<DetailName, string>>

/* ───────────────────────── Kinds ───────────────────────── */

export const MESSAGE_GROUPS = ['Signing in', 'Orders', 'Delivery', 'Returns and refunds', 'Back in stock', 'Accounts', 'Complaints'] as const
export type MessageGroup = (typeof MESSAGE_GROUPS)[number]

export type MessageKindKey = keyof typeof MESSAGE_WORDS

/** Where a text for the mobile number goes: by SMS alone, or on WhatsApp for customers who asked for order updates there. */
const BY_SMS = ['email', 'sms'] as const
const BY_SMS_OR_WHATSAPP = ['email', 'sms', 'whatsapp'] as const
const BY_EMAIL = ['email'] as const

export interface MessageKind {
  key: MessageKindKey
  /** What it is listed as in Messages once written (src/lib/admin-messages.ts): some templates have words for each case. */
  template: string
  label: string
  group: MessageGroup
  /** When it is sent, for the owner. */
  when: string
  channels: readonly MessageChannel[]
  /** Its own details, in the order they are offered; the store's (`SHOP_DETAILS`) come after them. */
  details: readonly DetailName[]
  /** Those that must stay wherever the starting words have them. */
  keep: readonly DetailName[]
  /** Those that are empty in some messages of this kind (src/server/message-details.ts), apart from words that only join a sentence. */
  sometimes: readonly DetailName[]
  /** Why it is always sent; null for one that may be switched off, `without` then says what customers miss. */
  always: string | null
  without: string | null
}

type KindDefinition = Pick<MessageKind, 'label' | 'group' | 'when' | 'details' | 'keep'> & { template?: string; channels?: readonly MessageChannel[]; sometimes?: readonly DetailName[] } & ({ always: string } | { without: string })

const PROMISED = 'The shop’s pages promise it to customers.'
const ASKED = 'The customer has asked for it.'
const MONEY = 'It confirms a payment or a refund.'
/** For a message staff choose to send or not each time. */
export const CHOSEN = 'You choose each time whether to send it.'
const SECURITY = 'It protects the customer’s account.'
const RETURN_FACTS = ['returnNumber', 'returnKind'] as const
const PARCEL = ['courier', 'trackingNumber'] as const

const KINDS: Record<MessageKindKey, KindDefinition> = {
  'sign-in-code': {
    label: 'Sign-in code',
    group: 'Signing in',
    when: 'When a customer asks for a code to sign in.',
    channels: BY_SMS,
    details: ['code'],
    keep: ['code'],
    always: 'Customers cannot sign in without it.',
  },

  'order-confirmed': {
    label: 'Order confirmed',
    group: 'Orders',
    when: 'When an order is paid for, or placed with cash on delivery.',
    details: ['firstName', 'orderNumber', 'deliveryDate', 'totalSentence', 'orderSummary', 'total', 'discount', 'discountName', 'usualCourier', 'howToReturn'],
    keep: ['orderNumber'],
    sometimes: ['discount', 'discountName'],
    always: PROMISED,
  },
  'replacement-confirmed': {
    label: 'Replacement confirmed',
    group: 'Orders',
    when: 'When you send a replacement for an order, free of charge.',
    details: ['firstName', 'orderNumber', 'replacedOrder', 'deliveryDate', 'usualCourier'],
    keep: ['orderNumber', 'replacedOrder'],
    always: 'It gives the number of the new order.',
  },
  'stall-receipt': {
    label: 'Stall receipt',
    group: 'Orders',
    when: 'When you record a sale at a stall.',
    details: ['firstName', 'orderNumber', 'total', 'paidBy', 'howToReturn', 'invoiceSentence', 'invoice'],
    keep: ['orderNumber', 'total', 'invoice'],
    always: 'It is the customer’s receipt and GST invoice.',
  },
  'order-updated': {
    label: 'Order details updated',
    group: 'Orders',
    when: 'When you correct an order’s details and choose to notify the customer.',
    details: ['orderNumber', 'changes'],
    keep: ['orderNumber', 'changes'],
    always: CHOSEN,
  },
  'order-items-changed': {
    label: 'Order items changed',
    group: 'Orders',
    when: 'When you cancel an item of an order or change its size.',
    details: ['orderNumber', 'changes', 'newTotalSentence'],
    keep: ['orderNumber', 'changes', 'newTotalSentence'],
    sometimes: ['newTotalSentence'],
    always: 'It tells the customer what they pay and receive.',
  },
  'order-cancelled': {
    label: 'Order cancelled by the customer',
    group: 'Orders',
    when: 'When an order is cancelled at the customer’s request.',
    details: ['orderNumber', 'refundSentence'],
    keep: ['orderNumber', 'refundSentence'],
    always: PROMISED,
  },
  'order-cancelled-by-shop': {
    template: 'order-cancelled',
    label: 'Order cancelled by the shop',
    group: 'Orders',
    when: 'When you cancel an order for any other reason.',
    details: ['orderNumber', 'cancelReason', 'refundSentence'],
    keep: ['orderNumber', 'refundSentence'],
    always: PROMISED,
  },

  'order-dispatched': {
    label: 'Order dispatched',
    group: 'Delivery',
    when: 'When an order is marked as dispatched.',
    details: ['orderNumber', ...PARCEL, 'arrivalSentence', 'deliveryCodeSentence', 'trackingLink', 'trackingPage', 'courierPage', 'invoiceSentence', 'invoice'],
    keep: ['orderNumber', 'trackingNumber', 'deliveryCodeSentence', 'invoice'],
    sometimes: ['trackingNumber', 'arrivalSentence', 'deliveryCodeSentence', 'courierPage', 'invoiceSentence', 'invoice'],
    always: PROMISED,
  },
  'delivery-date-changed': {
    label: 'Delivery delayed',
    group: 'Delivery',
    when: 'When an order will arrive later than the date the customer was given.',
    details: ['orderNumber', 'deliveryDate', 'previousDate', 'trackingPage'],
    keep: ['orderNumber', 'deliveryDate'],
    always: 'The terms of sale promise it.',
  },
  'delivery-date-earlier': {
    template: 'delivery-date-changed',
    label: 'Delivery earlier than expected',
    group: 'Delivery',
    when: 'When an order will arrive earlier than the date the customer was given.',
    details: ['orderNumber', 'deliveryDate', 'previousDate', 'trackingPage'],
    keep: ['orderNumber', 'deliveryDate'],
    always: PROMISED,
  },
  'out-for-delivery': {
    label: 'Out for delivery',
    group: 'Delivery',
    when: 'On the day of delivery, when an order is marked as out for delivery.',
    details: ['orderNumber', ...PARCEL, 'cashSentence', 'deliveryCodeSentence', 'trackingLink', 'trackingPage'],
    keep: ['orderNumber', 'deliveryCodeSentence'],
    sometimes: ['trackingNumber', 'cashSentence', 'deliveryCodeSentence'],
    without: 'Customers are not told that their order is out for delivery, and the delivery code is not sent a second time.',
  },
  'parcel-changed': {
    label: 'New tracking details',
    group: 'Delivery',
    when: 'When you change the courier or tracking number of an order and choose to notify the customer.',
    details: ['orderNumber', ...PARCEL, 'trackingLink', 'trackingPage'],
    keep: ['orderNumber', 'trackingNumber'],
    sometimes: ['trackingNumber'],
    always: CHOSEN,
  },
  'delivery-attempted': {
    label: 'Delivery attempted',
    group: 'Delivery',
    when: 'When the courier could not deliver an order.',
    details: ['orderNumber', 'attemptReason', 'nextStep'],
    keep: ['orderNumber'],
    always: 'The customer may have to do something to receive the order.',
  },
  'order-sent-again': {
    label: 'Order sent again',
    group: 'Delivery',
    when: 'When a parcel is lost and you send the items again.',
    details: ['orderNumber', 'deliveryDate'],
    keep: ['orderNumber', 'deliveryDate'],
    always: 'The order arrives later than promised.',
  },
  'order-delivered': {
    label: 'Order delivered',
    group: 'Delivery',
    when: 'When an order is marked as delivered.',
    details: ['orderNumber', 'deliveredOn', 'howToReturn', 'returnRequestSentence'],
    keep: ['orderNumber'],
    // Left out of a delivery recorded once the return window has closed.
    sometimes: ['howToReturn', 'returnRequestSentence'],
    without: 'Customers are not told that their order was delivered, nor the last day to return it. The order’s page still shows both.',
  },
  'delivery-corrected': {
    label: 'Delivery corrected',
    group: 'Delivery',
    when: 'When an order was marked as delivered by mistake and you choose to notify the customer.',
    details: ['orderNumber', 'nextStep', 'trackingPage'],
    keep: ['orderNumber'],
    sometimes: ['trackingPage'],
    always: CHOSEN,
  },

  'refund-issued': {
    label: 'Refund issued',
    group: 'Returns and refunds',
    when: 'When a refund for an order is paid to the customer’s card or account.',
    channels: BY_SMS,
    details: ['orderNumber', 'refundAmount', 'refundTo', 'refundDate', 'lowerReason', 'courierCharge'],
    keep: ['orderNumber', 'refundAmount'],
    sometimes: ['lowerReason', 'courierCharge'],
    always: MONEY,
  },
  'refund-issued-in-cash': {
    template: 'refund-issued',
    label: 'Refund issued in cash',
    group: 'Returns and refunds',
    when: 'When a refund for an order is paid in cash.',
    channels: BY_SMS,
    details: ['orderNumber', 'refundAmount'],
    keep: ['orderNumber', 'refundAmount'],
    always: MONEY,
  },
  'return-refunded': {
    label: 'Return refunded',
    group: 'Returns and refunds',
    when: 'When the refund for a return is paid to the customer’s card or account.',
    channels: BY_SMS,
    details: ['returnNumber', 'orderNumber', 'refundAmount', 'refundTo', 'refundDate', 'lowerReason', 'courierCharge'],
    keep: ['returnNumber', 'refundAmount'],
    sometimes: ['lowerReason', 'courierCharge'],
    always: MONEY,
  },
  'return-refunded-in-cash': {
    template: 'return-refunded',
    label: 'Return refunded in cash',
    group: 'Returns and refunds',
    when: 'When the refund for a return is paid in cash.',
    channels: BY_SMS,
    details: ['returnNumber', 'orderNumber', 'refundAmount', 'lowerReason', 'courierCharge'],
    keep: ['returnNumber', 'refundAmount'],
    sometimes: ['lowerReason', 'courierCharge'],
    always: MONEY,
  },
  'return-scheduled': {
    label: 'Return booked',
    group: 'Returns and refunds',
    when: 'When a return or an exchange is booked.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'handoverSentence', 'newSizeSentence', 'checkTime'],
    keep: ['returnNumber', 'handoverSentence'],
    sometimes: ['newSizeSentence', 'checkTime'],
    always: PROMISED,
  },
  'return-changed': {
    label: 'Return updated',
    group: 'Returns and refunds',
    when: 'When you change an item from an exchange to a refund, or its new size.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'changes', 'refundSentence'],
    keep: ['returnNumber', 'changes'],
    sometimes: ['refundSentence'],
    always: 'It tells the customer what they will receive.',
  },
  'return-pickup-changed': {
    label: 'Pickup changed',
    group: 'Returns and refunds',
    when: 'When the day, address or mobile number of a pickup changes.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'pickupDate', 'pickupHours', 'pickupAddress'],
    keep: ['returnNumber', 'pickupDate'],
    always: 'The customer has to be there for the pickup.',
  },
  'return-pickup-booked': {
    template: 'return-pickup-changed',
    label: 'Pickup booked',
    group: 'Returns and refunds',
    when: 'When you book a pickup for a parcel the customer was going to send.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'pickupDate', 'pickupHours', 'pickupAddress'],
    keep: ['returnNumber', 'pickupDate'],
    always: 'The customer has to be there for the pickup.',
  },
  'return-to-send': {
    template: 'return-sent-by-customer',
    label: 'Where to send a return',
    group: 'Returns and refunds',
    when: 'When a pickup is replaced by a parcel the customer sends.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'returnAddress', 'courierChargeSentence'],
    keep: ['returnNumber', 'returnAddress'],
    always: 'The customer needs the address.',
  },
  'return-sent-by-customer': {
    label: 'Return sent by the customer',
    group: 'Returns and refunds',
    when: 'When you record the courier of a parcel the customer has sent.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, ...PARCEL, 'checkTime'],
    keep: ['returnNumber'],
    sometimes: ['trackingNumber'],
    always: 'It confirms the parcel the customer has sent.',
  },
  'return-picked-up': {
    label: 'Return picked up',
    group: 'Returns and refunds',
    when: 'When the courier has collected a return.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'andDelivered', 'newSizeSentence', 'refundSentence', 'checkTime'],
    keep: ['returnNumber'],
    sometimes: ['newSizeSentence', 'refundSentence'],
    without: 'Customers are not told that their return was collected. The order’s page still shows it.',
  },
  'exchange-completed': {
    template: 'return-picked-up',
    label: 'Exchange completed',
    group: 'Returns and refunds',
    when: 'When the courier has collected an exchange and handed over the new size or replacement.',
    channels: BY_SMS,
    details: ['returnNumber', 'andDelivered'],
    keep: ['returnNumber'],
    without: 'Customers are not told that their exchange is complete. The order’s page still shows it.',
  },
  'return-received': {
    label: 'Return received',
    group: 'Returns and refunds',
    when: 'When a return arrives complete and its refund follows.',
    channels: BY_SMS,
    details: ['returnNumber', 'checkTime', 'refundAmount', 'refundTo', 'newSizeSentence'],
    keep: ['returnNumber'],
    sometimes: ['newSizeSentence'],
    without: 'Customers are not told that their return has arrived. They still receive the message about the refund.',
  },
  'exchange-received': {
    template: 'return-received',
    label: 'Exchange received',
    group: 'Returns and refunds',
    when: 'When a parcel arrives complete and nothing is to be refunded.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'nextStep'],
    keep: ['returnNumber'],
    without: 'Customers are not told that their parcel has arrived. If an exchange is still to be dispatched, they receive a message about it.',
  },
  'return-not-accepted': {
    template: 'return-received',
    label: 'Return items missing or not accepted',
    group: 'Returns and refunds',
    when: 'When items are missing from a return, or you do not accept them.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'notAccepted', 'refundSentence', 'newSizeSentence'],
    keep: ['returnNumber', 'notAccepted'],
    sometimes: ['refundSentence', 'newSizeSentence'],
    always: 'The customer must be told why an item is not refunded.',
  },
  'return-corrected': {
    label: 'Return correction',
    group: 'Returns and refunds',
    when: 'When a return was marked as received by mistake and you choose to notify the customer.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'checkTime'],
    keep: ['returnNumber'],
    always: CHOSEN,
  },
  'return-new-size-sent': {
    label: 'Exchange dispatched',
    group: 'Returns and refunds',
    when: 'When the new size or replacement of an exchange is dispatched.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'newSizes', 'newSizeHas', ...PARCEL, 'courierLink'],
    keep: ['returnNumber', 'trackingNumber'],
    sometimes: ['trackingNumber', 'courierLink'],
    always: 'Other messages promise these tracking details.',
  },
  'return-sent-back': {
    label: 'Items sent back',
    group: 'Returns and refunds',
    when: 'When items that were not accepted are dispatched back to the customer.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'item', ...PARCEL, 'courierLink'],
    keep: ['returnNumber', 'trackingNumber'],
    sometimes: ['trackingNumber', 'courierLink'],
    always: 'Other messages promise these tracking details.',
  },
  'return-cancelled': {
    label: 'Return cancelled by the customer',
    group: 'Returns and refunds',
    when: 'When a return is cancelled at the customer’s request.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'andPickupHave', 'returnWindowSentence'],
    keep: ['returnNumber'],
    always: 'It confirms that the return will not go ahead.',
  },
  'return-cancelled-by-shop': {
    template: 'return-cancelled',
    label: 'Return cancelled by the shop',
    group: 'Returns and refunds',
    when: 'When you cancel a return for any other reason.',
    channels: BY_SMS,
    details: [...RETURN_FACTS, 'andPickup', 'returnWindowSentence'],
    keep: ['returnNumber'],
    always: 'It tells the customer that the return has ended.',
  },

  'notify-me': {
    label: 'Notify me request',
    group: 'Back in stock',
    when: 'When a customer asks to be notified about a sold-out size.',
    channels: BY_SMS,
    details: ['item'],
    keep: ['item'],
    always: ASKED,
  },
  'back-in-stock': {
    label: 'Back in stock',
    group: 'Back in stock',
    when: 'When a size a customer asked about is back in stock.',
    channels: BY_SMS,
    details: ['item', 'productLink'],
    keep: ['item', 'productLink'],
    always: ASKED,
  },

  'mobile-changed': {
    label: 'Mobile number changed',
    group: 'Accounts',
    when: 'When an account’s mobile number is changed. The SMS goes to the old number.',
    channels: BY_SMS,
    details: ['mobileEnding'],
    keep: ['mobileEnding'],
    always: SECURITY,
  },
  'mobile-added': {
    template: 'mobile-changed',
    label: 'New mobile number',
    group: 'Accounts',
    when: 'When a mobile number is added to an account or changed. The SMS goes to the new number. An email is also sent if the account had no number before.',
    channels: BY_SMS,
    details: ['mobileEnding'],
    keep: ['mobileEnding'],
    always: SECURITY,
  },
  'email-changed': {
    label: 'Email address changed',
    group: 'Accounts',
    when: 'Sent to the old address when an account’s email address is changed.',
    channels: BY_EMAIL,
    details: [],
    keep: [],
    always: SECURITY,
  },
  'email-added': {
    template: 'email-changed',
    label: 'New email address',
    group: 'Accounts',
    when: 'Sent to the new address when an account’s email address is changed or added.',
    channels: BY_EMAIL,
    details: ['signInSentence'],
    keep: [],
    sometimes: ['signInSentence'],
    always: SECURITY,
  },
  'account-closing': {
    label: 'Account closing notice',
    group: 'Accounts',
    when: 'Before an account that has not been used for years is closed.',
    channels: BY_SMS,
    details: ['unusedYears', 'noticeTime', 'signInPage'],
    keep: ['noticeTime', 'signInPage'],
    always: 'Customers must be told before their data is deleted.',
  },
  'account-closed': {
    label: 'Account closed',
    group: 'Accounts',
    when: 'When an account is closed and its personal data deleted.',
    channels: BY_SMS,
    details: [],
    keep: [],
    always: 'It confirms that the personal data was deleted.',
  },
  'data-deleted': {
    template: 'account-closed',
    label: 'Personal data deleted',
    group: 'Accounts',
    when: 'When the personal data of a customer without an account is deleted.',
    channels: BY_SMS,
    details: [],
    keep: [],
    always: 'It confirms that the personal data was deleted.',
  },

  'complaint-acknowledged': {
    label: 'Complaint acknowledged',
    group: 'Complaints',
    when: 'When a complaint is recorded. It is sent by SMS if there is no email address.',
    channels: BY_SMS,
    details: ['complaintNumber', 'answerDate', 'complaint'],
    keep: ['complaintNumber', 'answerDate', 'complaint'],
    sometimes: ['answerDate'],
    always: 'The law requires a complaint to be acknowledged.',
  },
  'complaint-answered': {
    label: 'Complaint answered',
    group: 'Complaints',
    when: 'When you answer a complaint. It is sent by SMS if there is no email address.',
    channels: BY_SMS,
    details: ['complaintNumber', 'answer'],
    keep: ['complaintNumber', 'answer'],
    always: 'The law requires a complaint to be answered.',
  },
}

/** Every kind of message whose words the owner can change, in the order the office lists them. */
export const MESSAGE_KINDS: readonly MessageKind[] = (Object.entries(KINDS) as [MessageKindKey, KindDefinition][])
  .map(([key, kind]) => ({
    key,
    template: kind.template ?? key,
    label: kind.label,
    group: kind.group,
    when: kind.when,
    channels: kind.channels ?? BY_SMS_OR_WHATSAPP,
    details: kind.details,
    keep: kind.keep,
    sometimes: kind.sometimes ?? [],
    always: 'always' in kind ? kind.always : null,
    without: 'without' in kind ? kind.without : null,
  }))
  .sort((a, b) => MESSAGE_GROUPS.indexOf(a.group) - MESSAGE_GROUPS.indexOf(b.group))

const BY_KEY = new Map(MESSAGE_KINDS.map((kind) => [kind.key, kind]))

export const isMessageKind = (key: string): key is MessageKindKey => Object.hasOwn(MESSAGE_WORDS, key)
export const messageKind = (key: MessageKindKey): MessageKind => BY_KEY.get(key)!

/** The texts of a message, as the owner edits them. */
export const MESSAGE_FIELDS = ['subject', 'email', 'mobile'] as const
export type MessageField = (typeof MESSAGE_FIELDS)[number]
export const MESSAGE_FIELD_NAMES: Record<MessageField, string> = { subject: 'subject', email: 'email text', mobile: 'SMS and WhatsApp text' }
export const startingWords = (key: MessageKindKey): MessageWords => MESSAGE_WORDS[key]
/** The texts a kind has: no text for the mobile number in one that goes by email only. */
export const fieldsOf = (key: MessageKindKey): MessageField[] => MESSAGE_FIELDS.filter((field) => startingWords(key)[field] !== undefined)

/** The details that may be inserted in a text, the message's own first. */
export function detailsFor(key: MessageKindKey, field: MessageField): DetailName[] {
  return [...messageKind(key).details, ...SHOP_DETAIL_NAMES].filter((name) => field !== 'subject' || !detailDefinition(name).textOnly)
}

export interface DetailOption {
  name: DetailName
  label: string
  /** What Insert a detail puts in the text: "{{orderNumber}}". */
  token: string
  /** What it says in the sample message (its first line), or empty when it does not apply to it. */
  example: string
  mustStay: boolean
  /** It is empty in some messages, and its sentence is then left out. */
  sometimes: boolean
}

const optionsOf = (names: readonly DetailName[], sample: Details, keep: readonly DetailName[] = [], sometimes: readonly DetailName[] = []): DetailOption[] =>
  names.map((name) => ({ name, label: detailDefinition(name).label, token: detailToken(name), example: (sample[name] ?? '').split('\n')[0]!, mustStay: keep.includes(name), sometimes: sometimes.includes(name) }))

/** The details of a text for Insert a detail, with what each says in a sample (src/server/admin/message-samples.ts). */
export const detailOptions = (key: MessageKindKey, field: MessageField, sample: Details): DetailOption[] => optionsOf(detailsFor(key, field), sample, detailsToKeep(key, field), messageKind(key).sometimes)

/** The details for the closing words and the line at the foot. */
export const endOptions = (sample: Details): DetailOption[] => optionsOf(SHOP_DETAIL_NAMES, sample)

/** The details that must stay in a text: those of `keep` its starting words have. The subject may lose any. */
export function detailsToKeep(key: MessageKindKey, field: MessageField): DetailName[] {
  if (field === 'subject') return []
  const starting = namesIn(startingWords(key)[field] ?? '')
  return messageKind(key).keep.filter((name) => starting.includes(name))
}

/* ───────────────────────── What is stored ───────────────────────── */

export const MESSAGE_LIMITS = { subject: 120, email: 4000, mobile: 1000, signOff: 600, senderName: 60, footer: 300 } as const

const withPlainBreaks = (value: unknown) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : value)
const words = (what: string, max: number) => z.preprocess(withPlainBreaks, prose(what, max)).optional()
/** A setting that follows the shop's own when it is left blank. */
const orBlank = <Schema extends z.ZodType>(schema: Schema) => z.preprocess((value) => (typeof value === 'string' && !value.trim() ? undefined : withPlainBreaks(value)), schema.optional())

const kindSchema = z.object({
  off: z.boolean({ error: 'Choose whether this message is sent.' }).optional(),
  subject: line('the subject', MESSAGE_LIMITS.subject).optional(),
  email: words('the email text', MESSAGE_LIMITS.email),
  mobile: words('the SMS and WhatsApp text', MESSAGE_LIMITS.mobile),
})

/** What the owner has changed of one kind. */
export interface ChangedMessage {
  off?: true
  subject?: string
  email?: string
  mobile?: string
}

export interface MessageSettings {
  kinds: Partial<Record<MessageKindKey, ChangedMessage>>
  signOff?: string
  senderName?: string
  replyTo?: string
  footer?: string
}

/** Only what differs from the starting words, so the rest follows them; a kind the shop no longer has is dropped, and so is the switch of one that is always sent. */
function onlyChanged(value: Omit<MessageSettings, 'kinds'> & { kinds: Record<string, z.output<typeof kindSchema>> }): MessageSettings {
  const kinds: MessageSettings['kinds'] = {}
  for (const [key, kind] of Object.entries(value.kinds)) {
    if (!isMessageKind(key)) continue
    const changed: ChangedMessage = {}
    if (kind.off && messageKind(key).always === null) changed.off = true
    for (const field of fieldsOf(key)) if (kind[field] !== undefined && kind[field] !== startingWords(key)[field]) changed[field] = kind[field]
    if (Object.keys(changed).length) kinds[key] = changed
  }
  const { signOff, senderName, replyTo, footer } = value
  return {
    kinds,
    ...(signOff && signOff !== MESSAGE_ENDS.signOff ? { signOff } : {}),
    ...(senderName ? { senderName } : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(footer && footer !== MESSAGE_ENDS.footer ? { footer } : {}),
  }
}

/**
 * The stored document. It checks lengths only: whether the details in the words are right is asked as it
 * is saved (`messagesToCorrect`), so a detail the code renames later never costs the owner the rest of the
 * document (`wordsFor` then falls back to that text's starting words).
 */
export const messageSettingsSchema = z
  .object({
    kinds: z.record(z.string(), kindSchema).default({}),
    signOff: orBlank(prose('the closing words', MESSAGE_LIMITS.signOff)),
    senderName: orBlank(line('the sender’s name', MESSAGE_LIMITS.senderName)),
    replyTo: orBlank(z.email('Enter an email address, such as care@example.com.').max(254, 'Enter a shorter email address.')),
    footer: orBlank(line('the line at the foot', MESSAGE_LIMITS.footer)),
  })
  .transform(onlyChanged)

/** The document with one kind changed: its switch, or any of its texts (undefined: the original words). */
export function withMessage(settings: MessageSettings, key: MessageKindKey, change: { off?: boolean; subject?: string; email?: string; mobile?: string }): MessageSettings {
  const kept = Object.fromEntries(Object.entries({ ...settings.kinds[key], ...change }).filter(([, value]) => value !== undefined && value !== false)) as ChangedMessage
  const kinds = { ...settings.kinds, [key]: kept }
  if (!Object.keys(kept).length) delete kinds[key]
  return { ...settings, kinds }
}

/** What every email shares: who it comes from and how it ends. */
export const EMAIL_SETTINGS = ['signOff', 'senderName', 'replyTo', 'footer'] as const
type EmailSetting = (typeof EMAIL_SETTINGS)[number]
const EMAIL_SETTING_NAMES: Record<EmailSetting, string> = { signOff: 'Closing words', senderName: 'Sender’s name', replyTo: 'Reply address', footer: 'Line at the foot' }
export const EMAIL_SETTINGS_LABEL = 'Sender and closing words'

/** What a draft changes: the kinds, in the order the office lists them, then `emails` for what every email shares. */
export function messagesChanged(published: MessageSettings, draft: MessageSettings): (MessageKindKey | 'emails')[] {
  const differs = (key: MessageKindKey) => (['off', ...MESSAGE_FIELDS] as const).some((part) => published.kinds[key]?.[part] !== draft.kinds[key]?.[part])
  return [...MESSAGE_KINDS.map((kind) => kind.key).filter(differs), ...(EMAIL_SETTINGS.some((name) => published[name] !== draft[name]) ? (['emails'] as const) : [])]
}

/** What is named by `messagesChanged`, as the office lists it. */
export const messagePartLabel = (part: MessageKindKey | 'emails'): string => (part === 'emails' ? EMAIL_SETTINGS_LABEL : messageKind(part).label)

/** A field by its path, for a list of problems: "Order confirmed: email text", "Closing words". */
export function messageFieldLabel(path: string): string {
  const [, key, field] = path.split('.')
  if (key && isMessageKind(key)) return `${messageKind(key).label}: ${MESSAGE_FIELD_NAMES[field as MessageField] ?? 'on or off'}`
  return EMAIL_SETTING_NAMES[path as EmailSetting] ?? path
}

/** The texts a kind is written with: the owner's, or the starting words where there are none, or where theirs have a problem (a detail the message no longer has). */
export function wordsFor(settings: MessageSettings, key: MessageKindKey): MessageWords {
  const changed = settings.kinds[key]
  if (!changed) return startingWords(key)
  const usable = fieldsOf(key).filter((field) => changed[field] !== undefined && !messageTextProblem(key, field, changed[field]!))
  return { ...startingWords(key), ...Object.fromEntries(usable.map((field) => [field, changed[field]!])) }
}

/** Whether the owner's words are used in a kind (its switch does not count). */
export const isReworded = (settings: MessageSettings, key: MessageKindKey): boolean => MESSAGE_FIELDS.some((field) => settings.kinds[key]?.[field] !== undefined)

/** Where published words of the owner have a problem, since the shop changed, so that the starting words are used in their place: kinds, then `emails`. */
export function messagesNotInUse(published: MessageSettings): (MessageKindKey | 'emails')[] {
  const paths = Object.keys(messageProblems(published))
  return [...MESSAGE_KINDS.map((kind) => kind.key).filter((key) => paths.some((path) => path.startsWith(`kinds.${key}.`))), ...(paths.some((path) => !path.startsWith('kinds.')) ? (['emails'] as const) : [])]
}

/** Whether a kind is sent. One that is always sent is, whatever is stored. */
export const isMessageOn = (settings: MessageSettings, key: MessageKindKey): boolean => messageKind(key).always !== null || !settings.kinds[key]?.off

/** Who an email comes from and where a reply goes: the owner's choice, else the store's name and the address of customer care. */
export function messageSender(settings: MessageSettings, shop: { store: Pick<SiteSettings['store'], 'name'>; contact: { clientServices: Pick<SiteSettings['contact']['clientServices'], 'email'> } }): { name: string; replyTo: string } {
  return { name: settings.senderName?.trim() || shop.store.name, replyTo: settings.replyTo?.trim() || shop.contact.clientServices.email }
}

/** The closing words of every email, and the line at its foot, the owner's or the starting ones. */
export function messageEnds(settings: MessageSettings): { signOff: string; footer: string } {
  const usable = (own: string | undefined, starting: string) => (own?.trim() && !wordsProblem(own, SHOP_DETAIL_NAMES) ? own : starting)
  return { signOff: usable(settings.signOff, MESSAGE_ENDS.signOff), footer: usable(settings.footer, MESSAGE_ENDS.footer) }
}

/* ───────────────────────── The checks of a text ───────────────────────── */

const TOKEN = /\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g
/** "{{orderNumber}}", as Insert a detail puts it in a text. */
export const detailToken = (name: DetailName) => `{{${name}}}`
/** The details a text names, each once. */
export const namesIn = (text: string): string[] => [...new Set([...text.matchAll(TOKEN)].map((match) => match[1]!))]

/** A text with each detail as its name in quotation marks, for reading in the office: “Order number”. */
export const withDetailNames = (text: string): string => text.replace(TOKEN, (_, name: string) => `“${DETAILS[name]?.label ?? name}”`)

const quoted = (names: readonly string[]) => names.map((name) => `“${name}”`).join(names.length > 2 ? ', ' : ' and ')

/** What stops a text from being saved, with what to do about it, or null. */
export function wordsProblem(text: string, allowed: readonly DetailName[], keep: readonly DetailName[] = []): string | null {
  const names = namesIn(text)
  const misplaced = names.filter((name) => !(allowed as readonly string[]).includes(name))
  if (misplaced.length) {
    const several = misplaced.length > 1
    return `${quoted(misplaced.map((name) => DETAILS[name]?.label ?? name))} cannot be used in this text. Remove ${several ? 'them' : 'it'}, or choose another with Insert a detail.`
  }
  if (/[{}]/.test(text.replace(TOKEN, ''))) return 'Remove the curly brackets, or use Insert a detail.'
  const missing = keep.filter((name) => !names.includes(name))
  if (missing.length) return `${quoted(missing.map((name) => detailDefinition(name).label))} must stay in this text. Use Insert a detail to put ${missing.length > 1 ? 'them' : 'it'} back.`
  return null
}

/** The words in brackets of a sentence, which are left out on their own. */
const IN_BRACKETS = /\s*\([^()]*\)/g
/** The order summary and the invoice, with the line break and the full stop beside them. */
const APART = new RegExp(`[^\\S\\n]*\\n?\\{\\{(${Object.keys(DETAILS).filter((name) => DETAILS[name]!.apart).join('|')})\\}\\}[.।]?[^\\S\\n]*\\n?`, 'g')

/**
 * What stops a text of a message from being saved: a problem of its details (`wordsProblem`), or words that
 * would not read well when a detail does not apply. A part of the text with a detail that must stay is
 * never left out, so one that does not always apply would leave a hole in it; and something must remain
 * of every text.
 */
export function messageTextProblem(key: MessageKindKey, field: MessageField, text: string): string | null {
  const problem = wordsProblem(text, detailsFor(key, field), detailsToKeep(key, field))
  if (problem) return problem
  const { keep, sometimes, details } = messageKind(key)
  const parts = text
    .replace(TOKEN, '{{$1}}')
    .split('\n')
    .flatMap(sentencesOf)
    .flatMap((sentence) => [sentence.replace(IN_BRACKETS, ''), ...(sentence.match(IN_BRACKETS) ?? [])])
  for (const part of parts) {
    const names = namesIn(part) as DetailName[]
    const apart = names.find((name) => sometimes.includes(name) && names.some((other) => other !== name && keep.includes(other)))
    if (apart) return `“${detailDefinition(apart).label}” does not always apply. Put it in a sentence of its own, or in brackets, so that it can be left out.`
  }
  const absent = details.filter((name) => sometimes.includes(name) || detailDefinition(name).joins)
  const least = Object.fromEntries(detailsFor(key, field).filter((name) => !absent.includes(name)).map((name) => [name, 'x']))
  if (text.trim() && !compose(text, least, keep)) {
    const named = absent.filter((name) => namesIn(text).includes(name)).map((name) => detailDefinition(name).label)
    return `${quoted(named)} ${named.length > 1 ? 'do' : 'does'} not always apply, and nothing would be left of this text. Add a sentence without ${named.length > 1 ? 'them' : 'it'}.`
  }
  return null
}

/** Every problem of the document's words, by the field's path ("kinds.order-confirmed.email", "signOff"). */
export function messageProblems(settings: MessageSettings): Record<string, string> {
  const problems: Record<string, string> = {}
  for (const [key, changed] of Object.entries(settings.kinds) as [MessageKindKey, ChangedMessage][]) {
    for (const field of fieldsOf(key)) {
      const problem = changed[field] === undefined ? null : messageTextProblem(key, field, changed[field])
      if (problem) problems[`kinds.${key}.${field}`] = problem
    }
  }
  for (const field of ['signOff', 'footer'] as const) {
    const problem = settings[field] === undefined ? null : wordsProblem(settings[field], SHOP_DETAIL_NAMES)
    if (problem) problems[field] = problem
  }
  return problems
}

/**
 * What stops the document from being published, by the field's path: `messageProblems`, and a link written as
 * on a page. Words published before with such a link are still the ones sent, so nothing changes by itself.
 */
export function messagesToCorrect(settings: MessageSettings): Record<string, string> {
  const linked = Object.fromEntries(whereWrittenAsLink(settings).map((path) => [path.join('.'), NO_LINKS_IN_MESSAGES]))
  return { ...linked, ...messageProblems(settings) }
}

/* ───────────────────────── Putting a text together ───────────────────────── */

/** The end of a sentence, Hindi's danda included, with the quotation marks or brackets that close after it. */
const ENDS = /[.!?।॥][)”’"]*$/
/** A full stop that ends no sentence: "No. 5", "Rs. 500", "e.g. a shirt", the number of a list. */
const ABBREVIATED = /(?:^|[\s(“"])(?:nos?|rs|mr|mrs|ms|dr|approx|incl|excl|tel|mob|ph|e\.g|i\.e)\.$|^\s*\d+\.$/i
/** One that ends a sentence only before a new one: "by 2 p.m. on Friday". */
const MAY_GO_ON = /(?:^|[\s(\d])(?:a\.m|p\.m|etc)\.$/i

/** Whether a sentence ends between two pieces of a line: after a full stop, a detail that is a sentence of its own, or an address. */
function endsBetween(before: string, after: string): boolean {
  const small = /^\p{Ll}/u.test(after)
  const last = /\{\{([a-zA-Z0-9]+)\}\}$/.exec(before)?.[1]
  if (last && DETAILS[last]?.sentence) return !small
  // An address is a word like any other within a sentence: only a capital shows that a new one starts.
  if (last) return Boolean(DETAILS[last]?.link) && /^(?:[\p{Lu}“"(]|\{\{)/u.test(after)
  return ENDS.test(before) && !ABBREVIATED.test(before) && !(small && MAY_GO_ON.test(before))
}

/** The sentences of a line, each with the space before it, which goes with it. Hindi may have none after a danda. */
function sentencesOf(text: string): string[] {
  const sentences: string[] = []
  let from = 0
  for (const gap of text.matchAll(/\s+|(?<=[।॥])(?=[^\s।॥)”’"])/g)) {
    const before = text.slice(from, gap.index)
    if (!before.trim() || !endsBetween(before, text.slice(gap.index + gap[0].length))) continue
    sentences.push(before)
    from = gap.index
  }
  return [...sentences, text.slice(from)]
}

/**
 * A text with its details filled in. A sentence, or words in brackets, with a detail that does not
 * apply (it is empty) is left out, and a line of which nothing remains with it, so no blank line is left
 * double. One that also states what must stay (`keep`: the order number) is kept, as is one whose empty
 * detail only joins it ("because…"): the detail then takes the space, comma or colon before it. What a
 * detail says is never read as words of the text: a customer's own words may hold anything.
 */
export function compose(text: string, details: Details, keep: readonly DetailName[] = []): string {
  const value = (name: string) => (details[name as DetailName] ?? '').trim()
  const leftOut = (part: string) => {
    const names = namesIn(part)
    return names.some((name) => !value(name) && !DETAILS[name]?.joins) && !names.some((name) => value(name) && (keep as readonly string[]).includes(name))
  }
  const sentence = (written: string) => {
    const kept = written.replace(IN_BRACKETS, (brackets) => (leftOut(brackets) || (namesIn(brackets).length && !namesIn(brackets).some(value)) ? '' : brackets))
    return leftOut(kept) ? '' : kept.replace(/[,:;]?[^\S\n]*\{\{([a-zA-Z0-9]+)\}\}/g, (found, name: string) => (value(name) ? found : ''))
  }
  const lines = text
    .replace(TOKEN, '{{$1}}')
    .split('\n')
    .flatMap((written) => {
      const kept = sentencesOf(written).map(sentence).join('').trim()
      return written.trim() && !kept ? [] : [kept]
    })
  return filled(lines.join('\n').replace(APART, '\n\n{{$1}}\n\n').replace(/\n{3,}/g, '\n\n').trim(), value)
}

/**
 * The values in their places. One that ends as a sentence takes the full stop after it, one that ends
 * with a comma keeps it only before more words, and one that starts a sentence starts with a capital.
 */
function filled(text: string, value: (name: string) => string): string {
  let out = ''
  let from = 0
  for (const token of text.matchAll(TOKEN)) {
    out += text.slice(from, token.index)
    from = token.index + token[0].length
    const next = text.slice(from)
    let said = value(token[1]!)
    if (said.endsWith(',') && !/^[^\S\n]*[^\s.,:;!?)]/.test(next)) said = said.slice(0, -1)
    if (DETAILS[token[1]!]?.phrase && /(?:^|[.!?]\s+|[।॥]\s*|\n)$/.test(out)) said = said.charAt(0).toUpperCase() + said.slice(1)
    if (/[.!?]$/.test(said) && /^[.।]/.test(next)) from += 1
    out += said
  }
  return out + text.slice(from)
}

/**
 * A message as it goes out: the texts of its kind with their details, each email ending with the closing
 * words. A text of which nothing is left gives way to the starting words, so no message goes out empty.
 */
export function composeMessage(settings: MessageSettings, key: MessageKindKey, details: MessageDetails): ComposedMessage {
  const own = wordsFor(settings, key)
  const starting = startingWords(key)
  const said = (field: MessageField) => (compose(own[field] ?? '', field === 'mobile' ? details.mobile : details.email, messageKind(key).keep) ? own[field] : starting[field])
  return composeWords(key, { subject: said('subject')!, email: said('email')!, mobile: said('mobile') }, settings, details)
}

/** What the details of a message say in each text. */
export interface MessageDetails {
  email: Details
  mobile: Details
}

export interface ComposedMessage {
  subject: string
  email: string
  mobile: string | null
}

/** The same for words as they are typed, whatever `messageProblems` says of them (the office's preview). */
export function composeWords(key: MessageKindKey, words: MessageWords, settings: MessageSettings, details: MessageDetails): ComposedMessage {
  const { keep } = messageKind(key)
  return {
    subject: compose(words.subject, details.email, keep).replace(/\s+/g, ' '),
    email: `${compose(words.email, details.email, keep)}\n\n${compose(messageEnds(settings).signOff, details.email)}`,
    mobile: words.mobile === undefined ? null : compose(words.mobile, details.mobile, keep),
  }
}

/* ───────────────────────── The length of an SMS ───────────────────────── */

/** The characters an SMS counts as one (3GPP TS 23.038), and those it counts as two. */
const GSM = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà')
const GSM_DOUBLE = new Set('^{}\\[~]|€\f')

export interface SmsLength {
  /** As an SMS counts: a character of the second table is two. */
  characters: number
  parts: number
  /** The most characters a message of this many parts holds. */
  room: number
  /** The characters outside the SMS alphabet, each once ("₹", "’"): one of them makes every part shorter. */
  special: string[]
}

/** The characters that shorten an SMS, in words: "₹ and ’", or in general where there are many, or letters that mean little one by one. */
export function specialInWords(special: readonly string[]): string {
  const named = [...new Set(special.map((c) => (/[\p{Z}\p{C}]/u.test(c) ? 'an invisible space' : c)))]
  if (named.length > 3 || special.some((c) => /[\p{Lo}\p{M}]/u.test(c))) return 'Hindi or other special characters'
  return named.length < 2 ? named.join('') : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`
}

/** How long an SMS is and how many parts it is sent, and charged, in: 160 characters, then 153 a part; with a character outside the SMS alphabet 70, then 67. */
export function smsLength(text: string): SmsLength {
  const written = [...text]
  const special = [...new Set(written.filter((c) => !GSM.has(c) && !GSM_DOUBLE.has(c)))]
  const [one, each] = special.length ? [70, 67] : [160, 153]
  const sizes = written.map((c) => (special.length ? c.length : GSM_DOUBLE.has(c) ? 2 : 1))
  const characters = sizes.reduce((sum, size) => sum + size, 0)
  if (characters <= one) return { characters, parts: characters ? 1 : 0, room: one, special }
  // A character of two is never divided between two parts.
  let parts = 1
  let inPart = 0
  for (const size of sizes) {
    if (inPart + size > each) {
      parts += 1
      inPart = 0
    }
    inPart += size
  }
  return { characters, parts, room: parts * each, special }
}
