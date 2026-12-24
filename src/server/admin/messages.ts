import 'server-only'

import { and, count, desc, eq, gt, ilike, inArray, isNotNull, isNull, ne, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { SECRET_TEMPLATES, bodyForStaff, countLabel } from '@/lib/admin-format'
import { likePattern } from '@/lib/admin-orders'
import { CHANNEL_LABELS, MESSAGE_PROBLEMS, messageState, recipientLabel, type MessageChannel, type MessageProblem, type MessageState } from '@/lib/admin-messages'
import { pageWindow } from '@/lib/admin-query'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { messageSender } from '@/lib/site/messages'
import { NO_LINKS, NO_LINKS_IN_MESSAGES, writtenAsLink } from '@/lib/written-links'
import { db } from '../db/client'
import { complaints, orders, outbox, returns, users } from '../db/schema'
import { emailFrom } from '../email-look'
import { sendWritten, writeTestEmail } from '../messages'
import { transactOnce } from '../once'
import { sendAfterResponse, sendDueMessages, sendMessageNow } from '../send-messages'
import { senderFor, type SendOutcome } from '../senders'
import { getMessageSettings, getSettings } from '../site'
import { recordAction } from './audit'
import { getCustomer } from './customers'
import { can } from './permissions'
import type { Actor } from './refunds'
import { refusalFor } from './session'

/*
 * The outbox in the office (ADMIN.md, screen 8): every message written to customers, newest first,
 * with its words and where it stands (sent, waiting, failed, not sent), and which services send them.
 * Staff can send a message again, and write an email to a customer themselves. A customer's one-time
 * sign-in code is never shown (bodyForStaff) nor sent again, and those messages are never matched by a
 * search of the text, so a code cannot be found by guessing.
 */

export const MESSAGE_PAGE_SIZE = 50
export const MESSAGE_CHANNELS = outbox.channel.enumValues

export interface MessageFilter {
  /** A mobile number or email address, an order or return number, or words in the message. */
  q?: string
  channel?: MessageChannel
  template?: string
  state?: MessageState
  page?: number
  pageSize?: number
}

export interface MessageRow {
  id: string
  channel: MessageChannel
  recipient: string
  template: string
  subject: string | null
  /** As staff may read it: sign-in codes hidden. */
  body: string
  createdAt: Date
  sentAt: Date | null
  state: MessageState
  /** Why it did not go, in the office's words, and what the service answered. */
  problem: string | null
  problemDetail: string | null
  /** Staff may send it, or send it again: a service carries its channel, and it is not a sign-in code. */
  canSend: boolean
}

function rowOf(m: typeof outbox.$inferSelect): MessageRow {
  const state = messageState(m)
  return {
    id: m.id,
    channel: m.channel,
    recipient: m.recipient,
    template: m.template,
    subject: m.subject,
    body: bodyForStaff(m.template, m.body),
    createdAt: m.createdAt,
    sentAt: m.sentAt,
    state,
    problem: state !== 'sent' && m.problem ? problemWords(m.problem) : null,
    problemDetail: state !== 'sent' && m.problem ? replyWorthReading(m.problem, m.problemDetail) : null,
    canSend: senderFor(m.channel) !== null && !SECRET_TEMPLATES.has(m.template),
  }
}

const problemWords = (problem: MessageProblem) => MESSAGE_PROBLEMS[problem] ?? MESSAGE_PROBLEMS.refused

/** The provider's own words, where they say more than ours: which domain is not verified, what it refused in the message. */
const replyWorthReading = (problem: MessageProblem, reply: string | null) => (problem === 'setup' || problem === 'refused' ? reply : null)

function conditions(filter: MessageFilter): SQL | undefined {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    const digits = q.replace(/\D/g, '')
    const match: SQL[] = [ilike(outbox.recipient, likePattern(q))]
    // "98200 41873" finds +919820041873.
    if (digits.length >= 4 && /^[\d\s+()-]+$/.test(q)) match.push(ilike(outbox.recipient, likePattern(digits.length > 10 ? digits.slice(-10) : digits)))
    // The words of a message, but never a sign-in code's.
    match.push(and(notInArray(outbox.template, [...SECRET_TEMPLATES]), or(ilike(outbox.body, likePattern(q)), ilike(outbox.subject, likePattern(q))))!)
    where.push(or(...match)!)
  }
  if (filter.channel) where.push(eq(outbox.channel, filter.channel))
  if (filter.template) where.push(eq(outbox.template, filter.template))
  if (filter.state) where.push(inState(filter.state))
  return where.length ? and(...where) : undefined
}

