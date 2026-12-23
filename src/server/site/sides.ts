import 'server-only'

import { and, desc, eq, inArray } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { SIDES_TAG } from '@/lib/site/documents'
import { scopeOf, type ShopScope, type Side } from '@/lib/sides'
import { db } from '../db/client'
import { staffActions } from '../db/schema'
import { readStoredDocument } from './stored'

/*
 * Which sides of the shop are open (spec/SIDES.md §2.3), as the shop reads it: `settings.sides`
 * (Catalogue, Women and Men) turned into the scope. It reads no cookie and no request, so it is part
 * of every page's static shell; it is tagged `site:sides` (and `catalog`, which every scope-dependent
 * catalogue read carries too), and the toggle's action expires both with everything that depends on
 * them (src/server/admin/site/sides.ts).
 *
 * Server Components read it and pass `scope` down as a prop; Client Components receive it from their
 * server parent and never work it out from the cookie (§2.3).
 */

/** The shop's scope now: both sides, Women only or Men only. */
export async function getShopScope(): Promise<ShopScope> {
  'use cache'
  cacheLife('hours')
  cacheTag(SIDES_TAG, 'catalog')
  return scopeOf(await readStoredDocument('settings.sides'))
}

/** The audit actions of a side turned off or on (src/server/admin/site/sides.ts writes them). */
export const SIDE_ACTIONS = ['sides.turned_off', 'sides.turned_on'] as const

export interface SidesChanges {
  /** When the sides last changed (either way), or null when they never have. */
  changedAt: Date | null
  /** When each side was last turned on again, or null. */
  turnedOnAt: Record<Side, Date | null>
}

/**
 * When the sides last changed, from the audit log: the sitemap's `lastModified` for a side that came
 * back (§17.4), and "Last updated" on the privacy and cookie pages (§12.4). Cached with the scope.
 */
export async function getSidesChanges(): Promise<SidesChanges> {
  'use cache'
  cacheLife('hours')
  cacheTag(SIDES_TAG)
  const rows = await db
    .select({ action: staffActions.action, detail: staffActions.detail, at: staffActions.createdAt })
    .from(staffActions)
    .where(and(eq(staffActions.entity, 'site'), eq(staffActions.entityId, 'settings.sides'), inArray(staffActions.action, [...SIDE_ACTIONS])))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(50)
  const turnedOnAt: Record<Side, Date | null> = { women: null, men: null }
  for (const row of rows) {
    const side = row.detail.side
    if (row.action === 'sides.turned_on' && (side === 'women' || side === 'men') && !turnedOnAt[side]) turnedOnAt[side] = row.at
  }
  return { changedAt: rows[0]?.at ?? null, turnedOnAt }
}
