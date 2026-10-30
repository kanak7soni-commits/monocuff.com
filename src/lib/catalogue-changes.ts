/**
 * When this server last changed the catalogue (a product published, archived, moved to draft or
 * edited in the office), so that src/proxy.ts, which keeps the list of product addresses for a
 * minute, reads it again at once: an archived product answers 404 straight away, and a product
 * published a moment ago opens. Kept on `globalThis` because the proxy and the Server Actions are
 * bundled separately but run in the same Node.js process when the shop is self-hosted; other
 * servers behind a load balancer still pick the change up within the proxy's minute.
 *
 * Pure (no request, no database), so the proxy can import it.
 */

const KEY = Symbol.for('storefront.catalogue-changed-at')

type Holder = { [KEY]?: number }

/** Records that the catalogue changed now (src/server/admin/shop-cache.ts calls it after every product change). */
export function noteCatalogueChanged(at: number = Date.now()): void {
  const holder = globalThis as Holder
  holder[KEY] = Math.max(holder[KEY] ?? 0, at)
}

/** When the catalogue last changed in this process, in milliseconds since 1970 (0 if it has not). */
export function catalogueChangedAt(): number {
  return (globalThis as Holder)[KEY] ?? 0
}
