import 'server-only'

import { and, asc, desc, eq, gt, inArray, isNotNull, ne, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { showsSoldOutLast } from '@/content/collections'
import { likePattern } from '@/lib/admin-orders'
import { soldOutAfter } from '@/lib/listing'
import type { Paise } from '@/lib/money'
import { productHref } from '@/lib/product-address'
import { lowStockOf } from '@/lib/product-display'
import { itemWord } from '@/lib/product-page'
import { leadPhotographs } from '@/lib/product-photos'
import { colourInSearch } from '@/lib/search-words'
import { asSizeSystem, type SizeSystem } from '@/lib/sizes'
import type { GstRule } from '@/lib/gst'
import { fabricWording } from '@/lib/site/catalogue'
import { SETTINGS_TAG } from '@/lib/site/documents'
import { BOTH_OPEN, listedSide, scopeForState, searchTerms, sellableSides, withHidden, type ShopScope, type ShopState } from '@/lib/sides'
import type { Side } from '@/theme/store'
import { priceLife } from './sale-dates'
import { db } from './db/client'
import {
  categories,
  collectionProducts,
  collections,
  fabrics,
  productColours,
  productImages,
  productPrices,
  products,
  variants,
  type ProductDetails,
} from './db/schema'
import { fabricsSectionShown } from './fabric-places'
import { categoryShown, colourOffered, exchangeOffered, photographOffered, productSoldOut, variantOffered } from './off-shop'
import { getDocument, getSettings } from './site'
import { getShopScope } from './site/sides'
import { releaseOverdueQuietly } from './unpaid-orders'

/**
 * Catalogue reads. Product content is cached (tag "catalog") and becomes part of the static
 * shell; stock is read at request time (getStock) or with a short life (card stock flags,
 * tag "stock") so availability is never stale by more than a minute.
 *
 * **The sellable rule** (spec/SIDES.md §2.4, §2.5; STITCHFORD.md §4.6) is applied here, at the lowest
 * layer, so no page can leak what is off the shop: listings, search, the product page, the categories
 * and their counts, the fabrics and the sitemap's product list show only what is on sale (active,
 * its side open, a unisex piece while either side is, and its category shown). Each read takes an
 * optional `scope`, defaulting to the live one (`getShopScope()`); the office's previews pass
 * another (`withHidden`: the categories hidden from the shop, as if they were shown). The scope is
 * part of each cached read's key, so an entry worked out for one can never answer for another,
 * whatever the timing of the change that made it (§18). The after-sales read (`getProductForOrder`)
 * and the static params' reads (`getAllProductSlugs`, `getCategories(side, BOTH_OPEN)`) are not
 * filtered.
 */

/** The live scope when none is given. */
async function scopeOr(scope?: ShopScope): Promise<ShopScope> {
  return scope ?? getShopScope()
}

/**
 * When a product first went on sale, to the minute: the start of its first price on record
 * (src/server/price-history.ts), or, for one never offered yet, the day it was entered. New in is
 * ordered by it; products first offered together (a category shown, the starting catalogue) share a
 * minute and keep the catalogue's order.
 */
export const firstOffered = sql<Date>`date_trunc('minute', coalesce((select min(${productPrices.startsAt}) from ${productPrices} where ${productPrices.productId} = ${products}.${sql.identifier('id')}), ${products}.${sql.identifier('created_at')}))`.mapWith(products.createdAt)

/** What a cached read is worked out for: the sides open, and whether hidden categories count as shown. */
type ScopeKey = readonly [state: ShopState, hiddenToo: boolean]
const keyOf = (scope: ShopScope): ScopeKey => [scope.state, scope.hiddenToo === true]

/** The sellable rule in SQL: active, its side open (unisex pieces while either side is) and its category shown. */
export function sellableWhere(scope: ShopScope): SQL {
  const sides = sellableSides(scope)
  return and(eq(products.status, 'active'), sides.length === 3 ? undefined : inArray(products.side, sides), scope.hiddenToo ? undefined : categoryShown)!
}

export interface ImageData {
  src: string
  width: number
  height: number
  alt: string
  caption?: string | null
  /** The point kept in view where a frame crops it ("50% 20%"); absent is the centre. Use `cropStyle` (src/lib/images). */
  position?: string
}

export interface ProductCardData {
  id: number
  slug: string
  href: string
  name: string
  fabricLine: string
  side: 'women' | 'men' | 'unisex'
  price: Paise
  /** The "was" price of an announced reduction (src/lib/prior-price.ts); null when the shirt shows its price alone. */
  priorPrice: Paise | null
  /** At most one woven label: "Low stock", "Sale", "New season" or "Bestseller". */
  label: string | null
  image: ImageData
  hoverImage: ImageData | null
  /** Its colours in their order, the one shown first. */
  colours: { name: string; hex: string }[]
  /** The colour shown: the one a view or a search asked for, otherwise its first. `href` opens the page in it, and the heart stands for it. */
  colourId: number
  /** Every size is at 0. */
  soldOut: boolean
  /** The average of its published reviews, in tenths, and how many there are (src/server/reviews.ts); null and 0 without any. */
  rating: number | null
  reviewCount: number
}

export type SortKey = 'recommended' | 'new' | 'price-asc' | 'price-desc'

export interface ListFilter {
  side?: Side
  /** The address of a category or a hand-picked collection. */
  category?: string
  isNew?: boolean
  onSale?: boolean
  fabric?: string
  slugs?: string[]
  /** The colour (its id) to show a product in, by its address: what a view filtered by colour or size asks for. Others show their first. */
  inColour?: Record<string, number>
  ids?: number[]
  excludeSlug?: string
  /** Left out: the catalogue's order, or newest first for new arrivals (`isNew`). */
  sort?: SortKey
  /** The most read: 60 when left out. A list that must be whole asks for as many as there are. */
  limit?: number
}

const inPicked = (slug: string) => sql`${collectionProducts} cp join ${collections} pc on pc.id = cp.collection_id where cp.product_id = ${products}.${sql.identifier('id')} and pc.picked and pc.slug = ${slug}`

/** SQL: the product is in the hand-picked collection at this address (while that is on the shop, unless the scope counts hidden ones). */
export function inPickedCollection(slug: string, scope: ShopScope): SQL {
  return sql`exists (select 1 from ${inPicked(slug)} ${scope.hiddenToo ? sql`` : sql`and not pc.hidden`})`
}

/** Whether sold-out products follow the others wherever the shop puts products in order itself (Site, Collections). */
const soldOutLast = async () => showsSoldOutLast(await getDocument('collections'))

/** The same for cards a row gathers from several lists: those that can be bought first, in the order they came. */
export async function inStockFirst(cards: ProductCardData[]): Promise<ProductCardData[]> {
  return (await soldOutLast()) ? soldOutAfter(cards, (card) => card.soldOut) : cards
}

/**
 * Product cards on sale, filtered and sorted: a side's (with unisex pieces), a category's, new, on
 * sale, a fabric's, or by address. Sold-out products come last while the owner has them so; products
 * asked for by address keep the order they were asked for in.
 */
export async function listProducts(filter: ListFilter, scope?: ShopScope): Promise<ProductCardData[]> {
  return listProductsIn(filter, ...keyOf(await scopeOr(scope)))
}

async function listProductsIn(filter: ListFilter, ...key: ScopeKey): Promise<ProductCardData[]> {
  'use cache'
  await priceLife('minutes')
  cacheTag('catalog', 'stock')

  const scope = scopeForState(...key)
  // A closed side has no pieces of its own on sale, nor unisex ones listed under it.
  if (filter.side && !scope.open.includes(filter.side)) return []
  const where: SQL[] = [sellableWhere(scope)]
  if (filter.side) where.push(or(eq(products.side, filter.side), eq(products.side, 'unisex'))!)
  // One address is a category's or a hand-picked collection's, never both.
  if (filter.category) where.push(or(eq(categories.slug, filter.category), inPickedCollection(filter.category, scope))!)
  if (filter.isNew) where.push(eq(products.isNew, true))
  if (filter.onSale) where.push(isNotNull(products.priorPrice))
  if (filter.fabric) where.push(eq(fabrics.slug, filter.fabric))
  if (filter.slugs?.length) where.push(inArray(products.slug, filter.slugs))
  if (filter.ids?.length) where.push(inArray(products.id, filter.ids))
  if (filter.excludeSlug) where.push(ne(products.slug, filter.excludeSlug))

  const sort = filter.sort ?? (filter.isNew ? 'new' : 'recommended')
  const order =
    sort === 'price-asc'
      ? [asc(products.price)]
      : sort === 'price-desc'
        ? [desc(products.price)]
        : sort === 'new'
          ? [desc(products.isNew), desc(firstOffered), asc(products.sort), asc(products.id)]
          : [...(filter.category ? [sql`(select cp.sort from ${inPicked(filter.category)})`] : []), asc(products.sort), asc(products.id)]

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      fabricLine: products.fabricLine,
      side: products.side,
      price: products.price,
      priorPrice: products.priorPrice,
      label: products.label,
      rating: products.rating,
      reviewCount: products.reviewCount,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(fabrics, eq(fabrics.id, products.fabricId))
    .where(and(...where))
    .orderBy(...((await soldOutLast()) ? [productSoldOut] : []), ...order)
    .limit(filter.limit ?? 60)

  return withCardExtras(rows, { keepOrderOf: filter.slugs, colourOf: filter.inColour && ((slug) => filter.inColour![slug] ?? null) })
}

/** A product's average and count, none while Settings, Policies has ratings and reviews not shown: every card, page and search engine reads them here. */
function ratingShown(product: { rating: number | null; reviewCount: number }, { reviewsOn }: { reviewsOn: boolean }): { rating: number | null; reviewCount: number } {
  return reviewsOn ? { rating: product.rating, reviewCount: product.reviewCount } : { rating: null, reviewCount: 0 }
}

/** One of a product's colours, as a search chooses among them. */
interface CardColour {
  id: number
  name: string
  family: string | null
  inStock: boolean
}

interface CardOptions {
  keepOrderOf?: string[]
  /** The colour to show a product in, among its own; null shows its first. */
  colourOf?: (slug: string, colours: CardColour[]) => number | null
}

async function withCardExtras(
  rows: { id: number; slug: string; name: string; fabricLine: string; side: 'women' | 'men' | 'unisex'; price: number; priorPrice: number | null; label: string | null; rating: number | null; reviewCount: number }[],
  { keepOrderOf, colourOf }: CardOptions = {},
): Promise<ProductCardData[]> {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const { policies } = await getSettings()
  const low = lowStockOf(policies).product
  const [images, colours, stock] = await Promise.all([
    db
      .select()
      .from(productImages)
      .where(and(inArray(productImages.productId, ids), inArray(productImages.role, ['main', 'alternate']), photographOffered))
      .orderBy(asc(productImages.sort)),
    db.select().from(productColours).where(and(inArray(productColours.productId, ids), colourOffered)).orderBy(asc(productColours.sort)),
    db
      .select({ productId: variants.productId, colourId: variants.colourId, total: sql<number>`sum(${variants.stock})::int` })
      .from(variants)
      .where(and(inArray(variants.productId, ids), variantOffered))
      .groupBy(variants.productId, variants.colourId),
  ])
  const cards = rows.flatMap((r): ProductCardData[] => {
    const own = colours.filter((c) => c.productId === r.id)
    const offered = stock.filter((s) => s.productId === r.id)
    const total = offered.reduce((sum, s) => sum + s.total, 0)
    const askedId = colourOf?.(r.slug, own.map((c) => ({ id: c.id, name: c.name, family: c.family, inStock: offered.some((s) => s.colourId === c.id && s.total > 0) })))
    const asked = own.find((c) => c.id === askedId)
    const colour = asked ?? own[0]
    // The photographs of the colour asked for, else the first colour's (or those for every colour), never a mix of two.
    const { main, alternate: alt } = leadPhotographs(
      images.filter((i) => i.productId === r.id),
      own.map((c) => c.id),
      asked?.id,
    )
    if (!main || !colour) {
      // The office keeps a main photograph on every published product: one without is left out, so the page around it still opens.
      console.error(`[catalogue] ${r.slug} is published without a main photograph of a colour in the shop, so lists leave it out`)
      return []
    }
    const label =
      total > 0 && total <= low ? 'Low stock' : r.priorPrice != null ? 'Sale' : (r.label ?? null)
    return [
      {
        id: r.id,
        slug: r.slug,
        href: productHref(r.slug, colour === own[0] ? null : colour),
        name: r.name,
        fabricLine: r.fabricLine,
        side: r.side,
        price: r.price,
        priorPrice: r.priorPrice,
        label,
        image: toImage(main),
        hoverImage: alt ? toImage(alt) : null,
        colours: [colour, ...own.filter((c) => c !== colour)].map((c) => ({ name: c.name, hex: c.hex })),
        colourId: colour.id,
        soldOut: offered.length > 0 && total <= 0,
        ...ratingShown(r, policies),
      },
    ]
  })
  if (keepOrderOf?.length) cards.sort((a, b) => keepOrderOf.indexOf(a.slug) - keepOrderOf.indexOf(b.slug))
  return cards
}

/** A product's photograph as pages read it. */
export function toImage(i: typeof productImages.$inferSelect): ImageData {
  return { src: i.src, width: i.width, height: i.height, alt: i.alt, caption: i.caption, ...(i.position ? { position: i.position } : {}) }
}

export interface ProductData {
  id: number
  slug: string
  name: string
  fabricLine: string
  side: 'women' | 'men' | 'unisex'
  price: Paise
  /** The "was" price of an announced reduction (src/lib/prior-price.ts); null when the shirt shows its price alone. */
  priorPrice: Paise | null
  /** The maximum retail price the product page declares (Legal Metrology): the regular price while a sale price is set. Never shown as "was". */
  mrp: Paise
  gstRule: GstRule
  hsn: string
  sizeSystem: SizeSystem
  summary: string
  details: ProductDetails
  label: string | null
  rating: number | null
  reviewCount: number
  /** `shown`: whether the collection the breadcrumb links to is on the shop (a category hidden in Catalogue, Categories is not: only its products' previews and after-sales pages are drawn). */
  category: { side: 'women' | 'men' | 'unisex'; slug: string; name: string; shown: boolean }
  /** What one item is called: "Shirt", "T-shirt", "Kurta" (Catalogue, Categories, or the product's own word). */
  itemName: string
  fabric: { slug: string; name: string; origin: string; weight: string | null; description: string; swatchImage: string } | null
  colours: { id: number; name: string; hex: string }[]
  /** The sizes offered, in display order (a colour may come in fewer of them). */
  sizes: string[]
  variants: { id: number; colourId: number; size: string; sku: string }[]
  /** `colourId`: the colour a photograph shows; null for one that shows every colour. */
  images: (ImageData & { id: number; role: string; colourId: number | null })[]
}

/**
 * A product on sale, by its address, with everything its page shows; null when there is none, it
 * is not active, its side is off or its category is hidden (its address then answers 404, src/proxy.ts).
 */
export async function getProduct(slug: string, scope?: ShopScope): Promise<ProductData | null> {
  return productIn(slug, ...keyOf(await scopeOr(scope)))
}

/**
 * The after-sales read (SIDES.md §2.5, §15): a product whatever its status, the sides open and the
 * categories shown, for what a customer bought (exchange sizes on a return request, invoices and
 * the office). Archiving a product or hiding its category never stops an exchange while another
 * size is in stock. Null only when there is no such product.
 */
export async function getProductForOrder(slug: string): Promise<ProductData | null> {
  return productIn(slug, ...keyOf(withHidden(BOTH_OPEN)), 'order')
}

/**
 * The office's preview (/admin/preview/products/<slug>): a product whatever its status, as the shop
 * would show it now, or, with `changesBy`, with the details that member of staff last sent with
 * Preview changes in place of the saved ones. Read afresh each time.
 */
export async function getProductPreview(slug: string, changesBy: string | null = null): Promise<{ product: ProductData; status: 'draft' | 'active' | 'archived' } | null> {
  const [product, [row]] = await Promise.all([
    readProduct(slug, withHidden(await scopeOr()), changesBy ? { changesBy } : 'preview'),
    db.select({ status: products.status }).from(products).where(eq(products.slug, slug)),
  ])
  return product && row ? { product, status: row.status } : null
}

/** What is read of a product: on sale; as a customer bought it; or as the office previews it, saved or with one person's changes. */
type ProductRead = 'sale' | 'order' | 'preview' | { changesBy: string }

async function productIn(slug: string, state: ShopState, hiddenToo: boolean, read: 'sale' | 'order' = 'sale'): Promise<ProductData | null> {
  'use cache'
  await priceLife('hours')
  cacheTag('catalog', `product:${slug}`)
  return readProduct(slug, scopeForState(state, hiddenToo), read)
}

/** The category and fabric a changed product would have. */
async function changedPlaces(categoryId: number, fabricId: number | null) {
  const [[category], [fabric]] = await Promise.all([
    db.select().from(categories).where(eq(categories.id, categoryId)),
    fabricId ? db.select().from(fabrics).where(eq(fabrics.id, fabricId)) : [],
  ])
  return category ? { category, fabric: fabric ?? null } : null
}

async function readProduct(slug: string, scope: ShopScope, read: ProductRead): Promise<ProductData | null> {
  const [found] = await db
    .select({ product: products, category: categories, fabric: fabrics })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(fabrics, eq(fabrics.id, products.fabricId))
    .where(and(eq(products.slug, slug), read === 'sale' ? sellableWhere(scope) : undefined))
    .limit(1)
  if (!found) return null
  let row = found
  const changes = typeof read === 'object' ? (found.product.previewDetails?.[read.changesBy] as Partial<typeof found.product> | undefined) : undefined
  if (changes) {
    const product = { ...found.product, ...changes }
    row = { ...found, product, ...(await changedPlaces(product.categoryId, product.fabricId)) }
  }
  const p = row.product
  // The breadcrumb links to the collection at its side's address (a unisex piece's, the side open:
  // the women's while both are); a category hidden in Catalogue, Categories has none on the shop,
  // so a preview or an after-sales page leaves the link out.
  const crumbSide = listedSide(p.side, scope)
  // What a customer bought keeps its colour and sizes after they are taken off the shop.
  const offered = (rule: SQL) => (read === 'order' ? undefined : rule)
  const [{ policies }, colourRows, variantRows, imageRows, shownRows] = await Promise.all([
    getSettings(),
    db.select().from(productColours).where(and(eq(productColours.productId, p.id), offered(colourOffered))).orderBy(asc(productColours.sort)),
    db.select().from(variants).where(and(eq(variants.productId, p.id), offered(variantOffered))).orderBy(asc(variants.colourId), asc(variants.sort)),
    db.select().from(productImages).where(and(eq(productImages.productId, p.id), offered(photographOffered))).orderBy(asc(productImages.sort)),
    db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.side, crumbSide), eq(categories.slug, row.category.slug), eq(categories.hidden, false)))
      .limit(1),
  ])
  const sizeSystem = asSizeSystem(p.sizeSystem, new Set(variantRows.map((v) => v.size)).size)
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    fabricLine: p.fabricLine,
    side: p.side,
    price: p.price,
    priorPrice: p.priorPrice,
    mrp: p.compareAtPrice ?? p.price,
    gstRule: p.gstRule,
    hsn: p.hsn,
    sizeSystem,
    summary: p.summary,
    details: p.details,
    label: p.label,
    ...ratingShown(p, policies),
    category: { side: row.category.side, slug: row.category.slug, name: row.category.name, shown: shownRows.length > 0 },
    itemName: itemWord(p.details.genericName, row.category, sizeSystem),
    fabric: row.fabric
      ? {
          slug: row.fabric.slug,
          name: row.fabric.name,
          origin: row.fabric.origin,
          weight: row.fabric.weight,
          description: row.fabric.description,
          swatchImage: row.fabric.swatchImage,
        }
      : null,
    colours: colourRows.map((c) => ({ id: c.id, name: c.name, hex: c.hex })),
    sizes: [...new Set([...variantRows].sort((a, b) => a.sort - b.sort).map((v) => v.size))],
    variants: variantRows.map((v) => ({ id: v.id, colourId: v.colourId, size: v.size, sku: v.sku })),
    images: imageRows.map((i) => ({ ...toImage(i), id: i.id, role: i.role, colourId: i.colourId })),
  }
}

