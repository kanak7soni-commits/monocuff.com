/**
 * When this server last changed one of the lists of addresses that src/proxy.ts keeps for a minute,
 * so that the proxy reads that list again at once:
 *
 * - `products`: a product published, archived, moved to draft or edited in the office (an archived
 *   product answers 404 straight away, and a product published a moment ago opens);
 * - `collections`: a category added, removed, shown or hidden, or a side turned on or off;
 * - `editorial`: a written page, journal story or fabric added, published, unpublished or removed.
 * - `redirects`: an old address added, removed or changed (Site, Old addresses);
 * - `status`: the shop opened, paused or closed in the office (Settings, Shop status).
 *
 * Kept on `globalThis` because the proxy and the Server Actions are bundled separately but run in
 * the same Node.js process when the shop is self-hosted; other copies of it behind a load balancer
 * hear of the change within two seconds (src/server/expired-tags.ts). Where the host keeps the pages
 * (Vercel) they pick it up within the proxy's minute, and an address missing from a list is looked up
 * again (at most once a second), so a new page or category opens at once there too.
 *
 * Pure (no request, no database), so the proxy can import it.
 */

export type PathList = 'products' | 'collections' | 'editorial' | 'redirects' | 'status'

const KEYS: Record<PathList, symbol> = {
  products: Symbol.for('storefront.catalogue-changed-at'),
  collections: Symbol.for('storefront.collections-changed-at'),
  editorial: Symbol.for('storefront.editorial-changed-at'),
  redirects: Symbol.for('storefront.redirects-changed-at'),
  status: Symbol.for('storefront.status-changed-at'),
}

export const PATH_LISTS = Object.keys(KEYS) as readonly PathList[]

type Holder = Record<symbol, number | undefined>

/** Records that a list of addresses changed now (src/server/admin/shop-cache.ts calls it after each change). */
export function notePathsChanged(list: PathList, at: number = Date.now()): void {
  const holder = globalThis as unknown as Holder
  holder[KEYS[list]] = Math.max(holder[KEYS[list]] ?? 0, at)
}

/** When a list last changed in this process, in milliseconds since 1970 (0 if it has not). */
export function pathsChangedAt(list: PathList): number {
  return (globalThis as unknown as Holder)[KEYS[list]] ?? 0
}

/** Records that the catalogue's products changed now (src/server/admin/shop-cache.ts calls it after every product change). */
export function noteCatalogueChanged(at: number = Date.now()): void {
  notePathsChanged('products', at)
}

/** When the catalogue's products last changed in this process, in milliseconds since 1970 (0 if they have not). */
export function catalogueChangedAt(): number {
  return pathsChangedAt('products')
}
