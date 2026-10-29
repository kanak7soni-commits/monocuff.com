import 'server-only'

import { and, count, desc, eq, ilike, inArray, isNotNull, isNull, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { SECRET_TEMPLATES, bodyForStaff } from '@/lib/admin-format'
import { likePattern } from '@/lib/admin-orders'
import type { MessageChannel } from '@/lib/admin-messages'
import { pageWindow } from '@/lib/admin-query'
import { db } from '../db/client'
import { outbox } from '../db/schema'

/*
 * The outbox in the office (ADMIN.md, screen 8): every message written to customers, newest
 * first, with its body, so staff can see what a customer was sent while no SMS, WhatsApp or email
 * provider is connected. Read-only. A customer's one-time sign-in code is never shown (bodyForStaff),
 * and those messages are never matched by a search of the text, so a code cannot be found by guessing.
 */

export const MESSAGE_PAGE_SIZE = 50
export const MESSAGE_CHANNELS = outbox.channel.enumValues
export const MESSAGE_STATES = ['waiting', 'sent'] as const
export type MessageState = (typeof MESSAGE_STATES)[number]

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
}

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
  if (filter.state === 'sent') where.push(isNotNull(outbox.sentAt))
  if (filter.state === 'waiting') where.push(isNull(outbox.sentAt))
  return where.length ? and(...where) : undefined
}

/** One page of the outbox, newest first, and how many messages match. */
export async function listMessages(filter: MessageFilter = {}): Promise<{ rows: MessageRow[]; total: number }> {
  const where = conditions(filter)
  const { offset, limit } = pageWindow(filter.page ?? 1, filter.pageSize ?? MESSAGE_PAGE_SIZE)
  const [rows, [counted]] = await Promise.all([
    db.select().from(outbox).where(where).orderBy(desc(outbox.createdAt), desc(outbox.id)).offset(offset).limit(limit),
    db.select({ total: count() }).from(outbox).where(where),
  ])
  return {
    rows: rows.map((m) => ({
      id: m.id,
      channel: m.channel,
      recipient: m.recipient,
      template: m.template,
      subject: m.subject,
      body: bodyForStaff(m.template, m.body),
      createdAt: m.createdAt,
      sentAt: m.sentAt,
    })),
    total: counted?.total ?? 0,
  }
}

/** The templates that have been sent at least once, for the filter. */
export async function sentTemplates(): Promise<string[]> {
  const rows = await db.selectDistinct({ template: outbox.template }).from(outbox)
  return rows.map((r) => r.template).sort()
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
  return rows.map((m) => ({
    id: m.id,
    channel: m.channel,
    recipient: m.recipient,
    template: m.template,
    subject: m.subject,
    body: bodyForStaff(m.template, m.body),
    createdAt: m.createdAt,
    sentAt: m.sentAt,
  }))
}