/**
 * Live stock by variant id, of the sizes offered (`exchange`: those an exchange may send), once the
 * items of orders whose time to pay has run out are back in it. Request-time: call inside a Suspense
 * boundary.
 */
export async function getStock(productId: number, { exchange = false } = {}): Promise<Record<number, number>> {
  await releaseOverdueQuietly()
  const rows = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .where(and(eq(variants.productId, productId), exchange ? exchangeOffered : variantOffered))
  return Object.fromEntries(rows.map((r) => [r.id, r.stock]))
}

/** Product ids with stock in a given size (for the Size filter). Request-time. */
export async function productIdsInSize(size: string): Promise<number[]> {
  const rows = await db
    .selectDistinct({ productId: variants.productId })
    .from(variants)
    .where(and(eq(variants.size, size), gt(variants.stock, 0), variantOffered))
  return rows.map((r) => r.productId)
}

/** The addresses of the products on sale (the sitemap's list, SIDES.md §17.4). */
export async function getProductSlugs(scope?: ShopScope): Promise<string[]> {
  return productSlugsIn(...keyOf(await scopeOr(scope)))
}

async function productSlugsIn(...key: ScopeKey): Promise<string[]> {
  'use cache'
  cacheLife('hours')
  cacheTag('catalog')
  const rows = await db.select({ slug: products.slug }).from(products).where(sellableWhere(scopeForState(...key)))
  return rows.map((r) => r.slug)
}

