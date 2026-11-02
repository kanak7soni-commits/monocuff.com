/**
 * What "shown on the shop" means for the two kinds of thing an editor picks by name: a product (a
 * home page's look, its gifts and the photograph beside Shop by category, a collection's
 * shop-the-look row) and a journal story (the home page's journal band). Every pick goes through
 * these two functions, on the shop (src/server/site/shown.ts) and in the office (the editors mark
 * a pick that is not shown), so what counts as shown is decided here and nowhere else.
 *
 * Today a product is shown while it is active (not a draft, not archived) and a story while it is
 * published. The sides assignment widens both to the sellable rule of spec/SIDES.md §2.4 here, in
 * one place: a product whose side is closed, and a story written for a closed side only, stop
 * being shown, and every pick that named them takes its stand-in (§5.4). Pure.
 */

import type { ShopScope } from '@/lib/sides'

export type ProductStatus = 'draft' | 'active' | 'archived'
export type ProductSide = 'women' | 'men' | 'unisex'
export type StorySide = 'women' | 'men' | 'both'

/** What decides whether a product is shown: its status and its side. */
export interface ProductShownFacts {
  status: ProductStatus
  side: ProductSide
}

/** What decides whether a story is shown: whether it is published, and which journal it is for. */
export interface StoryShownFacts {
  published: boolean
  side: StorySide
}

/**
 * Whether a product is shown on the shop in this state: listed, picked, offered. Today: active.
 * The sides assignment adds `&& isSideOpen(product.side, scope)` (unisex: open with either side).
 */
export function isProductShown(product: ProductShownFacts, scope: ShopScope): boolean {
  void scope
  return product.status === 'active'
}

/**
 * Whether a journal story is shown on the shop in this state. Today: published. The sides
 * assignment adds `&& (story.side === 'both' || scope.open.includes(story.side))`.
 */
export function isStoryShown(story: StoryShownFacts, scope: ShopScope): boolean {
  void scope
  return story.published
}
