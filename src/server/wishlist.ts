import 'server-only'

import { and, desc, eq } from 'drizzle-orm'
import { isOnSale } from '@/lib/sides'
import { sellableWhere } from './catalog'
import { db } from './db/client'
import { categories, productColours, products, wishlistItems } from './db/schema'
import { colourOffered } from './off-shop'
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
 * Everything the viewer saved, most recent first, with whether it is on sale (its side open,
 * spec/SIDES.md §2.4, §14, and its category shown, STITCHFORD.md §4.6): a piece taken off the shop
 * with either is kept, apart, until the customer removes it. (An archived piece is left out of the
 * wishlist page as it always was.) Request-time.
 */
export async function getWishlistEntries(): Promise<(WishlistEntry & { sellable: boolean })[]> {
  const viewer = await getViewer()
  if (!viewer) return []
  const [rows, scope] = await Promise.all([
    db
      .select({ productId: wishlistItems.productId, colourId: wishlistItems.colourId, size: wishlistItems.size, side: products.side, categoryHidden: categories.hidden })
      .from(wishlistItems)
      .innerJoin(products, eq(products.id, wishlistItems.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(ownerFilter(viewer))
      .orderBy(desc(wishlistItems.createdAt)),
    getShopScope(),
  ])
  return rows.map(({ side, categoryHidden, ...entry }) => ({ ...entry, sellable: isOnSale({ side, categoryHidden }, scope) }))
}

/**
 * The pieces saved that are on sale, most recent first: what the header counts ("Wishlist (2)")
 * and every heart shows. A piece taken off the shop with its side or its category stays saved
 * (getWishlistEntries) and is listed apart on the wishlist page. Request-time.
 */
export async function getWishlist(): Promise<WishlistEntry[]> {
  return (await getWishlistEntries()).filter((entry) => entry.sellable).map(({ productId, colourId, size }) => ({ productId, colourId, size }))
}

export async function getWishlistProductIds(): Promise<number[]> {
  return (await getWishlist()).map((w) => w.productId)
}

/** What is saved with a product: the colour and size it was shown in, when they are known. */
export interface WishlistChoice {
  colourId?: number | null
  size?: string | null
}

/**
 * Saves a product (with the colour, if it is one of the product's, and size). False when there is
 * no such product or it is not on sale (`sellableWhere`: a draft or archived piece, or one whose
 * side is off or category hidden), so a saved heart never confirms that an unreleased piece exists.
 */
export async function addToWishlist(productId: number, options: WishlistChoice = {}): Promise<boolean> {
  const scope = await getShopScope()
  const [product] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, productId), sellableWhere(scope))).limit(1)
  if (!product) return false
  const [colour] = options.colourId
    ? await db
        .select({ id: productColours.id })
        .from(productColours)
        .where(and(eq(productColours.id, options.colourId), eq(productColours.productId, productId), colourOffered))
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

/** Adds the product (with a colour and size, when they are given) if it is not saved, removes it if it is. Returns the new state. */
export async function toggleWishlist(productId: number, choice: WishlistChoice = {}): Promise<boolean> {
  return (await toggleWishlistChange(productId, choice)).saved
}

/**
 * `toggleWishlist`, saying also whether anything changed: a piece that cannot be saved (taken off the
 * shop since the page was drawn; SIDES.md §18.4) changes nothing, so the page that asked is left as
 * it is, with its refusal, instead of being drawn again.
 */
export async function toggleWishlistChange(productId: number, choice: WishlistChoice = {}): Promise<{ saved: boolean; changed: boolean }> {
  // Read without starting a session: a browser with none has saved nothing, and a refused save
  // must not set a cookie either (a cookie set by an action draws the page again).
  const viewer = await getViewer()
  const [existing] = viewer
    ? await db
        .select({ id: wishlistItems.id })
        .from(wishlistItems)
        .where(and(ownerFilter(viewer), eq(wishlistItems.productId, productId)))
        .limit(1)
    : []
  if (existing) {
    await db.delete(wishlistItems).where(eq(wishlistItems.id, existing.id))
    return { saved: false, changed: true }
  }
  // addToWishlist checks the piece first and starts a session only to save it.
  const saved = await addToWishlist(productId, choice)
  return { saved, changed: saved }
}

export async function setWishlistSize(productId: number, size: string | null) {
  const viewer = await getViewer()
  if (!viewer) return
  await db
    .update(wishlistItems)
    .set({ size })
    .where(and(ownerFilter(viewer), eq(wishlistItems.productId, productId)))
}
