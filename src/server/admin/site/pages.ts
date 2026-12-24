import 'server-only'

import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import type { ContentSection } from '@/content/types'
import { istDay } from '@/lib/dates'
import { CONTENT_SECTIONS, isFixedPage, mayUnpublish, pageDocumentSchema, SECTION_PATHS, type PageDocument } from '@/lib/site/content'
import { pageFields } from '@/lib/site/copy-fields'
import { CATEGORIES_TAG, PAGES_TAG, pageTag } from '@/lib/site/documents'
import { addressPart } from '@/lib/site/fields'
import { GONE_MESSAGE, HISTORY_PAGE, restoredNote } from '@/lib/site/versions'
import { db, type Tx } from '../../db/client'
import { contentPages } from '../../db/schema'
import { pageRow, pageRows } from '../../site/rows'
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
import { linkedPlaces, placesSentence, whereLinked } from './usage'

/*
 * The office's engine for the written pages (content_pages): the help, legal, house and campaign pages.
 * The same pattern as documents (./documents.ts): drafts, publish, versions, the conflict refusal,
 * audit entries and cache tags, with what pages add:
 *
 * - a page lives at `href` (/help/<slug>, /legal/<slug>, /about/<slug>, /offers/<slug>), which
 *   ./addresses.ts changes; the fixed pages (FIXED_PAGES: /about, the Terms, Delivery…) are editable
 *   but keep their address and cannot be removed, nor unpublished, but for About and Credits once
 *   nothing links to them;
 * - a new page starts as a draft, not on the shop; publishing it opens its address at once (the
 *   proxy's list of addresses is read again), unpublishing or removing it closes it (404);
 * - unpublishing may leave links behind (the shop shows them as plain words, or leaves the menu link
 *   or button out, until the page is back; the dialog lists them); removing is refused while
 *   anything links to it, and the refusal says where (./removed.ts brings a removed page back);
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
  /** When the draft goes on the shop by itself, or null. */
  scheduledAt: Date | null
  version: number
  updatedAt: Date
  /** Who saved it last (null for the starting content, loaded by a script). */
  updatedBy: string | null
  /** Published, with nothing on the site linking to it (the shop's own screens link to most fixed pages). */
  unlinked: boolean
}

