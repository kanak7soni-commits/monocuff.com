import 'server-only'

import { and, desc, eq, inArray } from 'drizzle-orm'
import type { AdminFailure, AdminSuccess } from '@/lib/admin-result'
import { checkValue, type CheckOptions } from '@/lib/site/checks'
import type { CopyContext, CopyIssue } from '@/lib/site/copy-checks'
import { factValues, withFacts, type FactValues } from '@/lib/site/facts'
import { conflictMessage, type RevisionState } from '@/lib/site/versions'
import type { z } from 'zod'
import { db, type Tx } from '../../db/client'
import { contentRevisions, staff as staffTable } from '../../db/schema'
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
}

export interface VersionedRow {
  version: number
  draft: unknown
  published: unknown
  updatedAt: Date
  updatedBy: string | null
  publishedAt: Date | null
  publishedBy: string | null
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
  const names = await staffNames([row.updatedBy, row.publishedBy])
  return {
    version: row.version,
    hasDraft: row.draft != null,
    isPublished,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy ? (names.get(row.updatedBy) ?? null) : null,
    publishedAt: row.publishedAt,
    publishedBy: row.publishedBy ? (names.get(row.publishedBy) ?? null) : null,
  }
}

/**
 * The refusal when the form was opened at an older version than the one stored: "Priya Nair saved
 * this at 3:40 pm. Open the latest version to see their changes." Null when the versions agree.
 */
export async function conflictFor(tx: Tx, row: Pick<VersionedRow, 'version' | 'updatedAt' | 'updatedBy'>, version: number): Promise<SiteFailure | null> {
  if (row.version === version) return null
  const name = row.updatedBy ? ((await staffNames([row.updatedBy], tx)).get(row.updatedBy) ?? null) : null
  return { ok: false, conflict: true, message: conflictMessage(name, row.updatedAt) }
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
}

/** A document's, page's or story's versions, newest first. */
export async function revisionsOf(kind: RevisionKind, ref: string, limit = 50): Promise<Revision[]> {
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
    .where(and(eq(contentRevisions.kind, kind), eq(contentRevisions.ref, ref)))
    .orderBy(desc(contentRevisions.createdAt), desc(contentRevisions.id))
    .limit(Math.min(Math.max(limit, 1), 200))
  return rows.map((r) => ({ ...r, staffName: r.staffName ?? null }))
}

/** One kept version, with what it held. */
export async function revisionById(kind: RevisionKind, ref: string, id: number): Promise<{ id: number; version: number; createdAt: Date; snapshot: unknown } | null> {
  const [row] = await db
    .select({ id: contentRevisions.id, version: contentRevisions.version, createdAt: contentRevisions.createdAt, snapshot: contentRevisions.snapshot })
    .from(contentRevisions)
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
export async function checkContext(): Promise<CopyContext> {
  const [settings, sitePaths, productSlugs, offShop] = await Promise.all([readStoredSettings(), sitePathIndex(), shopProductSlugs(), offShopProducts()])
  return { facts: factValues(settings), sitePaths, productSlugs, offShop, expressOn: settings.policies.expressOn }
}

/** Runs every check before a save; a refusal carries each problem by its field's name. */
export async function checkForSave<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  options: Omit<CheckOptions<z.output<Schema>>, 'context'> & { context?: CopyContext },
): Promise<{ ok: true; value: z.output<Schema>; notes: CopyIssue[] } | SiteFailure> {
  const result = checkValue(schema, input, { ...options, context: options.context ?? (await checkContext()) })
  if (result.ok) return result
  const count = Object.keys(result.problems).length
  return {
    ok: false,
    message: count === 1 ? 'Please check the highlighted field. Your changes have not been saved.' : `Please check the ${count} highlighted fields. Your changes have not been saved.`,
    fieldErrors: result.problems,
    notes: result.notes,
  }
}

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
