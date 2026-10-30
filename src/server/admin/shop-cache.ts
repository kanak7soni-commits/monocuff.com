import 'server-only'

import { revalidateTag } from 'next/cache'
import { noteCatalogueChanged, notePathsChanged, type PathList } from '@/lib/catalogue-changes'

/*
 * What the office does to the shop's cached pages after a change (ADMIN.md, Principles).
 *
 * The catalogue's reads (src/server/catalog.ts, listing.ts, related.ts, editorial.ts) are cached
 * with 'use cache' under the tags 'catalog', 'stock' and 'product:<slug>'. A change to a product
 * made in the office (its words, price, sale price, status, colours, sizes or photographs) expires
 * the 'catalog' tag at once ({ expire: 0 }): the next request for a collection, a product page,
 * search, the home page or the sitemap waits for fresh data instead of being served the old price
 * once more. Staff who change a price and open the shop see the new one, and no customer sees a
 * price that the bag would then contradict. Catalogue changes are rare, so the cost (one uncached
 * render per page) is small.
 *
 * Stock adjustments are frequent and the product page reads live stock at request time anyway,
 * so the 'stock' tag (stock lines on cards) is revalidated in the background ('max'), as the order
 * engine does when it takes or releases stock (src/server/orders.ts).
 *
 * `{ expire: 0 }` rather than updateTag: the photograph upload is a route handler, where updateTag
 * cannot be called, and one behaviour everywhere is easier to reason about.
 */

/**
 * After any change to a product the shop shows. Also tells src/proxy.ts to read its list of
 * product addresses again (src/lib/catalogue-changes.ts), so an archived product answers 404 at
 * once rather than the 200 of a page shell, and a product just published opens at once.
 */
export function expireCatalogue(): void {
  revalidateTag('catalog', { expire: 0 })
  noteCatalogueChanged()
}

/** After a stock adjustment. */
export function revalidateStock(): void {
  revalidateTag('stock', 'max')
}

/**
 * After a change to the site's content in the office (src/server/admin/site): expires each tag at
 * once ({ expire: 0 }, as for the catalogue), so the next request for a page that shows it waits for
 * the new words, and tells src/proxy.ts to read again the lists of addresses that changed (a page,
 * story or fabric added or removed: 'editorial'; a category or a side: 'collections'), so a new
 * page answers 200 and a removed one 404 at once. Tags are in src/lib/site/documents.ts.
 */
export function expireSiteContent(tags: readonly string[], lists: readonly PathList[] = []): void {
  for (const tag of new Set(tags)) revalidateTag(tag, { expire: 0 })
  for (const list of new Set(lists)) notePathsChanged(list)
}
