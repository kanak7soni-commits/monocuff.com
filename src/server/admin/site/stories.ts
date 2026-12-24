import 'server-only'

import { eq, inArray } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { istDay } from '@/lib/dates'
import { storyDocumentSchema, type StoryDocument } from '@/lib/site/content'
import { storyFields } from '@/lib/site/copy-fields'
import { CATEGORIES_TAG, STORIES_TAG, storyTag } from '@/lib/site/documents'
import { addressPart, isoDateSchema } from '@/lib/site/fields'
import { GONE_MESSAGE, HISTORY_PAGE, restoredNote } from '@/lib/site/versions'
import { db, type Tx } from '../../db/client'
import { journalStories } from '../../db/schema'
import { storyRow, storyRows } from '../../site/rows'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { withAddressesNow } from './addresses'
import { transactOnce } from '../../once'
import { asCopy, freeCopyOf, type Copied } from './copies'
import {
  addRevision,
  changedPaths,
  checkFor,
  conflictFor,
  currentFacts,
  NOT_SCHEDULED,
  NOTHING_SCHEDULED,
  readableTitle,
  revisionById,
  revisionsOf,
  scheduledLine,
  scheduledRefusal,
  settleLocked,
  staffNames,
  timeRefusal,
  UNFINISHED_LINE,
  UNSCHEDULED_MESSAGE,
  versionInfo,
  type Actor,
  type Publication,
  type Revision,
  type SiteResult,
  type VersionInfo,
} from './engine'
import { keepWords } from './removed'
import { placesSentence, whereLinked, whereStoryChosen } from './usage'

/*
 * The office's engine for journal stories (journal_stories), the same pattern as pages
 * (./pages.ts): a story lives at /journal/<slug>, which ./addresses.ts changes; it starts as a draft and opens
 * on the shop when published; it is ordered by its date (newest first, `story_date` kept from the
 * version saved); removing is refused while a page or story links to it or the home page's journal
 * section shows it. Every write needs content.edit.
 */

const NOT_FOUND = 'This story could not be found. It may have been removed. Please go back to Journal.'

export interface OfficeStoryRow {
  id: number
  slug: string
  title: string
  date: string
  status: 'draft' | 'published'
  hasDraft: boolean
  /** When the draft goes on the shop by itself, or null. */
  scheduledAt: Date | null
  version: number
  updatedAt: Date
  /** Who saved it last (null for the starting content). */
  updatedBy: string | null
  /** The kind of story and the journal it belongs to, from the draft when there is one. */
  category: string | null
  side: 'women' | 'men' | 'both' | null
}

/** Every story, newest first, for the Journal screen. */
export async function listOfficeStories(): Promise<OfficeStoryRow[]> {
  const [rows, facts] = await Promise.all([storyRows(), currentFacts()])
  const names = await staffNames(rows.map((r) => r.updatedBy))
  const field = (value: unknown, key: 'category' | 'side') => (value && typeof value === 'object' ? ((value as Record<string, unknown>)[key] as string | undefined) : undefined)
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: readableTitle(r.draft, facts) ?? readableTitle(r.published, facts) ?? r.slug,
    date: r.storyDate,
    status: r.status,
    hasDraft: r.draft != null,
    scheduledAt: r.scheduledAt,
    version: r.version,
    updatedAt: r.updatedAt,
    updatedBy: r.updatedBy ? (names.get(r.updatedBy) ?? null) : null,
    category: field(r.draft, 'category') ?? field(r.published, 'category') ?? null,
    side: (field(r.draft, 'side') ?? field(r.published, 'side') ?? null) as OfficeStoryRow['side'],
  }))
}

export interface EditableStory {
  id: number
  slug: string
  value: StoryDocument
  published: StoryDocument | null
  info: VersionInfo
}

export async function readStory(id: number): Promise<EditableStory | null> {
  const row = await storyRow(id)
  if (!row) return null
  return {
    id: row.id,
    slug: row.slug,
    value: (row.draft ?? row.published) as StoryDocument,
    published: (row.published as StoryDocument | null) ?? null,
    info: await versionInfo(row, row.status === 'published'),
  }
}

