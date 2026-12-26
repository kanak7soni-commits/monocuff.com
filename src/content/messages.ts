/**
 * The starting words of every message to a customer: what the shop writes until the owner changes the
 * words in the office (Messages, Wording), and again after "Use the original wording". Plain text, with
 * the details of each message by name in double braces ({{orderNumber}}); src/lib/site/messages.ts says
 * which details each may hold and how a text is put together (a sentence, or words in brackets, with a
 * detail that does not apply is left out), src/server/message-details.ts what they say.
 *
 * Wording follows Stitchford's standard (design/brand/voice.md, design/STITCHFORD.md §2.5,
 * design/DESIGN.md §13), as an established retailer writes to its customers: the news in the first
 * sentence, then the facts they need (number, amount, date, tracking number), what happens next and how
 * to reach customer care. No marketing in service messages, and "item" rather than "shirt", so the words
 * hold for every product. Each message names the shop; an email also ends with the closing words
 * (`MESSAGE_ENDS`), while an SMS or WhatsApp message stays short.
 *
 * What a kind says follows this file for every shop that has not changed it, so a correction here
 * reaches them all with the next deployment.
 */

export interface MessageWords {
  subject: string
  email: string
  /** For SMS and WhatsApp; left out for a message that goes by email only. */
  mobile?: string
}

/** How a text message offers help; an email has its closing words instead. */
const CARE = 'If you have any questions, please {{callUs}}.'

/** The same text for both, the one for the mobile number ending with how to reach customer care. */
const both = (subject: string, text: string): MessageWords => ({ subject, email: text, mobile: text })
const bothWithCare = (subject: string, text: string): MessageWords => ({ subject, email: text, mobile: `${text} ${CARE}` })

const CONFIRMED = 'Thank you, {{firstName}}. Your {{storeName}} order {{orderNumber}} is confirmed and will arrive on {{deliveryDate}}. {{totalSentence}}'
const TRACKING_FOLLOWS = 'We will send your tracking number as soon as {{usualCourier}} collects your parcel.'
const PAID_AT_STALL = 'Thank you for shopping with {{storeName}}, {{firstName}}. Your order number is {{orderNumber}}, and we have received {{total}} {{paidBy}}.'
const NOTIFY = 'Thank you for your request. We will notify you when {{item}} is back in stock at {{storeName}}.'
const IN_STOCK = '{{item}} is back in stock at {{storeName}}. You can now order it at {{productLink}}'
const NOT_ME = 'If you did not request this, please contact us immediately.'
const DATA_DELETED = 'personal data has been deleted. We keep only the records of your orders, payments, invoices and returns, and any complaints, as required by law.'
/** The same within the length of one SMS. */
const DATA_DELETED_SMS = 'personal data has been deleted. By law, we keep only order, payment, invoice, return and complaint records.'
const COMPLAINT = 'We have received your complaint to {{storeName}}. Your reference number is {{complaintNumber}}. We will answer it by {{answerDate}}.'
/** A refund's message: where the money goes and by when, or that it was paid in cash, then what else there is to say of it. */
const ORDER_REFUNDED = 'We have refunded {{refundAmount}} for your {{storeName}} order {{orderNumber}}'
const RETURN_REFUNDED = 'We have refunded {{refundAmount}} for your {{storeName}} return {{returnNumber}} (order {{orderNumber}})'
const TO_ACCOUNT = 'to {{refundTo}}. It should reach you by {{refundDate}}.'
const REFUND_REST =
  'The refund is lower than the price of the items for this reason: {{lowerReason}}. We have also reimbursed your courier charge of {{courierCharge}} separately.'

