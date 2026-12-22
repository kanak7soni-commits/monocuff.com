import 'server-only'

import { eq, ne } from 'drizzle-orm'
import { SPECIAL_COLLECTIONS } from '@/lib/listing'
import type { SitePathIndex } from '@/lib/site/links'
import { db } from '../../db/client'
import { categories, products } from '../../db/schema'
import { readEditorialPaths } from '../../editorial-paths'
import { readFabricPlaces } from '../../fabric-places'

/**
 * Every address that answers on the shop today, for the office's link checks (a link to
 * "/help/retruns" is refused) and the address suggestions of LinkField: the written pages,
 * journal stories and fabrics on the shop (as src/proxy.ts knows them), the collections under /men/
 * (the categories, New in and Sale: the shop sells men only, and /women answers not found) and the
 * published products. What a hidden category takes off the shop counts (its address, its products'
 * and its fabric's): it is kept for when the category is shown again, and the shop leaves the links
 * out meanwhile (getSettings() and `offShop` in src/server/site), so saving is never refused over it. The shop's own
 * pages (/bag, /account…) are FIXED_SHOP_PATHS in src/lib/site/links.ts. Read fresh: the office is
 * request-time.
 */
export async function sitePathIndex(): Promise<SitePathIndex> {
  const [editorial, fabricRows, categoryRows, productRows] = await Promise.all([
    readEditorialPaths(),
    readFabricPlaces(),
    db.select({ side: categories.side, slug: categories.slug }).from(categories),
    db.select({ slug: products.slug }).from(products).where(eq(products.status, 'active')),
  ])
  const collections = [...categoryRows.filter((c) => c.side === 'men').map((c) => `/men/${c.slug}`), ...SPECIAL_COLLECTIONS.map((slug) => `/men/${slug}`)]
  const hiddenFabrics = fabricRows.filter((f) => f.offShop).map((f) => `/fabrics/${f.slug}`)
  return { paths: [...editorial, ...hiddenFabrics, ...collections, ...productRows.map((p) => `/products/${p.slug}`)] }
}

/** The addresses of the published products, those of hidden categories included (see above), for the product checks (a home page's look, "Shop the story"). */
export async function shopProductSlugs(): Promise<Set<string>> {
  const rows = await db.select({ slug: products.slug }).from(products).where(eq(products.status, 'active'))
  return new Set(rows.map((r) => r.slug))
}

/** The products not in the shop now (archived, or a draft), by address, with their names: noted in the words that use them, never a reason to refuse a save. */
export async function offShopProducts(): Promise<Map<string, string>> {
  const rows = await db.select({ slug: products.slug, name: products.name }).from(products).where(ne(products.status, 'active'))
  return new Map(rows.map((r) => [r.slug, r.name]))
}