/** The rows `messageState` puts in a state. */
function inState(state: MessageState): SQL {
  switch (state) {
    case 'sent':
      return isNotNull(outbox.sentAt)
    case 'failed':
      return isNotNull(outbox.failedAt)
    case 'waiting':
      return isNotNull(outbox.nextAttemptAt)
    case 'unsent':
      return and(isNull(outbox.sentAt), isNull(outbox.failedAt), isNull(outbox.nextAttemptAt))!
  }
}

/** One page of the outbox, newest first, and how many messages match. */
export async function listMessages(filter: MessageFilter = {}): Promise<{ rows: MessageRow[]; total: number }> {
  const where = conditions(filter)
  const { offset, limit } = pageWindow(filter.page ?? 1, filter.pageSize ?? MESSAGE_PAGE_SIZE)
  const [rows, [counted]] = await Promise.all([
    db.select().from(outbox).where(where).orderBy(desc(outbox.createdAt), desc(outbox.id)).offset(offset).limit(limit),
    db.select({ total: count() }).from(outbox).where(where),
  ])
  return { rows: rows.map(rowOf), total: counted?.total ?? 0 }
}

/** The templates that have been sent at least once, for the filter. */
export async function sentTemplates(): Promise<string[]> {
  const rows = await db.selectDistinct({ template: outbox.template }).from(outbox)
  return rows.map((r) => r.template).sort()
}

/** The mobile numbers of the customers with these email addresses, on their account or their latest order. */
export async function mobilesOf(emails: readonly string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(emails.map((e) => e.toLowerCase()))]
  if (!wanted.length) return new Map()
  const [accounts, placed] = await Promise.all([
    db.select({ email: sql<string>`lower(${users.email})`, mobile: users.mobile }).from(users).where(inArray(sql`lower(${users.email})`, wanted)),
    db
      .selectDistinctOn([sql`lower(${orders.email})`], { email: sql<string>`lower(${orders.email})`, mobile: orders.mobile })
      .from(orders)
      .where(and(inArray(sql`lower(${orders.email})`, wanted), isNull(orders.customerErasedAt)))
      .orderBy(sql`lower(${orders.email})`, desc(orders.createdAt)),
  ])
  return new Map([...placed, ...accounts].flatMap((c) => (c.mobile ? [[c.email, c.mobile] as const] : [])))
}

/** The messages sent about one order or return (their number in the text) to its customer, newest first. */
export async function messagesAbout(reference: string, recipients: readonly string[], limit = 20): Promise<MessageRow[]> {
  if (!recipients.length) return []
  const rows = await db
    .select()
    .from(outbox)
    .where(
      and(
        inArray(outbox.recipient, [...recipients]),
        notInArray(outbox.template, [...SECRET_TEMPLATES]),
        sql`(${outbox.body} like ${likePattern(reference)} or coalesce(${outbox.subject}, '') like ${likePattern(reference)})`,
      ),
    )
    .orderBy(desc(outbox.createdAt))
    .limit(limit)
  return rows.map(rowOf)
}

/* ───────────────────────── The services that send them ───────────────────────── */

export interface ChannelStatus {
  channel: MessageChannel
  /** The provider that carries it ("Resend"), or null while none does. */
  provider: string | null
  /** Emails: the name and the address they come from, and where a reply goes. */
  name: string | null
  from: string | null
  replyTo: string | null
}

export interface SendingStatus {
  channels: ChannelStatus[]
  /** The messages the provider could not take at their last try, which wait for the next, and why the newest did not go. Not those of an item that is off sale. */
  held: { messages: number; problem: string } | null
}

/** Which channels have a provider, and the messages held up at it. */
export async function sendingStatus(): Promise<SendingStatus> {
  const [settings, messages, [held]] = await Promise.all([
    getSettings(),
    getMessageSettings(),
    db
      .select({ messages: count(), problem: sql<MessageProblem>`(array_agg(${outbox.problem} order by ${outbox.createdAt} desc))[1]` })
      .from(outbox)
      .where(and(inState('waiting'), isNotNull(outbox.problem), ne(outbox.problem, 'off-sale'))),
  ])
  const { name, replyTo } = messageSender(messages, settings)
  const channels = (['email', 'sms', 'whatsapp'] as const).map((channel): ChannelStatus => {
    const provider = senderFor(channel)?.service ?? null
    const email = provider !== null && channel === 'email'
    return { channel, provider, name: email ? name : null, from: email ? emailFrom(settings) : null, replyTo: email ? replyTo : null }
  })
  return { channels, held: held?.messages ? { messages: held.messages, problem: problemWords(held.problem) } : null }
}

