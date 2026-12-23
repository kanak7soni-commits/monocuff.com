import 'server-only'

import { and, desc, eq, max, sql } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { CONTENT_SECTIONS, pageDocumentSchema, SECTION_PATHS, storyDocumentSchema, type StoryDocument } from '@/lib/site/content'
import { isoDateSchema } from '@/lib/site/fields'
import { istDay } from '@/lib/dates'
import { db, type Tx } from '../../db/client'
import { contentPages, contentRevisions, journalStories, staff, staffActions } from '../../db/schema'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { withAddressesNow } from './addresses'
import { addRevision, type Actor, type SiteResult } from './engine'

/*
 * Pages and stories that were removed (the end of Site, Pages and Site, Journal). Removing one takes
 * its row away; its versions stay in content_revisions, the newest holding the words it had then
 * (`keepWords`), and the audit entry of the removal says what it was called and where it was. Bring
 * back puts those words in as a draft again, at the address it had, with its history.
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
const DISCARDED = { page: 'page.draft_discarded', story: 'story.draft_discarded' } as const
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

const versionsOf = (kind: Kind, id: number) => and(eq(contentRevisions.kind, kind), eq(contentRevisions.ref, String(id)))

/**
 * Before a page or story is removed: its words, the draft if it has one and otherwise what was
 * published, become its newest version, unless that holds them already. A draft discarded, or a link
 * that followed a page only in the words published, leaves other words as the newest.
 */
export async function keepWords(tx: Tx, actor: Actor, kind: Kind, row: { id: number; version: number; published: unknown; draft: unknown }): Promise<void> {
  const words = row.draft ?? row.published
  const [newest] = await tx
    .select({ same: sql<boolean>`${contentRevisions.snapshot} = ${JSON.stringify(words)}::jsonb` })
    .from(contentRevisions)
    .where(versionsOf(kind, row.id))
    .orderBy(desc(contentRevisions.id))
    .limit(1)
  if (newest?.same) return
  await addRevision(tx, { kind, ref: String(row.id), version: row.version + 1, snapshot: words, state: row.draft == null ? 'published' : 'draft', staffId: actor.id, note: 'Kept when it was removed' })
}

/** The words a page or story had when it was removed: its newest version. */
async function wordsKept(kind: Kind, id: number): Promise<unknown> {
  const version = () => db.select({ snapshot: contentRevisions.snapshot, version: contentRevisions.version }).from(contentRevisions).$dynamic()
  const [newest] = await version().where(versionsOf(kind, id)).orderBy(desc(contentRevisions.id)).limit(1)
  // One removed before `keepWords` may end with a draft that was discarded: it had the words published last.
  const [discarded] = await db
    .select({ id: staffActions.id })
    .from(staffActions)
    .where(and(eq(staffActions.action, DISCARDED[kind]), sql`${staffActions.detail}->>'id' = ${String(id)}`, sql`(${staffActions.detail}->>'version')::int > ${newest!.version}`))
    .limit(1)
  if (!discarded) return newest!.snapshot
  const [published] = await version().where(and(versionsOf(kind, id), eq(contentRevisions.state, 'published'))).orderBy(desc(contentRevisions.id)).limit(1)
  return (published ?? newest!).snapshot
}

/** Puts a removed page or story back as a draft, with the words it had, at the address it had. Needs content.edit. */
export async function bringBack(actor: Actor, kind: Kind, id: number): Promise<SiteResult<{ id?: number }>> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const item = (await removedItems(kind)).find((one) => one.id === id)
  if (!item) return refused(`This ${kind} is no longer in the list. Please reload the page.`)
  const draft = await withAddressesNow(kind === 'page' ? pageDocumentSchema : storyDocumentSchema, await wordsKept(kind, id))
  return db.transaction(async (tx): Promise<SiteResult<{ id?: number }>> => {
    const [last] = await tx.select({ version: max(contentRevisions.version) }).from(contentRevisions).where(versionsOf(kind, id))
    // Above every version it has had, so that an editor still holding one of them takes this one.
    const version = Math.max(last?.version ?? 0, item.version) + 1
    const row = { id, draft, version, createdBy: actor.id, updatedBy: actor.id, updatedAt: new Date() }
    let added: { id: number }[]
    if (kind === 'page') {
      const section = CONTENT_SECTIONS.find((s) => item.href.startsWith(SECTION_PATHS[s].prefix))
      if (!section) return refused('This page can no longer be restored.')
      added = await tx
        .insert(contentPages)
        .values({ ...row, href: item.href, section, slug: item.href.slice(SECTION_PATHS[section].prefix.length), sort: sql`(select coalesce(max(sort), -1) + 1 from content_pages where section = ${section})` })
        .onConflictDoNothing()
        .returning({ id: contentPages.id })
    } else {
      added = await tx
        .insert(journalStories)
        .values({ ...row, slug: item.href.slice('/journal/'.length), storyDate: isoDateSchema.safeParse((draft as Partial<StoryDocument>).date).data ?? istDay() })
        .onConflictDoNothing()
        .returning({ id: journalStories.id })
    }
    if (!added.length) return refused(`Another ${kind} now has the web address ${item.href}. Change that address first, then restore this ${kind}.`)
    await addRevision(tx, { kind, ref: String(id), version, snapshot: draft, state: 'draft', staffId: actor.id, note: 'Restored after it was removed' })
    await recordAction(tx, actor, `${kind}.brought_back`, kind, kind === 'page' ? item.href : item.href.slice('/journal/'.length), { id, version, title: item.title })
    return { ok: true, version, id, message: `${item.title} is a draft again. Publish it to show it in the shop.` }
  })
}
