import 'server-only'

import { and, eq, inArray } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { GONE_MESSAGE } from '@/lib/site/versions'
import { withWordBack } from '@/lib/site/word-history'
import { db } from '../../db/client'
import { collections, staffActions } from '../../db/schema'
import { previousAddresses } from './addresses'
import { getOfficeCategory, updateCategory } from './categories'
import { renameCollection } from './collections'
import type { Actor, SiteResult } from './engine'
import { fabricFormValue, listOfficeFabrics, updateFabric } from './fabrics'

/** What keeps a history of its words: a category (by id), a fabric (by address part) and a collection (by path). */
export type WordOwner = 'category' | 'fabric' | 'collection'

/** The ids a history was kept under: a fabric's (the last part of its address) and a collection's (its path) may have changed. */
export async function historyIds(entity: WordOwner, entityId: string): Promise<string[]> {
  if (entity === 'category') return [entityId]
  if (entity === 'collection') return [entityId, ...(await previousAddresses(entityId))]
  const earlier = await previousAddresses(`/fabrics/${entityId}`)
  return [entityId, ...earlier.map((path) => path.slice('/fabrics/'.length))]
}

/**
 * Puts one name or text of a category, a fabric or a collection back as it was before a change in
 * its History, through the same save as its form (checked, recorded, and its menu links follow).
 */
export async function putWordBack(actor: Actor, entity: WordOwner, entityId: string, entryId: number, field: string): Promise<SiteResult> {
  const [entry] = await db
    .select({ detail: staffActions.detail })
    .from(staffActions)
    .where(and(eq(staffActions.id, entryId), eq(staffActions.entity, entity), inArray(staffActions.entityId, await historyIds(entity, entityId))))
  if (!entry) return refused(GONE_MESSAGE)
  const back = <T extends object>(value: T) => withWordBack(value, entry.detail, field)

  if (entity === 'category') {
    const row = await getOfficeCategory(Number(entityId))
    const value = row && back({ name: row.name, inSentence: row.inSentence ?? '', description: row.description ?? '', searchWords: row.searchWords ?? '', itemName: row.itemName ?? '' })
    return value ? updateCategory(actor, row.id, value, null, row.version) : refused(GONE_MESSAGE)
  }
  if (entity === 'fabric') {
    const row = (await listOfficeFabrics()).find((fabric) => fabric.slug === entityId)
    const value = row && back(fabricFormValue(row))
    return value ? updateFabric(actor, row.id, value, row.version) : refused(GONE_MESSAGE)
  }
  const slug = entityId.split('/').at(-1)!
  const [row] = await db.select().from(collections).where(and(eq(collections.side, 'men'), eq(collections.slug, slug)))
  const value = row && back({ name: row.name, inSentence: row.inSentence ?? '' })
  return value ? renameCollection(actor, slug, value, row.version) : refused(GONE_MESSAGE)
}
