import 'server-only'

import { and, eq } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { GONE_MESSAGE } from '@/lib/site/versions'
import { withWordBack } from '@/lib/site/word-history'
import { db } from '../../db/client'
import { collections, fabrics, staffActions } from '../../db/schema'
import { entriesOf, type EntriesOf } from '../audit'
import { previousAddresses } from './addresses'
import { getOfficeCategory, updateCategory } from './categories'
import { renameCollection } from './collections'
import type { Actor, SiteResult } from './engine'
import { fabricFormValue, listOfficeFabrics, updateFabric } from './fabrics'

/** What keeps a history of its words: a category (by id), a fabric (by address part) and a collection (by path). */
export type WordOwner = 'category' | 'fabric' | 'collection'

/** The entries of its History. A fabric's are kept under the last part of its address and a collection's under its path, which may have changed, so they keep its number too. */
export async function historyOf(entity: WordOwner, entityId: string): Promise<EntriesOf> {
  if (entity === 'category') return { entity, entityId }
  const slug = entityId.split('/').at(-1)!
  if (entity === 'collection') {
    const [row] = await db.select({ id: collections.id }).from(collections).where(and(eq(collections.side, 'men'), eq(collections.slug, slug)))
    return { entity, entityId: [entityId, ...(await previousAddresses(entityId))], number: row?.id }
  }
  const [row] = await db.select({ id: fabrics.id }).from(fabrics).where(eq(fabrics.slug, slug))
  const earlier = await previousAddresses(`/fabrics/${slug}`)
  return { entity, entityId: [slug, ...earlier.map((path) => path.slice('/fabrics/'.length))], number: row?.id }
}

/**
 * Puts one name or text of a category, a fabric or a collection back as it was before a change in
 * its History, through the same save as its form (checked, recorded, and its menu links follow).
 */
export async function putWordBack(actor: Actor, entity: WordOwner, entityId: string, entryId: number, field: string): Promise<SiteResult> {
  const [entry] = await db
    .select({ detail: staffActions.detail })
    .from(staffActions)
    .where(and(eq(staffActions.id, entryId), entriesOf(await historyOf(entity, entityId))))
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
