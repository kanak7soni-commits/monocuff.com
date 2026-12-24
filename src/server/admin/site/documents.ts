import 'server-only'

import { isDeepStrictEqual } from 'node:util'
import { eq } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { SPECIAL_COLLECTIONS } from '@/lib/listing'
import type { CollectionsDocument } from '@/lib/site/content'
import { DOCUMENTS, documentTag, SETTINGS_TAG, STORIES_TAG, type DocumentDefinition, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import type { PathList } from '@/lib/catalogue-changes'
import { asWritten } from '@/lib/site/read-by-part'
import { HISTORY_PAGE, restoredNote, STARTING_CONTENT_NOTE } from '@/lib/site/versions'
import { keepsPassing } from '@/lib/site/within-checks'
import { answerWaitingRequests, queuedMessages } from '../../back-in-stock'
import { db, type Tx } from '../../db/client'
import { siteDocuments } from '../../db/schema'
import { wordsOfDatedPages } from '../../site'
import { documentRow } from '../../site/rows'
import { checked, withEarlierBands } from '../../site/stored'
import { startingDocument } from '../../site/starting-content'
import { recordAction } from '../audit'
import { removedChartProblem } from '../size-charts'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { withAddressesNow } from './addresses'
import {
  addRevision,
  changedPaths,
  checkFor,
  checkForSave,
  conflictFor,
  NOT_SCHEDULED,
  NOTHING_SCHEDULED,
  revisionById,
  revisionsOf,
  scheduledLine,
  scheduledRefusal,
  settleLocked,
  timeRefusal,
  UNFINISHED_LINE,
  UNSCHEDULED_MESSAGE,
  versionInfo,
  type Actor,
  type Publication,
  type Revision,
  type SiteFailure,
  type SiteResult,
  type VersionInfo,
} from './engine'
import { dateChangedPages } from './page-dates'
import { takenAddresses } from './paths'
import { appearanceProblems } from '@/lib/site/appearance'
import { deliveryProblems, policiesProblems, type AppearanceSettings, type DeliverySettings, type PoliciesSettings } from '@/lib/site/settings'
import type { SizeCharts } from '@/lib/site/size-charts'
import type { ShopStatus } from '@/lib/site/shop-status'
import { NO_LINKS, whereWrittenAsLink } from '@/lib/written-links'
import { getDyeBook } from '../../site/dye-book'

/*
 * The office's engine for the site's documents (src/lib/site/documents.ts): the settings groups,
 * the menus and footer, the announcement, the home page, the collection words, the journal's page
 * and the size charts. One row per key in site_documents.
 *
 * - Settings and lists publish on save (`saveDocument(…, { publish: true })`; they keep no draft).
 * - The home page, collection words and the journal's page keep a draft: `saveDocument(…,
 *   { publish: false })` saves it, `publishDocument` puts it on the shop, `discardDocumentDraft`
 *   drops it. `saveDocument(…, { publish: true })` saves and publishes in one step.
 * - Every write carries the version the form was opened at; a newer one stored is refused with who
 *   saved it and when (the conflict refusal), so nobody overwrites a colleague's change unseen.
 * - Every write keeps a version in content_revisions, writes an audit entry in the same
 *   transaction, and then expires the document's cache tags (and every fact's, for settings). What
 *   goes on the shop also dates the written pages that it made read differently (./page-dates.ts).
 * - `restoreDocument` brings back an older version as a new one: published at once for settings,
 *   as the draft for documents that keep one (to check and publish).
 * - A draft may be unfinished (`checkForDraft` in ./engine.ts); what is published passes every check.
 * - A draft can be given a time to go on the shop (`at`), and lose it again (`unscheduleDocument`).
 *   Publishing, discarding and restoring clear it.
 *
 * Who may write: the document's `edit` permission (content.edit; settings.policies for the Shop status,
 * Policies and Delivery screens, owners and managers; settings.edit for the owner's other settings).
 * Reading needs content.view, checked by the page.
 */

export interface EditableDocument<K extends DocumentKey> {
  key: K
  label: string
  changes: string
  shopHref: string
  drafts: boolean
  /** What the form starts from: the draft when there is one, else what is on the shop. */
  value: DocumentValue<K>
  /** What is on the shop now. */
  published: DocumentValue<K>
  info: VersionInfo
}

/** A document's definition, with its schema and copy fields as one type (the table's rows each have their own). */
const documentDefinition = (key: DocumentKey) => DOCUMENTS[key] as unknown as DocumentDefinition

/** The row, created with the starting content the first time it is written (a document added to the code after the content was loaded). */
async function lockRow(tx: Tx, key: DocumentKey) {
  const inserted = await tx
    .insert(siteDocuments)
    .values({ key, published: startingDocument(key), version: 1 })
    .onConflictDoNothing()
    .returning({ key: siteDocuments.key })
  if (inserted.length) await addRevision(tx, { kind: 'document', ref: key, version: 1, snapshot: startingDocument(key), state: 'published', staffId: null, note: STARTING_CONTENT_NOTE })
  const [row] = await tx.select().from(siteDocuments).where(eq(siteDocuments.key, key)).for('update')
  return (await settleLocked(tx, row, 'document', key, (now) => tx.update(siteDocuments).set(now).where(eq(siteDocuments.key, key))))!
}

/** A document for its editor: the value to start from, what is on the shop, and its version. */
export async function readDocument<K extends DocumentKey>(key: K): Promise<EditableDocument<K>> {
  const definition = documentDefinition(key)
  const row = await documentRow(key)
  const read = checked(definition.schema, row?.published, () => startingDocument(key), key) as DocumentValue<K>
  const published = await withEarlierBands(key, read)
  // Words that no longer pass their checks, in a draft or on the shop, are still offered as they were written, so nothing typed is lost.
  const value = await withEarlierBands(key, row?.draft ? (row.draft as DocumentValue<K>) : asWritten(definition.schema, row?.published, read))
  const info: VersionInfo = row
    ? await versionInfo(row, row.published != null)
    : { version: 1, hasDraft: false, isPublished: true, updatedAt: new Date(0), updatedBy: null, publishedAt: null, publishedBy: null, scheduledAt: null, scheduledBy: null }
  return { key, label: definition.label, changes: definition.changes, shopHref: definition.shopHref, drafts: definition.drafts, value, published, info }
}

/** What a change is checked against: what is in the shop now, whose links never stop the change, and the refusal when a colleague saved since `version`. */
async function storedNow(key: DocumentKey, version: number, actor: Actor): Promise<{ before: unknown; conflict: SiteFailure | null }> {
  const row = await documentRow(key)
  return { before: row?.published ?? startingDocument(key), conflict: row ? await conflictFor(db, row, version, actor) : null }
}

/** The tags and path lists a change to a document expires. */
function invalidation(key: DocumentKey): { tags: string[]; lists: PathList[] } {
  const tags = [documentTag(key)]
  if (key.startsWith('settings.')) tags.push(SETTINGS_TAG)
  // Turning the journal off or on takes its stories, and every link to them, with it.
  if (key === 'journal.index') tags.push(STORIES_TAG)
  // Turning a side off or on changes which collections, products and stories answer.
  // Closing the shop is answered by the proxy, which reads the status again at once.
  // The Fabrics section on or off: its addresses, and the fabrics in the menus, search and the home page.
  if (key === 'fabrics.index') return { tags: [...tags, 'catalog'], lists: ['editorial'] }
  const lists: PathList[] = key === 'settings.sides' ? ['collections', 'products', 'editorial'] : key === 'journal.index' ? ['editorial'] : key === 'settings.status' ? ['status'] : []
  return { tags, lists }
}

/** The refusal of a link written in the words of a settings screen, which draw none; the checks of a document that says which of its words are which refuse them there. */
function linkRefusal(key: DocumentKey, value: unknown): SiteFailure | null {
  const definition: DocumentDefinition = DOCUMENTS[key]
  const linked = definition.copy || typeof definition.facts === 'function' ? [] : whereWrittenAsLink(value)
  if (!linked.length) return null
  const fields = linked.length === 1 ? 'the highlighted field' : `the ${linked.length} highlighted fields`
  return { ok: false, message: `Please check ${fields}. Your changes have not been saved.`, fieldErrors: Object.fromEntries(linked.map((path) => [path.join('.'), NO_LINKS])) }
}

/**
 * What a document must pass beyond its schema and the copy checks: a palette (Settings, Appearance)
 * whose text would be too faint to read is refused, with each pair named beside its colours
 * (DESIGN.md §4.3, the check tests/unit/theme.test.ts runs on tokens.css); and a time to close or to open the
 * shop again that has already passed is refused (Settings, Shop status), as are policies and delivery
 * settings that contradict each other (`policiesProblems`, `deliveryProblems`, src/lib/site/settings.ts).
 * Null when it passes.
 */
function documentRefusal(key: DocumentKey, value: unknown): SiteFailure | null {
  if (key === 'settings.status') {
    const { mode, startsAt, opensAt } = value as ShopStatus
    const isPast = (at: string | null) => mode !== 'open' && at !== null && Date.parse(at) <= Date.now()
    const past = isPast(startsAt) ? 'startsAt' : isPast(opensAt) ? 'opensAt' : null
    if (!past) return null
    const message = 'Choose a date and time in the future, or leave the field blank.'
    return { ok: false, message: `This date and time has already passed. ${message}`, fieldErrors: { [past]: message } }
  }
  if (key === 'settings.policies' || key === 'settings.delivery') {
    const problems = key === 'settings.policies' ? policiesProblems(value as PoliciesSettings) : deliveryProblems(value as DeliverySettings)
    const messages = [...new Set(Object.values(problems))]
    return messages.length ? { ok: false, message: `${messages.join(' ')} Your changes have not been saved.`, fieldErrors: problems } : null
  }
  if (key !== 'settings.appearance') return null
  const book = getDyeBook()
  if (!book) return refused('The default colours could not be loaded, so these colours cannot be checked. Your changes have not been saved. Please try again later.')
  const problems = appearanceProblems(value as AppearanceSettings, book)
  const messages = [...new Set(Object.values(problems))]
  if (!messages.length) return null
  return {
    ok: false,
    message: messages.length === 1 ? `${messages[0]} Your changes have not been saved.` : `${messages.length} colour pairs are too faint to read. Your changes have not been saved.`,
    fieldErrors: problems,
  }
}

/** What the collections document holds for one collection of the men's side, by its address; null for nothing. */
function wordsAt(words: Partial<CollectionsDocument> | null | undefined, slug: string): unknown {
  const key = `men/${slug}`
  const parts = [words?.introductions?.[key], words?.search?.[key], words?.pictures?.[key], words?.sorts?.[key]].map((part) => part || null)
  const rows = (words?.lookRows ?? []).filter((row) => row.side === 'men' && row.slug === slug)
  // As it is stored: what has no value is left out.
  return rows.length || parts.some((part) => part !== null) ? JSON.parse(JSON.stringify({ parts, rows })) : null
}

/**
 * Words written for a collection that is no longer at the address the screen was opened with: it has moved or has been
 * removed since, and nobody would find them there. Those that were already stored there stop nothing.
 */
async function lostCollection(tx: Tx, words: CollectionsDocument, stored: unknown): Promise<SiteFailure | null> {
  const keys = [words.introductions, words.search, words.pictures, words.sorts].flatMap((part) => Object.keys(part ?? {}))
  const slugs = new Set([...keys.flatMap((key) => (key.startsWith('men/') ? [key.slice(4)] : [])), ...words.lookRows.flatMap((row) => (row.side === 'men' ? [row.slug] : []))])
  const known = new Set<string>([...SPECIAL_COLLECTIONS, ...(await takenAddresses(tx))])
  const lost = [...slugs].some((slug) => {
    if (known.has(slug)) return false
    const written = wordsAt(words, slug)
    return written !== null && !isDeepStrictEqual(written, wordsAt(stored as Partial<CollectionsDocument> | null, slug))
  })
  return lost ? refused('This collection has been removed, or its web address has been changed, since you opened this screen. Your changes have not been saved. Copy any text you want to keep, then open the collection again from Collections.') : null
}

function permitted(actor: Actor, key: DocumentKey): string | null {
  const needed = DOCUMENTS[key].edit
  if (!can(actor.role, needed)) return refusalFor(needed)
  // The shop sells men only (STITCHFORD.md §3): the sides are pinned, never saved or restored here.
  if (key === 'settings.sides') return 'The shop sells men’s clothing only, so this setting cannot be changed.'
  return null
}

/**
 * Saves a document: checked (schema, facts, copy checks; problems by field), refused if someone
 * saved a newer version since `version`, then kept as a version. `publish: true` puts it on the shop
 * (always, for a document without drafts); `publish: false` keeps it as the draft, finished or not,
 * and `at` with it puts that draft on the shop at a time ("Publish on").
 */
export async function saveDocument<K extends DocumentKey>(actor: Actor, key: K, input: unknown, version: number, { publish, at = null }: Publication): Promise<SiteResult> {
  const denied = permitted(actor, key)
  if (denied) return refused(denied)
  const definition = documentDefinition(key)
  const live = publish || !definition.drafts
  const late = timeRefusal(at)
  if (late) return late
  const { before, conflict: newer } = await storedNow(key, version, actor)
  if (newer) return newer
  const verdict = await checkFor({ publish: live, at }, definition.schema, input, { copy: definition.copy, factsAllowed: definition.facts, before })
  if (!verdict.ok) return verdict
  const refusal = linkRefusal(key, verdict.value) ?? documentRefusal(key, verdict.value)
  if (refusal) return refusal
  const value = verdict.value
  const words = live ? await wordsOfDatedPages() : null

  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    const inUse = key === 'size-charts' ? await removedChartProblem(tx, row.published, value as SizeCharts) : null
    if (inUse) return refused(`${inUse} Your changes have not been saved.`)
    const lost = key === 'collections' ? await lostCollection(tx, value as CollectionsDocument, row.draft ?? row.published) : null
    if (lost) return lost
    // Saving a draft that is already scheduled keeps its time, so it stays complete.
    const due = live ? null : (at ?? row.scheduledAt)
    if (due && !verdict.finished) return scheduledRefusal(due, verdict.missing)
    const next = row.version + 1
    const now = new Date()
    const changed = changedPaths(live ? row.published : (row.draft ?? row.published), value)
    await tx
      .update(siteDocuments)
      .set(live ? { published: value, draft: null, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id, ...NOT_SCHEDULED } : { draft: value, version: next, updatedAt: now, updatedBy: actor.id, ...(at ? { scheduledAt: at, scheduledBy: actor.id } : {}) })
      .where(eq(siteDocuments.key, key))
    await addRevision(tx, { kind: 'document', ref: key, version: next, snapshot: value, state: live ? 'published' : 'draft', staffId: actor.id })
    await recordAction(tx, actor, live ? (definition.drafts ? 'document.published' : 'document.saved') : at ? 'document.scheduled' : 'document.draft_saved', 'document', key, { version: next, ...(at ? { at: at.toISOString() } : {}), changed })
    return {
      ok: true,
      version: next,
      notes: verdict.notes,
      message: live
        ? `${definition.label} ${definition.drafts ? 'published' : 'saved'}.`
        : at
          ? `${definition.label} scheduled. ${scheduledLine(at)}`
          : `${definition.label} draft saved. ${due ? scheduledLine(due) : verdict.finished ? (definition.publishLine ?? 'Publish it to update the shop.') : UNFINISHED_LINE}`,
    }
  })
  // A time set or moved too: the shop's cached reads end at the next one.
  if (result.ok && (live || at)) {
    const { tags, lists } = invalidation(key)
    expireSiteContent(tags, lists)
  }
  if (result.ok && words) await dateChangedPages(words)
  return result.ok && live ? { ...result, message: `${result.message}${await toldOnceOpen(key)}` } : result
}