/**
 * Every active product's address whatever the sides open and the categories shown, for
 * `generateStaticParams` (SIDES.md §2.5, §18.3): a shell exists for every address, so turning a side
 * on or showing a category needs no rebuild (src/proxy.ts answers 404 for the ones off the shop).
 */
export async function getAllProductSlugs(): Promise<string[]> {
  return productSlugsIn(...keyOf(withHidden(BOTH_OPEN)))
}

/**
 * A side's category by its address, or null when there is none or it is hidden (Catalogue,
 * Categories): a hidden category's collection answers 404, and its products are off the shop too.
 */
export async function getCategory(side: 'women' | 'men', slug: string, scope?: ShopScope) {
  return categoryIn(side, slug, ...keyOf(await scopeOr(scope)))
}

async function categoryIn(side: 'women' | 'men', slug: string, ...key: ScopeKey) {
  'use cache'
  cacheLife('days')
  cacheTag('catalog')
  const scope = scopeForState(...key)
  // A side that is off has no collections on the shop.
  if (!scope.open.includes(side)) return null
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.side, side), eq(categories.slug, slug), scope.hiddenToo ? undefined : eq(categories.hidden, false)))
    .limit(1)
  return row ?? null
}

/**
 * A side's categories shown on the shop, in the order set in Catalogue, Categories, then the
 * hand-picked collections (`picked`), with how many items each holds (unisex pieces counted on both
 * sides). A hidden category is left out
 * everywhere this is read: the menus' category panels, Shop by category, search and the sitemap.
 * A side that is off has none (SIDES.md §2.5); pass `BOTH_OPEN` for every side's (static params).
 */
