import 'server-only'

import { and, asc, eq, ilike, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import {
  cardStockLine,
  fabricOf,
  nameInSentence,
  runListing,
  slugify,
  SPECIAL_COLLECTIONS,
  type CollectionKind,
  type ListingItem,
  type ListingQuery,
  type ListingResult,
} from '@/lib/listing'
import { lowStockOf } from '@/lib/product-display'
import { MEN_ONLY, scopeForState, searchTerms, type ShopScope, type ShopState } from '@/lib/sides'
import { asSizeSystem } from '@/lib/sizes'
import type { Side } from '@/theme/store'
import { getCategories, getCategory, listProducts, searchVector, sellableWhere, type ProductCardData } from './catalog'
import { db } from './db/client'
import { categories, fabrics, productColours, products, variants } from './db/schema'
import { getSettings, getSizeCharts } from './site'
import { getShopScope } from './site/sides'

/**
 * Collection pages (/men/oxford-shirts, /men/new-in, /men/sale) and the search results count.
 * Kept apart from catalog.ts: the collection's products are read once, cached for a minute under
 * the "catalog" and "stock" tags like the cards, and filtered, counted and sorted by the pure
 * rules in src/lib/listing.ts.
 */

export interface Collection {
  side: Side
  kind: CollectionKind
  /** The address segment: a category slug, "new-in" or "sale". */
  slug: string
  /** The heading: "Oxford shirts", "New in", "Sale". */
  name: string
  /** The category's description from the catalogue, when it is a category. */
  description: string | null
  path: string
}

export function asSide(value: string): Side | null {
  return value === 'women' || value === 'men' ? value : null
}

/**
 * Every collection address, for generateStaticParams: each side's categories, New in and Sale.
 * `everySide` lists every side the shop can open whatever the stored setting says, so a shell
 * exists for every address; static params always pass it. The shop sells men only
 * (STITCHFORD.md §3), so that is men alone and no women addresses are prerendered as 404 shells;
 * the list is never empty, since New in and Sale always exist.
 */
export async function getCollectionParams({ everySide = false }: { everySide?: boolean } = {}): Promise<{ side: Side; category: string }[]> {
  const scope = everySide ? MEN_ONLY : await getShopScope()
  const sides = scope.open
  const lists = await Promise.all(sides.map((side) => getCategories(side, scope)))
  return sides.flatMap((side, index) => [
    ...lists[index]!.map((c) => ({ side, category: c.slug })),
    ...SPECIAL_COLLECTIONS.map((category) => ({ side, category })),
  ])
}

/** The collection at /[side]/[category], or null when there is none (an unknown side or category, or a side that is off). */
export async function getCollection(sideParam: string, slug: string, scope?: ShopScope): Promise<Collection | null> {
  const side = asSide(sideParam)
  if (!side || !/^[a-z0-9-]{1,60}$/.test(slug)) return null
  const live = scope ?? (await getShopScope())
  if (!live.open.includes(side)) return null
  const path = `/${side}/${slug}`
  if (slug === 'new-in') return { side, kind: 'new-in', slug, name: 'New in', description: null, path }
  if (slug === 'sale') return { side, kind: 'sale', slug, name: 'Sale', description: null, path }
  const category = await getCategory(side, slug, live)
  if (!category) return null
  return { side, kind: 'category', slug, name: category.name, description: category.description, path }
}

/**
 * Every product on sale in a collection, with what the filters need: sizes and stock by colour,
 * colours, fabric, price and order. Unisex pieces appear on every side open; a side that is off
 * has none, nor has a category hidden from the shop (the office's preview passes a scope that
 * counts it as shown). Cached for a minute.
 */
export async function getListingItems(side: Side, kind: CollectionKind, slug: string, scope?: ShopScope): Promise<ListingItem[]> {
  const { state, hiddenToo } = scope ?? (await getShopScope())
  return listingItemsIn(side, kind, slug, state, hiddenToo === true)
}

async function listingItemsIn(side: Side, kind: CollectionKind, slug: string, state: ShopState, hiddenToo: boolean): Promise<ListingItem[]> {
  'use cache'
  cacheLife('minutes')
  cacheTag('catalog', 'stock')

  const scope = scopeForState(state, hiddenToo)
  if (!scope.open.includes(side)) return []
  const where: SQL[] = [sellableWhere(scope), or(eq(products.side, side), eq(products.side, 'unisex'))!]
  if (kind === 'category') where.push(eq(categories.slug, slug))
  if (kind === 'new-in') where.push(eq(products.isNew, true))
  // Reductions the shop may announce (src/lib/prior-price.ts), not every shirt with a sale price set.
  if (kind === 'sale') where.push(isNotNull(products.priorPrice))

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      price: products.price,
      priorPrice: products.priorPrice,
      isNew: products.isNew,
      sort: products.sort,
      createdAt: products.createdAt,
      sizeSystem: products.sizeSystem,
      fabricLine: products.fabricLine,
      fabricSlug: fabrics.slug,
      fabricName: fabrics.name,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(fabrics, eq(fabrics.id, products.fabricId))
    .where(and(...where))
    .orderBy(asc(products.sort), asc(products.id))
  if (!rows.length) return []

  const ids = rows.map((r) => r.id)
  const [colourRows, variantRows] = await Promise.all([
    db
      .select({ id: productColours.id, productId: productColours.productId, name: productColours.name, hex: productColours.hex })
      .from(productColours)
      .where(inArray(productColours.productId, ids))
      .orderBy(asc(productColours.sort), asc(productColours.id)),
    db
      .select({ productId: variants.productId, colourId: variants.colourId, size: variants.size, stock: variants.stock })
      .from(variants)
      .where(inArray(variants.productId, ids))
      .orderBy(asc(variants.sort), asc(variants.id)),
  ])

  const colourSlug = new Map(colourRows.map((c) => [c.id, slugify(c.name)]))
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    price: r.price,
    priorPrice: r.priorPrice,
    isNew: r.isNew,
    sort: r.sort,
    createdAt: r.createdAt.getTime(),
    sizeSystem: asSizeSystem(r.sizeSystem),
    fabric: fabricOf(r.fabricSlug && r.fabricName ? { slug: r.fabricSlug, name: r.fabricName } : null, r.fabricLine),
    colours: colourRows
      .filter((c) => c.productId === r.id)
      .map((c) => ({ slug: colourSlug.get(c.id)!, name: c.name, hex: c.hex })),
    variants: variantRows
      .filter((v) => v.productId === r.id)
      .map((v) => ({ colour: colourSlug.get(v.colourId) ?? '', size: v.size, stock: Math.max(0, v.stock) })),
  }))
}

