import 'server-only'

import { eq } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { DOCUMENTS, documentTag, SETTINGS_TAG, type DocumentDefinition, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import type { PathList } from '@/lib/catalogue-changes'
import { restoredNote, STARTING_CONTENT_NOTE } from '@/lib/site/versions'
import { db, type Tx } from '../../db/client'
import { siteDocuments } from '../../db/schema'
import { checked } from '../../site/stored'
import { startingDocument } from '../../site/starting-content'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { addRevision, changedPaths, checkForSave, conflictFor, revisionById, revisionsOf, versionInfo, type Actor, type Revision, type SiteFailure, type SiteResult, type VersionInfo } from './engine'
import { appearanceProblems } from '@/lib/site/appearance'
import type { AppearanceSettings } from '@/lib/site/settings'
import { getDyeBook } from '../../site/dye-book'

/*
 * The office's engine for the site's documents (src/lib/site/documents.ts): the settings groups,
 * the menus and footer, the announcement, the home pages, the collection words, the journal's page
 * and the size charts. One row per key in site_documents.
 *
 * - Settings and lists publish on save (`saveDocument(…, { publish: true })`; they keep no draft).
 * - The home pages, collection words and the journal's page keep a draft: `saveDocument(…,
 *   { publish: false })` saves it, `publishDocument` puts it on the shop, `discardDocumentDraft`
 *   drops it. `saveDocument(…, { publish: true })` saves and publishes in one step.
 * - Every write carries the version the form was opened at; a newer one stored is refused with who
 *   saved it and when (the conflict refusal), so nobody overwrites a colleague's change unseen.
 * - Every write keeps a version in content_revisions, writes an audit entry in the same
 *   transaction, and then expires the document's cache tags (and every fact's, for settings).
 * - `restoreDocument` brings back an older version as a new one: published at once for settings,
 *   as the draft for documents that keep one (to check and publish).
 *
 * Who may write: the document's `edit` permission (content.edit; settings.policies for the
 * Policies screen, owners and managers; settings.edit for the owner's other settings). Reading needs
 * content.view, checked by the page.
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
  return row!
}

/** A document for its editor: the value to start from, what is on the shop, and its version. */
export async function readDocument<K extends DocumentKey>(key: K): Promise<EditableDocument<K>> {
  const definition = documentDefinition(key)
  const [row] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, key))
  const starting = () => startingDocument(key)
  const published = checked(definition.schema, row?.published, starting, key) as DocumentValue<K>
  // A draft that no longer passes its checks is still offered for editing, so nothing typed is lost.
  const value = (row?.draft ?? published) as DocumentValue<K>
  const info: VersionInfo = row
    ? await versionInfo(row, row.published != null)
    : { version: 1, hasDraft: false, isPublished: true, updatedAt: new Date(0), updatedBy: null, publishedAt: null, publishedBy: null }
  return { key, label: definition.label, changes: definition.changes, shopHref: definition.shopHref, drafts: definition.drafts, value, published, info }
}

/** The tags and path lists a change to a document expires. */
function invalidation(key: DocumentKey): { tags: string[]; lists: PathList[] } {
  const tags = [documentTag(key)]
  if (key.startsWith('settings.')) tags.push(SETTINGS_TAG)
  // Turning a side off or on changes which collections, products and stories answer.
  const lists: PathList[] = key === 'settings.sides' ? ['collections', 'products', 'editorial'] : []
  return { tags, lists }
}

/**
 * What a document must pass beyond its schema and the copy checks: a palette (Settings, Appearance)
 * whose text would be too faint to read is refused, with each pair named beside its colours
 * (DESIGN.md §4.3, the check tests/unit/theme.test.ts runs on tokens.css). Null when it passes.
 */
function documentRefusal(key: DocumentKey, value: unknown): SiteFailure | null {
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
 * (always, for a document without drafts); `publish: false` keeps it as the draft.
 */
export async function saveDocument<K extends DocumentKey>(actor: Actor, key: K, input: unknown, version: number, { publish }: { publish: boolean }): Promise<SiteResult> {
  const denied = permitted(actor, key)
  if (denied) return refused(denied)
  const definition = documentDefinition(key)
  const verdict = await checkForSave(definition.schema, input, { copy: definition.copy, factsAllowed: definition.facts })
  if (!verdict.ok) return verdict
  const refusal = documentRefusal(key, verdict.value)
  if (refusal) return refusal
  const value = verdict.value
  const live = publish || !definition.drafts

  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    const next = row.version + 1
    const now = new Date()
    const changed = changedPaths(live ? row.published : (row.draft ?? row.published), value)
    await tx
      .update(siteDocuments)
      .set(live ? { published: value, draft: null, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id } : { draft: value, version: next, updatedAt: now, updatedBy: actor.id })
      .where(eq(siteDocuments.key, key))
    await addRevision(tx, { kind: 'document', ref: key, version: next, snapshot: value, state: live ? 'published' : 'draft', staffId: actor.id })
    await recordAction(tx, actor, live ? (definition.drafts ? 'document.published' : 'document.saved') : 'document.draft_saved', 'document', key, { version: next, changed })
    return {
      ok: true,
      version: next,
      notes: verdict.notes,
      message: live ? `${definition.label} ${definition.drafts ? 'published' : 'saved'}.` : `${definition.label} draft saved. Publish it to update the shop.`,
    }
  })
  if (result.ok && live) {
    const { tags, lists } = invalidation(key)
    expireSiteContent(tags, lists)
  }
  return result
}

