import 'server-only'

import { and, desc, eq } from 'drizzle-orm'
import { db } from './db/client'
import { productColours, products, wishlistItems } from './db/schema'
import { getViewer, requireViewer, type Viewer } from './session'

function ownerFilter(viewer: Viewer) {
  return viewer.userId ? eq(wishlistItems.userId, viewer.userId) : eq(wishlistItems.sessionId, viewer.sessionId)
}

export interface WishlistEntry {
  productId: number
  colourId: number | null
  size: string | null
}

/** Request-time. */
export async function getWishlist(): Promise<WishlistEntry[]> {
  const viewer = await getViewer()
  if (!viewer) return []
  const rows = await db
    .select({ productId: wishlistItems.productId, colourId: wishlistItems.colourId, size: wishlistItems.size })
    .from(wishlistItems)
    .where(ownerFilter(viewer))
    .orderBy(desc(wishlistItems.createdAt))
  return rows
}

export async function getWishlistProductIds(): Promise<number[]> {
  return (await getWishlist()).map((w) => w.productId)
}

/** Saves a product (with the colour, if it is one of the product's, and size). False when there is no such product. */
export async function addToWishlist(productId: number, options: { colourId?: number | null; size?: string | null } = {}): Promise<boolean> {
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.id, productId)).limit(1)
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
