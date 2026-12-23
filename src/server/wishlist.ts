import 'server-only'

import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { isProductShown } from '@/lib/site/shown'
import { wishlistKey } from '@/lib/wishlist'
import { sellableWhere } from './catalog'
import { db } from './db/client'
import { categories, productColours, products, wishlistItems } from './db/schema'
import { colourOffered } from './off-shop'
import { getViewer, requireViewer, type Viewer } from './session'
import { getShopScope } from './site/sides'

/*
 * The wishlist holds a product once in each colour saved. A colour can be deleted or taken off the shop
 * afterwards: its entry is then shown in the product's first colour, once with the entry saved in that colour
 * itself, and what is shown as one entry is given a size and taken out as one.
 */

const saved = (column: string) => sql`${wishlistItems}.${sql.identifier(column)}`
const colour = (column: string) => sql`${productColours}.${sql.identifier(column)}`

/** SQL: the colour an entry is shown in: the one saved while the product is offered in it, otherwise the first of those it is offered in (the one saved when there is none). */
const shownColour = sql<number | null>`coalesce((select ${colour('id')} from ${productColours} where ${colour('product_id')} = ${saved('product_id')} and ${colourOffered} order by ${colour('id')} = ${saved('colour_id')} desc, ${colour('sort')}, ${colour('id')} limit 1), ${saved('colour_id')})`

function ownerFilter(viewer: Viewer) {
  return viewer.userId ? eq(wishlistItems.userId, viewer.userId) : eq(wishlistItems.sessionId, viewer.sessionId)
}

/** The viewer's entries for a product in a colour: every one shown in it, and one saved in it since taken off the shop (on a page drawn before). */
function entriesIn(viewer: Viewer, productId: number, colourId: number | null) {
  return and(ownerFilter(viewer), eq(wishlistItems.productId, productId), sql`(${saved('colour_id')} is not distinct from ${colourId} or ${shownColour} is not distinct from ${colourId})`)
}

/** A product saved, in the colour it is shown in. */
export interface WishlistEntry {
  productId: number
  colourId: number
  size: string | null
}

/**
 * Everything the viewer saved, most recent first, with whether it is on sale (active, its side open,
 * spec/SIDES.md §2.4, §14, and its category shown, STITCHFORD.md §4.6): a piece taken off the shop is
 * kept, apart, until the customer removes it. `colourId` is null only when the colour saved was deleted
 * and the product is offered in no other. Request-time.
 */
export async function getWishlistEntries(): Promise<(Omit<WishlistEntry, 'colourId'> & { colourId: number | null; sellable: boolean })[]> {
  const viewer = await getViewer()
  if (!viewer) return []
  const [rows, scope] = await Promise.all([
    db
      .select({ productId: wishlistItems.productId, savedColourId: wishlistItems.colourId, colourId: shownColour, size: wishlistItems.size, status: products.status, side: products.side, categoryHidden: categories.hidden })
      .from(wishlistItems)
      .innerJoin(products, eq(products.id, wishlistItems.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(ownerFilter(viewer))
      .orderBy(desc(wishlistItems.createdAt), desc(wishlistItems.id)),
    getShopScope(),
  ])
  // Of several shown as one, the one saved in the colour itself gives the size, else the one saved last.
  const entries = new Map<string, (typeof rows)[number]>()
  for (const row of rows) {
    const key = wishlistKey(row)
    if (!entries.has(key) || row.savedColourId === row.colourId) entries.set(key, row)
  }
  return [...entries.values()].map((entry) => ({ productId: entry.productId, colourId: entry.colourId, size: entry.size, sellable: isProductShown(entry, scope) }))
}

/**
 * The entries on sale, most recent first: what the header counts ("Wishlist (2)") and every heart
 * shows. A piece taken off the shop stays saved (getWishlistEntries) and is listed apart on the
 * wishlist page. Request-time.
 */
export async function getWishlist(): Promise<WishlistEntry[]> {
  return (await getWishlistEntries()).flatMap(({ productId, colourId, size, sellable }) => (sellable && colourId !== null ? [{ productId, colourId, size }] : []))
}

/** What is saved with a product: the colour it is shown in and the size chosen, when they are known. */
export interface WishlistChoice {
  colourId?: number | null
  size?: string | null
}

/**
 * Saves a product in a colour: the one given while the product is offered in it, otherwise its first. One
 * saved already keeps its place, and takes the size when one is given. False when there is no such product or
 * it is not on sale (`sellableWhere`: a draft or archived piece, or one whose side is off or category
 * hidden), so a saved heart never confirms that an unreleased piece exists; no session is started then.
 */
export async function addToWishlist(productId: number, options: WishlistChoice = {}): Promise<boolean> {
  const [offered] = await db
    .select({ id: productColours.id })
    .from(productColours)
    .innerJoin(products, eq(products.id, productColours.productId))
    .where(and(eq(products.id, productId), sellableWhere(await getShopScope()), colourOffered))
    .orderBy(desc(sql`${productColours.id} = ${options.colourId ?? null}`), asc(productColours.sort), asc(productColours.id))
    .limit(1)
  if (!offered) return false
  const viewer = await requireViewer()
  await db
    .insert(wishlistItems)
    .values({ productId, colourId: offered.id, size: options.size ?? null, ...(viewer.userId ? { userId: viewer.userId } : { sessionId: viewer.sessionId }) })
    .onConflictDoUpdate({
      target: [viewer.userId ? wishlistItems.userId : wishlistItems.sessionId, wishlistItems.productId, wishlistItems.colourId],
      set: { size: sql`coalesce(excluded.size, ${wishlistItems.size})` },
    })
  return true
}

/** Whether a product is in the viewer's wishlist in a colour, as its page would show it. */
export async function isSaved(productId: number, colourId: number | null): Promise<boolean> {
  const viewer = await getViewer()
  if (!viewer) return false
  const [entry] = await db.select({ id: wishlistItems.id }).from(wishlistItems).where(entriesIn(viewer, productId, colourId)).limit(1)
  return entry !== undefined
}

/** Takes a product out in a colour, and answers the size kept with it, for Undo to put back. */
export async function removeFromWishlist(productId: number, colourId: number | null): Promise<string | null> {
  const viewer = await getViewer()
  if (!viewer) return null
  const removed = await db.delete(wishlistItems).where(entriesIn(viewer, productId, colourId)).returning({ size: wishlistItems.size })
  return removed.find((entry) => entry.size)?.size ?? null
}

export async function setWishlistSize(productId: number, colourId: number | null, size: string | null) {
  const viewer = await getViewer()
  if (!viewer) return
  await db.update(wishlistItems).set({ size }).where(entriesIn(viewer, productId, colourId))
}