export interface ListingPage extends ListingResult {
  /** All the products in the collection before filtering. */
  collectionTotal: number
  /** The cards for the items shown, in order. */
  cards: { product: ProductCardData; stockLine: string | null }[]
}

/** One view of a collection: filtered, counted, sorted and paged, with its product cards. */
export async function getListingPage(collection: Pick<Collection, 'side' | 'kind' | 'slug'>, query: ListingQuery, scope?: ShopScope): Promise<ListingPage> {
  const live = scope ?? (await getShopScope())
  const [items, charts, settings] = await Promise.all([getListingItems(collection.side, collection.kind, collection.slug, live), getSizeCharts(), getSettings()])
  const low = lowStockOf(settings.policies)
  const result = runListing(items, query, collection.kind, charts.shirts)
  const slugs = result.shown.map((item) => item.slug)
  const cards = slugs.length ? await listProducts({ slugs, limit: slugs.length }, live) : []
  const bySlug = new Map(cards.map((card) => [card.slug, card]))
  return {
    ...result,
    collectionTotal: items.length,
    cards: result.shown.flatMap((item) => {
      const product = bySlug.get(item.slug)
      return product ? [{ product, stockLine: cardStockLine(item, result.query, low) }] : []
    }),
  }
}

/**
 * How many products a search finds, by the same rules as searchProducts in catalog.ts (full text
 * across names, fabric lines and summaries, then names, fabric lines, fabric and colour names, among
 * the pieces on sale, the open side's own words dropped, SIDES.md §8.1). The search dialog uses it
 * for "See all 12 results" and the results page for its heading.
 */
export async function countSearchResults(query: string, scope?: ShopScope): Promise<number> {
  return countSearchResultsIn(query, (scope ?? (await getShopScope())).state)
}

async function countSearchResultsIn(query: string, state: ShopState): Promise<number> {
  'use cache'
  cacheLife('minutes')
  cacheTag('catalog')
  const scope = scopeForState(state)
  const terms = searchTerms(query.slice(0, 80), scope)
  if (terms.everything) {
    const [all] = await db.select({ count: sql<number>`count(*)::int` }).from(products).where(sellableWhere(scope))
    return all?.count ?? 0
  }
  const q = terms.text.slice(0, 80)
  if (q.length < 2) return 0
  const tsQuery = sql`websearch_to_tsquery('english', ${q})`
  const like = `%${q.replace(/[%_]/g, '')}%`
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(products)
    .leftJoin(fabrics, eq(fabrics.id, products.fabricId))
    .where(
      and(
        sellableWhere(scope),
        or(
          sql`${searchVector(scope)} @@ ${tsQuery}`,
          ilike(products.name, like),
          ilike(products.fabricLine, like),
          ilike(fabrics.name, like),
          sql`exists (select 1 from ${productColours} pc where pc.product_id = ${products}.${sql.identifier('id')} and pc.name ilike ${like})`,
        ),
      ),
    )
  return row?.count ?? 0
}

/** "Men’s Oxford shirts", "Men’s new arrivals", "Men’s sale": the document title of a collection. */
export function collectionTitle(collection: Pick<Collection, 'side' | 'kind' | 'name'>): string {
  const owner = collection.side === 'men' ? 'Men’s' : 'Women’s'
  if (collection.kind === 'new-in') return `${owner} new arrivals`
  if (collection.kind === 'sale') return `${owner} sale`
  return `${owner} ${nameInSentence(collection.name)}`
}


/**
 * The popular searches that find at least one piece in the shop as it is (spec/SIDES.md §4.6): the
 * search dialog offers only these, in every state, so an editor's list never offers a search that
 * finds nothing. Each term's count is cached with the catalogue (countSearchResults).
 */
export async function searchesThatFind<T extends { query: string }>(searches: readonly T[], scope?: ShopScope): Promise<T[]> {
  const live = scope ?? (await getShopScope())
  const counts = await Promise.all(searches.map((search) => countSearchResults(search.query, live)))
  return searches.filter((_, index) => counts[index]! > 0)
}