export async function getCategories(side: 'women' | 'men', scope?: ShopScope) {
  return categoriesIn(side, (await scopeOr(scope)).state)
}

async function categoriesIn(side: 'women' | 'men', state: ShopState) {
  'use cache'
  cacheLife('days')
  cacheTag('catalog')
  if (!scopeForState(state).open.includes(side)) return []
  const rows = await db
    .select({
      slug: categories.slug,
      name: categories.name,
      inSentence: categories.inSentence,
      searchWords: categories.searchWords,
      count: sql<number>`(select count(*)::int from ${products} p join ${categories} c2 on c2.id = p.category_id where c2.slug = ${categories}.${sql.identifier('slug')} and p.status = 'active' and (p.side = ${side} or p.side = 'unisex'))`,
    })
    .from(categories)
    .where(and(eq(categories.side, side), eq(categories.hidden, false)))
    .orderBy(asc(categories.sort), asc(categories.id))
  const picked = await db
    .select({
      slug: collections.slug,
      name: collections.name,
      inSentence: collections.inSentence,
      count: sql<number>`(select count(*)::int from ${collectionProducts} cp join ${products} on ${products}.${sql.identifier('id')} = cp.product_id where cp.collection_id = ${collections}.${sql.identifier('id')} and ${sellableWhere(scopeForState(state))} and (${products}.${sql.identifier('side')} = ${side} or ${products}.${sql.identifier('side')} = 'unisex'))`,
    })
    .from(collections)
    .where(and(eq(collections.side, side), eq(collections.picked, true), eq(collections.hidden, false)))
    .orderBy(asc(collections.sort), asc(collections.id))
  return [...rows.map((row) => ({ ...row, picked: false })), ...picked.map((row) => ({ ...row, searchWords: null, picked: true }))]
}

