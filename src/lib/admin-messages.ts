/**
 * The outbox in the office's words (the Messages screen): what each message is, and each channel.
 * Pure: safe anywhere. The templates are the ones src/server/messages.ts writes.
 */

export type MessageChannel = 'sms' | 'whatsapp' | 'email'

export const CHANNEL_LABELS: Record<MessageChannel, string> = {
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: 'Email',
}

/* ───────────────────────── Where a message stands ───────────────────────── */

export const MESSAGE_STATES = ['sent', 'waiting', 'failed', 'unsent'] as const
export type MessageState = (typeof MESSAGE_STATES)[number]

/** The states as the list's filter names them. */
export const MESSAGE_STATE_LABELS: Record<MessageState, string> = {
  sent: 'Sent',
  waiting: 'Waiting to be sent',
  failed: 'Failed',
  unsent: 'Not sent',
}

/**
 * Where a message stands, from its dates: sent; failed, when the service refused it or a day went by;
 * waiting for its first or next try; or not sent, when no service carried its channel as it was
 * written, so it goes only if staff send it.
 */
export function messageState(message: { sentAt: Date | null; failedAt: Date | null; nextAttemptAt: Date | null }): MessageState {
  if (message.sentAt) return 'sent'
  if (message.failedAt) return 'failed'
  return message.nextAttemptAt ? 'waiting' : 'unsent'
}

/** What the button beside a message says: one that has gone, or tried to, goes again. */
export const sendLabel = (state: MessageState): string => (state === 'sent' || state === 'failed' ? 'Send again' : 'Send now')

/** Why a message did not go, as the office says it. */
export const MESSAGE_PROBLEMS = {
  address: 'The address was not accepted. Please check it with the customer.',
  refused: 'The provider did not accept this message.',
  setup: 'The provider did not accept the shop’s account or sending address.',
  quota: 'The provider’s sending limit has been reached.',
  unavailable: 'The provider did not respond.',
  late: 'The message could not be sent in time.',
  'off-sale': 'The item is no longer in the shop.',
} as const
export type MessageProblem = keyof typeof MESSAGE_PROBLEMS

/** Every message the shop and the office send, in the order a customer meets them. */
export const MESSAGE_TEMPLATES = [
  { value: 'sign-in-code', label: 'Sign-in code' },
  { value: 'order-confirmed', label: 'Order confirmed' },
  { value: 'replacement-confirmed', label: 'Replacement confirmed' },
  { value: 'stall-receipt', label: 'Stall receipt' },
  { value: 'order-updated', label: 'Order details updated' },
  { value: 'order-items-changed', label: 'Order items changed' },
  { value: 'order-dispatched', label: 'Order dispatched' },
  { value: 'delivery-date-changed', label: 'New delivery date' },
  { value: 'out-for-delivery', label: 'Out for delivery' },
  { value: 'parcel-changed', label: 'New tracking details' },
  { value: 'delivery-attempted', label: 'Delivery attempted' },
  { value: 'order-sent-again', label: 'Order sent again' },
  { value: 'order-delivered', label: 'Order delivered' },
  { value: 'delivery-corrected', label: 'Delivery corrected' },
  { value: 'order-cancelled', label: 'Order cancelled' },
  { value: 'refund-issued', label: 'Refund issued' },
  { value: 'return-scheduled', label: 'Return booked' },
  { value: 'return-changed', label: 'Return updated' },
  { value: 'return-pickup-changed', label: 'Pickup changed' },
  { value: 'return-sent-by-customer', label: 'Return sent by the customer' },
  { value: 'return-picked-up', label: 'Return picked up' },
  { value: 'return-received', label: 'Return received' },
  { value: 'return-corrected', label: 'Return correction' },
  { value: 'return-new-size-sent', label: 'Exchange dispatched' },
  { value: 'return-sent-back', label: 'Items sent back' },
  { value: 'return-refunded', label: 'Return refunded' },
  { value: 'return-cancelled', label: 'Return cancelled' },
  { value: 'notify-me', label: 'Notify me request' },
  { value: 'back-in-stock', label: 'Back in stock' },
  { value: 'written', label: 'Written by the office' },
  { value: 'mobile-changed', label: 'Mobile number changed' },
  { value: 'email-changed', label: 'Email address changed' },
  { value: 'account-closing', label: 'Account closing notice' },
  { value: 'account-closed', label: 'Personal data deleted' },
  { value: 'complaint-acknowledged', label: 'Complaint acknowledged' },
  { value: 'complaint-answered', label: 'Complaint answered' },
  { value: 'office-order', label: 'Office notice: new order' },
  { value: 'office-return', label: 'Office notice: return booked' },
  { value: 'office-refund', label: 'Office notice: refund due' },
  { value: 'office-sold-out', label: 'Office notice: size sold out' },
  { value: 'test-email', label: 'Test email' },
] as const

/** "Order dispatched" for "order-dispatched"; an unknown template is written out from its name. */
export function templateLabel(template: string): string {
  const known = MESSAGE_TEMPLATES.find((t) => t.value === template)
  if (known) return known.label
  const words = template.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Whether a message of this kind has been written since a step in an order's or a return's history: only
 * then does undoing the step leave something to put right with the customer. A message is written with
 * its step, at the same moment.
 */
export function writtenSince(messages: readonly { template: string; createdAt: Date }[], template: string, step: { createdAt: Date } | undefined): boolean {
  return step !== undefined && messages.some((m) => m.template === template && m.createdAt >= step.createdAt)
}

/** "+919820041873" → "+91 98200 41873"; an email address as it is. */
export function recipientLabel(recipient: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(recipient)
  return m ? `+91 ${m[1]} ${m[2]}` : recipient
}

/** "Order confirmed to +91 98200 41873": a message told apart from the others in a list, for its buttons. */
export const messageName = (message: { template: string; recipient: string }): string => `${templateLabel(message.template)} to ${recipientLabel(message.recipient)}`
