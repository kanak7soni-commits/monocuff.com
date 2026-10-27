import 'server-only'

import { eq } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import type { Side } from '@/theme/store'
import { getCategories, getProduct, listProducts, type ProductCardData } from './catalog'
import { db } from './db/client'
import { productImages } from './db/schema'

/**
 * The product page's rails, read for one product: "Complete the look" (the pieces chosen to wear
 * with it, from `details.completeTheLook`) and "You may also like" (the rest of its category),
 * with the category's link and real count ("All coats & jackets (5)"). Cached like the cards
 * themselves (a minute, tags "catalog" and "stock"), so both rails are part of the static shell.
 */

/** "You may also like" shows at most this many pieces, one row of four on a desktop. */
export const ALSO_LIKE_LIMIT = 4

/** The side whose collections a product belongs to; unisex pieces are listed under Women first. */
export function sideOf(side: 'women' | 'men' | 'unisex'): Side {
  return side === 'men' ? 'men' : 'women'
}

/** The pieces chosen to wear with this product, in the order given, leaving out any no longer sold. */
export async function getCompleteTheLook(slug: string): Promise<ProductCardData[]> {
  'use cache'
  cacheLife('minutes')
  cacheTag('catalog', 'stock', `product:${slug}`)

  const product = await getProduct(slug)
  const slugs = [...new Set(product?.details.completeTheLook ?? [])].filter((s) => s !== slug)
  if (!product || slugs.length === 0) return []
  return listProducts({ slugs })
}

export interface CategoryLink {
  /** "All coats & jackets (5)" */
  label: string
  href: string
  /** Every active product in the collection, this one included (as the collection page counts them). */
  count: number
}

export interface AlsoLike {
  items: ProductCardData[]
  category: CategoryLink | null
}

/**
 * Other pieces from the same category and side (unisex pieces count on both sides), without this
 * product or anything already in its "Complete the look", and the link to the whole category.
 */
export async function getYouMayAlsoLike(slug: string, limit = ALSO_LIKE_LIMIT): Promise<AlsoLike> {
  'use cache'
  cacheLife('minutes')
  cacheTag('catalog', 'stock', `product:${slug}`)

  const product = await getProduct(slug)
  if (!product) return { items: [], category: null }
  const side = sideOf(product.side)
  const exclude = new Set([slug, ...(product.details.completeTheLook ?? [])])
  const [inCategory, categories] = await Promise.all([
    listProducts({ side, category: product.category.slug }),
    getCategories(side),
  ])
  const items = inCategory.filter((card) => !exclude.has(card.slug)).slice(0, Math.max(0, limit))
  const found = categories.find((c) => c.slug === product.category.slug)
  const category = found
    ? { label: `All ${found.name.toLowerCase()} (${found.count})`, href: `/${side}/${found.slug}`, count: found.count }
    : null
  return { items, category }
}

/**
 * Which colour each photograph shows, by image address, for a product (null when a photograph is
 * not tied to a colour). The gallery shows the chosen colour's own photographs when it has any.
 */
export async function getImageColours(productId: number): Promise<Record<string, number | null>> {
  'use cache'
  cacheLife('hours')
  cacheTag('catalog')

  const rows = await db
    .select({ src: productImages.src, colourId: productImages.colourId })
    .from(productImages)
    .where(eq(productImages.productId, productId))
  return Object.fromEntries(rows.map((r) => [r.src, r.colourId]))
}