/**
 * The customers waiting for a size that came back while the shop was not taking orders are told when
 * Shop status is saved and the shop is open: " 2 messages have been queued …" for the answer, or
 * nothing. Should it fail, the status is saved all the same, and the scheduled job tells them.
 */
async function toldOnceOpen(key: DocumentKey): Promise<string> {
  if (key !== 'settings.status') return ''
  try {
    const told = await answerWaitingRequests()
    return told ? ` ${queuedMessages(told)} to say an item is in stock.` : ''
  } catch (error) {
    console.error('[site] The customers waiting for a size could not be told once the shop was open; the scheduled job will try again.', error)
    return ''
  }
}

/**
 * Takes something that no longer exists out of a document (a removed category's introduction and
 * Shop the look), on the shop and in the waiting draft alike, which stays a draft. `change` answers
 * null for a value without it; one that would no longer pass its checks stays as it is. For the
 * office's own follow-up changes, after the one staff asked for.
 */
export async function amendDocument<K extends DocumentKey>(actor: Actor, key: K, change: (value: DocumentValue<K>) => DocumentValue<K> | null): Promise<{ changed: boolean }> {
  const changed = await db.transaction(async (tx) => {
    const row = await lockRow(tx, key)
    const amended = (value: unknown) => {
      const next = value == null ? null : change(value as DocumentValue<K>)
      return next && keepsPassing(documentDefinition(key).schema, value, next) ? next : null
    }
    const published = amended(row.published)
    const draft = amended(row.draft)
    if (!published && !draft) return false
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(siteDocuments)
      .set({ ...(published ? { published, publishedAt: now, publishedBy: actor.id } : {}), ...(draft ? { draft } : {}), version: next, updatedAt: now, updatedBy: actor.id })
      .where(eq(siteDocuments.key, key))
    await addRevision(tx, { kind: 'document', ref: key, version: next, snapshot: published ?? draft, state: published ? 'published' : 'draft', staffId: actor.id })
    await recordAction(tx, actor, published ? 'document.published' : 'document.draft_saved', 'document', key, { version: next, changed: changedPaths(published ? row.published : row.draft, published ?? draft) })
    return true
  })
  if (changed) {
    const { tags, lists } = invalidation(key)
    expireSiteContent(tags, lists)
  }
  return { changed }
}

