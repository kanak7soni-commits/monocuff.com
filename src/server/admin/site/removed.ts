import 'server-only'

import { and, desc, eq, inArray, max, sql } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { CONTENT_SECTIONS, SECTION_PATHS } from '@/lib/site/content'
import type { StoryDocument } from '@/lib/site/content'
import { istDay } from '@/lib/dates'
import { db } from '../../db/client'
import { contentPages, contentRevisions, journalStories, staff, staffActions } from '../../db/schema'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { withAddressesNow } from './addresses'
import { addRevision, type Actor, type SiteResult } from './engine'

/*
 * Pages and stories that were removed (the end of Site, Pages and Site, Journal). Removing one takes
 * its row away; its versions stay in content_revisions, and the audit entry of the removal says what
 * it was called and where it was. Bring back puts the newest version in as a draft again, at the
 * address it had, with its history.
 */

export interface RemovedItem {
  id: number
  /** Where it was: "/help/shirt-care", "/journal/linen-in-summer". */
  href: string
  title: string
  at: Date
  by: string
  /** The version it had when it was removed: an address change or an unpublication counts, though no words were kept for it. */
  version: number
}

type Kind = 'page' | 'story'
const REMOVED = { page: 'page.removed', story: 'story.removed' } as const
const TABLES = { page: contentPages, story: journalStories } as const
/** How many are listed: the latest. */
const LISTED = 50

/** The pages or stories removed and not brought back, the latest first. */
export async function removedItems(kind: Kind): Promise<RemovedItem[]> {
  const id = sql<number>`(${staffActions.detail}->>'id')::int`
  const rows = await db
    .select({ id, entityId: staffActions.entityId, title: sql<string | null>`${staffActions.detail}->>'title'`, at: staffActions.createdAt, by: staff.name, version: sql<number>`coalesce((${staffActions.detail}->>'version')::int, 0)` })
    .from(staffActions)
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
    .where(
      and(
        eq(staffActions.action, REMOVED[kind]),
        sql`${id} not in (select id from ${TABLES[kind]})`,
        sql`exists (select 1 from ${contentRevisions} where ${contentRevisions.kind} = ${kind} and ${contentRevisions.ref} = ${staffActions.detail}->>'id')`,
      ),
    )
    .orderBy(desc(staffActions.id))
    .limit(LISTED * 2)
  // One removed twice is listed once, as it was removed last.
  const latest = rows.filter((row, index) => rows.findIndex((other) => other.id === row.id) === index)
  return latest.slice(0, LISTED).map((row) => {
    const href = kind === 'page' ? row.entityId : `/journal/${row.entityId}`
    return { id: row.id, href, title: row.title ?? href, at: row.at, by: row.by, version: row.version }
  })
}

/** Puts a removed page or story back as a draft, at the address it had. Needs content.edit. */
export async function bringBack(actor: Actor, kind: Kind, id: number): Promise<SiteResult<{ id?: number }>> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const item = (await removedItems(kind)).find((one) => one.id === id)
  if (!item) return refused(`This ${kind} is no longer in the list. Please reload the page.`)
  const [kept] = await db
    .select({ snapshot: contentRevisions.snapshot })
    .from(contentRevisions)
    .where(and(eq(contentRevisions.kind, kind), eq(contentRevisions.ref, String(id))))
    .orderBy(desc(contentRevisions.id))
    .limit(1)
  const draft = await withAddressesNow(kept!.snapshot)
  return db.transaction(async (tx): Promise<SiteResult<{ id?: number }>> => {
    const [last] = await tx
      .select({ version: max(contentRevisions.version) })
      .from(contentRevisions)
      .where(and(eq(contentRevisions.kind, kind), inArray(contentRevisions.ref, [String(id)])))
    // Above every version it has had, so that an editor still holding one of them takes this one.
    const version = Math.max(last?.version ?? 0, item.version) + 1
    const row = { id, draft, version, createdBy: actor.id, updatedBy: actor.id, updatedAt: new Date() }
    let added: { id: number }[]
    if (kind === 'page') {
      const section = CONTENT_SECTIONS.find((s) => item.href.startsWith(SECTION_PATHS[s].prefix))
      if (!section) return refused('This page can no longer be brought back.')
      added = await tx
        .insert(contentPages)
        .values({ ...row, href: item.href, section, slug: item.href.slice(SECTION_PATHS[section].prefix.length), sort: sql`(select coalesce(max(sort), -1) + 1 from content_pages where section = ${section})` })
        .onConflictDoNothing()
        .returning({ id: contentPages.id })
    } else {
      added = await tx
        .insert(journalStories)
        .values({ ...row, slug: item.href.slice('/journal/'.length), storyDate: (draft as Partial<StoryDocument>).date ?? istDay() })
        .onConflictDoNothing()
        .returning({ id: journalStories.id })
    }
    if (!added.length) return refused(`Another ${kind} now has the web address ${item.href}. Change that address first, then bring this ${kind} back.`)
    await addRevision(tx, { kind, ref: String(id), version, snapshot: draft, state: 'draft', staffId: actor.id, note: 'Brought back after it was removed' })
    await recordAction(tx, actor, `${kind}.brought_back`, kind, kind === 'page' ? item.href : item.href.slice('/journal/'.length), { id, version, title: item.title })
    return { ok: true, version, id, message: `${item.title} is a draft again. Publish it to show it in the shop.` }
  })
}
