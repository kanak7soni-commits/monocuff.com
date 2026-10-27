import 'server-only'

import { and, asc, eq, gt, ilike, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import {
  cardStockLine,
  fabricOf,
  runListing,
  slugify,
  SPECIAL_COLLECTIONS,
  type CollectionKind,
  type ListingItem,
  type ListingQuery,
  type ListingResult,
} from '@/lib/listing'
import type { Side } from '@/theme/store'
import { getCategories, getCategory, listProducts, type ProductCardData } from './catalog'
import { db } from './db/client'
import { categories, fabrics, productColours, products, variants } from './db/schema'

/**
 * Collection pages (/women/coats-jackets, /men/new-in, /women/sale) and the search results count.
 * Kept apart from catalog.ts: the collection's products are read once, cached for a minute under
 * the "catalog" and "stock" tags like the cards, and filtered, counted and sorted by the pure
 * rules in src/lib/listing.ts.
 */

export interface Collection {
  side: Side
  kind: CollectionKind
  /** The address segment: a category slug, "new-in" or "sale". */
  slug: string
  /** The heading: "Coats & jackets", "New in", "Sale". */
  name: string
  /** The category's description from the catalogue, when it is a category. */
  description: string | null
  path: string
}

export function asSide(value: string): Side | null {
  return value === 'women' || value === 'men' ? value : null
}

/** Every collection address, for generateStaticParams: each side's categories, New in and Sale. */
export async function getCollectionParams(): Promise<{ side: Side; category: string }[]> {
  const sides: Side[] = ['women', 'men']
  const lists = await Promise.all(sides.map((side) => getCategories(side)))
  return sides.flatMap((side, index) => [
    ...lists[index]!.map((c) => ({ side, category: c.slug })),
    ...SPECIAL_COLLECTIONS.map((category) => ({ side, category })),
  ])
}

/** The collection at /[side]/[category], or null when there is none (an unknown side or category). */
export async function getCollection(sideParam: string, slug: string): Promise<Collection | null> {
  const side = asSide(sideParam)
  if (!side || !/^[a-z0-9-]{1,60}$/.test(slug)) return null
  const path = `/${side}/${slug}`
  if (slug === 'new-in') return { side, kind: 'new-in', slug, name: 'New in', description: null, path }
  if (slug === 'sale') return { side, kind: 'sale', slug, name: 'Sale', description: null, path }
  const category = await getCategory(side, slug)
  if (!category) return null
  return { side, kind: 'category', slug, name: category.name, description: category.description, path }
}

/**
 * Every product in a collection, with what the filters need: sizes and stock by colour, colours,
 * fabric, price and order. Unisex pieces appear on both sides. Cached for a minute.
 */
export async function getListingItems(side: Side, kind: CollectionKind, slug: string): Promise<ListingItem[]> {
  'use cache'
  cacheLife('minutes')
  cacheTag('catalog', 'stock')

  const where: SQL[] = [eq(products.status, 'active'), or(eq(products.side, side), eq(products.side, 'unisex'))!]
  if (kind === 'category') where.push(eq(categories.slug, slug))
  if (kind === 'new-in') where.push(eq(products.isNew, true))
  if (kind === 'sale') where.push(isNotNull(products.compareAtPrice), gt(products.compareAtPrice, products.price))

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      price: products.price,
      compareAtPrice: products.compareAtPrice,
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
    compareAtPrice: r.compareAtPrice,
    isNew: r.isNew,
    sort: r.sort,
    createdAt: r.createdAt.getTime(),
    sizeSystem: r.sizeSystem,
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
export async function getListingPage(collection: Pick<Collection, 'side' | 'kind' | 'slug'>, query: ListingQuery): Promise<ListingPage> {
  const items = await getListingItems(collection.side, collection.kind, collection.slug)
  const result = runListing(items, query, collection.kind)
  const slugs = result.shown.map((item) => item.slug)
  const cards = slugs.length ? await listProducts({ slugs, limit: slugs.length }) : []
  const bySlug = new Map(cards.map((card) => [card.slug, card]))
  return {
    ...result,
    collectionTotal: items.length,
    cards: result.shown.flatMap((item) => {
      const product = bySlug.get(item.slug)
      return product ? [{ product, stockLine: cardStockLine(item, result.query) }] : []
    }),
  }
}

/**
 * How many products a search finds, by the same rules as searchProducts in catalog.ts (full text
 * across names, fabric lines and summaries, then names, fabric lines, fabric and colour names).
 * The search dialog uses it for "See all 12 results" and the results page for its heading.
 */
export async function countSearchResults(query: string): Promise<number> {
  'use cache'
  cacheLife('minutes')
  cacheTag('catalog')
  const q = query.trim().slice(0, 80)
  if (q.length < 2) return 0
  const tsQuery = sql`websearch_to_tsquery('english', ${q})`
  const like = `%${q.replace(/[%_]/g, '')}%`
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(products)
    .leftJoin(fabrics, eq(fabrics.id, products.fabricId))
    .where(
      and(
        eq(products.status, 'active'),
        or(
          sql`${products.search} @@ ${tsQuery}`,
          ilike(products.name, like),
          ilike(products.fabricLine, like),
          ilike(fabrics.name, like),
          sql`exists (select 1 from ${productColours} pc where pc.product_id = ${products}.${sql.identifier('id')} and pc.name ilike ${like})`,
        ),
      ),
    )
  return row?.count ?? 0
}

/** "Women’s coats & jackets", "New in for men", "Women’s sale": the document title of a collection. */
export function collectionTitle(collection: Pick<Collection, 'side' | 'kind' | 'name'>): string {
  const owner = collection.side === 'men' ? 'Men’s' : 'Women’s'
  if (collection.kind === 'new-in') return `New in for ${collection.side}`
  if (collection.kind === 'sale') return `${owner} sale`
  return `${owner} ${collection.name.toLowerCase()}`
}

