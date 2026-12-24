import 'server-only'

import { and, desc, eq, inArray, lt, max, sql } from 'drizzle-orm'
import type { AdminFailure, AdminSuccess } from '@/lib/admin-result'
import { formatMoment } from '@/lib/dates'
import { siteUrl } from '@/lib/metadata'
import { checkValue, type CheckOptions } from '@/lib/site/checks'
import { missingIn, type CopyContext, type CopyIssue } from '@/lib/site/copy-checks'
import { DRAFT_MAX, editorShape, unsafeAddresses } from '@/lib/site/drafts'
import { factValues, withFacts, type FactValues } from '@/lib/site/facts'
import type { SitePathIndex } from '@/lib/site/links'
import { withOwnLinks } from '@/lib/site/own-links'
import { readByPart } from '@/lib/site/read-by-part'
import { isDue, settled, type ScheduledRow } from '@/lib/site/schedule'
import { conflictMessage, HISTORY_PAGE, type RevisionState } from '@/lib/site/versions'
import type { z } from 'zod'
import { db, type Tx } from '../../db/client'
import { contentPages, contentRevisions, journalStories, siteDocuments, staff as staffTable } from '../../db/schema'
import { documentRow, pageRow, storyRow } from '../../site/rows'
import { readStoredSettings } from '../../site/stored'
import { offShopProducts, sitePathIndex, shopProductSlugs } from './paths'

/*
 * What the office's site editors share (src/server/admin/site/documents.ts, pages.ts, stories.ts):
 * results, the conflict refusal, versions kept in content_revisions, the checks run before a save,
 * and the list of what changed for the audit log.
 */

/** A refusal; `conflict` when someone else saved first (the editor offers to open the latest version). */
export type SiteFailure = AdminFailure & { conflict?: true; notes?: CopyIssue[] }
/** A success, with the version now stored (the form keeps it for its next save) and any house-style notes. */
export type SiteSuccess<Extra extends object = object> = AdminSuccess<Extra & { version: number; notes?: CopyIssue[] }>
export type SiteResult<Extra extends object = object> = SiteSuccess<Extra> | SiteFailure

export type RevisionKind = 'document' | 'page' | 'story'

/** Who is acting: the signed-in staff member (StaffViewer). */
export interface Actor {
  id: string
  role: 'owner' | 'manager' | 'assistant'
}

/** Where a row stands: its version, whether a draft is waiting, and who last saved and published it. */
export interface VersionInfo {
  version: number
  hasDraft: boolean
  isPublished: boolean
  updatedAt: Date
  updatedBy: string | null
  publishedAt: Date | null
  publishedBy: string | null
  /** When the draft goes on the shop by itself ("Publish on"), and who asked for it. */
  scheduledAt: Date | null
  scheduledBy: string | null
}

export interface VersionedRow extends ScheduledRow {
  version: number
  updatedAt: Date
  updatedBy: string | null
}

/** Staff names by id, for "saved by". */
export async function staffNames(ids: readonly (string | null | undefined)[], tx: Tx | typeof db = db): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))]
  if (!wanted.length) return new Map()
  const rows = await tx.select({ id: staffTable.id, name: staffTable.name }).from(staffTable).where(inArray(staffTable.id, wanted))
  return new Map(rows.map((r) => [r.id, r.name]))
}

/** A row's version, with names. `isPublished` is passed by the caller (a page's status, or a document's stored value). */
export async function versionInfo(row: VersionedRow, isPublished: boolean): Promise<VersionInfo> {
  const names = await staffNames([row.updatedBy, row.publishedBy, row.scheduledBy])
  return {
    version: row.version,
    hasDraft: row.draft != null,
    isPublished,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy ? (names.get(row.updatedBy) ?? null) : null,
    publishedAt: row.publishedAt,
    publishedBy: row.publishedBy ? (names.get(row.publishedBy) ?? null) : null,
    scheduledAt: row.scheduledAt,
    scheduledBy: row.scheduledBy ? (names.get(row.scheduledBy) ?? null) : null,
  }
}

/* ───────────────────────── Publish on ───────────────────────── */

/** What a save is for: the draft, the shop now (`publish`), or the shop at a time (`at`). */
export interface Publication {
  publish: boolean
  at?: Date | null
}

/** The row's columns once nothing is scheduled any more: every publish, discard, unpublish and restore. */
export const NOT_SCHEDULED = { scheduledAt: null, scheduledBy: null } as const

