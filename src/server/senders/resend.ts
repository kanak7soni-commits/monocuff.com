import type { MessageProblem } from '@/lib/admin-messages'
import type { MessageSender, OutgoingMessage, SendOutcome } from './types'

/*
 * Emails through Resend, over its HTTPS API (https://resend.com/docs/api-reference/emails/send-email):
 * one POST an email, with the shop's API key. Its answers are read by their status and `name`
 * (https://resend.com/docs/api-reference/errors): what the shop's settings, the plan or a busy service
 * cause is tried again later, what is wrong with the message or its address is not.
 */

export const RESEND_API = 'https://api.resend.com'
/** How long one email may take. Resend answers in well under a second. */
const TIMEOUT_MS = 10_000

export interface ResendOptions {
  apiKey: string
  /** Another address than Resend's, for tests. */
  baseUrl?: string
}

export function resendSender({ apiKey, baseUrl = RESEND_API }: ResendOptions): MessageSender {
  return {
    service: 'Resend',
    channel: 'email',
    async send(message) {
      let response: Response
      try {
        response = await fetch(`${baseUrl.replace(/\/+$/, '')}/emails`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            // Required: a request without one is refused.
            'User-Agent': 'storefront/1.0',
            'Idempotency-Key': message.key,
          },
          body: JSON.stringify(emailOf(message)),
          cache: 'no-store',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
      } catch (error) {
        const slow = error instanceof Error && error.name === 'TimeoutError'
        return { ok: false, problem: 'unavailable', detail: slow ? 'There was no answer within 10 seconds.' : 'The connection failed.' }
      }
      const answer = (await response.json().catch(() => null)) as { id?: unknown; name?: unknown; message?: unknown } | null
      if (response.ok) {
        // Taken only with the service's own answer: a page that something in between shows instead says nothing about the email.
        return typeof answer?.id === 'string' ? { ok: true, reference: answer.id } : { ok: false, problem: 'unavailable', detail: 'The answer was not the provider’s own.' }
      }
      return outcomeOf(response.status, String(answer?.name ?? ''), String(answer?.message ?? ''), response.headers)
    },
  }
}

/** The email as Resend takes it. */
function emailOf(message: OutgoingMessage) {
  return {
    from: `${displayName(message.from.name)} <${message.from.address}>`,
    to: [message.to],
    reply_to: message.replyTo,
    subject: message.subject ?? '',
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
  }
}

/** A name before an address: as it is, or in quotes when it holds a character with a meaning of its own there ("Loom, Thread & Co."). */
export function displayName(name: string): string {
  const plain = name.replace(/[\r\n<>]+/g, ' ').replace(/\s+/g, ' ').trim()
  return /^[\p{L}\p{N} &'’._-]*$/u.test(plain) ? plain : `"${plain.replace(/["\\]/g, '\\$&')}"`
}

/** What a refusal means for the message. */
function outcomeOf(status: number, name: string, message: string, headers: Headers): SendOutcome {
  // Asked twice with the same key and other words: the first request, whose answer was lost, was taken.
  if (name === 'invalid_idempotent_request') return { ok: true, reference: null }
  const wait = Number(headers.get('retry-after'))
  const problem = problemOf(status, name, message)
  return {
    ok: false,
    problem,
    detail: message.replace(/\s+/g, ' ').trim().slice(0, 300) || `The service answered with status ${status}.`,
    ...(Number.isFinite(wait) && wait > 0 ? { waitSeconds: wait } : {}),
    ...(status === 429 && problem === 'unavailable' ? { tooFast: true } : {}),
  }
}

function problemOf(status: number, name: string, message: string): MessageProblem {
  if (name === 'daily_quota_exceeded' || name === 'monthly_quota_exceeded') return 'quota'
  // Too many at once, a key still in use, or trouble at the service.
  if (status === 429 || status === 409 || status >= 500) return 'unavailable'
  // The key, or the address emails are sent from, whose domain has to be verified with the service.
  if (status === 401 || status === 403 || status === 404 || status === 405) return 'setup'
  if (/api key/i.test(message) || /[`'"]?\bfrom\b[`'"]? (field|address)/i.test(message)) return 'setup'
  if (/[`'"]?\bto\b[`'"]? (field|address)/i.test(message) || /recipient/i.test(message)) return 'address'
  return 'refused'
}