/** Every page, by section and order, for the Pages screen (titles with their facts filled in, and who changed each last). */
export async function listOfficePages(): Promise<OfficePageRow[]> {
  const [rows, facts, linked] = await Promise.all([pageRows(), currentFacts(), linkedPlaces()])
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
    scheduledAt: r.scheduledAt,
    version: r.version,
    updatedAt: r.updatedAt,
    updatedBy: r.updatedBy ? (names.get(r.updatedBy) ?? null) : null,
    unlinked: r.status === 'published' && mayUnpublish(r.href) && !linked.has(r.href),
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
  const row = await pageRow(id)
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
export async function pageHistory(id: number, before?: number): Promise<Revision[]> {
  return revisionsOf('page', String(id), HISTORY_PAGE, before)
}

function denied(actor: Actor): string | null {
  return can(actor.role, 'content.edit') ? null : refusalFor('content.edit')
}

async function lockPage(tx: Tx, id: number) {
  const [row] = await tx.select().from(contentPages).where(eq(contentPages.id, id)).for('update')
  return settleLocked(tx, row, 'page', String(id), (now) => tx.update(contentPages).set(now).where(eq(contentPages.id, id)))
}

function expire(href: string, addresses: boolean) {
  // Links to a page that opened or closed come back or go, everywhere on the shop.
  expireSiteContent([PAGES_TAG, pageTag(href), ...(addresses ? [CATEGORIES_TAG] : [])], addresses ? ['editorial'] : [])
}

/** Every check for what goes on the shop; a draft needs its title and safe addresses, and the rest is asked for on publishing. */
const check = (input: unknown, publication: Publication, before?: unknown) => checkFor(publication, pageDocumentSchema, input, { copy: pageFields, factsAllowed: true, titled: true, before })

/**
 * "Last updated" of a page as it is published, now or at a time set: that day at the latest, as no page
 * was updated on a day to come. A date that is today's, or the day the page was to be published on
 * before its time was moved, is the day of this change, so it becomes the new one.
 */
function datedFor(input: unknown, published: Date, planned: Date | null): unknown {
  const updated = (input as { updated?: unknown } | null)?.updated
  const day = istDay(published)
  if (typeof updated !== 'string' || !updated || updated === day) return input
  const moves = updated > day || updated === istDay() || (planned !== null && updated === istDay(planned))
  return moves ? { ...(input as object), updated: day } : input
}

/** The address a new page in a section would have: "/help/" + its address part. */
export function pageHref(section: ContentSection, slug: string): string {
  return `${SECTION_PATHS[section].prefix}${slug}`
}

/**
 * Adds a page to Help, Legal, About or the campaigns, as a draft (not on the shop until published), or a
 * copy of one. Needs content.edit.
 */
export async function createPage(actor: Actor, input: { section: string; slug: string; document: unknown; publication?: Publication }, copied?: Copied): Promise<SiteResult<{ id: number; href: string }>> {
  const no = denied(actor)
  if (no) return refused(no)
  if (!(CONTENT_SECTIONS as readonly string[]).includes(input.section)) return { ok: false, message: 'Please check the details.', fieldErrors: { section: 'Choose Help, Legal, About or Campaign.' } }
  const section = input.section as ContentSection
  const slug = addressPart('the web address').safeParse(input.slug)
  if (!slug.success) return { ok: false, message: 'Please check the details.', fieldErrors: { slug: slug.error.issues[0]!.message } }
  const href = pageHref(section, slug.data)
  const publication = input.publication ?? { publish: false }
  const late = timeRefusal(publication.at)
  if (late) return late
  const verdict = await check(input.document, publication)
  if (!verdict.ok) return verdict
  return transactOnce(copied?.form, { copyOf: copied?.of }, async (tx): Promise<SiteResult<{ id: number; href: string }>> => {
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
    const message = copied ? `Page duplicated as a draft at ${href}.` : `Page ${href} added as a draft. ${verdict.finished ? 'Publish it to show it in the shop.' : UNFINISHED_LINE}`
    return { ok: true, id: row!.id, href, version: 1, notes: verdict.notes, message }
  }).catch((error: unknown) => {
    // Two people adding the same address at once: the unique index decides.
    if ((error as { code?: string; cause?: { code?: string } })?.code === '23505' || (error as { cause?: { code?: string } })?.cause?.code === '23505') {
      return { ok: false as const, message: 'Please check the details.', fieldErrors: { slug: `The web address ${href} is already in use. Please choose another.` } }
    }
    throw error
  })
}

/**
 * A copy of a page as a draft, at an address of its own: the words staff see now (the draft, or what
 * is in the shop), its title marked as a copy. A fixed page can be copied; the copy is an ordinary one.
 */
export async function duplicatePage(actor: Actor, id: number, form?: unknown): Promise<SiteResult<{ id: number; href: string }>> {
  const no = denied(actor)
  if (no) return refused(no)
  const row = await pageRow(id)
  if (!row) return refused(NOT_FOUND)
  const slug = await freeCopyOf(row.slug, async (slugs) => {
    const taken = await db.select({ slug: contentPages.slug }).from(contentPages).where(and(eq(contentPages.section, row.section), inArray(contentPages.slug, slugs)))
    return taken.map((page) => page.slug)
  })
  return createPage(actor, { section: row.section, slug, document: asCopy(row.draft ?? row.published) }, { of: id, form })
}

/** Saves a page's words as its draft, or (publish) puts them on the shop at once. The result carries the words when publishing them moved their date (`datedFor`). */
export async function savePage(actor: Actor, id: number, input: unknown, version: number, { publish, at = null }: Publication): Promise<SiteResult<{ value?: unknown }>> {
  const no = denied(actor)
  if (no) return refused(no)
  const late = timeRefusal(at)
  if (late) return late
  const current = await pageRow(id)
  if (!current) return refused(GONE_MESSAGE)
  const newer = await conflictFor(db, current, version, actor)
  if (newer) return newer
  const document = publish || at ? datedFor(input, at ?? new Date(), current.scheduledAt) : input
  const verdict = await check(document, { publish, at }, current.published)
  if (!verdict.ok) return verdict
  let href = ''
  let opened = false
  const result = await db.transaction(async (tx): Promise<SiteResult<{ value?: unknown }>> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    href = row.href
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    // Saving a draft that is already scheduled keeps its time, so it stays complete.
    const due = publish ? null : (at ?? row.scheduledAt)
    if (due && !verdict.finished) return scheduledRefusal(due, verdict.missing)
    const next = row.version + 1
    const now = new Date()
    opened = publish && row.status !== 'published'
    await tx
      .update(contentPages)
      .set(
        publish
          ? { published: verdict.value, draft: null, status: 'published', version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id, ...NOT_SCHEDULED }
          : { draft: verdict.value, version: next, updatedAt: now, updatedBy: actor.id, ...(at ? { scheduledAt: at, scheduledBy: actor.id } : {}) },
      )
      .where(eq(contentPages.id, id))
    await addRevision(tx, { kind: 'page', ref: String(id), version: next, snapshot: verdict.value, state: publish ? 'published' : 'draft', staffId: actor.id })
    await recordAction(tx, actor, publish ? 'page.published' : at ? 'page.scheduled' : 'page.draft_saved', 'page', row.href, { id, version: next, ...(at ? { at: at.toISOString() } : {}), changed: changedPaths(row.draft ?? row.published, verdict.value) })
    return {
      ok: true,
      version: next,
      notes: verdict.notes,
      ...(document === input ? {} : { value: verdict.value }),
      message: publish
        ? `Page ${row.href} published.`
        : at
          ? `Page ${row.href} scheduled. ${scheduledLine(at)}`
          : `Page draft saved. ${due ? scheduledLine(due) : verdict.finished ? `Publish it to update ${row.href} in the shop.` : UNFINISHED_LINE}`,
    }
  })
  // A time set or moved too: the shop's cached reads end at the next one.
  if (result.ok && (publish || at)) expire(href, opened)
  return result
}