/**
 * Takes something that no longer exists out of a document (a removed category's introduction and
 * Shop the look), on the shop and in the waiting draft alike, which stays a draft. `change` answers
 * null for a value without it. For the office's own follow-up changes, after the one staff asked for.
 */
export async function amendDocument<K extends DocumentKey>(actor: Actor, key: K, change: (value: DocumentValue<K>) => DocumentValue<K> | null): Promise<{ changed: boolean }> {
  const changed = await db.transaction(async (tx) => {
    const row = await lockRow(tx, key)
    const published = row.published == null ? null : change(row.published as DocumentValue<K>)
    const draft = row.draft == null ? null : change(row.draft as DocumentValue<K>)
    if (!published && !draft) return false
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(siteDocuments)
      .set({ ...(published ? { published } : {}), ...(draft ? { draft } : {}), version: next, updatedAt: now, updatedBy: actor.id })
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
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    if (row.draft == null) return refused('There are no unpublished changes to publish.')
    // Checked again: the facts, the pages linked to and the products may have changed since the draft was saved.
    const verdict = await checkForSave(definition.schema, row.draft, { copy: definition.copy, factsAllowed: definition.facts })
    if (!verdict.ok) return { ...verdict, message: 'The draft could not be published. Please correct the highlighted fields.' }
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(siteDocuments)
      .set({ published: verdict.value, draft: null, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id })
      .where(eq(siteDocuments.key, key))
    await addRevision(tx, { kind: 'document', ref: key, version: next, snapshot: verdict.value, state: 'published', staffId: actor.id })
    await recordAction(tx, actor, 'document.published', 'document', key, { version: next, changed: changedPaths(row.published, verdict.value) })
    return { ok: true, version: next, notes: verdict.notes, message: `${definition.label} published.` }
  })
  if (result.ok) {
    const { tags, lists } = invalidation(key)
    expireSiteContent(tags, lists)
  }
  return result
}

/** Drops the waiting draft; the shop keeps what it shows. The draft stays in the history. */
export async function discardDocumentDraft(actor: Actor, key: DocumentKey, version: number): Promise<SiteResult> {
  const denied = permitted(actor, key)
  if (denied) return refused(denied)
  const definition = documentDefinition(key)
  return db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    if (row.draft == null) return refused('There are no unpublished changes to discard.')
    const next = row.version + 1
    await tx.update(siteDocuments).set({ draft: null, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(siteDocuments.key, key))
    await recordAction(tx, actor, 'document.draft_discarded', 'document', key, { version: next })
    return { ok: true, version: next, message: `${definition.label} changes discarded. The shop has not changed, and the draft remains in the version history.` }
  })
}

/** A document's versions, newest first. */
export async function documentHistory(key: DocumentKey, limit = 50): Promise<Revision[]> {
  return revisionsOf('document', key, limit)
}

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
  const verdict = await checkForSave(definition.schema, revision.snapshot, { copy: definition.copy, factsAllowed: definition.facts })
  if (!verdict.ok) {
    return { ...verdict, message: 'This version cannot be restored because it no longer passes the checks. For example, a page it links to may have been removed.' }
  }
  const refusal = documentRefusal(key, verdict.value)
  if (refusal) return { ...refusal, message: `This version cannot be restored. ${refusal.message.replace(/ Your changes have not been saved\.$/, '')} The shop has not changed.` }
  const live = !definition.drafts
  const note = restoredNote(revision)
  const result = await db.transaction(async (tx): Promise<SiteResult<{ value?: unknown }>> => {
    const row = await lockRow(tx, key)
    const conflict = await conflictFor(tx, row, version)
    if (conflict) return conflict
    const next = row.version + 1
    const now = new Date()
    await tx
      .update(siteDocuments)
      .set(live ? { published: verdict.value, draft: null, version: next, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id } : { draft: verdict.value, version: next, updatedAt: now, updatedBy: actor.id })
      .where(eq(siteDocuments.key, key))
    await addRevision(tx, { kind: 'document', ref: key, version: next, snapshot: verdict.value, state: live ? 'published' : 'draft', staffId: actor.id, note })
    await recordAction(tx, actor, 'document.restored', 'document', key, { version: next, from: revision.version })
    return {
      ok: true,
      version: next,
      value: verdict.value,
      notes: verdict.notes,
      message: live ? `${definition.label}: version ${revision.version} restored.` : `${definition.label}: version ${revision.version} restored as a draft. Publish it to update the shop.`,
    }
  })
  if (result.ok && live) {
    const { tags, lists } = invalidation(key)
    expireSiteContent(tags, lists)
  }
  return result
}
