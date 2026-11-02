import 'server-only'

import { eq } from 'drizzle-orm'
import { SPECIAL_COLLECTIONS } from '@/lib/listing'
import type { SitePathIndex } from '@/lib/site/links'
import { db } from '../../db/client'
import { categories, products } from '../../db/schema'
import { readEditorialPaths } from '../../editorial-paths'

/**
 * Every address that answers on the shop today, for the office's link checks (a link to
 * "/help/retruns" is refused) and the address suggestions of LinkField: the written pages,
 * journal stories and fabrics on the shop (as src/proxy.ts knows them), each side's collections
 * (its categories, New in and Sale) and the products in the shop. A hidden category's address
 * counts: it is kept for when the category is shown again, and the shop leaves its menu links out
 * meanwhile (getSettings()), so saving the menus is never refused over it. The shop's own
 * pages (/bag, /account…) are FIXED_SHOP_PATHS in src/lib/site/links.ts. Read fresh: the office is
 * request-time.
 */
export async function sitePathIndex(): Promise<SitePathIndex> {
  const [editorial, categoryRows, productRows] = await Promise.all([
    readEditorialPaths(),
    db.select({ side: categories.side, slug: categories.slug }).from(categories),
    db.select({ slug: products.slug }).from(products).where(eq(products.status, 'active')),
  ])
  const collections = (['women', 'men'] as const).flatMap((side) => [
    ...categoryRows.filter((c) => c.side === side).map((c) => `/${side}/${c.slug}`),
    ...SPECIAL_COLLECTIONS.map((slug) => `/${side}/${slug}`),
  ])
  return { paths: [...editorial, ...collections, ...productRows.map((p) => `/products/${p.slug}`)] }
}

/** The addresses of the products in the shop, for the product checks (a home page's look, "Shop the story"). */
export async function shopProductSlugs(): Promise<Set<string>> {
  const rows = await db.select({ slug: products.slug }).from(products).where(eq(products.status, 'active'))
  return new Set(rows.map((r) => r.slug))
}
