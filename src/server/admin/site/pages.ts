import 'server-only'

import { and, asc, eq, sql } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import type { ContentSection } from '@/content/types'
import { CONTENT_SECTIONS, isFixedPage, pageDocumentSchema, SECTION_PATHS, type PageDocument } from '@/lib/site/content'
import { pageFields } from '@/lib/site/copy-fields'
import { PAGES_TAG, pageTag } from '@/lib/site/documents'
import { addressPart } from '@/lib/site/fields'
import { GONE_MESSAGE, restoredNote } from '@/lib/site/versions'
import { db, type Tx } from '../../db/client'
import { contentPages } from '../../db/schema'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { addRevision, changedPaths, checkForSave, conflictFor, currentFacts, readableTitle, revisionById, revisionsOf, staffNames, versionInfo, type Actor, type Revision, type SiteResult, type VersionInfo } from './engine'
import { placesSentence, whereLinked } from './usage'

/*
 * The office's engine for the written pages (content_pages): the help, legal and house pages.
 * The same pattern as documents (./documents.ts): drafts, publish, versions, the conflict refusal,
 * audit entries and cache tags, with what pages add:
 *
 * - a page lives at `href` (/help/<slug>, /legal/<slug>, /about/<slug>), fixed once created; the
 *   fixed pages (FIXED_PAGES: /about, the Terms, Delivery…) are editable but cannot be unpublished, removed or moved out
 *   of their section;
 * - a new page starts as a draft, not on the shop; publishing it opens its address at once (the
 *   proxy's list of addresses is read again), unpublishing or removing it closes it (404);
 * - unpublishing and removing are refused while a menu, the footer, a button, the announcement or
 *   another page or story links to it, and the refusal says where;
 * - `movePage` changes the order within a section (the side list of the section's pages).
 *
 * Every write needs content.edit.
 */

const NOT_FOUND = 'This page could not be found. It may have been removed. Please go back to Pages.'

export interface OfficePageRow {
  id: number
  href: string
  section: ContentSection
  slug: string
  fixed: boolean
  sort: number
  /** The draft's title when there is one, else the published one. */
  title: string
  status: 'draft' | 'published'
  hasDraft: boolean
  version: number
  updatedAt: Date
  /** Who saved it last (null for the starting content, loaded by a script). */
  updatedBy: string | null
}

/** Every page, by section and order, for the Pages screen (titles with their facts filled in, and who changed each last). */
export async function listOfficePages(): Promise<OfficePageRow[]> {
  const [rows, facts] = await Promise.all([db.select().from(contentPages).orderBy(asc(contentPages.section), asc(contentPages.sort), asc(contentPages.id)), currentFacts()])
  const titleOf = (value: unknown) => readableTitle(value, facts)
  const names = await staffNames(rows.map((r) => r.updatedBy))
  return rows.map((r) => ({
    id: r.id,
    href: r.href,
    section: r.section,
    slug: r.slug,
    fixed: r.fixed || isFixedPage(r.href),
    sort: r.sort,
    title: titleOf(r.draft) ?? titleOf(r.published) ?? r.href,
    status: r.status,
    hasDraft: r.draft != null,
    version: r.version,
    updatedAt: r.updatedAt,
    updatedBy: r.updatedBy ? (names.get(r.updatedBy) ?? null) : null,
  }))
}

export interface EditablePage {
  id: number
  href: string
  section: ContentSection
  slug: string
  fixed: boolean
  /** What the form starts from: the draft when there is one, else what is published. */
  value: PageDocument
  /** What is on the shop (null for a page never published). */
  published: PageDocument | null
  info: VersionInfo
}

/** A page for its editor, or null. */
export async function readPage(id: number): Promise<EditablePage | null> {
  const [row] = await db.select().from(contentPages).where(eq(contentPages.id, id))
  if (!row) return null
  const value = (row.draft ?? row.published) as PageDocument
  return {
    id: row.id,
    href: row.href,
    section: row.section,
    slug: row.slug,
    fixed: row.fixed || isFixedPage(row.href),
    value,
    published: (row.published as PageDocument | null) ?? null,
    info: await versionInfo(row, row.status === 'published'),
  }
}

/** A page's versions, newest first. */
export async function pageHistory(id: number, limit = 50): Promise<Revision[]> {
  return revisionsOf('page', String(id), limit)
}

function denied(actor: Actor): string | null {
  return can(actor.role, 'content.edit') ? null : refusalFor('content.edit')
}

async function lockPage(tx: Tx, id: number) {
  const [row] = await tx.select().from(contentPages).where(eq(contentPages.id, id)).for('update')
  return row ?? null
}

function expire(href: string, addresses: boolean) {
  expireSiteContent([PAGES_TAG, pageTag(href)], addresses ? ['editorial'] : [])
}

const check = (input: unknown) => checkForSave(pageDocumentSchema, input, { copy: pageFields, factsAllowed: true })

/** The address a new page in a section would have: "/help/" + its address part. */
export function pageHref(section: ContentSection, slug: string): string {
  return `${SECTION_PATHS[section].prefix}${slug}`
}