/** Publishes the waiting draft (documents that keep one). */
export async function publishDocument(actor: Actor, key: DocumentKey, version: number): Promise<SiteResult> {
  const denied = permitted(actor, key)
  if (denied) return refused(denied)
  const definition = documentDefinition(key)
  const words = await wordsOfDatedPages()
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (row.draft == null) return refused('There are no unpublished changes to publish.')
    // Checked again: the facts, the pages linked to and the products may have changed since the draft was saved.
    const verdict = await checkForSave(definition.schema, row.draft, { copy: definition.copy, factsAllowed: definition.facts, before: row.published })
    if (!verdict.ok) return { ...verdict, message: 'The draft could not be published. Please correct the highlighted fields.' }
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(siteDocuments)
      .set({ published: verdict.value, draft: null, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id, ...NOT_SCHEDULED })
      .where(eq(siteDocuments.key, key))
    await addRevision(tx, { kind: 'document', ref: key, version: next, snapshot: verdict.value, state: 'published', staffId: actor.id })
    await recordAction(tx, actor, 'document.published', 'document', key, { version: next, changed: changedPaths(row.published, verdict.value) })
    return { ok: true, version: next, notes: verdict.notes, message: `${definition.label} published.` }
  })
  if (result.ok) {
    const { tags, lists } = invalidation(key)
    expireSiteContent(tags, lists)
    await dateChangedPages(words)
  }
  return result
}

