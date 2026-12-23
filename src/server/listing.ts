import 'server-only'

import { and, asc, eq, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import {
  cardStockLine,
  colourShown,
  fabricOf,
  filterColour,
  runListing,
  type CollectionKind,
  type ListingItem,
  type ListingQuery,
  type ListingResult,
  type OpeningSort,
} from '@/lib/listing'
import { lowStockOf } from '@/lib/product-display'
import { MEN_ONLY, scopeForState, searchTerms, type ShopScope, type ShopState } from '@/lib/sides'
import { asSizeSystem } from '@/lib/sizes'
import type { Side } from '@/theme/store'
import { firstOffered, getCategories, getCategory, inPickedCollection, listProducts, searchFor, sellableWhere, type ProductCardData } from './catalog'
import { priceLife } from './sale-dates'
import { db } from './db/client'
import { categories, collectionProducts, collections, fabrics, productColours, products, variants } from './db/schema'
import { colourOffered, variantOffered } from './off-shop'
import { getSettings, getSizeCharts } from './site'
import { getShopScope } from './site/sides'
import { getPickedCollections, getStandingCollections } from './standing-collections'

/**
 * Collection pages (/men/oxford-shirts, /men/new-in, /men/sale, /men/all and hand-picked ones) and the search results count.
 * Kept apart from catalog.ts: the collection's products are read once, cached for a minute under
 * the "catalog" and "stock" tags like the cards, and filtered, counted and sorted by the pure
 * rules in src/lib/listing.ts.
 */

export interface Collection {
  side: Side
  kind: CollectionKind
  /** The address segment: a category's or hand-picked collection's own, "new-in", "sale" or "all". */
  slug: string
  /** The heading: "Oxford shirts", "New in", "Sale". */
  name: string
  /** The name inside a sentence as the owner wrote it; null works it out (`sentenceName`). */
  inSentence?: string | null
  /** The category's description from the catalogue, when it is a category. */
  description: string | null
  path: string
  /** Hidden from the shop: only the office's preview reads it. */
  hidden: boolean
  /** The owner put New in's or Sale's products in order (`openingOrder`, src/lib/listing.ts). */
  ownOrder?: boolean
  /** The order the owner has it open in, and whether sold-out items follow the others (Site, Collections); the page adds both from the collection words. */
  opensWith?: OpeningSort | null
  soldOutLast?: boolean
}

export function asSide(value: string): Side | null {
  return value === 'women' || value === 'men' ? value : null
}

/**
 * Every collection address, for generateStaticParams: each side's categories and hand-picked collections, New in, Sale and All
 * products, those shown on the shop; one shown later is drawn on its first visit.
 * `everySide` lists every side the shop can open whatever the stored setting says, so a shell
 * exists for every address; static params always pass it. The shop sells men only
 * (STITCHFORD.md §3), so that is men alone and no women addresses are prerendered as 404 shells.
 * The list is never empty, which a build does not allow: with nothing shown it names New in.
 */
export async function getCollectionParams({ everySide = false }: { everySide?: boolean } = {}): Promise<{ side: Side; category: string }[]> {
  const scope = everySide ? MEN_ONLY : await getShopScope()
  const sides = scope.open
  const [standing, ...lists] = await Promise.all([getStandingCollections(), ...sides.map((side) => getCategories(side, scope))])
  const shown = standing.filter((c) => !c.hidden)
  const params = sides.flatMap((side, index) => [...lists[index]!, ...shown].map((c) => ({ side, category: c.slug })))
  return params.length ? params : [{ side: 'men', category: 'new-in' }]
}

/** The collection at /[side]/[category], or null when there is none (an unknown side or category, or a side that is off). */
export async function getCollection(sideParam: string, slug: string, scope?: ShopScope): Promise<Collection | null> {
  const side = asSide(sideParam)
  if (!side || !/^[a-z0-9-]{1,60}$/.test(slug)) return null
  const live = scope ?? (await getShopScope())
  if (!live.open.includes(side)) return null
  const path = `/${side}/${slug}`
  const standing = (await getStandingCollections()).find((c) => c.slug === slug)
  if (standing && !standing.hidden) return { side, kind: standing.slug, slug, name: standing.name, description: null, path, hidden: false, ownOrder: standing.ownOrder }
  const category = await getCategory(side, slug, live)
  if (category) return { side, kind: 'category', slug, name: category.name, inSentence: category.inSentence, description: category.description, path, hidden: category.hidden }
  const picked = (await getPickedCollections()).find((c) => c.slug === slug)
  if (picked && (!picked.hidden || live.hiddenToo)) return { side, kind: 'picked', slug, name: picked.name, inSentence: picked.inSentence, description: null, path, hidden: picked.hidden }
  // The office's preview of a hidden one.
  return standing && live.hiddenToo ? { side, kind: standing.slug, slug, name: standing.name, description: null, path, hidden: true, ownOrder: standing.ownOrder } : null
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

/**
 * The places the owner gave the products of a hand-picked collection, or of New in or Sale: null
 * while those are in the shop's own order. A product that joined New in or Sale later has none and
 * comes first, the newest leading.
 */
async function ownPlaces(kind: CollectionKind, slug: string): Promise<Map<number, number> | null> {
  if (kind === 'category' || kind === 'all') return null
  const rows = await db
    .select({ productId: collectionProducts.productId, sort: collectionProducts.sort })
    .from(collections)
    .leftJoin(collectionProducts, eq(collectionProducts.collectionId, collections.id))
    .where(and(eq(collections.side, 'men'), eq(collections.slug, slug), or(eq(collections.picked, true), eq(collections.ownOrder, true))))
  return rows.length ? new Map(rows.flatMap((row) => (row.productId === null ? [] : [[row.productId, row.sort!] as const]))) : null
}

async function listingItemsIn(side: Side, kind: CollectionKind, slug: string, state: ShopState, hiddenToo: boolean): Promise<ListingItem[]> {
  'use cache'
  await priceLife('minutes')
  cacheTag('catalog', 'stock')
  return readListingItems(side, kind, slug, scopeForState(state, hiddenToo))
}

/** The same read afresh, for the office. */
export async function readListingItems(side: Side, kind: CollectionKind, slug: string, scope: ShopScope): Promise<ListingItem[]> {
  if (!scope.open.includes(side)) return []
  const where: SQL[] = [sellableWhere(scope), or(eq(products.side, side), eq(products.side, 'unisex'))!]
  if (kind === 'category') where.push(eq(categories.slug, slug))
  if (kind === 'picked') where.push(inPickedCollection(slug, scope))
  if (kind === 'new-in') where.push(eq(products.isNew, true))
  // Reductions the shop may announce (src/lib/prior-price.ts), not every shirt with a sale price set.
  if (kind === 'sale') where.push(isNotNull(products.priorPrice))

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      category: { slug: categories.slug, name: categories.name, sort: categories.sort },
      price: products.price,
      priorPrice: products.priorPrice,
      isNew: products.isNew,
      sort: products.sort,
      firstOffered,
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
  const place = await ownPlaces(kind, slug)

  const ids = rows.map((r) => r.id)
  const [colourRows, variantRows] = await Promise.all([
    db
      .select({ id: productColours.id, productId: productColours.productId, name: productColours.name, hex: productColours.hex, family: productColours.family })
      .from(productColours)
      .where(and(inArray(productColours.productId, ids), colourOffered))
      .orderBy(asc(productColours.sort), asc(productColours.id)),
    db
      .select({ productId: variants.productId, colourId: variants.colourId, size: variants.size, stock: variants.stock })
      .from(variants)
      .where(and(inArray(variants.productId, ids), variantOffered))
      .orderBy(asc(variants.sort), asc(variants.id)),
  ])

  // What the colour filter lists a colour under: its family when staff chose one, else its own name.
  const filterColours = new Map(colourRows.map((c) => [c.id, filterColour(c)]))
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    category: r.category,
    price: r.price,
    priorPrice: r.priorPrice,
    isNew: r.isNew,
    sort: place ? (place.get(r.id) ?? -r.firstOffered.getTime()) : r.sort,
    firstOffered: r.firstOffered.getTime(),
    sizeSystem: asSizeSystem(r.sizeSystem, new Set(variantRows.filter((v) => v.productId === r.id).map((v) => v.size)).size),
    fabric: fabricOf(r.fabricSlug && r.fabricName ? { slug: r.fabricSlug, name: r.fabricName } : null, r.fabricLine),
    colours: [...new Map(colourRows.filter((c) => c.productId === r.id).map((c) => [filterColours.get(c.id)!.slug, filterColours.get(c.id)!])).values()],
    shades: colourRows.filter((c) => c.productId === r.id).map((c) => ({ id: c.id, colour: filterColours.get(c.id)!.slug })),
    variants: variantRows
      .filter((v) => v.productId === r.id)
      .map((v) => ({ colour: filterColours.get(v.colourId)?.slug ?? '', shade: v.colourId, size: v.size, stock: Math.max(0, v.stock) })),
  }))
}