/** The refusal of a time that has already passed, on the field that holds it. */
export function timeRefusal(at: Date | null | undefined, now: Date = new Date()): SiteFailure | null {
  if (!at || at > now) return null
  const message = 'Choose a date and time in the future.'
  return { ok: false, message: `This date and time has already passed. ${message}`, fieldErrors: { publishAt: message } }
}

/** The refusal of an unfinished save of something already scheduled: what goes on the shop by itself is complete. */
export function scheduledRefusal(at: Date, fieldErrors: Record<string, string>): SiteFailure {
  return {
    ok: false,
    message: `Please check the highlighted fields. This is scheduled to be published on ${formatMoment(at)}, so it must be complete. To save an unfinished draft, cancel the schedule first.`,
    fieldErrors,
  }
}

/** What taking back a time says, and the refusal when there was none (its time came, or a colleague cancelled it). */
export const UNSCHEDULED_MESSAGE = 'Schedule cancelled. The changes are kept as a draft and will not be published until you publish them.'
export const NOTHING_SCHEDULED = 'This is no longer scheduled. Please reload the page.'

/** "It will be published on Thursday 29 October at 10 am." */
export const scheduledLine = (at: Date) => `It will be published on ${formatMoment(at)}.`

/**
 * A row locked for a change, as it stands now: a draft whose time has come is first written down as
 * published (its version in the history too), so the change is made to what the shop already shows.
 */
export async function settleLocked<Row extends VersionedRow>(tx: Tx, stored: Row | undefined, kind: RevisionKind, ref: string, write: (row: Row) => Promise<unknown>): Promise<Row | null> {
  if (!stored) return null
  const row = settled(stored)
  if (row === stored) return row
  await write(row)
  await tx
    .update(contentRevisions)
    .set({ state: 'published' })
    .where(and(eq(contentRevisions.kind, kind), eq(contentRevisions.ref, ref), eq(contentRevisions.version, row.version)))
  return row
}

/** The version whose time has come but which no save has written down as published yet, or null. */
async function versionJustPublished(kind: RevisionKind, ref: string): Promise<number | null> {
  const columns = <T extends typeof siteDocuments | typeof contentPages | typeof journalStories>(table: T) => ({ version: table.version, draft: table.draft, scheduledAt: table.scheduledAt })
  const [row] =
    kind === 'document'
      ? await db.select(columns(siteDocuments)).from(siteDocuments).where(eq(siteDocuments.key, ref))
      : kind === 'page'
        ? await db.select(columns(contentPages)).from(contentPages).where(eq(contentPages.id, Number(ref)))
        : await db.select(columns(journalStories)).from(journalStories).where(eq(journalStories.id, Number(ref)))
  return row && isDue(row, new Date()) ? row.version : null
}

/**
 * The refusal when the form was opened at an older version than the one stored: "Priya Nair saved
 * this at 3:40 pm. Open the latest version to see their changes.", or "You saved this …" when it was the
 * person refused (`actor`). Null when the versions agree. Asked
 * before a save is checked too (with `db`): the checks go by what is published now, and would blame the
 * second person for what the first one changed.
 */
export async function conflictFor(tx: Tx | typeof db, row: Pick<VersionedRow, 'version' | 'updatedAt' | 'updatedBy'>, version: number, actor: { id: string }): Promise<SiteFailure | null> {
  if (row.version === version) return null
  const name = row.updatedBy ? ((await staffNames([row.updatedBy], tx)).get(row.updatedBy) ?? null) : null
  return { ok: false, conflict: true, message: conflictMessage(name, row.updatedAt, new Date(), row.updatedBy === actor.id) }
}

/** Keeps a version (every save, publish and restore). */
export async function addRevision(
  tx: Tx,
  revision: { kind: RevisionKind; ref: string; version: number; snapshot: unknown; state: RevisionState; staffId: string | null; note?: string | null },
): Promise<void> {
  await tx.insert(contentRevisions).values({ ...revision, note: revision.note ?? null })
}

export interface Revision {
  id: number
  version: number
  state: RevisionState
  note: string | null
  createdAt: Date
  /** Null for the starting content, loaded by a script. */
  staffName: string | null
  /** Its words are the ones the shop shows now, or the draft waiting. */
  holds: 'shop' | 'draft' | null
  /** Its words are the ones the editor opens with. */
  current: boolean
}