/** Whether New in has an item to show on a side. */
export async function hasNewItems(side: Side, scope?: ShopScope): Promise<boolean> {
  return hasNewItemsIn(side, ...keyOf(await scopeOr(scope)))
}

async function hasNewItemsIn(side: Side, ...key: ScopeKey): Promise<boolean> {
  'use cache'
  cacheLife('days')
  cacheTag('catalog')
  const scope = scopeForState(...key)
  if (!scope.open.includes(side)) return false
  const [row] = await db
    .select({ id: products.id })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(sellableWhere(scope), eq(products.isNew, true), or(eq(products.side, side), eq(products.side, 'unisex'))))
    .limit(1)
  return Boolean(row)
}

/**
 * The fabrics on the shop, in the order set in Catalogue, Fabrics, with how many items on sale are
 * made in each and its swatch (a built-in photograph, or one from the library with its size and
 * description). "Used for" and the description are in the wording for the sides open (SIDES.md §9,
 * §12.2: as stored while both sides are open). A fabric whose active items are all on the side that
 * is off is hidden with it (§9): it is left out here, so the fabric pages, the menus, search and
 * Shop by fabric all lose it; so is one whose active items are all in a hidden category
 * (STITCHFORD.md §4.6: Cotton jersey, with the T-shirts), one the owner hides (Catalogue, Fabrics),
 * and every one while the Fabrics section is hidden (Site, Fabrics page). A fabric with no items at all stays.
 */