export async function storyHistory(id: number, before?: number): Promise<Revision[]> {
  return revisionsOf('story', String(id), HISTORY_PAGE, before)
}

function denied(actor: Actor): string | null {
  return can(actor.role, 'content.edit') ? null : refusalFor('content.edit')
}

async function lockStory(tx: Tx, id: number) {
  const [row] = await tx.select().from(journalStories).where(eq(journalStories.id, id)).for('update')
  return settleLocked(tx, row, 'story', String(id), (now) => tx.update(journalStories).set(now).where(eq(journalStories.id, id)))
}

function expire(slug: string, addresses: boolean) {
  // Links to a page that opened or closed come back or go, everywhere on the shop.
  expireSiteContent([STORIES_TAG, storyTag(slug), ...(addresses ? [CATEGORIES_TAG] : [])], addresses ? ['editorial'] : [])
}

/** Every check for what goes on the shop; a draft needs its title and safe addresses, and the rest is asked for on publishing. */
const check = (input: unknown, publication: Publication, before?: unknown) => checkFor(publication, storyDocumentSchema, input, { copy: storyFields, factsAllowed: true, titled: true, before })

/** Adds a story as a draft (not on the shop until published), or a copy of one. */
export async function createStory(actor: Actor, input: { slug: string; document: unknown; publication?: Publication }, copied?: Copied): Promise<SiteResult<{ id: number; slug: string }>> {
  const no = denied(actor)
  if (no) return refused(no)
  const slug = addressPart('the web address').safeParse(input.slug)
  if (!slug.success) return { ok: false, message: 'Please check the details.', fieldErrors: { slug: slug.error.issues[0]!.message } }
  const publication = input.publication ?? { publish: false }
  const late = timeRefusal(publication.at)
  if (late) return late
  const verdict = await check(input.document, publication)
  if (!verdict.ok) return verdict
  return transactOnce(copied?.form, { copyOf: copied?.of }, async (tx): Promise<SiteResult<{ id: number; slug: string }>> => {
    const [taken] = await tx.select({ id: journalStories.id }).from(journalStories).where(eq(journalStories.slug, slug.data))
    if (taken) return { ok: false, message: 'Please check the details.', fieldErrors: { slug: `The web address /journal/${slug.data} is already in use. Please choose another.` } }
    const [row] = await tx
      .insert(journalStories)
      .values({ slug: slug.data, published: null, draft: verdict.value, status: 'draft', version: 1, storyDate: isoDateSchema.safeParse(verdict.value.date).data ?? istDay(), createdBy: actor.id, updatedBy: actor.id })
      .returning({ id: journalStories.id })
    await addRevision(tx, { kind: 'story', ref: String(row!.id), version: 1, snapshot: verdict.value, state: 'draft', staffId: actor.id })
    await recordAction(tx, actor, 'story.created', 'story', slug.data, { id: row!.id })
    const message = copied ? `Story duplicated as a draft at /journal/${slug.data}.` : `Story added as a draft. ${verdict.finished ? 'Publish it to show it in the journal.' : UNFINISHED_LINE}`
    return { ok: true, id: row!.id, slug: slug.data, version: 1, notes: verdict.notes, message }
  }).catch((error: unknown) => {
    if ((error as { code?: string })?.code === '23505' || (error as { cause?: { code?: string } })?.cause?.code === '23505') {
      return { ok: false as const, message: 'Please check the details.', fieldErrors: { slug: `The web address /journal/${slug.data} is already in use. Please choose another.` } }
    }
    throw error
  })
}

/** A copy of a story as a draft, at an address of its own, its title marked as a copy. */
export async function duplicateStory(actor: Actor, id: number, form?: unknown): Promise<SiteResult<{ id: number; slug: string }>> {
  const no = denied(actor)
  if (no) return refused(no)
  const row = await storyRow(id)
  if (!row) return refused(NOT_FOUND)
  const slug = await freeCopyOf(row.slug, async (slugs) => {
    const taken = await db.select({ slug: journalStories.slug }).from(journalStories).where(inArray(journalStories.slug, slugs))
    return taken.map((story) => story.slug)
  })
  return createStory(actor, { slug, document: asCopy(row.draft ?? row.published) }, { of: id, form })
}

