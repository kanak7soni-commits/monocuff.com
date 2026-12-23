import 'server-only'

import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import type { SizeStock } from '@/lib/product-display'
import { scopeForState, type ShopScope, type ShopState } from '@/lib/sides'
import type { Side } from '@/theme/store'
import type { LookPiece } from '@/ui/ShopTheLook/types'
import { getProduct, sellableWhere } from './catalog'
import { db } from './db/client'
import { categories, products, variants } from './db/schema'
import { variantOffered } from './off-shop'
import { getShopScope } from './site/sides'

/**
 * Reads for the editorial pages (the two home pages, the journal and the fabric pages). Kept out
 * of catalog.ts so those reads stay as they are; each one here is narrow and tested in
 * tests/integration/editorial.test.ts.
 */

/** At most this many products are read for one opening of a panel (a look is never longer). */
export const MAX_PRODUCTS_PER_READ = 24

function cleanIds(productIds: readonly number[]): number[] {
  return [...new Set(productIds.filter((id) => Number.isInteger(id) && id > 0))]
}

/**
 * Stock by size for each product, added up across its colours and kept in size order, for the
 * stock line under a card ("Only 1 left in 38", with `stockLine()` from src/lib/product-display).
 * Cached for a minute under the "stock" tag, like the cards themselves (`listProducts`), so it is
 * part of the static shell and never more than a minute out of date.
 */
export async function getCardStock(productIds: number[]): Promise<Record<number, SizeStock[]>> {
  'use cache'
  cacheLife('minutes')
  cacheTag('stock')

  const ids = cleanIds(productIds)
  if (!ids.length) return {}
  const rows = await db
    .select({
      productId: variants.productId,
      size: variants.size,
      stock: sql<number>`sum(greatest(${variants.stock}, 0))::int`,
      sort: sql<number>`min(${variants.sort})::int`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(inArray(variants.productId, ids), eq(products.status, 'active'), variantOffered))
    .groupBy(variants.productId, variants.size)
    .orderBy(variants.productId, sql`min(${variants.sort})`)

  const byProduct: Record<number, SizeStock[]> = {}
  for (const row of rows) (byProduct[row.productId] ??= []).push({ size: row.size, stock: row.stock })
  return byProduct
}

/**
 * How many new arrivals a side has, unisex pieces included, counted as its "New in" collection
 * (/men/new-in) lists them: for "Shop all new arrivals (18)" on the home page, which shows only
 * the first few. Cached for a minute under the "catalog" tag, like the cards.
 */
export async function countNewArrivals(side: Side, scope?: ShopScope): Promise<number> {
  return countNewArrivalsIn(side, (scope ?? (await getShopScope())).state)
}

async function countNewArrivalsIn(side: Side, state: ShopState): Promise<number> {
  'use cache'
  cacheLife('minutes')
  cacheTag('catalog')

  const scope = scopeForState(state)
  if (!scope.open.includes(side)) return 0
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(sellableWhere(scope), eq(products.isNew, true), or(eq(products.side, side), eq(products.side, 'unisex'))))
  return row?.count ?? 0
}

/**
 * Live stock by variant id for a few products, for the size choices in "Shop the look" and
 * "Shop the story". Request-time (never cached): it is read when the shopper opens the panel,
 * through `lookStockAction`.
 */
export async function getVariantStock(productIds: number[]): Promise<Record<number, number>> {
  const ids = cleanIds(productIds).slice(0, MAX_PRODUCTS_PER_READ)
  if (!ids.length) return {}
  const rows = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    // Pieces on sale only (SIDES.md §2.4): a look or a story drawn before a side was turned off asks
    // for nothing of that side's.
    .where(and(inArray(variants.productId, ids), variantOffered, sellableWhere(await getShopScope())))
  return Object.fromEntries(rows.map((r) => [r.id, Math.max(0, r.stock)]))
}

/**
 * The pieces of a look or a story, in the order given, with what is needed to choose a colour and
 * a size for each: colours, sizes by colour, the size system and the main photograph. Products
 * that are missing or no longer sold are left out. Built from `getProduct`, which is cached, so
 * this is part of the static shell; stock is read separately when the panel opens.
 */
export async function getLookPieces(slugs: readonly string[], scope?: ShopScope): Promise<LookPiece[]> {
  const found = await Promise.all([...new Set(slugs)].map((slug) => getProduct(slug, scope)))
  return found.flatMap((product): LookPiece[] => {
    if (!product) return []
    const image = product.images.find((i) => i.role === 'main') ?? product.images[0]
    if (!image || product.colours.length === 0) return []
    return [
      {
        id: product.id,
        slug: product.slug,
        href: `/products/${product.slug}`,
        name: product.name,
        fabricLine: product.fabricLine,
        price: product.price,
        priorPrice: product.priorPrice,
        sizeSystem: product.sizeSystem,
        image: { src: image.src, width: image.width, height: image.height, alt: image.alt, ...(image.position ? { position: image.position } : {}) },
        swatchImage: product.fabric?.swatchImage ?? null,
        colours: product.colours.map((c) => ({ id: c.id, name: c.name, hex: c.hex })),
        variants: product.variants.map((v) => ({ id: v.id, colourId: v.colourId, size: v.size })),
      },
    ]
  })
}
