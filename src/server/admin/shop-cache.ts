import 'server-only'

import { revalidateTag } from 'next/cache'
import { after } from 'next/server'
import { noteCatalogueChanged, notePathsChanged, type PathList } from '@/lib/catalogue-changes'
import { CATEGORIES_TAG, documentTag, DOCUMENT_KEYS, PAGES_TAG, SETTINGS_TAG, SIDES_TAG, STORIES_TAG } from '@/lib/site/documents'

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

/**
 * Every cache tag that follows which sides are open (spec/SIDES.md §18.1): the scope itself, the
 * catalogue (every sellable read), the stock (the cards' stock lines and rails), the settings (the
 * menus, the facts {{sidesPhrase}} and {{clothingPhrase}}, every page shell through the root layout),
 * the categories, every site document (home pages, bands, collection words, the journal's page,
 * menus), the written pages and the stories.
 */
export const SIDE_TAGS: readonly string[] = [SIDES_TAG, 'catalog', 'stock', SETTINGS_TAG, CATEGORIES_TAG, PAGES_TAG, STORIES_TAG, ...DOCUMENT_KEYS.map(documentTag)]

/** The proxy's lists a change of the sides touches (§18.1, §18.2): which collections, products and pages answer, and the sides themselves (read with the collections). */
export const SIDE_LISTS: readonly PathList[] = ['collections', 'editorial', 'products']

/**
 * How long after the change the tags are expired once more. A page that began rendering before the
 * change was committed and was stored after it would otherwise be kept as fresh: Next.js dates a
 * page's cache entry when it is stored, not when its render began ('use cache' entries are dated
 * from the start of their work and are safe). On a server of ours the page cache itself guards
 * against this (src/server/page-cache.cjs: such a page is drawn again before it is served); the
 * second expiry covers a host whose page cache is its own. A render not finished by then is not
 * waited for. src/server/admin/README.md, "The sides and the cache".
 */
export const SIDES_SETTLE_MS = 10_000

/**
 * After a side is turned on or off: every tag and path list it touches is expired at once (the next
 * request for any page waits for the new state; expiring `site:sides` also sets the page cache's
 * fence), and once more when the renders already under way have had time to finish (`after`, once
 * the response has gone).
 */
export function expireForSides(): void {
  expireSiteContent(SIDE_TAGS, SIDE_LISTS)
  noteCatalogueChanged()
  try {
    after(async () => {
      await new Promise((resolve) => setTimeout(resolve, SIDES_SETTLE_MS))
      expireSiteContent(SIDE_TAGS, SIDE_LISTS)
      noteCatalogueChanged()
    })
  } catch {
    // Outside a request (a script, a test): nothing renders in between, so once is enough.
  }
}