/** Saves a story's words as its draft, or (publish) puts them on the journal at once. */
export async function saveStory(actor: Actor, id: number, input: unknown, version: number, { publish, at = null }: Publication): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const late = timeRefusal(at)
  if (late) return late
  const current = await storyRow(id)
  if (!current) return refused(GONE_MESSAGE)
  const newer = await conflictFor(db, current, version, actor)
  if (newer) return newer
  const verdict = await check(input, { publish, at }, current.published)
  if (!verdict.ok) return verdict
  let slug = ''
  let opened = false
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    slug = row.slug
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    // Saving a draft that is already scheduled keeps its time, so it stays complete.
    const due = publish ? null : (at ?? row.scheduledAt)
    if (due && !verdict.finished) return scheduledRefusal(due, verdict.missing)
    const next = row.version + 1
    const now = new Date()
    opened = publish && row.status !== 'published'
    await tx
      .update(journalStories)
      .set(
        publish
          ? { published: verdict.value, draft: null, status: 'published', storyDate: verdict.value.date, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id, ...NOT_SCHEDULED }
          : { draft: verdict.value, version: next, updatedAt: now, updatedBy: actor.id, ...(at ? { scheduledAt: at, scheduledBy: actor.id } : {}) },
      )
      .where(eq(journalStories.id, id))
    await addRevision(tx, { kind: 'story', ref: String(id), version: next, snapshot: verdict.value, state: publish ? 'published' : 'draft', staffId: actor.id })
    await recordAction(tx, actor, publish ? 'story.published' : at ? 'story.scheduled' : 'story.draft_saved', 'story', row.slug, { id, version: next, ...(at ? { at: at.toISOString() } : {}), changed: changedPaths(row.draft ?? row.published, verdict.value) })
    return { ok: true, version: next, notes: verdict.notes, message: publish ? 'Story published.' : at ? `Story scheduled. ${scheduledLine(at)}` : `Story draft saved. ${due ? scheduledLine(due) : verdict.finished ? 'Publish it to update the journal.' : UNFINISHED_LINE}` }
  })
  // A time set or moved too: the shop's cached reads end at the next one.
  if (result.ok && (publish || at)) expire(slug, opened)
  return result
}

/** Puts the story's draft on the journal (a new story opens at its address). */
export async function publishStory(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const current = await storyRow(id)
  if (!current) return refused(NOT_FOUND)
  const newer = await conflictFor(db, current, version, actor)
  if (newer) return newer
  const verdict = await check(current.draft ?? current.published, { publish: true }, current.published)
  if (!verdict.ok) return { ...verdict, message: 'The story could not be published. Please correct the highlighted fields.' }
  let slug = ''
  let opened = false
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    slug = row.slug
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (row.draft == null && row.status === 'published') return refused('There are no unpublished changes to publish.')
    opened = row.status !== 'published'
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(journalStories)
      .set({ published: verdict.value, draft: null, status: 'published', storyDate: verdict.value.date, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id, ...NOT_SCHEDULED })
      .where(eq(journalStories.id, id))
    await addRevision(tx, { kind: 'story', ref: String(id), version: next, snapshot: verdict.value, state: 'published', staffId: actor.id })
    await recordAction(tx, actor, 'story.published', 'story', row.slug, { id, version: next, changed: changedPaths(row.published, verdict.value) })
    return { ok: true, version: next, notes: verdict.notes, message: 'Story published.' }
  })
  if (result.ok) expire(slug, opened)
  return result
}

/** Takes back the time a story was to go on the shop: its draft stays, and nothing is published. */
export async function unscheduleStory(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  let slug = ''
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    slug = row.slug
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (!row.scheduledAt) return refused(NOTHING_SCHEDULED)
    const next = row.version + 1
    await tx.update(journalStories).set({ ...NOT_SCHEDULED, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(journalStories.id, id))
    await recordAction(tx, actor, 'story.unscheduled', 'story', row.slug, { id, version: next, from: row.scheduledAt.toISOString() })
    return { ok: true, version: next, message: UNSCHEDULED_MESSAGE }
  })
  if (result.ok) expire(slug, false)
  return result
}

