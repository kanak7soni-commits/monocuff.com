import 'server-only'

import { eq } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import type { JournalStory } from '@/content/types'
import { SPECIAL_COLLECTIONS } from '@/lib/listing'
import { CATEGORIES_TAG, SETTINGS_TAG, SIDES_TAG } from '@/lib/site/documents'
import type { ShownAddresses } from '@/lib/site/home'
import { isProductShown, isStoryShown } from '@/lib/site/shown'
import { scopeForState, type ShopScope, type ShopState } from '@/lib/sides'
import { getCategories } from '../catalog'
import { db } from '../db/client'
import { categories, products } from '../db/schema'
import { readOffShopPaths } from '../off-shop'
import { listStories } from './index'
import { getShopScope } from './sides'

/*
 * What the shop shows now, for an editor's picks (a home page's look, gifts, the photograph beside
 * Shop by category, its links and journal band; a collection's shop-the-look row): each decided by
 * src/lib/site/shown.ts (`isProductShown`, `isStoryShown`: the sellable rule of spec/SIDES.md §2.4 and
 * STITCHFORD.md §4.6) in the shop's scope, the live one unless another is given. Cached in the static
 * shell, tagged with the catalogue, the settings and the sides (and the stories), so a product
 * archived, a category hidden, a story taken off or a side turned off changes the picks at once.
 */

/** The addresses of the products shown on the shop in this scope (the live one by default). */
export async function shownProductSlugs(scope?: ShopScope): Promise<string[]> {
  return shownProductSlugsIn((scope ?? (await getShopScope())).state)
}

async function shownProductSlugsIn(state: ShopState): Promise<string[]> {
  'use cache'
  cacheLife('hours')
  cacheTag('catalog', SETTINGS_TAG, SIDES_TAG)
  const rows = await db
    .select({ slug: products.slug, status: products.status, side: products.side, categoryHidden: categories.hidden })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
  const scope = scopeForState(state)
  return rows.filter((row) => isProductShown(row, scope)).map((row) => row.slug)
}

/**
 * The journal's stories shown on the shop in this scope, newest first. `listStories()` already
 * leaves out the stories of a side that is off in the live scope; each is checked here again with
 * the scope given, so the rule stays in one place and the office's preview can pass another.
 */
export async function shownStories(scope?: ShopScope): Promise<JournalStory[]> {
  const [stories, live] = await Promise.all([listStories({ everySide: true }), scope ?? getShopScope()])
  return stories.filter((story) => isStoryShown({ published: true, side: story.side }, live))
}

/** Every address that left the shop with a hidden category (STITCHFORD.md §4.6), its fabrics among them. */
async function offShopPaths(): Promise<string[]> {
  'use cache'
  cacheLife('hours')
  cacheTag('catalog', CATEGORIES_TAG)
  return [...(await readOffShopPaths())]
}

/** Every address an editor's link can lead to that is shown now: products, stories and each open side's collections; and the fabrics that are not. */
export async function shownAddresses(scope?: ShopScope): Promise<ShownAddresses> {
  const live = scope ?? (await getShopScope())
  const [slugs, stories, off, ...lists] = await Promise.all([shownProductSlugs(live), shownStories(live), offShopPaths(), ...live.open.map((side) => getCategories(side, live))])
  const collections = live.open.flatMap((side, index) => [...lists[index]!.map((c) => `/${side}/${c.slug}`), ...SPECIAL_COLLECTIONS.map((slug) => `/${side}/${slug}`)])
  return { products: new Set(slugs), stories: new Set(stories.map((s) => s.slug)), collections: new Set(collections), sides: live.open, offShop: new Set(off) }
}