export interface ListingPage extends ListingResult {
  /** All the products in the collection before filtering. */
  collectionTotal: number
  /** The cards for the items shown, in order. */
  cards: { product: ProductCardData; stockLine: string | null }[]
}

/** One view of a collection: filtered, counted, sorted and paged, with its product cards. */
export async function getListingPage(collection: Pick<Collection, 'side' | 'kind' | 'slug' | 'ownOrder' | 'opensWith' | 'soldOutLast'>, query: ListingQuery, scope?: ShopScope): Promise<ListingPage> {
  const live = scope ?? (await getShopScope())
  const [items, charts, settings] = await Promise.all([getListingItems(collection.side, collection.kind, collection.slug, live), getSizeCharts(), getSettings()])
  const low = lowStockOf(settings.policies)
  const result = runListing(items, query, collection, charts.shirts)
  const slugs = result.shown.map((item) => item.slug)
  // A card shows its product in the colour asked for, where that is not its first.
  const inColour = result.shown.flatMap((item): [string, number][] => {
    const shown = colourShown(item, result.query)
    return shown === null || shown === item.shades[0]?.id ? [] : [[item.slug, shown]]
  })
  const cards = slugs.length ? await listProducts({ slugs, limit: slugs.length, ...(inColour.length ? { inColour: Object.fromEntries(inColour) } : {}) }, live) : []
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
 * How many products a search finds, by the rule searchProducts in catalog.ts reads (`searchFor`, the
 * open side's own words dropped, SIDES.md §8.1). The search dialog uses it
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
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(products).where(searchFor(q, scope).where)
  return row?.count ?? 0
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