export async function getFabrics(scope?: ShopScope) {
  return (await listFabrics(scope)).filter((fabric) => !fabric.hidden)
}

/** Every fabric with `hidden` (the rule above) and its count of items on sale; `getFabrics()` leaves the hidden ones out. */
export async function listFabrics(scope?: ShopScope) {
  return fabricsIn((await scopeOr(scope)).state)
}

async function fabricsIn(state: ShopState) {
  'use cache'
  cacheLife('days')
  cacheTag('catalog', SETTINGS_TAG)
  const scope = scopeForState(state)
  const sides = sellableSides(scope)
  const [section, rows] = await Promise.all([
    fabricsSectionShown(),
    db
      .select({
        slug: fabrics.slug,
        name: fabrics.name,
        origin: fabrics.origin,
        weight: fabrics.weight,
        description: fabrics.description,
        swatchImage: fabrics.swatchImage,
        swatchWidth: fabrics.swatchWidth,
        swatchHeight: fabrics.swatchHeight,
        swatchAlt: fabrics.swatchAlt,
        usedFor: fabrics.usedFor,
        knitted: fabrics.knitted,
        inSentence: fabrics.inSentence,
        searchTitle: fabrics.searchTitle,
        searchDescription: fabrics.searchDescription,
        off: fabrics.hidden,
        oneSide: fabrics.oneSide,
        count: sql<number>`(select count(*)::int from ${products} p join ${categories} c on c.id = p.category_id where p.fabric_id = ${fabrics}.${sql.identifier('id')} and p.status = 'active' and not c.hidden and p.side::text in (${sql.join(sides.map((side) => sql`${side}`), sql`, `)}))`,
        active: sql<number>`(select count(*)::int from ${products} p where p.fabric_id = ${fabrics}.${sql.identifier('id')} and p.status = 'active')`,
      })
      .from(fabrics)
      .orderBy(asc(fabrics.sort), asc(fabrics.id)),
  ])
  return rows.map(({ active, off, ...row }) => ({ ...fabricWording(row, state), hidden: !section || off || (row.count === 0 && active > 0) }))
}