/**
 * Adds a page to Help, Legal or About, as a draft (not on the shop until published). Its
 * address cannot change afterwards. Needs content.edit.
 */
export async function createPage(actor: Actor, input: { section: string; slug: string; document: unknown }): Promise<SiteResult<{ id: number; href: string }>> {
  const no = denied(actor)
  if (no) return refused(no)
  if (!(CONTENT_SECTIONS as readonly string[]).includes(input.section)) return { ok: false, message: 'Please check the details.', fieldErrors: { section: 'Choose Help, Legal or About.' } }
  const section = input.section as ContentSection
  const slug = addressPart('the web address').safeParse(input.slug)
  if (!slug.success) return { ok: false, message: 'Please check the details.', fieldErrors: { slug: slug.error.issues[0]!.message } }
  const href = pageHref(section, slug.data)
  const verdict = await check(input.document)
  if (!verdict.ok) return verdict
  return db
    .transaction(async (tx): Promise<SiteResult<{ id: number; href: string }>> => {
      const [taken] = await tx.select({ id: contentPages.id }).from(contentPages).where(eq(contentPages.href, href))
      if (taken) return { ok: false, message: 'Please check the details.', fieldErrors: { slug: `The web address ${href} is already in use. Please choose another.` } }
      const [{ next } = { next: 0 }] = await tx
        .select({ next: sql<number>`coalesce(max(${contentPages.sort}), -1)::int + 1` })
        .from(contentPages)
        .where(eq(contentPages.section, section))
      const [row] = await tx
        .insert(contentPages)
        .values({ href, section, slug: slug.data, fixed: false, sort: next, published: null, draft: verdict.value, status: 'draft', version: 1, createdBy: actor.id, updatedBy: actor.id })
        .returning({ id: contentPages.id })
      await addRevision(tx, { kind: 'page', ref: String(row!.id), version: 1, snapshot: verdict.value, state: 'draft', staffId: actor.id })
      await recordAction(tx, actor, 'page.created', 'page', href, { id: row!.id, section })
      return { ok: true, id: row!.id, href, version: 1, notes: verdict.notes, message: `Page ${href} added as a draft. Publish it to show it in the shop.` }
    })
    .catch((error: unknown) => {
      // Two people adding the same address at once: the unique index decides.
      if ((error as { code?: string; cause?: { code?: string } })?.code === '23505' || (error as { cause?: { code?: string } })?.cause?.code === '23505') {
        return { ok: false as const, message: 'Please check the details.', fieldErrors: { slug: `The web address ${href} is already in use. Please choose another.` } }
      }
      throw error
    })
}

/** Saves a page's words as its draft, or (publish) puts them on the shop at once. */
export async function savePage(actor: Actor, id: number, input: unknown, version: number, { publish }: { publish: boolean }): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const verdict = await check(input)
  if (!verdict.ok) return verdict
  let href = ''
  let opened = false
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    href = row.href
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    const next = row.version + 1
    const now = new Date()
    opened = publish && row.status !== 'published'
    await tx
      .update(contentPages)
      .set(
        publish
          ? { published: verdict.value, draft: null, status: 'published', version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id }
          : { draft: verdict.value, version: next, updatedAt: now, updatedBy: actor.id },
      )
      .where(eq(contentPages.id, id))
    await addRevision(tx, { kind: 'page', ref: String(id), version: next, snapshot: verdict.value, state: publish ? 'published' : 'draft', staffId: actor.id })
    await recordAction(tx, actor, publish ? 'page.published' : 'page.draft_saved', 'page', row.href, { id, version: next, changed: changedPaths(row.draft ?? row.published, verdict.value) })
    return {
      ok: true,
      version: next,
      notes: verdict.notes,
      message: publish ? `Page ${row.href} published.` : `Page draft saved. Publish it to update ${row.href} in the shop.`,
    }
  })
  if (result.ok && publish) expire(href, opened)
  return result
}

/** Puts the page's draft on the shop (a new page opens at its address). */
export async function publishPage(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const [current] = await db.select({ draft: contentPages.draft, published: contentPages.published }).from(contentPages).where(eq(contentPages.id, id))
  if (!current) return refused(NOT_FOUND)
  const verdict = await check(current.draft ?? current.published)
  if (!verdict.ok) return { ...verdict, message: 'The page could not be published. Please correct the highlighted fields.' }
  let href = ''
  let opened = false
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    href = row.href
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    if (row.draft == null && row.status === 'published') return refused('There are no unpublished changes to publish.')
    opened = row.status !== 'published'
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(contentPages)
      .set({ published: verdict.value, draft: null, status: 'published', version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id })
      .where(eq(contentPages.id, id))
    await addRevision(tx, { kind: 'page', ref: String(id), version: next, snapshot: verdict.value, state: 'published', staffId: actor.id })
    await recordAction(tx, actor, 'page.published', 'page', row.href, { id, version: next, changed: changedPaths(row.published, verdict.value) })
    return { ok: true, version: next, notes: verdict.notes, message: `Page ${row.href} published.` }
  })
  if (result.ok) expire(href, opened)
  return result
}

