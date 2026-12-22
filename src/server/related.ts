import 'server-only'

import { eq } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { sentenceName } from '@/lib/listing'
import { listedSide, MEN_ONLY, scopeForState, type ProductSide, type ShopScope, type ShopState } from '@/lib/sides'
import type { Side } from '@/theme/store'
import { getCategories, getProduct, inStockFirst, listProducts, type ProductCardData, type ProductData } from './catalog'
import { db } from './db/client'
import { productImages } from './db/schema'
import { priceLife } from './sale-dates'
import { getShopScope } from './site/sides'

/**
 * The product page's rails, read for one product: "Complete the look" (the pieces chosen to wear
 * with it, from `details.completeTheLook`) and "You may also like" (the rest of its category),
 * with the category's link and real count ("All Oxford shirts (2)"). Cached like the cards
 * themselves (a minute, tags "catalog" and "stock"), so both rails are part of the static shell.
 *
 * Both follow the sellable rule (spec/SIDES.md §2.4, §7): a piece whose side is off leaves them.
 * Complete the look needs two pieces: with one left, that piece leads You may also like instead.
 * While one side is open, You may also like is topped up with that side's newest pieces (decision
 * 29), unless staff chose its pieces themselves (`details.alsoLike`), and its category link shows only when the category holds a piece other than this one. With
 * both sides open the rails are exactly as they always were (the assignment's overriding rule:
 * `railRules(scope)` is the one switch to apply decision 29 in every state).
 */

/** "You may also like" shows at most this many pieces, one row of four on a desktop. */
export const ALSO_LIKE_LIMIT = 4

/** Complete the look is shown with at least this many pieces (SIDES.md §7, decision 18). */
export const LOOK_MINIMUM = 2

/**
 * The side whose collections a product belongs to: its own, and for a unisex piece (an older row;
 * the office writes men only) the side open, which is men (design/STITCHFORD.md §3).
 */
export function sideOf(side: ProductSide, scope?: ShopScope): Side {
  return listedSide(side, scope ?? MEN_ONLY)
}

/**
 * Which of decision 29's rules apply in this state: the top-up with the open side's newest pieces,
 * and the category link only when the category holds another piece. On while one side is open;
 * with both open the rails stay as built.
 */
export function railRules(scope: ShopScope): { topUp: boolean; linkNeedsAnother: boolean } {
  const oneSide = scope.only !== null
  return { topUp: oneSide, linkNeedsAnother: oneSide }
}

/** The pieces chosen to wear with a product that are on sale, in the order given (before the minimum). */
async function lookPieces(product: ProductData, scope: ShopScope): Promise<ProductCardData[]> {
  const slugs = [...new Set(product.details.completeTheLook ?? [])].filter((s) => s !== product.slug)
  return slugs.length ? listProducts({ slugs }, scope) : []
}

const enough = (pieces: ProductCardData[]) => (pieces.length >= LOOK_MINIMUM ? pieces : [])

/** The pieces chosen to wear with this product, in the order given, leaving out any not on sale; none when fewer than two are left. */
export async function getCompleteTheLook(slug: string, scope?: ShopScope): Promise<ProductCardData[]> {
  return completeTheLookIn(slug, (scope ?? (await getShopScope())).state)
}

async function completeTheLookIn(slug: string, state: ShopState): Promise<ProductCardData[]> {
  'use cache'
  await priceLife('minutes')
  cacheTag('catalog', 'stock', `product:${slug}`)
  const scope = scopeForState(state)
  const product = await getProduct(slug, scope)
  return product ? enough(await lookPieces(product, scope)) : []
}

/** Both rails of a product the office previews, whatever its status. Read afresh each time. */
export async function getPreviewRails(product: ProductData, scope: ShopScope): Promise<{ look: ProductCardData[]; alsoLike: AlsoLike }> {
  const [look, alsoLike] = await Promise.all([lookPieces(product, scope), alsoLikeFor(product, ALSO_LIKE_LIMIT, scope)])
  return { look: enough(look), alsoLike }
}

export interface CategoryLink {
  /** "All Oxford shirts (2)" */
  label: string
  href: string
  /** Every product on sale in the collection, this one included (as the collection page counts them). */
  count: number
}

export interface AlsoLike {
  items: ProductCardData[]
  category: CategoryLink | null
}

/**
 * Other pieces from the same category and side (unisex pieces count on every side open), without
 * this product or anything already in its "Complete the look", and the link to the whole category.
 * A lone piece left of Complete the look comes first; while one side is open, the rail is topped up
 * with that side's newest pieces not already on the page (§7, decision 29). What the shop chooses
 * itself puts what can be bought first, whichever list it came from (`inStockFirst`).
 */
export async function getYouMayAlsoLike(slug: string, limit = ALSO_LIKE_LIMIT, scope?: ShopScope): Promise<AlsoLike> {
  return youMayAlsoLikeIn(slug, limit, (scope ?? (await getShopScope())).state)
}

async function youMayAlsoLikeIn(slug: string, limit: number, state: ShopState): Promise<AlsoLike> {
  'use cache'
  await priceLife('minutes')
  cacheTag('catalog', 'stock', `product:${slug}`)

  const scope = scopeForState(state)
  const product = await getProduct(slug, scope)
  return product ? alsoLikeFor(product, limit, scope) : { items: [], category: null }
}

async function alsoLikeFor(product: ProductData, limit: number, scope: ShopScope): Promise<AlsoLike> {
  const side = sideOf(product.side, scope)
  const rules = railRules(scope)
  const chosenSlugs = [...new Set(product.details.alsoLike ?? [])].filter((s) => s !== product.slug)
  const [look, chosen] = await Promise.all([lookPieces(product, scope), chosenSlugs.length ? listProducts({ slugs: chosenSlugs }, scope) : []])
  // A look of one is not shown on its own: its piece leads this rail (decision 18).
  const lone = look.length < LOOK_MINIMUM ? look : []
  const exclude = new Set([product.slug, ...(product.details.completeTheLook ?? [])])
  const [inCategory, categories, newest] = await Promise.all([
    listProducts({ side, category: product.category.slug }, scope),
    getCategories(side, scope),
    rules.topUp ? listProducts({ side, sort: 'new', limit: 24 }, scope) : Promise.resolve([] as ProductCardData[]),
  ])
  // Chosen by hand (Catalogue, Products), the rail holds those not already shown in Complete the look; with none of them on sale, the shop chooses.
  const shown = new Set(look.length < LOOK_MINIMUM ? [] : look.map((piece) => piece.slug))
  const byHand = chosen.filter((c) => !shown.has(c.slug))
  const picked = byHand.length ? [...byHand, ...lone] : [...lone, ...(await inStockFirst([...inCategory, ...newest].filter((c) => !exclude.has(c.slug))))]
  const items: ProductCardData[] = []
  const seen = new Set<string>()
  const max = Math.max(0, limit)
  for (const card of picked) {
    if (items.length >= max) break
    if (seen.has(card.slug)) continue
    seen.add(card.slug)
    items.push(card)
  }
  const found = categories.find((c) => c.slug === product.category.slug)
  const category =
    found && (!rules.linkNeedsAnother || found.count > 1)
      ? { label: `All ${sentenceName(found)} (${found.count})`, href: `/${side}/${found.slug}`, count: found.count }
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
