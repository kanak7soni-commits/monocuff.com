'use server'

import { z } from 'zod'
import { refused, type AdminFailure } from '@/lib/admin-result'
import { isCompared, type Change } from '@/lib/site/changes'
import { isDocumentKey } from '@/lib/site/documents'
import { HISTORY_PAGE, historyRows, type HistoryRow } from '@/lib/site/versions'
import { authorizeStaff } from '@/server/admin/session'
import { revisionsOf, type SiteResult } from '@/server/admin/site/engine'
import { bringBack } from '@/server/admin/site/removed'
import { changesOfVersion } from '@/server/admin/site/viewed'
import { done, idField, RELOAD } from './shared'

/* The version histories under the Site and Settings editors: what they read as they are used,
 * and bringing back what was removed. */

const historySchema = z.object({ kind: z.enum(['document', 'page', 'story']), ref: z.string().max(60) }).refine(({ kind, ref }) => (kind === 'document' ? isDocumentKey(ref) : /^\d{1,9}$/.test(ref)))

/** The versions before one (`before`, its id), newest first: the next page of a history. Everyone in the office. */
export async function olderVersionsAction(kind: string, ref: string, before: number): Promise<{ ok: true; rows: HistoryRow[] } | AdminFailure> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return refused(access.message)
  const of = historySchema.safeParse({ kind, ref })
  if (!of.success || !Number.isInteger(before) || before <= 0) return refused(RELOAD)
  return { ok: true, rows: historyRows(await revisionsOf(of.data.kind, of.data.ref, HISTORY_PAGE, before)) }
}

/** What restoring a version of a settings document would change, for the list in its Restore dialog. Everyone who may see the settings. */
export async function versionChangesAction(key: string, revision: number): Promise<{ ok: true; changes: Change[] } | AdminFailure> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return refused(access.message)
  const id = idField.safeParse(revision)
  if (!isCompared(key) || !id.success) return refused(RELOAD)
  const changes = await changesOfVersion(key, id.data)
  return changes ? { ok: true, changes } : refused(RELOAD)
}

/** Puts a removed page or story (`kind`, `id`) back as a draft; the result carries its id, so the screen can open it. */
export async function bringBackAction(_previous: unknown, form: FormData): Promise<SiteResult<{ id?: number }>> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const asked = z.object({ kind: z.enum(['page', 'story']), id: idField }).safeParse({ kind: form.get('kind'), id: form.get('id') })
  if (!asked.success) return refused(RELOAD)
  return done(form, () => bringBack(access.staff, asked.data.kind, asked.data.id))
}
