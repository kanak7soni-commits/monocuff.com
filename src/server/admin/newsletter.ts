import 'server-only'

import { and, count, desc, eq, gte, ilike, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm'
import { maskedEmail, type SubscriberRow, type SubscriberState } from '@/lib/admin-newsletter'
import { istDayStart } from '@/lib/admin-orders'
import { pageWindow } from '@/lib/admin-query'
import { addDays } from '@/lib/dates'
import { refused, type AdminResult } from '@/lib/admin-result'
import { db } from '../db/client'
import { newsletterSubscribers } from '../db/schema'
import { recordAction } from './audit'
import { can } from './permissions'
import { refusalFor } from './session'

/*
 * Shop, Newsletter: who receives the newsletter (signed up in the footer, at checkout or in their
 * account), found by email address and the day they signed up, downloaded as a spreadsheet for the
 * mailing service, and removed one at a time when someone asks (newsletter.manage: owners and
 * managers). Removing deletes the address; the audit log keeps it masked ("pr•••@example.in").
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
export async function removeSubscriber(actor: { id: string; role: 'owner' | 'manager' | 'assistant' }, email: string): Promise<AdminResult> {
  if (!can(actor.role, 'newsletter.manage')) return refused(refusalFor('newsletter.manage'))
  const address = email.trim().toLowerCase()
  return db.transaction(async (tx) => {
    const [row] = await tx.delete(newsletterSubscribers).where(eq(newsletterSubscribers.email, address)).returning()
    if (!row) return refused('That address is no longer on the list. Someone may have removed it already.')
    await recordAction(tx, actor, 'subscriber.removed', 'subscriber', maskedEmail(row.email), { source: row.source, signedUp: row.consentAt.toISOString(), left: row.unsubscribedAt?.toISOString() ?? null })
    return { ok: true, message: `${row.email} removed from the newsletter list.` }
  })
}
