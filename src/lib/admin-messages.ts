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

/** Every message the shop and the office send, in the order a customer meets them. */
export const MESSAGE_TEMPLATES = [
  { value: 'sign-in-code', label: 'Sign-in code' },
  { value: 'order-confirmed', label: 'Order confirmed' },
  { value: 'order-dispatched', label: 'Order on its way' },
  { value: 'delivery-date-changed', label: 'New delivery date' },
  { value: 'out-for-delivery', label: 'Out for delivery' },
  { value: 'order-delivered', label: 'Order delivered' },
  { value: 'order-cancelled', label: 'Order cancelled' },
  { value: 'refund-issued', label: 'Refund on its way' },
  { value: 'return-scheduled', label: 'Return booked' },
  { value: 'return-picked-up', label: 'Return picked up' },
  { value: 'return-received', label: 'Return received' },
  { value: 'return-refunded', label: 'Return refunded' },
  { value: 'return-cancelled', label: 'Return cancelled' },
  { value: 'notify-me', label: 'Notify me request' },
  { value: 'back-in-stock', label: 'Back in stock' },
] as const

/** "Order on its way" for "order-dispatched"; an unknown template is written out from its name. */
export function templateLabel(template: string): string {
  const known = MESSAGE_TEMPLATES.find((t) => t.value === template)
  if (known) return known.label
  const words = template.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** "+919820041873" → "+91 98200 41873"; an email address as it is. */
export function recipientLabel(recipient: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(recipient)
  return m ? `+91 ${m[1]} ${m[2]}` : recipient
}