/** How long the Overview lists a message that could not be sent. */
export const FAILED_DAYS = 7

/** The messages to customers that could not be sent in the last days, newest first: staff send them again, or call the customer. Not sign-in codes, which have expired. */
export async function failedMessages(limit: number): Promise<{ rows: MessageRow[]; total: number }> {
  const where = and(inState('failed'), gt(outbox.failedAt, sql`now() - make_interval(days => ${FAILED_DAYS})`), notInArray(outbox.template, [...SECRET_TEMPLATES]))
  const [rows, [counted]] = await Promise.all([
    db.select().from(outbox).where(where).orderBy(desc(outbox.failedAt), desc(outbox.id)).limit(limit),
    db.select({ total: count() }).from(outbox).where(where),
  ])
  return { rows: rows.map(rowOf), total: counted?.total ?? 0 }
}

/* ───────────────────────── Sending from the office ───────────────────────── */

/** Pressed twice, or by two people at once: a copy sent this lately is the one that was asked for. */
const JUST_SENT = sql`now() - interval '1 minute'`

/**
 * Sends a message now, at the request of staff: one that failed, is waiting or was never sent goes itself;
 * one that was sent goes again as a copy of its own, so the list shows both. Refused for a sign-in code
 * (it has expired; the customer asks for a new one) and while no service carries its channel.
 */
export async function sendMessageAgain(actor: { id: string }, id: string): Promise<AdminResult> {
  const [message] = /^[0-9a-f-]{36}$/i.test(id) ? await db.select().from(outbox).where(eq(outbox.id, id)) : []
  if (!message) return refused('This message is no longer available.')
  if (SECRET_TEMPLATES.has(message.template)) return refused('A sign-in code cannot be sent again. The customer can request a new code.')
  if (!senderFor(message.channel)) return refused(`${CHANNEL_LABELS[message.channel]} is not connected, so this message cannot be sent.`)

  let sending = message.id
  if (message.sentAt) {
    const { channel, recipient, template, subject, body } = message
    const same = and(eq(outbox.channel, channel), eq(outbox.recipient, recipient), eq(outbox.template, template), eq(outbox.body, body))
    const onItsWay = and(isNull(outbox.sentAt), isNull(outbox.failedAt), gt(outbox.createdAt, JUST_SENT))
    const copy = await db.transaction(async (tx) => {
      // One at a time: a second press waits here, and finds the copy of the first.
      await tx.select({ id: outbox.id }).from(outbox).where(eq(outbox.id, message.id)).for('update')
      const [recent] = await tx.select({ sentAt: outbox.sentAt }).from(outbox).where(and(same, or(gt(outbox.sentAt, JUST_SENT), onItsWay))).limit(1)
      if (recent) return recent
      return (await tx.insert(outbox).values({ channel, recipient, template, subject, body, nextAttemptAt: sql`now()` }).returning({ id: outbox.id }))[0]!
    })
    if (!('id' in copy)) return refused(copy.sentAt ? `This message was sent to ${recipientLabel(recipient)} less than a minute ago.` : 'This message is already being sent.')
    sending = copy.id
  }
  const outcome = (await sendMessageNow(sending)) ?? (await whatCameOf(sending))
  if (!outcome) return refused('This message is already being sent.')
  await recordAction(db, actor, 'message.sent_again', 'message', sending, { template: message.template, channel: message.channel, sent: outcome.ok })
  return answerFor(outcome, message.recipient, 'Message')
}

/** Sends a test email to the member of staff who asks for it, so the owner sees the service working before a customer does. */
export async function sendTestEmail(actor: { id: string; email: string }): Promise<AdminResult> {
  if (!senderFor('email')) return refused('Email is not connected.')
  const id = await writeTestEmail(actor.email)
  const outcome = (await sendMessageNow(id)) ?? (await whatCameOf(id))
  if (!outcome) return { ok: true, message: `Test email on its way to ${actor.email}.` }
  await recordAction(db, actor, 'message.test_sent', 'message', id, { sent: outcome.ok })
  return answerFor(outcome, actor.email, 'Test email')
}

