import 'server-only'

import type { MessageChannel } from '@/lib/admin-messages'
import { env } from '../env'
import { resendSender } from './resend'
import type { MessageSender } from './types'

/*
 * The services that carry the shop's messages, by channel. Email has one when MESSAGE_PROVIDER names it
 * (src/server/env.ts); SMS and WhatsApp have none yet: India's operators carry an SMS only for a sender
 * and words registered with them (DLT), and WhatsApp only templates it has approved, so each needs an
 * account of the store's own. To connect one, write its sender beside resend.ts and add it here.
 */

export type Senders = Partial<Record<MessageChannel, MessageSender>>

const SENDERS: Senders = env.MESSAGE_PROVIDER === 'resend' ? { email: resendSender({ apiKey: env.RESEND_API_KEY!, baseUrl: env.RESEND_API_URL }) } : {}

/** The sender of a channel, or null while no service carries it: its messages are then only kept in the office. */
export function senderFor(channel: MessageChannel, senders: Senders = SENDERS): MessageSender | null {
  return senders[channel] ?? null
}

/** The channels messages are sent by. */
export function connectedChannels(senders: Senders = SENDERS): MessageChannel[] {
  return (Object.keys(senders) as MessageChannel[]).filter((channel) => senders[channel])
}

/**
 * Whether the shop may tell a customer to look for a message there ("We have sent a code to your mobile
 * number"): the channel has a service, or none has and the shop is still being tried out, where every
 * message is only written.
 */
export function reaches(channel: MessageChannel, senders: Senders = SENDERS): boolean {
  return senderFor(channel, senders) !== null || !connectedChannels(senders).length
}

export type { MessageSender, OutgoingMessage, SendOutcome } from './types'
