import 'server-only'

import { and, count, desc, eq, gte, ilike, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { CONSENT_WAYS, maskedEmail, type SubscriberRow, type SubscriberState } from '@/lib/admin-newsletter'
import { istDayStart } from '@/lib/admin-orders'
import { pageWindow } from '@/lib/admin-query'
import { addDays } from '@/lib/dates'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { db } from '../db/client'
import { newsletterSubscribers } from '../db/schema'
import { leaveNewsletter, subscribe, withdrawFromAccounts } from '../newsletter'
import { recordAction } from './audit'
import { can } from './permissions'
import type { Actor } from './refunds'
import { refusalFor } from './session'

/*
 * Shop, Newsletter: who receives the newsletter (signed up in the footer, at checkout or in their
 * account), found by email address and the day they signed up, downloaded as a spreadsheet for the
 * mailing service, added with how the person agreed, marked as left (the date is kept, as the proof),
 * and removed one at a time when someone asks (newsletter.manage: owners and managers). Removing deletes the address; the audit log keeps it masked ("pr•••@example.in").
 */

export const SUBSCRIBER_PAGE_SIZE = 50

export interface SubscriberFilter {
  /** Part of an email address. */
  q?: string
  /** Signed up on or after this day in India ("2026-10-01"). */
  from?: string
  /** Signed up on or before this day in India. */
  to?: string
  state?: SubscriberState
  page?: number
}

function conditions(filter: SubscriberFilter): SQL | undefined {
  const where: SQL[] = []
  const q = filter.q?.trim().toLowerCase().slice(0, 254)
  if (q) where.push(ilike(newsletterSubscribers.email, `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`))
  const from = istDayStart(filter.from)
  const to = istDayStart(filter.to)
  if (from) where.push(gte(newsletterSubscribers.consentAt, from))
  if (to) where.push(lt(newsletterSubscribers.consentAt, addDays(to, 1)))
  const state = filter.state ?? 'subscribed'
  if (state === 'subscribed') where.push(isNull(newsletterSubscribers.unsubscribedAt))
  if (state === 'left') where.push(isNotNull(newsletterSubscribers.unsubscribedAt))
  return where.length ? and(...where) : undefined
}

/** One page of subscribers, newest first, and how many match. */
export async function listSubscribers(filter: SubscriberFilter = {}): Promise<{ rows: SubscriberRow[]; total: number }> {
  const where = conditions(filter)
  const { offset, limit } = pageWindow(filter.page ?? 1, SUBSCRIBER_PAGE_SIZE)
  const [rows, [totals]] = await Promise.all([
    db.select().from(newsletterSubscribers).where(where).orderBy(desc(newsletterSubscribers.consentAt), newsletterSubscribers.email).limit(limit).offset(offset),
    db.select({ total: count() }).from(newsletterSubscribers).where(where),
  ])
  return { rows, total: totals?.total ?? 0 }
}

/** How many receive the newsletter, how many have left it, and how many signed up in the last 30 days. */
export async function subscriberCounts(now: Date = new Date()): Promise<{ subscribed: number; left: number; recent: number }> {
  const since = new Date(now.getTime() - 30 * 86_400_000)
  const [row] = await db
    .select({
      subscribed: sql<number>`count(*) filter (where ${newsletterSubscribers.unsubscribedAt} is null)::int`,
      left: sql<number>`count(*) filter (where ${newsletterSubscribers.unsubscribedAt} is not null)::int`,
      recent: sql<number>`count(*) filter (where ${newsletterSubscribers.unsubscribedAt} is null and ${newsletterSubscribers.consentAt} >= ${since.toISOString()})::int`,
    })
    .from(newsletterSubscribers)
  return { subscribed: row?.subscribed ?? 0, left: row?.left ?? 0, recent: row?.recent ?? 0 }
}

/** Every subscriber matching the filters (no pages), for the download. */
export async function exportSubscribers(filter: Omit<SubscriberFilter, 'page'> = {}): Promise<SubscriberRow[]> {
  return db.select().from(newsletterSubscribers).where(conditions(filter)).orderBy(desc(newsletterSubscribers.consentAt), newsletterSubscribers.email)
}

/**
 * Removes one address from the list (asked first on the screen): deleted, so it receives nothing
 * more and is no longer kept. They can sign up again themselves. Audited with the address masked.
 */
export async function removeSubscriber(actor: Actor, email: string): Promise<AdminResult> {
  if (!can(actor.role, 'newsletter.manage')) return refused(refusalFor('newsletter.manage'))
  const address = email.trim().toLowerCase()
  return db.transaction(async (tx) => {
    const [row] = await tx.delete(newsletterSubscribers).where(eq(newsletterSubscribers.email, address)).returning()
    if (!row) return refused('This address is no longer on the list. It may already have been removed.')
    await withdrawFromAccounts(tx, address)
    await recordAction(tx, actor, 'subscriber.removed', 'subscriber', maskedEmail(row.email), { source: row.source, signedUp: row.consentAt.toISOString(), left: row.unsubscribedAt?.toISOString() ?? null })
    return { ok: true, message: `${row.email} removed from the newsletter list.` }
  })
}

const EMAIL_NEEDED = 'Enter an email address, for example name@example.in.'
const addSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(EMAIL_NEEDED),
  agreed: z.enum(CONSENT_WAYS.map((way) => way.value) as [string, ...string[]], { message: 'Select how the person agreed.' }),
})

