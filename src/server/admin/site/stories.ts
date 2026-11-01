import 'server-only'

import { desc, eq } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { storyDocumentSchema, type StoryDocument } from '@/lib/site/content'
import { storyFields } from '@/lib/site/copy-fields'
import { STORIES_TAG, storyTag } from '@/lib/site/documents'
import { addressPart } from '@/lib/site/fields'
import { GONE_MESSAGE, restoredNote } from '@/lib/site/versions'
import { db, type Tx } from '../../db/client'
import { journalStories } from '../../db/schema'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { addRevision, currentFacts, readableTitle, changedPaths, checkForSave, conflictFor, revisionById, revisionsOf, staffNames, versionInfo, type Actor, type Revision, type SiteResult, type VersionInfo } from './engine'
import { placesSentence, whereLinked, whereStoryChosen } from './usage'

/*
 * The office's engine for journal stories (journal_stories), the same pattern as pages
 * (./pages.ts): a story lives at /journal/<slug>, fixed once created; it starts as a draft and opens
 * on the shop when published; it is ordered by its date (newest first, `story_date` kept from the
 * version saved); unpublishing and removing are refused while a page or story links to it, a story
 * offers it as "Read next" or a home page's journal band shows it. Every write needs content.edit.
 */

const NOT_FOUND = 'We could not find that story. It may have been removed: go back to Journal.'

export interface OfficeStoryRow {
  id: number
  slug: string
  title: string
  date: string
  status: 'draft' | 'published'
  hasDraft: boolean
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
  const [rows, facts] = await Promise.all([db.select().from(journalStories).orderBy(desc(journalStories.storyDate), desc(journalStories.id)), currentFacts()])
  const names = await staffNames(rows.map((r) => r.updatedBy))
  const field = (value: unknown, key: 'category' | 'side') => (value && typeof value === 'object' ? ((value as Record<string, unknown>)[key] as string | undefined) : undefined)
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: readableTitle(r.draft, facts) ?? readableTitle(r.published, facts) ?? r.slug,
    date: r.storyDate,
    status: r.status,
    hasDraft: r.draft != null,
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
  const [row] = await db.select().from(journalStories).where(eq(journalStories.id, id))
  if (!row) return null
  return {
    id: row.id,
    slug: row.slug,
    value: (row.draft ?? row.published) as StoryDocument,
    published: (row.published as StoryDocument | null) ?? null,
    info: await versionInfo(row, row.status === 'published'),
  }
}

export async function storyHistory(id: number, limit = 50): Promise<Revision[]> {
  return revisionsOf('story', String(id), limit)
}

function denied(actor: Actor): string | null {
  return can(actor.role, 'content.edit') ? null : refusalFor('content.edit')
}

async function lockStory(tx: Tx, id: number) {
  const [row] = await tx.select().from(journalStories).where(eq(journalStories.id, id)).for('update')
  return row ?? null
}

function expire(slug: string, addresses: boolean) {
  expireSiteContent([STORIES_TAG, storyTag(slug)], addresses ? ['editorial'] : [])
}

const check = (input: unknown) => checkForSave(storyDocumentSchema, input, { copy: storyFields, factsAllowed: true })

/** Adds a story as a draft (not on the shop until published). Its address cannot change afterwards. */
export async function createStory(actor: Actor, input: { slug: string; document: unknown }): Promise<SiteResult<{ id: number; slug: string }>> {
  const no = denied(actor)
  if (no) return refused(no)
  const slug = addressPart('the story’s address').safeParse(input.slug)
  if (!slug.success) return { ok: false, message: 'Please check the details.', fieldErrors: { slug: slug.error.issues[0]!.message } }
  const verdict = await check(input.document)
  if (!verdict.ok) return verdict
  return db
    .transaction(async (tx): Promise<SiteResult<{ id: number; slug: string }>> => {
      const [taken] = await tx.select({ id: journalStories.id }).from(journalStories).where(eq(journalStories.slug, slug.data))
      if (taken) return { ok: false, message: 'Please check the details.', fieldErrors: { slug: `There is already a story at /journal/${slug.data}. Choose another address.` } }
      const [row] = await tx
        .insert(journalStories)
        .values({ slug: slug.data, published: null, draft: verdict.value, status: 'draft', version: 1, storyDate: verdict.value.date, createdBy: actor.id, updatedBy: actor.id })
        .returning({ id: journalStories.id })
      await addRevision(tx, { kind: 'story', ref: String(row!.id), version: 1, snapshot: verdict.value, state: 'draft', staffId: actor.id })
      await recordAction(tx, actor, 'story.created', 'story', slug.data, { id: row!.id })
      return { ok: true, id: row!.id, slug: slug.data, version: 1, notes: verdict.notes, message: `The story is added as a draft. Publish it to put it on the journal.` }
    })
    .catch((error: unknown) => {
      if ((error as { code?: string })?.code === '23505' || (error as { cause?: { code?: string } })?.cause?.code === '23505') {
        return { ok: false as const, message: 'Please check the details.', fieldErrors: { slug: `There is already a story at /journal/${slug.data}. Choose another address.` } }
      }
      throw error
    })
}

