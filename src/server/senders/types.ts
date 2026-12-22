import type { MessageChannel, MessageProblem } from '@/lib/admin-messages'

/*
 * How messages leave the shop: one sender for each channel that has a service (./index.ts), behind the
 * same interface, as payments have their providers (src/server/payments/types.ts). A sender only hands
 * a message to its service and says what came of it; when to send, when to try again and when to give up
 * are src/server/send-messages.ts's.
 */

/** A message ready to leave: the customer's words, who they come from and where a reply goes. */
export interface OutgoingMessage {
  /**
   * The key the service is given with the message. While it is not known whether the service took it (no
   * answer, a broken connection), the next try carries the same key, so the customer has it once.
   */
  key: string
  /** An email address, or a mobile number in E.164 ("+919820041873"). */
  to: string
  /** Emails only. */
  subject: string | null
  text: string
  /** Emails only: the same words laid out (src/lib/email-html.ts). */
  html: string | null
  /** Emails only: the store's name and the address the email comes from. */
  from: { name: string; address: string }
  /** Emails only: customer care's address. */
  replyTo: string
}

export type SendOutcome =
  /** The service has taken the message, with its reference when it gave one. */
  | { ok: true; reference: string | null }
  | {
      ok: false
      problem: MessageProblem
      /** What the service answered, for staff. Never a key. */
      detail: string | null
      /** The service asked for this long a wait before the next try. */
      waitSeconds?: number
      /** Refused only because messages came faster than the service takes them: it may go after a pause of `waitSeconds`. */
      tooFast?: boolean
    }

export interface MessageSender {
  /** "Resend", as the office names the service. */
  readonly service: string
  readonly channel: MessageChannel
  /** Hands one message to the service. Never throws: a broken connection is an outcome too. */
  send(message: OutgoingMessage): Promise<SendOutcome>
}
