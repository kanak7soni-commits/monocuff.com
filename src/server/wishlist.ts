import 'server-only'

import { and, desc, eq } from 'drizzle-orm'
import { isSideOpen } from '@/lib/sides'
import { sellableWhere } from './catalog'
import { db } from './db/client'
import { productColours, products, wishlistItems } from './db/schema'
import { getViewer, requireViewer, type Viewer } from './session'
import { getShopScope } from './site/sides'

function ownerFilter(viewer: Viewer) {
  return viewer.userId ? eq(wishlistItems.userId, viewer.userId) : eq(wishlistItems.sessionId, viewer.sessionId)
}

export interface WishlistEntry {
  productId: number
  colourId: number | null
  size: string | null
}

/**
 * Everything the viewer saved, most recent first, with whether each piece can be ordered now (the
 * sellable rule, spec/SIDES.md §2.4): kept whatever happens to the piece, until the customer
 * removes it. Request-time.
 */
export async function getWishlistEntries(): Promise<(WishlistEntry & { sellable: boolean })[]> {
  const viewer = await getViewer()
  if (!viewer) return []
  const [rows, scope] = await Promise.all([
    db
      .select({ productId: wishlistItems.productId, colourId: wishlistItems.colourId, size: wishlistItems.size, status: products.status, side: products.side })
      .from(wishlistItems)
      .innerJoin(products, eq(products.id, wishlistItems.productId))
      .where(ownerFilter(viewer))
      .orderBy(desc(wishlistItems.createdAt)),
    getShopScope(),
  ])
  return rows.map(({ status, side, ...entry }) => ({ ...entry, sellable: status === 'active' && isSideOpen(side, scope) }))
}

/**
 * The pieces saved that are on sale now, most recent first: what the header counts ("Wishlist (2)")
 * and every heart shows. A piece no longer available stays saved (getWishlistEntries) and is listed
 * apart on the wishlist page. Request-time.
 */
export async function getWishlist(): Promise<WishlistEntry[]> {
  return (await getWishlistEntries()).filter((entry) => entry.sellable).map(({ productId, colourId, size }) => ({ productId, colourId, size }))
}

export async function getWishlistProductIds(): Promise<number[]> {
  return (await getWishlist()).map((w) => w.productId)
}

/**
 * Saves a product (with the colour, if it is one of the product's, and size). False when there is
 * no such product on sale: a piece of a side that is off, or archived, is refused (SIDES.md §2.4).
 */
export async function addToWishlist(productId: number, options: { colourId?: number | null; size?: string | null } = {}): Promise<boolean> {
  const scope = await getShopScope()
  const [product] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, productId), sellableWhere(scope))).limit(1)
  if (!product) return false
  const [colour] = options.colourId
    ? await db
        .select({ id: productColours.id })
        .from(productColours)
        .where(and(eq(productColours.id, options.colourId), eq(productColours.productId, productId)))
        .limit(1)
    : []
  const viewer = await requireViewer()
  await db
    .insert(wishlistItems)
    .values({
      productId,
      colourId: colour?.id ?? null,
      size: options.size ?? null,
      ...(viewer.userId ? { userId: viewer.userId } : { sessionId: viewer.sessionId }),
    })
    .onConflictDoNothing()
  return true
}

export async function removeFromWishlist(productId: number) {
  const viewer = await getViewer()
  if (!viewer) return
  await db.delete(wishlistItems).where(and(ownerFilter(viewer), eq(wishlistItems.productId, productId)))
}

/** Adds the product if it is not saved, removes it if it is. Returns the new state. */
export async function toggleWishlist(productId: number): Promise<boolean> {
  const viewer = await requireViewer()
  const [existing] = await db
    .select({ id: wishlistItems.id })
    .from(wishlistItems)
    .where(and(ownerFilter(viewer), eq(wishlistItems.productId, productId)))
    .limit(1)
  if (existing) {
    await db.delete(wishlistItems).where(eq(wishlistItems.id, existing.id))
    return false
  }
  return addToWishlist(productId)
}

export async function setWishlistSize(productId: number, size: string | null) {
  const viewer = await getViewer()
  if (!viewer) return
  await db
    .update(wishlistItems)
    .set({ size })
    .where(and(ownerFilter(viewer), eq(wishlistItems.productId, productId)))
}
