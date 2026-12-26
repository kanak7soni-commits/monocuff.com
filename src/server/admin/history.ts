import 'server-only'

import { and, asc, count, desc, eq, exists, gte, inArray, like, lt, not, or, type SQL } from 'drizzle-orm'
import { HISTORY_SECTIONS, historyDetail, type HistoryExportRow, type HistorySection } from '@/lib/admin-history'
import { istDayStart } from '@/lib/admin-orders'
import { pageWindow } from '@/lib/admin-query'
import { addDays } from '@/lib/dates'
import { db } from '../db/client'
import { staff, staffActions } from '../db/schema'
import { auditLabel, type AuditEntry } from './audit'
import { subjectsOf, type AuditSubject } from './audit-subjects'
import { longList, type LongList } from './download'

/*
 * Settings, History (owners, history.view): every change made in the office and every sign-in and
 * download, by everyone, newest first, each named and linked to what it was made to. Read-only: the
 * audit log is written with each change. What goes from it is the sign-ins and downloads after their
 * year, what was written about a return three years after it was completed (../old-data.ts), and the
 * details of a customer who is erased (../customer-data.ts).
 */

export const HISTORY_PAGE_SIZE = 50

export interface HistoryFilter {
  /** A staff member's id. */
  person?: string
  section?: HistorySection
  /** Days in India, both included ("2026-10-01"). */
  from?: string
  to?: string
}

export interface HistoryEntry extends AuditEntry {
  subject: AuditSubject | null
  /** A line of detail, in words. */
  line: string | null
}

function conditions(filter: HistoryFilter): SQL | undefined {
  const where: (SQL | undefined)[] = []
  if (filter.person) where.push(eq(staffActions.staffId, filter.person))
  const section = HISTORY_SECTIONS.find((s) => s.value === filter.section)
  if (section) {
    const ofSettings = like(staffActions.entityId, 'settings.%')
    // Menus, footer and the announcement are edited under Site.
    const ofSite = or(not(ofSettings), inArray(staffActions.entityId, ['settings.menus', 'settings.announcement']))!
    const documents = 'documents' in section ? and(eq(staffActions.entity, 'document'), section.documents === 'site' ? ofSite : not(ofSite)) : undefined
    where.push(or(inArray(staffActions.entity, [...section.entities]), documents))
  }
  const from = istDayStart(filter.from)
  const to = istDayStart(filter.to)
  if (from) where.push(gte(staffActions.createdAt, from))
  if (to) where.push(lt(staffActions.createdAt, addDays(to, 1)))
  return and(...where)
}

const NEWEST_FIRST = [desc(staffActions.createdAt), desc(staffActions.id)]

/** The entries a condition finds, newest first: of one page, or all. */
async function read(which: SQL | undefined, page?: { limit: number; offset: number }): Promise<HistoryEntry[]> {
  const found = db
    .select({ action: staffActions, name: staff.name })
    .from(staffActions)
    .leftJoin(staff, eq(staff.id, staffActions.staffId))
    .where(which)
    .orderBy(...NEWEST_FIRST)
    .$dynamic()
  const rows = await (page ? found.limit(page.limit).offset(page.offset) : found)
  const entries: AuditEntry[] = rows.map(({ action: a, name }) => ({
    id: a.id,
    action: a.action,
    label: auditLabel(a.action),
    entity: a.entity,
    entityId: a.entityId,
    detail: a.detail,
    createdAt: a.createdAt,
    // A customer who cancelled their own order online.
    staff: { id: a.staffId, name: name ?? 'Customer' },
  }))
  const subjects = await subjectsOf(entries)
  return entries.map((e, index) => ({
    ...e,
    // Signing in is about the person who did it: naming them twice says nothing.
    subject: e.entity === 'staff' && e.entityId === e.staff.id ? null : subjects[index]!,
    line: historyDetail(e.entity, e.action, e.detail, e.createdAt),
  }))
}

/** One page of the history, newest first, and how many entries match. */
export async function listHistory(filter: HistoryFilter & { page?: number } = {}): Promise<{ entries: HistoryEntry[]; total: number }> {
  const which = conditions(filter)
  const [entries, [counted]] = await Promise.all([read(which, pageWindow(filter.page ?? 1, HISTORY_PAGE_SIZE)), db.select({ n: count() }).from(staffActions).where(which)])
  return { entries, total: counted?.n ?? 0 }
}

/** All of the history a filter finds, newest first, for the download. */
export async function exportHistory(filter: HistoryFilter): Promise<LongList<HistoryExportRow>> {
  const found = await db.select({ id: staffActions.id }).from(staffActions).where(conditions(filter)).orderBy(...NEWEST_FIRST)
  return longList(
    found.map(({ id }) => id),
    async (ids) => (await read(inArray(staffActions.id, ids))).map((e) => ({ at: e.createdAt, person: e.staff.name, what: e.label, subject: e.subject?.name ?? null, detail: e.line })),
  )
}

/** Everyone who has changed something, for the filter. */
export async function historyPeople(): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: staff.id, name: staff.name })
    .from(staff)
    .where(exists(db.select({ id: staffActions.id }).from(staffActions).where(eq(staffActions.staffId, staff.id))))
    .orderBy(asc(staff.name))
}
