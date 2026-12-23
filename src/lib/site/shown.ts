/**
 * What "shown on the shop" means for the two kinds of thing an editor picks by name: a product (a
 * home page's look, its gifts and the photograph beside Shop by category, a collection's
 * shop-the-look row) and a journal story (the home page's journal band). Every pick goes through
 * these two functions, on the shop (src/server/site/shown.ts) and in the office (the editors mark
 * a pick that is not shown), and so does what a bag or a wishlist holds (src/server/cart.ts,
 * wishlist.ts), so what counts as shown is decided here and nowhere else.
 *
 * A product is shown while it is sellable (spec/SIDES.md §2.4, STITCHFORD.md §4.6): active (not a
 * draft, not archived), its side open (a unisex piece while either side is) and its category shown
 * on the shop. A story is shown while it is published and written for both sides or for a side that
 * is open. A product whose side is closed or whose category is hidden, and a story written for a
 * closed side only, are not shown, and every pick that named them takes its stand-in (§5.4). Pure.
 */

import { isOnSale, isStorySideOpen, type ShopScope } from '@/lib/sides'

export type ProductStatus = 'draft' | 'active' | 'archived'
export type ProductSide = 'women' | 'men' | 'unisex'
export type StorySide = 'women' | 'men' | 'both'

/** What decides whether a product is shown: its status, its side and whether its category is hidden. */
export interface ProductShownFacts {
  status: ProductStatus
  side: ProductSide
  categoryHidden: boolean
}

/** What decides whether a story is shown: whether it is published, and which journal it is for. */
export interface StoryShownFacts {
  published: boolean
  side: StorySide
}

/** Whether a product is shown on the shop in this state (listed, picked, offered, sold): active, its side open and its category shown. */
export function isProductShown(product: ProductShownFacts, scope: ShopScope): boolean {
  return product.status === 'active' && isOnSale(product, scope)
}

/** Whether a journal story is shown on the shop in this state: published, and for both sides or a side open. */
export function isStoryShown(story: StoryShownFacts, scope: ShopScope): boolean {
  return story.published && isStorySideOpen(story.side, scope)
}