/** The versions that hold the words in the shop now and the draft waiting: the newest with those very words, whatever their number. */
async function versionsHeld(kind: RevisionKind, ref: string): Promise<{ shop: number | null; draft: number | null }> {
  const row = kind === 'document' ? await documentRow(ref) : kind === 'page' ? await pageRow(Number(ref)) : await storyRow(Number(ref))
  const onShop = row && (!('status' in row) || row.status === 'published') ? row.published : null
  const holding = async (words: unknown): Promise<number | null> => {
    if (words == null) return null
    const [found] = await db
      .select({ id: max(contentRevisions.id) })
      .from(contentRevisions)
      .where(and(eq(contentRevisions.kind, kind), eq(contentRevisions.ref, ref), sql`${contentRevisions.snapshot} = ${JSON.stringify(words)}::jsonb`))
    return found?.id ?? null
  }
  const [shop, draft] = await Promise.all([holding(onShop), holding(row?.draft)])
  return { shop, draft }
}

/** A document's, page's or story's versions, newest first: the latest ones, or those before the version `before` (its id). */
export async function revisionsOf(kind: RevisionKind, ref: string, limit = HISTORY_PAGE, before?: number): Promise<Revision[]> {
  const [published, held] = await Promise.all([versionJustPublished(kind, ref), versionsHeld(kind, ref)])
  const rows = await db
    .select({
      id: contentRevisions.id,
      version: contentRevisions.version,
      state: contentRevisions.state,
      note: contentRevisions.note,
      createdAt: contentRevisions.createdAt,
      staffName: staffTable.name,
    })
    .from(contentRevisions)
    .leftJoin(staffTable, eq(staffTable.id, contentRevisions.staffId))
    .where(and(eq(contentRevisions.kind, kind), eq(contentRevisions.ref, ref), before ? lt(contentRevisions.id, before) : undefined))
    .orderBy(desc(contentRevisions.id))
    .limit(Math.min(Math.max(limit, 1), 200))
  return rows.map((r) => ({
    ...r,
    state: r.version === published ? ('published' as const) : r.state,
    staffName: r.staffName ?? null,
    holds: r.id === held.draft ? ('draft' as const) : r.id === held.shop ? ('shop' as const) : null,
    current: r.id === (held.draft ?? held.shop),
  }))
}

/** One kept version, with what it held and who saved it. */
export async function revisionById(kind: RevisionKind, ref: string, id: number): Promise<{ id: number; version: number; state: RevisionState; note: string | null; createdAt: Date; staffName: string | null; snapshot: unknown } | null> {
  const [row] = await db
    .select({ id: contentRevisions.id, version: contentRevisions.version, state: contentRevisions.state, note: contentRevisions.note, createdAt: contentRevisions.createdAt, staffName: staffTable.name, snapshot: contentRevisions.snapshot })
    .from(contentRevisions)
    .leftJoin(staffTable, eq(staffTable.id, contentRevisions.staffId))
    .where(and(eq(contentRevisions.id, id), eq(contentRevisions.kind, kind), eq(contentRevisions.ref, ref)))
  return row ?? null
}

/** Every fact's value with the settings on the shop now (the office is request-time, so read fresh). */
export async function currentFacts(): Promise<FactValues> {
  return factValues(await readStoredSettings())
}

/**
 * A stored title as staff read it in lists, usage and refusals: its facts filled in ("About Stitchford",
 * not "About {{name}}"). Null when the value has no title.
 */
export function readableTitle(value: unknown, facts: FactValues): string | null {
  const title = value && typeof value === 'object' ? (value as { title?: unknown }).title : undefined
  return typeof title === 'string' ? withFacts(title, facts) : null
}

/**
 * What the copy checks need: the facts' values from the settings on the shop, the addresses that
 * answer on the shop, and the products in the shop and out of it. Read fresh (the office is request-time).
 */
async function checkContext(): Promise<CopyContext & { sitePaths: SitePathIndex }> {
  const [settings, sitePaths, productSlugs, offShop] = await Promise.all([readStoredSettings(), sitePathIndex(), shopProductSlugs(), offShopProducts()])
  return { facts: factValues(settings), sitePaths, productSlugs, offShop, expressOn: settings.policies.expressOn }
}

/** What a save checks a value by: its schema's own options, and what was published before the change. */
export type SaveChecks<Value> = Omit<CheckOptions<Value>, 'context'> & {
  /** What is in the shop now, if anything: what it links to or names already never stops a save, though it leads nowhere (`missingIn` in src/lib/site/copy-checks.ts). */
  before?: unknown
}

