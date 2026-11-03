import 'server-only'

import { and, desc, eq, inArray } from 'drizzle-orm'
import { isSideOpen, sellableSides } from '@/lib/sides'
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
 * Everything the viewer saved, most recent first, with whether its side is open (spec/SIDES.md
 * §2.4, §14): a piece of a side that is off is kept, apart, until the customer removes it. (An
 * archived piece is left out of the wishlist page as it always was.) Request-time.
 */
export async function getWishlistEntries(): Promise<(WishlistEntry & { sellable: boolean })[]> {
  const viewer = await getViewer()
  if (!viewer) return []
  const [rows, scope] = await Promise.all([
    db
      .select({ productId: wishlistItems.productId, colourId: wishlistItems.colourId, size: wishlistItems.size, side: products.side })
      .from(wishlistItems)
      .innerJoin(products, eq(products.id, wishlistItems.productId))
      .where(ownerFilter(viewer))
      .orderBy(desc(wishlistItems.createdAt)),
    getShopScope(),
  ])
  return rows.map(({ side, ...entry }) => ({ ...entry, sellable: isSideOpen(side, scope) }))
}

/**
 * The pieces saved of the sides open, most recent first: what the header counts ("Wishlist (2)")
 * and every heart shows. A piece of a side that is off stays saved (getWishlistEntries) and is
 * listed apart on the wishlist page. Request-time.
 */
export async function getWishlist(): Promise<WishlistEntry[]> {
  return (await getWishlistEntries()).filter((entry) => entry.sellable).map(({ productId, colourId, size }) => ({ productId, colourId, size }))
}

export async function getWishlistProductIds(): Promise<number[]> {
  return (await getWishlist()).map((w) => w.productId)
}

/**
 * Saves a product (with the colour, if it is one of the product's, and size). False when there is
 * no such product, or its side is off (SIDES.md §2.4).
 */
export async function addToWishlist(productId: number, options: { colourId?: number | null; size?: string | null } = {}): Promise<boolean> {
  const scope = await getShopScope()
  const [product] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, productId), inArray(products.side, sellableSides(scope)))).limit(1)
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