/** Takes back the time a draft was to go on the shop: the draft stays, and nothing is published. */
export async function unscheduleDocument(actor: Actor, key: DocumentKey, version: number): Promise<SiteResult> {
  const denied = permitted(actor, key)
  if (denied) return refused(denied)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (!row.scheduledAt) return refused(NOTHING_SCHEDULED)
    const next = row.version + 1
    await tx.update(siteDocuments).set({ ...NOT_SCHEDULED, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(siteDocuments.key, key))
    await recordAction(tx, actor, 'document.unscheduled', 'document', key, { version: next, from: row.scheduledAt.toISOString() })
    return { ok: true, version: next, message: UNSCHEDULED_MESSAGE }
  })
  if (result.ok) expireSiteContent(invalidation(key).tags, [])
  return result
}

/** Drops the waiting draft; the shop keeps what it shows. The draft stays in the history. */
export async function discardDocumentDraft(actor: Actor, key: DocumentKey, version: number): Promise<SiteResult> {
  const denied = permitted(actor, key)
  if (denied) return refused(denied)
  const definition = documentDefinition(key)
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (row.draft == null) return refused('There are no unpublished changes to discard.')
    const next = row.version + 1
    await tx.update(siteDocuments).set({ draft: null, version: next, updatedAt: new Date(), updatedBy: actor.id, ...NOT_SCHEDULED }).where(eq(siteDocuments.key, key))
    await recordAction(tx, actor, 'document.draft_discarded', 'document', key, { version: next })
    return { ok: true, version: next, message: `${definition.label} changes discarded. The shop has not changed, and the draft remains in the version history.` }
  })
}