/** Puts the page's draft on the shop (a new page opens at its address). */
export async function publishPage(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const current = await pageRow(id)
  if (!current) return refused(NOT_FOUND)
  const newer = await conflictFor(db, current, version, actor)
  if (newer) return newer
  const verdict = await check(datedFor(current.draft ?? current.published, new Date(), current.scheduledAt), { publish: true }, current.published)
  if (!verdict.ok) return { ...verdict, message: 'The page could not be published. Please correct the highlighted fields.' }
  let href = ''
  let opened = false
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    href = row.href
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (row.draft == null && row.status === 'published') return refused('There are no unpublished changes to publish.')
    opened = row.status !== 'published'
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(contentPages)
      .set({ published: verdict.value, draft: null, status: 'published', version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id, ...NOT_SCHEDULED })
      .where(eq(contentPages.id, id))
    await addRevision(tx, { kind: 'page', ref: String(id), version: next, snapshot: verdict.value, state: 'published', staffId: actor.id })
    await recordAction(tx, actor, 'page.published', 'page', row.href, { id, version: next, changed: changedPaths(row.published, verdict.value) })
    return { ok: true, version: next, notes: verdict.notes, message: `Page ${row.href} published.` }
  })
  if (result.ok) expire(href, opened)
  return result
}

/** Takes back the time a page was to go on the shop: its draft stays, and nothing is published. */
export async function unschedulePage(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  let href = ''
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    href = row.href
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (!row.scheduledAt) return refused(NOTHING_SCHEDULED)
    const next = row.version + 1
    await tx.update(contentPages).set({ ...NOT_SCHEDULED, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(contentPages.id, id))
    await recordAction(tx, actor, 'page.unscheduled', 'page', row.href, { id, version: next, from: row.scheduledAt.toISOString() })
    return { ok: true, version: next, message: UNSCHEDULED_MESSAGE }
  })
  if (result.ok) expire(href, false)
  return result
}

/** Drops the page's draft; the shop keeps what it shows. */
export async function discardPageDraft(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (row.draft == null) return refused('There are no unpublished changes to discard.')
    if (row.published == null) return refused('This page has never been published, so its draft cannot be discarded. Remove the page instead.')
    const next = row.version + 1
    await tx.update(contentPages).set({ draft: null, version: next, updatedAt: new Date(), updatedBy: actor.id, ...NOT_SCHEDULED }).where(eq(contentPages.id, id))
    await recordAction(tx, actor, 'page.draft_discarded', 'page', row.href, { id, version: next })
    return { ok: true, version: next, message: 'Page changes discarded. The shop has not changed, and the draft remains in the version history.' }
  })
}