/** The colours of a product that a search reads (`pc`): those offered, as `colourOffered` (./off-shop.ts) has it. */
const searchedColours = sql`${productColours} pc where pc.product_id = ${products}.${sql.identifier('id')} and not pc.hidden and exists (select 1 from ${variants} ov where ov.colour_id = pc.id and not ov.hidden and not ov.size_hidden)`

/** The words of a column without their accents, as `withoutAccents` (src/lib/slugify.ts) has the words of a search. */
const unaccented = (text: SQLWrapper) => sql`regexp_replace(normalize(${text}, NFD), '[\\u0300-\\u036f]', '', 'g')`

/**
 * What a search's words are matched against together (SIDES.md §8.1): a piece's name, fabric line
 * and summary, its colours and the families the colour filter lists them under ("blue" finds Sky filed
 * under Blue), its fabric and the search words staff gave it; with one side open, its
 * category's name and search words too. So "white shirt" finds a shirt in white, and "men’s linen"
 * in a men's shop looks for "linen" once its side word is dropped, and finds the linen shirts.
 * `names` leaves out the colours, the fabric and the search words, for the order of the results.
 */
function searchVectors(scope: ShopScope): { all: SQL; names: SQL } {
  const category = (column: SQL) => sql`coalesce((select ${column} from ${categories} c where c.id = ${products}.${sql.identifier('category_id')}), '')`
  const vector = (words: SQL) => sql`to_tsvector('english', ${unaccented(words)})`
  // The vector kept with a piece has its words as they are written: it serves while none of them has an accent.
  const written = sql`concat_ws(' ', ${products.name}, ${products.fabricLine}, ${products.summary})`
  const own = sql`(case when ${unaccented(written)} = ${written} then ${products.search} else ${vector(written)} end)`
  const names = scope.only ? sql`(${own} || ${vector(category(sql`c.name`))})` : own
  const colours = sql`(select string_agg(concat_ws(' ', pc.name, pc.family), ' ') from ${searchedColours})`
  const fabric = sql`(select f.name from ${fabrics} f where f.id = ${products}.${sql.identifier('fabric_id')})`
  const words = sql`concat_ws(' ', ${colours}, ${fabric}, ${products.searchWords}, ${scope.only ? category(sql`c.search_words`) : sql`''`})`
  return { all: sql`(${names} || ${vector(words)})`, names }
}

