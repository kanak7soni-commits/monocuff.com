import 'server-only'

import { and, eq, inArray } from 'drizzle-orm'
import { SPECIAL_COLLECTIONS } from '@/lib/listing'
import type { Side } from '@/theme/store'
import { db } from './db/client'
import { categories } from './db/schema'

/**
 * The collection addresses each side answers to (/women/coats-jackets, /men/new-in…): its
 * categories shown on the shop, New in and Sale. Read straight from the database, without
 * 'use cache', because src/proxy.ts calls it before any page renders, to answer an unknown
 * collection, or a hidden category's (Catalogue, Categories), with a real 404.
 */
export async function readCollectionSlugs(): Promise<Record<Side, string[]>> {
  const rows = await db
    .select({ side: categories.side, slug: categories.slug })
    .from(categories)
    .where(and(inArray(categories.side, ['women', 'men']), eq(categories.hidden, false)))
  const slugs = (side: Side) => [...rows.filter((r) => r.side === side).map((r) => r.slug), ...SPECIAL_COLLECTIONS]
  return { women: slugs('women'), men: slugs('men') }
}

/** The addresses of the categories hidden from the shop ("/women/knitwear"): the menus leave out their links (getSettings()). */
export async function readHiddenCollectionPaths(): Promise<Set<string>> {
  const rows = await db
    .select({ side: categories.side, slug: categories.slug })
    .from(categories)
    .where(and(inArray(categories.side, ['women', 'men']), eq(categories.hidden, true)))
  return new Set(rows.map((r) => `/${r.side}/${r.slug}`))
}
