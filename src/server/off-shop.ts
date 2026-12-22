import 'server-only'

import { and, eq, sql } from 'drizzle-orm'
import { db } from './db/client'
import { categories, products } from './db/schema'
import { readFabricPlaces } from './fabric-places'
import { readHiddenCollectionPaths } from './listing-paths'

/**
 * SQL: the product's category is shown on the shop (Catalogue, Categories). With the product active
 * and its side open, that is the sellable rule (`sellableWhere` in ./catalog.ts). Kept here, apart
 * from the cached reads, because src/proxy.ts needs it before any page renders (./product-paths.ts).
 */
export const categoryShown = sql`not exists (select 1 from ${categories} hc where hc.id = ${products}.${sql.identifier('category_id')} and hc.hidden)`

/**
 * Every address off the shop with a hidden category (STITCHFORD.md §4.6): the category's collection
 * ("/men/t-shirts"), its published products and a fabric only they use. The menus, the footer and
 * the announcement leave out their links to these (getSettings() in ./site), so nothing on the shop
 * leads to a page that answers 404; the stored settings keep them for when it is shown again.
 */
export async function readOffShopPaths(): Promise<Set<string>> {
  const collections = await readHiddenCollectionPaths()
  if (!collections.size) return collections
  const [hidden, fabrics] = await Promise.all([
    db
      .select({ slug: products.slug })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(products.status, 'active'), eq(categories.hidden, true))),
    readFabricPlaces(),
  ])
  return new Set([...collections, ...hidden.map((p) => `/products/${p.slug}`), ...fabrics.filter((f) => f.offShop).map((f) => `/fabrics/${f.slug}`)])
}