/** Saves a story's words as its draft, or (publish) puts them on the journal at once. */
export async function saveStory(actor: Actor, id: number, input: unknown, version: number, { publish }: { publish: boolean }): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const verdict = await check(input)
  if (!verdict.ok) return verdict
  let slug = ''
  let opened = false
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    slug = row.slug
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    const next = row.version + 1
    const now = new Date()
    opened = publish && row.status !== 'published'
    await tx
      .update(journalStories)
      .set(
        publish
          ? { published: verdict.value, draft: null, status: 'published', storyDate: verdict.value.date, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: row.publishedAt ?? now, publishedBy: actor.id }
          : { draft: verdict.value, version: next, updatedAt: now, updatedBy: actor.id },
      )
      .where(eq(journalStories.id, id))
    await addRevision(tx, { kind: 'story', ref: String(id), version: next, snapshot: verdict.value, state: publish ? 'published' : 'draft', staffId: actor.id })
    await recordAction(tx, actor, publish ? 'story.published' : 'story.draft_saved', 'story', row.slug, { id, version: next, changed: changedPaths(row.draft ?? row.published, verdict.value) })
    return { ok: true, version: next, notes: verdict.notes, message: publish ? 'The story is saved and on the journal now.' : 'Draft saved. The journal is unchanged until you publish.' }
  })
  if (result.ok && publish) expire(slug, opened)
  return result
}

/** Puts the story's draft on the journal (a new story opens at its address). */
export async function publishStory(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const [current] = await db.select({ draft: journalStories.draft, published: journalStories.published }).from(journalStories).where(eq(journalStories.id, id))
  if (!current) return refused(NOT_FOUND)
  const verdict = await check(current.draft ?? current.published)
  if (!verdict.ok) return { ...verdict, message: 'The story needs changes before it can be published. Nothing has been published.' }
  let slug = ''
  let opened = false
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    slug = row.slug
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    if (row.draft == null && row.status === 'published') return refused('There is no draft to publish: what you see is already on the journal.')
    opened = row.status !== 'published'
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(journalStories)
      .set({ published: verdict.value, draft: null, status: 'published', storyDate: verdict.value.date, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: row.publishedAt ?? now, publishedBy: actor.id })
      .where(eq(journalStories.id, id))
    await addRevision(tx, { kind: 'story', ref: String(id), version: next, snapshot: verdict.value, state: 'published', staffId: actor.id })
    await recordAction(tx, actor, 'story.published', 'story', row.slug, { id, version: next, changed: changedPaths(row.published, verdict.value) })
    return { ok: true, version: next, notes: verdict.notes, message: 'The story is published. It is on the journal now.' }
  })
  if (result.ok) expire(slug, opened)
  return result
}

export async function discardStoryDraft(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    if (row.draft == null) return refused('There is no draft to discard.')
    if (row.published == null) return refused('This story has never been published, so its draft is all there is. Remove the story instead.')
    const next = row.version + 1
    await tx.update(journalStories).set({ draft: null, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(journalStories.id, id))
    await recordAction(tx, actor, 'story.draft_discarded', 'story', row.slug, { id, version: next })
    return { ok: true, version: next, message: 'Draft discarded. The journal is unchanged; the draft is kept in the history.' }
  })
}

async function closingProblem(row: { id: number; slug: string }, what: 'unpublished' | 'removed'): Promise<string | null> {
  const [linked, chosen] = await Promise.all([whereLinked(`/journal/${row.slug}`, { kind: 'story', ref: String(row.id) }), whereStoryChosen(row.slug, row.id)])
  const places = [...linked, ...chosen]
  if (places.length) return `This story cannot be ${what} while ${placesSentence(places)} ${places.length === 1 ? 'links to it or offers it' : 'link to it or offer it'}. Change those first.`
  return null
}

/** Takes a story off the journal (its address answers 404); its words are kept as the draft. */
export async function unpublishStory(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const [current] = await db.select().from(journalStories).where(eq(journalStories.id, id))
  if (!current) return refused(NOT_FOUND)
  if (current.status !== 'published') return refused('This story is not on the journal.')
  const problem = await closingProblem(current, 'unpublished')
  if (problem) return refused(problem)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    const next = row.version + 1
    await tx.update(journalStories).set({ status: 'draft', draft: row.draft ?? row.published, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(journalStories.id, id))
    await recordAction(tx, actor, 'story.unpublished', 'story', row.slug, { id, version: next })
    return { ok: true, version: next, message: 'The story is off the journal. Its words are kept as a draft.' }
  })
  if (result.ok) expire(current.slug, true)
  return result
}

/** Removes a story for good (refused while anything links to it or offers it). Its versions stay in the history. */
export async function removeStory(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const [current] = await db.select().from(journalStories).where(eq(journalStories.id, id))
  if (!current) return refused(NOT_FOUND)
  const problem = await closingProblem(current, 'removed')
  if (problem) return refused(problem)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    await tx.delete(journalStories).where(eq(journalStories.id, id))
    await recordAction(tx, actor, 'story.removed', 'story', row.slug, { id, title: readableTitle(row.draft ?? row.published, await currentFacts()) })
    return { ok: true, version: row.version, message: 'The story is removed.' }
  })
  if (result.ok) expire(current.slug, true)
  return result
}

/** Brings back an older version of a story as its draft (to check and publish). */
export async function restoreStory(actor: Actor, id: number, revisionId: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const revision = await revisionById('story', String(id), revisionId)
  if (!revision) return refused('We could not find that version. Please reload the page.')
  const verdict = await check(revision.snapshot)
  if (!verdict.ok) return { ...verdict, message: 'That version cannot be restored as it is: it no longer passes the checks (for example a product it shows is no longer in the shop).' }
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockStory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    const next = row.version + 1
    await tx.update(journalStories).set({ draft: verdict.value, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(journalStories.id, id))
    await addRevision(tx, { kind: 'story', ref: String(id), version: next, snapshot: verdict.value, state: 'draft', staffId: actor.id, note: restoredNote(revision) })
    await recordAction(tx, actor, 'story.restored', 'story', row.slug, { id, version: next, from: revision.version })
    return { ok: true, version: next, notes: verdict.notes, message: `Version ${revision.version} restored as the draft. Publish it to put it on the journal.` }
  })
}