export async function discardStoryDraft(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (row.draft == null) return refused('There are no unpublished changes to discard.')
    if (row.published == null) return refused('This story has never been published, so its draft cannot be discarded. Remove the story instead.')
    const next = row.version + 1
    await tx.update(journalStories).set({ draft: null, version: next, updatedAt: new Date(), updatedBy: actor.id, ...NOT_SCHEDULED }).where(eq(journalStories.id, id))
    await recordAction(tx, actor, 'story.draft_discarded', 'story', row.slug, { id, version: next })
    return { ok: true, version: next, message: 'Story changes discarded. The journal has not changed, and the draft remains in the version history.' }
  })
}

/** Why a story cannot be removed: what links to it, or features it on the home page, would point nowhere. Null when it can. */
async function removalProblem(row: { id: number; slug: string }): Promise<string | null> {
  const [linked, chosen] = await Promise.all([whereLinked(`/journal/${row.slug}`, { kind: 'story', ref: String(row.id) }), whereStoryChosen(row.slug)])
  const places = [...linked, ...chosen]
  if (places.length) return `This story cannot be removed while ${placesSentence(places)} ${places.length === 1 ? 'links to it or features it' : 'link to it or feature it'}. Update those first.`
  return null
}

/** Takes a story off the journal (its address answers 404, and links to it read as plain words); its words are kept as the draft. */
export async function unpublishStory(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const current = await storyRow(id)
  if (!current) return refused(NOT_FOUND)
  if (current.status !== 'published') return refused('This story is not published.')
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    const next = row.version + 1
    await tx.update(journalStories).set({ status: 'draft', draft: row.draft ?? row.published, version: next, updatedAt: new Date(), updatedBy: actor.id, ...NOT_SCHEDULED }).where(eq(journalStories.id, id))
    await recordAction(tx, actor, 'story.unpublished', 'story', row.slug, { id, version: next })
    return { ok: true, version: next, message: 'Story unpublished. Its content is kept as a draft.' }
  })
  if (result.ok) expire(current.slug, true)
  return result
}

/** Removes a story (refused while anything links to it or features it). Its versions stay, and ./removed.ts can bring it back. */
export async function removeStory(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const current = await storyRow(id)
  if (!current) return refused(NOT_FOUND)
  const problem = await removalProblem(current)
  if (problem) return refused(problem)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    await keepWords(tx, actor, 'story', row)
    await tx.delete(journalStories).where(eq(journalStories.id, id))
    await recordAction(tx, actor, 'story.removed', 'story', row.slug, { id, version: row.version, title: readableTitle(row.draft ?? row.published, await currentFacts()) })
    return { ok: true, version: row.version, message: 'Story removed.' }
  })
  if (result.ok) expire(current.slug, true)
  return result
}

/** Brings back an older version of a story as its draft (to check and publish). */
export async function restoreStory(actor: Actor, id: number, revisionId: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const revision = await revisionById('story', String(id), revisionId)
  if (!revision) return refused('This version could not be found. Please reload the page.')
  const current = await storyRow(id)
  if (!current) return refused(GONE_MESSAGE)
  const newer = await conflictFor(db, current, version, actor)
  if (newer) return newer
  const verdict = await check(await withAddressesNow(storyDocumentSchema, revision.snapshot), { publish: false }, current.published)
  if (!verdict.ok) return { ...verdict, message: 'This version cannot be restored because part of it can no longer be used. Please choose another version, or edit the current one.' }
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    const next = row.version + 1
    await tx.update(journalStories).set({ draft: verdict.value, version: next, updatedAt: new Date(), updatedBy: actor.id, ...NOT_SCHEDULED }).where(eq(journalStories.id, id))
    await addRevision(tx, { kind: 'story', ref: String(id), version: next, snapshot: verdict.value, state: 'draft', staffId: actor.id, note: restoredNote(revision) })
    await recordAction(tx, actor, 'story.restored', 'story', row.slug, { id, version: next, from: revision.version })
    return { ok: true, version: next, notes: verdict.notes, message: `Version ${revision.version} restored as a draft. ${row.scheduledAt ? 'It is no longer scheduled. ' : ''}${verdict.finished ? 'Publish it to update the journal.' : UNFINISHED_LINE}` }
  })
}