/** The addresses with no page that the published value links to or names. */
function missingBefore<Schema extends z.ZodType>(schema: Schema, { before, copy }: Pick<SaveChecks<z.output<Schema>>, 'before' | 'copy'>, index: SitePathIndex): Set<string> {
  const published = before == null ? null : readByPart(schema, before, null)
  return new Set(published && copy ? missingIn(copy(published), index) : [])
}

/** Runs every check before a save; a refusal carries each problem by its field's name. */
export async function checkForSave<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  { before, copy, factsAllowed }: SaveChecks<z.output<Schema>>,
): Promise<{ ok: true; value: z.output<Schema>; notes: CopyIssue[] } | SiteFailure> {
  const context = await checkContext()
  const sitePaths = { ...context.sitePaths, missing: missingBefore(schema, { before, copy }, context.sitePaths) }
  const result = checkValue(schema, withOwnLinks(input, siteUrl()), { copy, factsAllowed, context: { ...context, sitePaths } })
  if (result.ok) return result
  const count = Object.keys(result.problems).length
  return {
    ok: false,
    message: count === 1 ? 'Please check the highlighted field. Your changes have not been saved.' : `Please check the ${count} highlighted fields. Your changes have not been saved.`,
    fieldErrors: result.problems,
    notes: result.notes,
  }
}

/** A value that may be saved, and what is still missing from it before it can be published. */
export interface DraftVerdict<Value> {
  ok: true
  value: Value
  notes: CopyIssue[]
  finished: boolean
  missing: Record<string, string>
}

/**
 * The checks before a save: every one for what goes on the shop, now or at a time; a draft's
 * (`checkForDraft`) for the rest.
 */
export async function checkFor<Schema extends z.ZodType>(
  { publish, at }: Publication,
  schema: Schema,
  input: unknown,
  options: SaveChecks<z.output<Schema>> & { titled?: boolean },
): Promise<DraftVerdict<z.output<Schema>> | SiteFailure> {
  if (!publish && !at) return checkForDraft(schema, input, options)
  const verdict = await checkForSave(schema, input, options)
  return verdict.ok ? { ...verdict, finished: true, missing: {} } : verdict
}

/**
 * The checks before a draft is saved: a value that passes every check is kept as the shop would keep
 * it; an unfinished one is kept as it was written, so nothing typed is lost. A draft needs its title
 * (`titled`: pages and stories), and never holds an address of a kind the shop does not link to.
 * Everything else is asked for when it is published. `finished` is false while something is missing,
 * which `missing` then names by field.
 */
export async function checkForDraft<Schema extends z.ZodType>(
  schema: Schema,
  typed: unknown,
  { titled = false, ...options }: SaveChecks<z.output<Schema>> & { titled?: boolean },
): Promise<DraftVerdict<z.output<Schema>> | SiteFailure> {
  const input = withOwnLinks(typed, siteUrl())
  const verdict = await checkForSave(schema, input, options)
  if (verdict.ok) return { ...verdict, finished: true, missing: {} }
  const problems = unsafeAddresses(input)
  const title = input && typeof input === 'object' ? (input as { title?: unknown }).title : undefined
  if (titled && !(typeof title === 'string' && title.trim())) problems.title = 'Enter a title to save the draft.'
  if (Object.keys(problems).length) {
    return { ok: false, message: 'The draft could not be saved. Please correct the highlighted fields.', fieldErrors: problems, notes: verdict.notes }
  }
  if (!editorShape(schema, input)) {
    const long = JSON.stringify(input ?? null).length > DRAFT_MAX
    return { ok: false, message: long ? 'This draft is too long to save. Please shorten it or divide it into several pages.' : 'The form was not submitted completely. Please reload the page and try again.' }
  }
  return { ok: true, value: input as z.output<Schema>, notes: verdict.notes ?? [], finished: false, missing: verdict.fieldErrors ?? {} }
}

/** What a saved draft's message adds while something is missing from it. */
export const UNFINISHED_LINE = 'Some details are still needed before it can be published.'

/** The leaf paths that differ between two values ("text", "link.href"), for the audit log (at most 20). */
export function changedPaths(before: unknown, after: unknown, path = ''): string[] {
  const out: string[] = []
  const walk = (a: unknown, b: unknown, at: string) => {
    if (out.length >= 20) return
    if (a === b) return
    const objects = a && b && typeof a === 'object' && typeof b === 'object'
    if (objects && Array.isArray(a) === Array.isArray(b)) {
      const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)])
      for (const key of keys) walk((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], at ? `${at}.${key}` : key)
      return
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push(at || '(all)')
  }
  walk(before, after, path)
  return out
}
