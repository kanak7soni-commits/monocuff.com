import 'server-only'

import { and, asc, eq, inArray } from 'drizzle-orm'
import { SPECIAL_COLLECTIONS, STANDING_COLLECTIONS, type SpecialCollection } from '@/lib/listing'
import type { Side } from '@/theme/store'
import { db } from './db/client'
import { categories, collections } from './db/schema'

/** New in, Sale or All products as the shop has it now. */
export interface StandingCollection {
  slug: SpecialCollection
  name: string
  hidden: boolean
  /** The owner put its products in order (All products is always in the shop's own order). */
  ownOrder: boolean
}

/**
 * New in, Sale and All products (Catalogue, Categories): as the owner changed them, or as they start
 * (`STANDING_COLLECTIONS`). Read straight from the database; pages read `getStandingCollections()`.
 */
export async function readStandingCollections(): Promise<StandingCollection[]> {
  const rows = await db
    .select({ slug: collections.slug, name: collections.name, hidden: collections.hidden, ownOrder: collections.ownOrder })
    .from(collections)
    .where(and(eq(collections.side, 'men'), eq(collections.picked, false)))
  return SPECIAL_COLLECTIONS.map((slug) => ({ ...STANDING_COLLECTIONS[slug], ownOrder: false, ...rows.find((row) => row.slug === slug), slug }))
}

/** A hand-picked collection as the shop has it now. */
export interface PickedCollection {
  slug: string
  name: string
  inSentence: string | null
  hidden: boolean
}

/** The hand-picked collections (Catalogue, Categories), in the owner's order, hidden ones included. Read straight from the database; pages read `getPickedCollections()`. */
export async function readPickedCollections(): Promise<PickedCollection[]> {
  return db
    .select({ slug: collections.slug, name: collections.name, inSentence: collections.inSentence, hidden: collections.hidden })
    .from(collections)
    .where(and(eq(collections.side, 'men'), eq(collections.picked, true)))
    .orderBy(asc(collections.sort), asc(collections.id))
}

/**
 * The collection addresses each side answers to (/men/oxford-shirts, /men/new-in…): its
 * categories, hand-picked collections, New in, Sale and All products, those shown on the shop. Read straight from the database, without
 * 'use cache', because src/proxy.ts calls it before any page renders, to answer an unknown
 * collection, or a hidden one's (Catalogue, Categories), with a real 404.
 */
export async function readCollectionSlugs(): Promise<Record<Side, string[]>> {
  const [rows, standing, picked] = await Promise.all([
    db
      .select({ side: categories.side, slug: categories.slug })
      .from(categories)
      .where(and(inArray(categories.side, ['women', 'men']), eq(categories.hidden, false)))
      .orderBy(asc(categories.sort), asc(categories.id)),
    readStandingCollections(),
    readPickedCollections(),
  ])
  const slugs = (side: Side) => [...rows.filter((r) => r.side === side).map((r) => r.slug), ...[...standing, ...picked].filter((c) => !c.hidden).map((c) => c.slug)]
  return { women: slugs('women'), men: slugs('men') }
}

/** The address of every men's category and hand-picked collection, shown or hidden ("/men/oxford-shirts"): links to these open a panel in the menu by themselves. */
export async function readCategoryPaths(): Promise<string[]> {
  const [rows, picked] = await Promise.all([db.select({ slug: categories.slug }).from(categories).where(eq(categories.side, 'men')).orderBy(asc(categories.sort), asc(categories.id)), readPickedCollections()])
  return [...rows, ...picked].map((r) => `/men/${r.slug}`)
}