export const MESSAGE_WORDS = {
  'sign-in-code': {
    subject: 'Your {{storeName}} sign-in code',
    email:
      'Your sign-in code is {{code}}.\n\nEnter it on the sign-in page within 10 minutes. Please do not share it with anyone: we will never ask you for this code.\n\nIf you did not request a code, you can ignore this email.',
    // The code first, so a phone can offer to fill it in.
    mobile: '{{code}} is your {{storeName}} sign-in code. It expires in 10 minutes. Do not share it with anyone.',
  },

  /* ───────────────────────── Orders ───────────────────────── */

  'order-confirmed': {
    subject: 'Your order {{orderNumber}} is confirmed',
    // The summary names the discount, which a text for the mobile number says in a sentence.
    email: `${CONFIRMED} ${TRACKING_FOLLOWS}\n\n{{orderSummary}}\n\n{{howToReturn}}`,
    mobile: `${CONFIRMED} A discount of {{discount}} has been applied ({{discountName}}). ${TRACKING_FOLLOWS}`,
  },
  'replacement-confirmed': both(
    'A replacement for your order {{replacedOrder}}',
    '{{firstName}}, we are sending you a replacement for your {{storeName}} order {{replacedOrder}}, free of charge. Its order number is {{orderNumber}}, and it will arrive on {{deliveryDate}}. We will send your tracking number as soon as {{usualCourier}} collects your parcel.',
  ),
  'stall-receipt': { subject: 'Your receipt for order {{orderNumber}}', email: `${PAID_AT_STALL}\n\n{{howToReturn}}\n\n{{invoiceSentence}}\n\n{{invoice}}`, mobile: `${PAID_AT_STALL} ${CARE}` },
  'order-updated': bothWithCare('Your order {{orderNumber}} has been updated', 'Your {{storeName}} order {{orderNumber}} has been updated. {{changes}}'),
  'order-items-changed': bothWithCare('Your order {{orderNumber}} has been changed', 'Your {{storeName}} order {{orderNumber}} has been changed. {{changes}} {{newTotalSentence}}'),
  'order-cancelled': bothWithCare('Your order {{orderNumber}} has been cancelled', 'Your {{storeName}} order {{orderNumber}} has been cancelled at your request. {{refundSentence}}'),
  'order-cancelled-by-shop': bothWithCare(
    'Your order {{orderNumber}} has been cancelled',
    'We are sorry, but we have had to cancel your {{storeName}} order {{orderNumber}} {{cancelReason}}. {{refundSentence}}',
  ),

  /* ───────────────────────── Delivery ───────────────────────── */

  'order-dispatched': {
    subject: 'Your order {{orderNumber}} is on its way',
    email:
      'Your {{storeName}} order {{orderNumber}} has been dispatched with {{courier}}. {{arrivalSentence}} Your tracking number (AWB) is {{trackingNumber}}.\n\nTo track your order, visit {{trackingPage}} and enter your order number and mobile number. You can also track it with {{courierPage}}\n\n{{deliveryCodeSentence}}\n\n{{invoiceSentence}}\n\n{{invoice}}',
    mobile: 'Your {{storeName}} order {{orderNumber}} has been dispatched with {{courier}} (AWB {{trackingNumber}}). {{arrivalSentence}} {{deliveryCodeSentence}} Track your order at {{trackingLink}}',
  },
  'delivery-date-changed': both(
    'New delivery date for your order {{orderNumber}}',
    'We are sorry, but your {{storeName}} order {{orderNumber}} has been delayed. It will now arrive on {{deliveryDate}} instead of {{previousDate}}. Track your order at {{trackingPage}}',
  ),
  'delivery-date-earlier': both(
    'New delivery date for your order {{orderNumber}}',
    'Your {{storeName}} order {{orderNumber}} will arrive earlier than expected, on {{deliveryDate}} instead of {{previousDate}}. Track your order at {{trackingPage}}',
  ),
  'out-for-delivery': {
    subject: 'Your order {{orderNumber}} is out for delivery',
    email: 'Your {{storeName}} order {{orderNumber}} is out for delivery today with {{courier}} (AWB {{trackingNumber}}). {{cashSentence}} {{deliveryCodeSentence}} Track your order at {{trackingLink}}',
    mobile: 'Your {{storeName}} order {{orderNumber}} is out for delivery today with {{courier}}. {{cashSentence}} {{deliveryCodeSentence}}',
  },
  'parcel-changed': both(
    'New tracking details for your order {{orderNumber}}',
    'The tracking details of your {{storeName}} order {{orderNumber}} have changed. Your parcel is with {{courier}} (AWB {{trackingNumber}}). Track your order at {{trackingLink}}',
  ),
  'delivery-attempted': bothWithCare('We could not deliver your order {{orderNumber}}', 'The courier could not deliver your {{storeName}} order {{orderNumber}}: {{attemptReason}}. {{nextStep}}'),
  'order-sent-again': both(
    'We are sending your order {{orderNumber}} again',
    'We are sorry, but the courier has lost the parcel for your {{storeName}} order {{orderNumber}}. We are sending your items again at no extra cost, and they will arrive on {{deliveryDate}}. We will send your new tracking number as soon as the courier collects your parcel.',
  ),
  'order-delivered': both('Your order {{orderNumber}} has been delivered', 'Your {{storeName}} order {{orderNumber}} was delivered on {{deliveredOn}}. {{howToReturn}} {{returnRequestSentence}}'),
  'delivery-corrected': both(
    'A correction about your order {{orderNumber}}',
    'We are sorry, but our message that your {{storeName}} order {{orderNumber}} had been delivered was incorrect. {{nextStep}} Track your order at {{trackingPage}}',
  ),

  /* ───────────────────────── Returns and refunds ───────────────────────── */

  'refund-issued': bothWithCare('Your refund for order {{orderNumber}} has been issued', `${ORDER_REFUNDED} ${TO_ACCOUNT} ${REFUND_REST}`),
  'refund-issued-in-cash': bothWithCare('Your refund for order {{orderNumber}} has been issued', `${ORDER_REFUNDED} in cash.`),
  'return-scheduled': both(
    'Your {{returnKind}} {{returnNumber}} is booked',
    'Your {{storeName}} {{returnKind}} {{returnNumber}} is booked. {{handoverSentence}} {{newSizeSentence}} We will check the items within {{checkTime}} of receiving them, and then issue your refund.',
  ),
  'return-changed': bothWithCare('Your {{returnKind}} {{returnNumber}} has been updated', 'Your {{storeName}} {{returnKind}} {{returnNumber}} has been updated. {{changes}} {{refundSentence}}'),
  'return-pickup-changed': bothWithCare(
    'The pickup for your {{returnKind}} {{returnNumber}} has been changed',
    'The pickup for your {{storeName}} {{returnKind}} {{returnNumber}} has been changed. The courier will collect your parcel on {{pickupDate}}, {{pickupHours}}, from {{pickupAddress}}.',
  ),
  'return-pickup-booked': bothWithCare(
    'The pickup for your {{returnKind}} {{returnNumber}} has been booked',
    'The pickup for your {{storeName}} {{returnKind}} {{returnNumber}} has been booked. The courier will collect your parcel on {{pickupDate}}, {{pickupHours}}, from {{pickupAddress}}.',
  ),
  'return-to-send': bothWithCare(
    'Your {{returnKind}} {{returnNumber}}: where to send your parcel',
    'The pickup for your {{storeName}} {{returnKind}} {{returnNumber}} has been cancelled, as you will send the parcel yourself. Please send your parcel by tracked courier to {{returnAddress}}, with the return number inside the parcel. {{courierChargeSentence}}',
  ),
  'return-sent-by-customer': bothWithCare(
    'Your {{returnKind}} {{returnNumber}}: your parcel is on its way to us',
    'Thank you for sending your {{storeName}} {{returnKind}} {{returnNumber}}. Your parcel is on its way to us with {{courier}} (AWB {{trackingNumber}}). We will check the items within {{checkTime}} of receiving them.',
  ),
  'return-picked-up': both(
    'We have collected your {{returnKind}} {{returnNumber}}',
    'We have collected your {{storeName}} {{returnKind}} {{returnNumber}} {{andDelivered}}. {{newSizeSentence}} {{refundSentence}}',
  ),
  'exchange-completed': both('Your exchange {{returnNumber}} is complete', 'Your {{storeName}} exchange {{returnNumber}} is complete. We have collected your parcel {{andDelivered}}.'),
  'return-received': both(
    'We have received your return {{returnNumber}}',
    'We have received your {{storeName}} return {{returnNumber}} and will check the items within {{checkTime}}. We will then refund {{refundAmount}} to {{refundTo}} and notify you when the refund has been issued. {{newSizeSentence}}',
  ),
  'exchange-received': both(
    'We have received your {{returnKind}} {{returnNumber}}',
    'We have received the parcel for your {{storeName}} {{returnKind}} {{returnNumber}}. {{nextStep}} Thank you for shopping with us.',
  ),
  'return-not-accepted': bothWithCare(
    'We have received your {{returnKind}} {{returnNumber}}',
    'We have received and checked your {{storeName}} {{returnKind}} {{returnNumber}}. {{notAccepted}} {{refundSentence}} {{newSizeSentence}}',
  ),
  'return-corrected': bothWithCare(
    'A correction about your {{returnKind}} {{returnNumber}}',
    'We are sorry, but our message that we had received your {{storeName}} {{returnKind}} {{returnNumber}} was incorrect. Your parcel has not reached us yet. We will check the items within {{checkTime}} of receiving them.',
  ),
  'return-new-size-sent': bothWithCare(
    'Your {{newSizeHas}} been dispatched',
    'We have dispatched {{newSizes}} for your {{storeName}} {{returnKind}} {{returnNumber}} with {{courier}} (AWB {{trackingNumber}}). You can track the parcel at {{courierLink}}',
  ),
  'return-sent-back': bothWithCare(
    'Items from your {{returnKind}} {{returnNumber}} are on their way back to you',
    'We have sent {{item}} from your {{storeName}} {{returnKind}} {{returnNumber}} back to you with {{courier}} (AWB {{trackingNumber}}). You can track the parcel at {{courierLink}}',
  ),
  'return-refunded': bothWithCare('Your refund for return {{returnNumber}} has been issued', `${RETURN_REFUNDED} ${TO_ACCOUNT} ${REFUND_REST}`),
  'return-refunded-in-cash': bothWithCare('Your refund for return {{returnNumber}} has been issued', `${RETURN_REFUNDED} in cash. ${REFUND_REST}`),
  'return-cancelled': bothWithCare(
    'Your {{returnKind}} {{returnNumber}} has been cancelled',
    'Your {{storeName}} {{returnKind}} {{returnNumber}} {{andPickupHave}} been cancelled at your request. {{returnWindowSentence}}',
  ),
  'return-cancelled-by-shop': bothWithCare(
    'Your {{returnKind}} {{returnNumber}} has been cancelled',
    'We are sorry, but we have had to cancel your {{storeName}} {{returnKind}} {{returnNumber}} {{andPickup}}. {{returnWindowSentence}}',
  ),

  /* ───────────────────────── Back in stock ───────────────────────── */

  'notify-me': both('Your back-in-stock request for {{item}}', NOTIFY),
  'back-in-stock': {
    subject: '{{item}} is back in stock',
    email: `${IN_STOCK}\n\nYou are receiving this email because you asked to be notified when this item is back in stock.`,
    mobile: IN_STOCK,
  },

  /* ───────────────────────── Accounts ───────────────────────── */

  'mobile-changed': {
    subject: 'Your mobile number has been changed',
    email: `The mobile number for your {{storeName}} account has been changed to one ending {{mobileEnding}}. You have been signed out on all devices.\n\n${NOT_ME}`,
    mobile: 'The mobile number for your {{storeName}} account has been changed to one ending {{mobileEnding}}. If you did not request this, please {{callUs}}.',
  },
  'mobile-added': {
    subject: 'A mobile number has been added to your account',
    email: `A mobile number ending {{mobileEnding}} has been added to your {{storeName}} account. You have been signed out on all devices.\n\n${NOT_ME}`,
    mobile: 'This is now the mobile number for your {{storeName}} account. Please use it to sign in. If you did not request this, please {{callUs}}.',
  },
  'email-changed': {
    subject: 'Your email address has been changed',
    email: `The email address for your {{storeName}} account has been changed, and this address is no longer used for it.\n\n${NOT_ME}`,
  },
  'email-added': { subject: 'New email address for your {{storeName}} account', email: 'This is now the email address for your {{storeName}} account. {{signInSentence}}' },
  'account-closing': both(
    'Your {{storeName}} account will be closed',
    'You have not used your {{storeName}} account for {{unusedYears}}. It will be closed, and your personal data deleted, {{noticeTime}} after this message. To keep your account, please sign in at {{signInPage}}',
  ),
  'account-closed': {
    subject: 'Your personal data has been deleted',
    email: `Your {{storeName}} account has been closed and your ${DATA_DELETED}`,
    mobile: `Your {{storeName}} account has been closed and your ${DATA_DELETED_SMS}`,
  },
  'data-deleted': { subject: 'Your personal data has been deleted', email: `Your ${DATA_DELETED}`, mobile: `{{storeName}}: Your ${DATA_DELETED_SMS}` },

  /* ───────────────────────── Complaints ───────────────────────── */

  'complaint-acknowledged': {
    subject: 'We have received your complaint {{complaintNumber}}',
    email: `${COMPLAINT} To check its status, please contact us and quote this number.\n\nYour complaint, as we recorded it:\n{{complaint}}`,
    mobile: `${COMPLAINT} ${CARE}`,
  },
  'complaint-answered': {
    subject: 'Our answer to your complaint {{complaintNumber}}',
    email: 'Our answer to your complaint {{complaintNumber}}:\n\n{{answer}}\n\nIf you are not satisfied, you may contact the National Consumer Helpline on 1915.',
    mobile: `{{storeName}}, complaint {{complaintNumber}}: {{answer}} ${CARE}`,
  },
} as const satisfies Record<string, MessageWords>

/** What every email ends with: the closing words, how to reach customer care and who wrote it; then the line at its foot, the seller and where it is. */
export const MESSAGE_ENDS = {
  signOff: 'If you have any questions, please {{callUs}} ({{careHours}}) or email {{careEmail}}.\n\n{{storeName}} customer care',
  footer: '{{legalName}}, {{registeredOffice}}',
} as const