/** What became of a message someone else was sending when staff asked for it (a colleague, the scheduled job); null while they still are. */
async function whatCameOf(id: string): Promise<SendOutcome | null> {
  const [row] = await db.select().from(outbox).where(eq(outbox.id, id))
  if (row?.sentAt) return { ok: true, reference: row.providerRef }
  return row?.problem && !row.claimedUntil ? { ok: false, problem: row.problem, detail: row.problemDetail } : null
}

function answerFor(outcome: SendOutcome, recipient: string, what: string): AdminResult {
  if (outcome.ok) return { ok: true, message: `${what} sent to ${recipientLabel(recipient)}.` }
  const reply = replyWorthReading(outcome.problem, outcome.detail)
  return refused([`${what} not sent.`, problemWords(outcome.problem), reply ? `The provider replied: “${reply}”` : null].filter(Boolean).join(' '))
}

/** Tries every waiting message now, whatever its next try was: for when the trouble at the service is over. What the time of an answer is too short for goes on after it. */
export async function sendWaitingMessages(actor: { id: string }): Promise<AdminResult> {
  const { sent, waiting, trouble } = await sendDueMessages({ now: true, budgetMs: 20_000 })
  if (waiting && !trouble) sendAfterResponse()
  await recordAction(db, actor, 'message.waiting_sent', 'message', 'waiting', { sent, waiting })
  const done = sent ? `${countLabel(sent, 'message')} sent.` : null
  if (trouble) return refused([done, problemWords(trouble), waiting ? `${countLabel(waiting, 'message')} still waiting.` : null].filter(Boolean).join(' '))
  return { ok: true, message: [done ?? 'No messages were waiting.', waiting ? `${countLabel(waiting, 'message')} still waiting.` : null].filter(Boolean).join(' ') }
}

/* ───────────────────────── Written by the office ───────────────────────── */

const writtenSchema = z.object({
  about: z.enum(['order', 'return', 'customer', 'complaint']),
  ref: z.string().trim().min(1).max(60),
  subject: z.string().trim().min(3, 'Enter a subject.').max(120, 'Use 120 characters or fewer.').refine((text) => !writtenAsLink(text), NO_LINKS),
  body: z.string().trim().min(3, 'Enter a message.').max(4000, 'Use 4,000 characters or fewer.').refine((text) => !writtenAsLink(text), NO_LINKS_IN_MESSAGES),
})

/** Where an email about something goes: the address on the order, the account or the complaint, read here and never taken from the form. */
async function addressFor(about: z.output<typeof writtenSchema>['about'], ref: string): Promise<string | null> {
  if (about === 'customer') return (await getCustomer(ref))?.email ?? null
  if (about === 'complaint') return (await db.select({ email: complaints.email }).from(complaints).where(eq(complaints.number, ref)))[0]?.email ?? null
  if (about === 'order') return (await db.select({ email: orders.email }).from(orders).where(and(eq(orders.number, ref), isNull(orders.customerErasedAt))))[0]?.email ?? null
  return (
    (await db.select({ email: orders.email }).from(returns).innerJoin(orders, eq(orders.id, returns.orderId)).where(and(eq(returns.number, ref), isNull(orders.customerErasedAt))))[0]?.email ?? null
  )
}

/** Queues an email in the member of staff's own words (messages.send), signed as every email is. */
export async function writeToCustomer(actor: Actor, raw: unknown): Promise<AdminResult> {
  if (!can(actor.role, 'messages.send')) return refused(refusalFor('messages.send'))
  const parsed = writtenSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { about, ref, body } = parsed.data
  const email = await addressFor(about, ref)
  if (!email) return refused('There is no email address for this customer.')
  // The number in the text is what lists the message on the order's, return's or complaint's page.
  const subject = about === 'customer' || `${parsed.data.subject} ${body}`.includes(ref) ? parsed.data.subject : `${parsed.data.subject} (${ref})`
  return transactOnce(raw, parsed.data, async (tx): Promise<AdminResult> => {
    await sendWritten({ email, subject, body }, tx)
    await recordAction(tx, actor, `${about}.written_to`, about, ref)
    return { ok: true, message: 'Email queued.' }
  })
}