/** A document's versions, newest first. */
export async function documentHistory(key: DocumentKey, before?: number): Promise<Revision[]> {
  return revisionsOf('document', key, HISTORY_PAGE, before)
}

/**
 * A home page version kept before the page held Why choose us and Services (they had a document of
 * their own) says nothing about them: they stay as they are now when it is restored.
 */
export async function homeVersion(snapshot: unknown): Promise<unknown> {
  const { value: now } = await readDocument('home.men')
  const starting = startingDocument('home.men')
  return { making: now.making ?? starting.making, services: now.services ?? starting.services, ...(snapshot as object) }
}

const OUTDATED_VERSION =
  'This version cannot be restored because part of it is out of date, for example a link to a page that has been removed. Please choose another version, or edit the current one.'

/**
 * Brings back a version as a new one (nothing is lost: the version replaced stays in the history).
 * Settings and lists are published at once; a document that keeps a draft gets it as the draft, to
 * check and publish. Checked again first: an old version may no longer pass (a page it links to
 * was removed).
 */
export async function restoreDocument(actor: Actor, key: DocumentKey, revisionId: number, version: number): Promise<SiteResult<{ value?: unknown }>> {
  const denied = permitted(actor, key)
  if (denied) return refused(denied)
  const definition = documentDefinition(key)
  const revision = await revisionById('document', key, revisionId)
  if (!revision) return refused('This version could not be found. Please reload the page.')
  const { before, conflict: newer } = await storedNow(key, version, actor)
  if (newer) return newer
  const snapshot = await withAddressesNow(definition.schema, key === 'home.men' ? await homeVersion(revision.snapshot) : revision.snapshot)
  const live = !definition.drafts
  const verdict = await checkFor({ publish: live }, definition.schema, snapshot, { copy: definition.copy, factsAllowed: definition.facts, before })
  if (!verdict.ok) return { ...verdict, message: OUTDATED_VERSION }
  const linked = linkRefusal(key, verdict.value)
  if (linked) return { ...linked, message: OUTDATED_VERSION }
  const refusal = documentRefusal(key, verdict.value)
  if (refusal) {
    if (key === 'settings.status') return refused('This version cannot be restored because its dates have already passed. Please choose another version, or enter new dates and save your changes. The shop has not changed.')
    const message = `This version cannot be restored. ${refusal.message.replace(/ Your changes have not been saved\.$/, '')} The shop has not changed.`
    // Each problem is listed under the message only when the message does not say it itself.
    return Object.values(refusal.fieldErrors ?? {}).every((problem) => message.includes(problem)) ? refused(message) : { ...refusal, message }
  }
  const note = restoredNote(revision)
  const words = live ? await wordsOfDatedPages() : null
  const result = await db.transaction(async (tx): Promise<SiteResult<{ value?: unknown }>> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    const inUse = key === 'size-charts' ? await removedChartProblem(tx, row.published, verdict.value as SizeCharts) : null
    if (inUse) return refused(`This version cannot be restored. ${inUse} The shop has not changed.`)
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(siteDocuments)
      .set({ ...(live ? { published: verdict.value, draft: null, publishedAt: now, publishedBy: actor.id } : { draft: verdict.value }), version: next, updatedAt: now, updatedBy: actor.id, ...NOT_SCHEDULED })
      .where(eq(siteDocuments.key, key))
    await addRevision(tx, { kind: 'document', ref: key, version: next, snapshot: verdict.value, state: live ? 'published' : 'draft', staffId: actor.id, note })
    await recordAction(tx, actor, 'document.restored', 'document', key, { version: next, from: revision.version })
    return {
      ok: true,
      version: next,
      value: verdict.value,
      notes: verdict.notes,
      message: live ? `${definition.label}: version ${revision.version} restored.` : `${definition.label}: version ${revision.version} restored as a draft. ${row.scheduledAt ? 'It is no longer scheduled. ' : ''}${verdict.finished ? (definition.publishLine ?? 'Publish it to update the shop.') : UNFINISHED_LINE}`,
    }
  })
  if (result.ok && words) {
    const { tags, lists } = invalidation(key)
    expireSiteContent(tags, lists)
    await dateChangedPages(words)
    return { ...result, message: `${result.message}${await toldOnceOpen(key)}` }
  }
  return result
}