/**
 * The products a search finds, and the order they come in: every word together, or the phrase as
 * typed in a name, a fabric, a colour or the search words. Accents make no difference on either side: `q` is
 * without them, as `searchTerms` leaves it. The one rule for the search dialog, the results page and their
 * count (countSearchResults in listing.ts).
 */
export function searchFor(q: string, scope: ShopScope): { where: SQL; order: SQL[] } {
  const tsQuery = sql`websearch_to_tsquery('english', ${q})`
  const holds = (text: SQLWrapper) => sql`${unaccented(text)} ilike ${likePattern(q)}`
  const { all, names } = searchVectors(scope)
  const where = and(
    sellableWhere(scope),
    or(
      sql`${all} @@ ${tsQuery}`,
      holds(products.name),
      holds(products.fabricLine),
      holds(products.searchWords),
      sql`exists (select 1 from ${fabrics} f where f.id = ${products}.${sql.identifier('fabric_id')} and ${holds(sql`f.name`)})`,
      sql`exists (select 1 from ${searchedColours} and (${holds(sql`pc.name`)} or ${holds(sql`pc.family`)}))`,
    ),
  )!
  // Shirts named for the words come first ("denim" lists the Denim Shirt before a shirt "to wear
  // with denim"), then the closest matches in their names, fabric lines, summaries and category, then in all their words.
  return { where, order: [sql`${holds(products.name)} desc`, sql`ts_rank(${names}, ${tsQuery}) desc`, sql`ts_rank(${all}, ${tsQuery}) desc`, asc(products.sort)] }
}

/**
 * The products a search finds among the pieces on sale (`searchFor`). With one side open, the open side's own words are dropped from the query first
 * ("men’s linen" looks for "linen"), and a query made only of them lists every shirt on sale,
 * newest first (SIDES.md §8.1). Sold-out ones follow the others, however close the match, while the
 * owner has them last.
 */
export async function searchProducts(query: string, limit = 24, scope?: ShopScope): Promise<ProductCardData[]> {
  return searchProductsIn(query, limit, (await scopeOr(scope)).state)
}

async function searchProductsIn(query: string, limit: number, state: ShopState): Promise<ProductCardData[]> {
  'use cache'
  await priceLife('minutes')
  cacheTag('catalog', 'stock')
  const scope = scopeForState(state)
  const terms = searchTerms(query.slice(0, 80), scope)
  if (terms.everything) return listProductsIn({ sort: 'new', limit }, state, false)
  const q = terms.text.slice(0, 80)
  if (q.length < 2) return []
  const { where, order } = searchFor(q, scope)
  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      fabricLine: products.fabricLine,
      side: products.side,
      price: products.price,
      priorPrice: products.priorPrice,
      label: products.label,
      rating: products.rating,
      reviewCount: products.reviewCount,
    })
    .from(products)
    .where(where)
    .orderBy(...((await soldOutLast()) ? [productSoldOut] : []), ...order)
    .limit(limit)
  // A search for a colour ("white shirt") shows each product in it.
  return withCardExtras(rows, { colourOf: (_, colours) => colourInSearch(colours, q) })
}