/** Drops the page's draft; the shop keeps what it shows. */
export async function discardPageDraft(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    if (row.draft == null) return refused('There are no unpublished changes to discard.')
    if (row.published == null) return refused('This page has never been published, so its draft cannot be discarded. Remove the page instead.')
    const next = row.version + 1
    await tx.update(contentPages).set({ draft: null, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(contentPages.id, id))
    await recordAction(tx, actor, 'page.draft_discarded', 'page', row.href, { id, version: next })
    return { ok: true, version: next, message: 'Page changes discarded. The shop has not changed, and the draft remains in the version history.' }
  })
}

/** Why a page cannot be taken off the shop: a fixed page, or links to it (listed). Null when it can. */
async function closingProblem(row: { id: number; href: string; fixed: boolean }, what: 'unpublished' | 'removed'): Promise<string | null> {
  // By its address as well as its row: a database loaded before a page joined FIXED_PAGES keeps it too.
  if (row.fixed || isFixedPage(row.href)) return `${row.href} is a fixed page. It can be edited but not ${what}.`
  const places = await whereLinked(row.href, { kind: 'page', ref: String(row.id) })
  if (places.length) return `${row.href} cannot be ${what} while ${placesSentence(places)} link${places.length === 1 ? 's' : ''} to it. Remove those links first.`
  return null
}

/** Takes a page off the shop (its address answers 404); its words are kept as the draft. */
export async function unpublishPage(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const [current] = await db.select().from(contentPages).where(eq(contentPages.id, id))
  if (!current) return refused(NOT_FOUND)
  if (current.status !== 'published') return refused('This page is not published.')
  const problem = await closingProblem(current, 'unpublished')
  if (problem) return refused(problem)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    const next = row.version + 1
    await tx
      .update(contentPages)
      .set({ status: 'draft', draft: row.draft ?? row.published, version: next, updatedAt: new Date(), updatedBy: actor.id })
      .where(eq(contentPages.id, id))
    await recordAction(tx, actor, 'page.unpublished', 'page', row.href, { id, version: next })
    return { ok: true, version: next, message: `Page ${row.href} unpublished. Its content is kept as a draft.` }
  })
  if (result.ok) expire(current.href, true)
  return result
}

/** Removes a page for good (refused for fixed pages and while anything links to it). Its versions stay in the history. */
export async function removePage(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const [current] = await db.select().from(contentPages).where(eq(contentPages.id, id))
  if (!current) return refused(NOT_FOUND)
  const problem = await closingProblem(current, 'removed')
  if (problem) return refused(problem)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    await tx.delete(contentPages).where(eq(contentPages.id, id))
    await recordAction(tx, actor, 'page.removed', 'page', row.href, { id, title: readableTitle(row.draft ?? row.published, await currentFacts()) })
    return { ok: true, version: row.version, message: `Page ${row.href} removed.` }
  })
  if (result.ok) expire(current.href, true)
  return result
}

/** Moves a page one place earlier or later in its section's list. */
export async function movePage(actor: Actor, id: number, direction: 'up' | 'down'): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const siblings = await tx.select({ id: contentPages.id }).from(contentPages).where(eq(contentPages.section, row.section)).orderBy(asc(contentPages.sort), asc(contentPages.id)).for('update')
    const order = siblings.map((s) => s.id)
    const at = order.indexOf(id)
    const to = direction === 'up' ? at - 1 : at + 1
    if (to < 0 || to >= order.length) return refused(direction === 'up' ? 'This page is already first.' : 'This page is already last.')
    ;[order[at], order[to]] = [order[to]!, order[at]!]
    for (const [sort, pageId] of order.entries()) await tx.update(contentPages).set({ sort }).where(and(eq(contentPages.id, pageId), eq(contentPages.section, row.section)))
    await recordAction(tx, actor, 'page.moved', 'page', row.href, { id, direction })
    return { ok: true, version: row.version, message: direction === 'up' ? 'Page moved up.' : 'Page moved down.' }
  })
  if (result.ok) expireSiteContent([PAGES_TAG])
  return result
}

/** Brings back an older version of a page as its draft (to check and publish). */
export async function restorePage(actor: Actor, id: number, revisionId: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const revision = await revisionById('page', String(id), revisionId)
  if (!revision) return refused('This version could not be found. Please reload the page.')
  const verdict = await check(revision.snapshot)
  if (!verdict.ok) return { ...verdict, message: 'This version cannot be restored because part of it is out of date, for example a link to a page that has been removed. Please choose another version, or edit the current one.' }
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    const next = row.version + 1
    await tx.update(contentPages).set({ draft: verdict.value, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(contentPages.id, id))
    await addRevision(tx, { kind: 'page', ref: String(id), version: next, snapshot: verdict.value, state: 'draft', staffId: actor.id, note: restoredNote(revision) })
    await recordAction(tx, actor, 'page.restored', 'page', row.href, { id, version: next, from: revision.version })
    return { ok: true, version: next, notes: verdict.notes, message: `Version ${revision.version} restored as a draft. Publish it to update the shop.` }
  })
}