/** Adds a person who asked to receive the newsletter, with how they agreed; a person who had left is a subscriber again from now. */
export async function addSubscriber(actor: Actor, raw: unknown): Promise<AdminResult> {
  if (!can(actor.role, 'newsletter.manage')) return refused(refusalFor('newsletter.manage'))
  const parsed = addSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { email, agreed } = parsed.data
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email)).for('update')
    if (row && !row.unsubscribedAt) return { ok: false, message: 'Please check the details.', fieldErrors: { email: 'This address already receives the newsletter.' } }
    await subscribe(tx, email, agreed, { theirs: true })
    await recordAction(tx, actor, 'subscriber.added', 'subscriber', maskedEmail(email), { source: agreed })
    return { ok: true, message: `${email} added to the newsletter list.` }
  })
}

/** Marks addresses as unsubscribed, keeping them with the date: one from the list, or those pasted from the mailing service. Addresses not on the list are left out. */
export async function recordLeavers(actor: Actor, raw: string): Promise<AdminResult> {
  if (!can(actor.role, 'newsletter.manage')) return refused(refusalFor('newsletter.manage'))
  const beside = (message: string): AdminResult => ({ ok: false, message, fieldErrors: { emails: message } })
  const emails = [...new Set(raw.toLowerCase().split(/[\s,;]+/).filter(Boolean))]
  if (!emails.length) return beside('Enter at least one email address.')
  if (emails.length > 5000) return beside('Enter 5,000 addresses or fewer at a time.')
  const wrong = emails.find((email) => !z.string().max(254).email().safeParse(email).success)
  if (wrong) return beside(`${wrong.slice(0, 60)} is not an email address.`)
  return db.transaction(async (tx) => {
    let left = 0
    for (const email of emails) if (await leaveNewsletter(tx, email)) left += 1
    if (!left) return beside(emails.length === 1 ? 'This address is not subscribed.' : 'None of these addresses are subscribed.')
    await recordAction(tx, actor, 'subscriber.left', 'subscriber', emails.length === 1 ? maskedEmail(emails[0]!) : 'list', emails.length === 1 ? {} : { count: left })
    const others = emails.length - left
    return { ok: true, message: `${left} ${left === 1 ? 'address' : 'addresses'} marked as unsubscribed.${others ? ` ${others} ${others === 1 ? 'was' : 'were'} not subscribed.` : ''}` }
  })
}