/** Why a page cannot be taken off the shop: the shop's own screens link to a fixed page; About and Credits, which they do not, wait until no menu or page links to them. Null when it can. */
async function unpublishProblem(row: { id: number; href: string }): Promise<string | null> {
  if (!mayUnpublish(row.href)) return `${row.href} is a fixed page. It can be edited but not unpublished.`
  if (!isFixedPage(row.href)) return null
  const places = await whereLinked(row.href, { kind: 'page', ref: String(row.id) })
  return places.length ? `${row.href} cannot be unpublished while ${placesSentence(places)} link${places.length === 1 ? 's' : ''} to it. Remove those links first.` : null
}

/** Why a page cannot be removed: a fixed page, or links to it (listed), which could then never open. Null when it can. */
async function removalProblem(row: { id: number; href: string; fixed: boolean }): Promise<string | null> {
  // By its address as well as its row: a database loaded before a page joined FIXED_PAGES keeps it too.
  if (row.fixed || isFixedPage(row.href)) return `${row.href} is a fixed page. It can be edited but not removed.`
  const places = await whereLinked(row.href, { kind: 'page', ref: String(row.id) })
  if (places.length) return `${row.href} cannot be removed while ${placesSentence(places)} link${places.length === 1 ? 's' : ''} to it. Remove those links first.`
  return null
}

/** Takes a page off the shop (its address answers 404, and links to it read as plain words or leave the menus: src/server/open-addresses.ts); its words are kept as the draft. */
export async function unpublishPage(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const current = await pageRow(id)
  if (!current) return refused(NOT_FOUND)
  if (current.status !== 'published') return refused('This page is not published.')
  const problem = await unpublishProblem(current)
  if (problem) return refused(problem)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    const next = row.version + 1
    await tx
      .update(contentPages)
      .set({ status: 'draft', draft: row.draft ?? row.published, version: next, updatedAt: new Date(), updatedBy: actor.id, ...NOT_SCHEDULED })
      .where(eq(contentPages.id, id))
    await recordAction(tx, actor, 'page.unpublished', 'page', row.href, { id, version: next })
    return { ok: true, version: next, message: `Page ${row.href} unpublished. Its content is kept as a draft.` }
  })
  if (result.ok) expire(current.href, true)
  return result
}

/** Removes a page (refused for fixed pages and while anything links to it). Its versions stay, and ./removed.ts can bring it back. */
export async function removePage(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return refused(no)
  const current = await pageRow(id)
  if (!current) return refused(NOT_FOUND)
  const problem = await removalProblem(current)
  if (problem) return refused(problem)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    await keepWords(tx, actor, 'page', row)
    await tx.delete(contentPages).where(eq(contentPages.id, id))
    await recordAction(tx, actor, 'page.removed', 'page', row.href, { id, version: row.version, title: readableTitle(row.draft ?? row.published, await currentFacts()) })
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
  const current = await pageRow(id)
  if (!current) return refused(GONE_MESSAGE)
  const newer = await conflictFor(db, current, version, actor)
  if (newer) return newer
  const verdict = await check(await withAddressesNow(pageDocumentSchema, revision.snapshot), { publish: false }, current.published)
  if (!verdict.ok) return { ...verdict, message: 'This version cannot be restored because part of it can no longer be used. Please choose another version, or edit the current one.' }
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockPage(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    const next = row.version + 1
    await tx.update(contentPages).set({ draft: verdict.value, version: next, updatedAt: new Date(), updatedBy: actor.id, ...NOT_SCHEDULED }).where(eq(contentPages.id, id))
    await addRevision(tx, { kind: 'page', ref: String(id), version: next, snapshot: verdict.value, state: 'draft', staffId: actor.id, note: restoredNote(revision) })
    await recordAction(tx, actor, 'page.restored', 'page', row.href, { id, version: next, from: revision.version })
    return { ok: true, version: next, notes: verdict.notes, message: `Version ${revision.version} restored as a draft. ${row.scheduledAt ? 'It is no longer scheduled. ' : ''}${verdict.finished ? 'Publish it to update the shop.' : UNFINISHED_LINE}` }
  })
}
