import 'server-only'

import { and, asc, count, desc, eq, gte, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm'
import { pageWindow, type SortState } from '@/lib/admin-query'
import { refused, type AdminFailure, type AdminResult } from '@/lib/admin-result'
import {
  asSeen,
  gstRuleOf,
  MAX_PRICE,
  missingDetails,
  newProductValues,
  notReadyLine,
  officePrices,
  oneSizeProblem,
  PRODUCT_LABELS,
  publishProblems,
  returnsKept,
  skuFor,
  slugField,
  storedPrices,
  styleCodeFor,
  type DuplicateInput,
  type PriceInput,
  type ProductDetailsInput,
  type ProductStatus,
  type PublishProblem,
  type ToPack,
  sizeSystemOptions,
  variantTitle,
  type ChartSizeNames,
} from '@/lib/admin-products'
import { compositionProblem } from '@/lib/composition'
import { formatINR, type Paise } from '@/lib/money'
import type { GstRule } from '@/lib/gst'
import { lowestPriceBefore, reductionOnPublish } from '@/lib/prior-price'
import { saleEnd } from '@/lib/sale'
import type { SwatchesUsed } from '@/lib/colours'
import { NOT_THERE } from '@/lib/site/copy-checks'
import { chartSizes, type GarmentMeasurement } from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import { inSentence } from '@/ui/ShopTheLook/words'
import { db, type Tx } from '../db/client'
import {
  categories,
  fabrics,
  orderLines,
  productColours,
  productImages,
  products,
  returnLines,
  returns,
  staff as staffMembers,
  staffActions,
  stockMovements,
  variants,
  wishlistItems,
  type ProductDetails,
} from '../db/schema'
import { priceStateOf, recordedPrices, recordOffering, recordPrice, recordPublished, recordWithdrawn, type RecordedPrice } from '../price-history'
import { photographOffered, variantOffered } from '../off-shop'
import { newSizeToCome } from '../returns'
import { settleProduct, settleSales } from '../sale-dates'
import { getSettings, getSizeCharts } from '../site'
import { auditLabel, recordAction, type AuditEntry } from './audit'
import { sizeSystemProblem } from './size-charts'
import { givePhotographsTo } from './images'
import { can, type Permission } from './permissions'
import { changedSince, type ProductFailure, type ProductResult } from './product-changes'
import { Refusal, transact } from './tx'
import { refusalFor, type StaffViewer } from './session'
import { queuedMessages, requestsWaiting, requestsWaitingForSms } from '../back-in-stock'
import { expireAddresses, moveAddress, movedLine } from './site/addresses'
import { placesSentence, whereProductShown } from './site/usage'
import { moveStock } from '../stock-movements'
import { notifyBackInStock, piecesToPack } from './stock'

/*
 * The office's products (ADMIN.md, screen 5): the list, a product's page, adding a product, its
 * words, price, status, colours and sizes. Photographs are in ./images.ts and stock in ./stock.ts.
 *
 * Every change checks the staff member's permission here as well as in the Server Action, runs in
 * one transaction with the product row locked, and writes the audit log. The Server Actions then
 * expire the catalogue's cache so the shop shows the change (src/app/actions/admin/products.ts).
 */

export type Staff = Pick<StaffViewer, 'id' | 'role'>

function denied(staff: Staff, permission: Permission) {
  return can(staff.role, permission) ? null : refused(refusalFor(permission))
}

/** Checked here as well as by priceSchema, so no caller can store a price customers could not be charged. */
function priceRefusal(prices: PriceInput): AdminFailure | null {
  const whole = (paise: Paise) => Number.isSafeInteger(paise) && paise >= 100 && paise <= MAX_PRICE && paise % 100 === 0
  if (!whole(prices.price)) return { ok: false as const, message: 'Please check the price.', fieldErrors: { price: 'Enter a whole number of rupees, for example 1,199.' } }
  if (prices.salePrice != null && (!whole(prices.salePrice) || prices.salePrice >= prices.price)) {
    return { ok: false as const, message: 'Please check the price.', fieldErrors: { salePrice: 'The sale price must be lower than the price.' } }
  }
  return null
}

/* ───────────────────────── The list ───────────────────────── */

export const PRODUCTS_PAGE_SIZE = 50
export const PRODUCT_SORTS = ['name', 'price', 'stock', 'updated'] as const
export type ProductSort = (typeof PRODUCT_SORTS)[number]

export interface ProductListFilter {
  q?: string
  side?: 'women' | 'men' | 'unisex'
  categoryId?: number
  status?: ProductStatus
  /** Products with a size sold out, or with low stock (the office's number or fewer in all). */
  stock?: 'sold_out' | 'low'
  /** Products in New in, or the others. */
  newIn?: 'in' | 'out'
  sort?: SortState<ProductSort>
  page?: number
}

export interface ProductListRow {
  id: number
  slug: string
  name: string
  fabricLine: string
  side: 'women' | 'men' | 'unisex'
  category: string
  /** Whether its category is hidden (Catalogue, Categories): a published product is then not on sale (STITCHFORD.md §4.6). */
  categoryHidden: boolean
  status: ProductStatus
  /** What customers pay now. */
  price: Paise
  /** The "was" price customers see beside it (src/lib/prior-price.ts); null when none is shown. */
  priorPrice: Paise | null
  /** The badge on its card, in the owner's words. */
  label: string | null
  isNew: boolean
  stockTotal: number
  sizes: number
  soldOutSizes: number
  /** A small photograph for the row (the main one), if there is one. */
  image: { src: string; width: number; height: number; alt: string } | null
  updatedAt: Date
}

/*
 * The product's id written out in full ("products"."id") in these subqueries: Drizzle leaves a
 * column bare in the select list of a query on one table, and a bare "id" inside the subquery
 * would be the subquery's own row's id.
 */
const productId = sql`${products}.${sql.identifier('id')}`
// The product's colours and sizes offered in the shop (../off-shop.ts, variantOffered, for `v`).
const offeredSizes = sql`from ${variants} v join ${productColours} c on c.id = v.colour_id where v.product_id = ${productId} and not v.hidden and not v.size_hidden and not c.hidden`
const stockTotal = sql<number>`coalesce((select sum(v.stock) ${offeredSizes}), 0)::int`
const sizeCount = sql<number>`(select count(*) ${offeredSizes})::int`
const soldOutCount = sql<number>`(select count(*) ${offeredSizes} and v.stock <= 0)::int`

/** The products a filter finds. Also what the spreadsheet downloads (./spreadsheet.ts). */
export function listWhere(filter: ProductListFilter, low: number): SQL | undefined {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
    where.push(
      or(
        ilike(products.name, like),
        ilike(products.slug, like),
        ilike(products.fabricLine, like),
        sql`${products.details}->>'styleCode' ilike ${like}`,
        sql`exists (select 1 from ${variants} v where v.product_id = ${productId} and v.sku ilike ${like})`,
      )!,
    )
  }
  if (filter.side) where.push(eq(products.side, filter.side))
  if (filter.categoryId) where.push(eq(products.categoryId, filter.categoryId))
  if (filter.status) where.push(eq(products.status, filter.status))
  if (filter.stock === 'sold_out') where.push(sql`exists (select 1 ${offeredSizes} and v.stock <= 0)`)
  if (filter.stock === 'low') where.push(sql`${stockTotal} between 1 and ${low}`)
  if (filter.newIn) where.push(eq(products.isNew, filter.newIn === 'in'))
  return where.length ? and(...where) : undefined
}

export async function listOfficeProducts(filter: ProductListFilter): Promise<{ rows: ProductListRow[]; total: number }> {
  await settleSales()
  const where = listWhere(filter, (await getSettings()).policies.officeLowStock)
  const sort = filter.sort ?? { key: 'name', dir: 'asc' }
  const direction = sort.dir === 'desc' ? desc : asc
  const order =
    sort.key === 'price'
      ? [direction(products.price), asc(products.name)]
      : sort.key === 'stock'
        ? [direction(stockTotal), asc(products.name)]
        : sort.key === 'updated'
          ? [direction(products.updatedAt), asc(products.name)]
          : [direction(products.name), asc(products.id)]
  const { offset, limit } = pageWindow(filter.page ?? 1, PRODUCTS_PAGE_SIZE)
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: products.id,
        slug: products.slug,
        name: products.name,
        fabricLine: products.fabricLine,
        side: products.side,
        category: categories.name,
        categoryHidden: categories.hidden,
        status: products.status,
        price: products.price,
        priorPrice: products.priorPrice,
        label: products.label,
        isNew: products.isNew,
        stockTotal,
        sizes: sizeCount,
        soldOutSizes: soldOutCount,
        updatedAt: products.updatedAt,
      })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(where)
      .orderBy(...order)
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(products).where(where),
  ])
  const ids = rows.map((r) => r.id)
  const images = ids.length
    ? await db
        .select({ productId: productImages.productId, src: productImages.src, width: productImages.width, height: productImages.height, alt: productImages.alt })
        .from(productImages)
        .where(and(inArray(productImages.productId, ids), eq(productImages.role, 'main')))
        .orderBy(asc(productImages.sort), asc(productImages.id))
    : []
  return {
    rows: rows.map((r) => {
      const image = images.find((i) => i.productId === r.id)
      return { ...r, image: image ? { src: image.src, width: image.width, height: image.height, alt: image.alt } : null }
    }),
    total: totals?.total ?? 0,
  }
}

/* ───────────────────────── One product ───────────────────────── */

export interface OfficeVariant {
  id: number
  colourId: number
  size: string
  sku: string
  stock: number
  sort: number
  /** This colour in this size is not offered in the shop. */
  hidden: boolean
  /** Offered in the shop: neither it, its size nor its colour is hidden. */
  offered: boolean
  /** Notify me requests still waiting for this size, and those of them that wait for an SMS service. */
  waiting: number
  waitingForSms: number
  /** Pieces sold and still on the shelf, for the count (./stock.ts). */
  toPack: ToPack
}

export interface OfficeColour {
  id: number
  name: string
  hex: string
  /** The family the shop's colour filter lists it under; null lists its own name. */
  family: string | null
  /** Not offered in the shop. */
  hidden: boolean
  /** Never sold and with no stock: it can be deleted rather than hidden. */
  deletable: boolean
  sort: number
}

export interface OfficeSize {
  size: string
  /** Not offered in the shop, in any colour. */
  hidden: boolean
  deletable: boolean
}

export interface OfficeImage {
  id: number
  src: string
  width: number
  height: number
  alt: string
  caption: string | null
  role: 'main' | 'alternate' | 'gallery' | 'detail' | 'flat'
  colourId: number | null
  credit: string | null
  /** The point kept in view in a 4:5 frame ("50% 20%"); null is the centre. */
  position: string | null
  sort: number
}

export interface OfficeProduct {
  id: number
  slug: string
  name: string
  fabricLine: string
  side: 'women' | 'men' | 'unisex'
  categoryId: number
  /** `hidden`: hidden from the shop (Catalogue, Categories), and the product with it (STITCHFORD.md §4.6). */
  category: { id: number; side: 'women' | 'men' | 'unisex'; slug: string; name: string; hidden: boolean }
  fabricId: number | null
  /** The regular price: the MRP the product page declares. */
  price: Paise
  /** What customers pay while a sale price is set. */
  salePrice: Paise | null
  /** The "was" price customers see beside the sale price now, or would once it is on sale; null when none is shown. */
  priorPrice: Paise | null
  /** The lowest price it was offered at in the last 30 days, which a new sale price is judged against; null when it was not in the shop. */
  lowestRecentPrice: Paise | null
  /** A sale set to start by itself. */
  nextSale: { price: Paise; startsAt: Date; endsAt: Date | null } | null
  /** When the sale it is in ends by itself. */
  saleEndsAt: Date | null
  /** Every price it was offered at in the shop, newest first. */
  recordedPrices: RecordedPrice[]
  gstRule: GstRule
  hsn: string
  sizeSystem: SizeSystem
  summary: string
  /** Other words customers may type for it, read only by the shop's search. */
  searchWords: string | null
  details: ProductDetails
  label: string | null
  isNew: boolean
  status: ProductStatus
  createdAt: Date
  updatedAt: Date
  colours: OfficeColour[]
  /** Sizes in their order (every colour has each), hidden ones too. */
  sizes: string[]
  sizeRows: OfficeSize[]
  variants: OfficeVariant[]
  images: OfficeImage[]
  /** In stock and offered in the shop. */
  stockTotal: number
  /** The details form's version: one saved since the form was opened refuses it. */
  version: number
  /** Whether the product has ever been in the shop (sold, or a customer could have linked to it): its address no longer changes. */
  everPublished: boolean
  /** What it still needs before it can be published, each with where to add it. */
  publishProblems: PublishProblem[]
}

/** Everything the office shows and edits for one product, by its address; null when there is none. */
export async function getOfficeProduct(slug: string): Promise<OfficeProduct | null> {
  await settleSales()
  const [row] = await db
    .select({ product: products, category: categories })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(products.slug, slug))
    .limit(1)
  if (!row) return null
  const p = row.product
  const [colourRows, variantRows, imageRows, sold, published, recorded] = await Promise.all([
    db.select().from(productColours).where(eq(productColours.productId, p.id)).orderBy(asc(productColours.sort), asc(productColours.id)),
    db
      .select({
        id: variants.id,
        colourId: variants.colourId,
        size: variants.size,
        sku: variants.sku,
        stock: variants.stock,
        sort: variants.sort,
        hidden: variants.hidden,
        sizeHidden: variants.sizeHidden,
        sold: variantSold,
        waiting: requestsWaiting,
        waitingForSms: requestsWaitingForSms,
      })
      .from(variants)
      .where(eq(variants.productId, p.id))
      .orderBy(asc(variants.sort), asc(variants.id)),
    db.select().from(productImages).where(eq(productImages.productId, p.id)).orderBy(asc(productImages.sort), asc(productImages.id)),
    db.select({ id: orderLines.id }).from(orderLines).where(eq(orderLines.productId, p.id)).limit(1),
    wasPublished(p.id),
    recordedPrices(db, p.id),
  ])
  const toPack = await piecesToPack(
    db,
    variantRows.map((v) => v.id),
  )
  const sizes: string[] = []
  for (const v of variantRows) if (!sizes.includes(v.size)) sizes.push(v.size)
  const hiddenColours = new Set(colourRows.filter((c) => c.hidden).map((c) => c.id))
  const offered = (v: (typeof variantRows)[number]) => !v.hidden && !v.sizeHidden && !hiddenColours.has(v.colourId)
  const kept = (rows: typeof variantRows) => rows.some((v) => v.sold || v.stock > 0)
  const prices = officePrices(p)
  const now = new Date()
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    fabricLine: p.fabricLine,
    side: p.side,
    categoryId: p.categoryId,
    category: { id: row.category.id, side: row.category.side, slug: row.category.slug, name: row.category.name, hidden: row.category.hidden },
    fabricId: p.fabricId,
    price: prices.price,
    salePrice: prices.salePrice,
    priorPrice: p.status === 'active' && !row.category.hidden ? p.priorPrice : (reductionOnPublish(priceStateOf(p), recorded, now)?.priorPrice ?? null),
    lowestRecentPrice: lowestPriceBefore(recorded, now),
    nextSale: p.nextSalePrice !== null && p.saleStartsAt ? { price: p.nextSalePrice, startsAt: p.saleStartsAt, endsAt: p.saleEndsAt } : null,
    saleEndsAt: saleEnd(p),
    recordedPrices: recorded.reverse(),
    gstRule: p.gstRule,
    hsn: p.hsn,
    sizeSystem: p.sizeSystem,
    summary: p.summary,
    searchWords: p.searchWords,
    details: p.details,
    label: p.label,
    isNew: p.isNew,
    status: p.status,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    colours: colourRows.map((c) => ({
      ...{ id: c.id, name: c.name, hex: c.hex, family: c.family, hidden: c.hidden, sort: c.sort },
      deletable: colourRows.length > 1 && !kept(variantRows.filter((v) => v.colourId === c.id)),
    })),
    sizes,
    sizeRows: sizes.map((size) => {
      const rows = variantRows.filter((v) => v.size === size)
      return { size, hidden: rows.every((v) => v.sizeHidden), deletable: sizes.length > 1 && !kept(rows) }
    }),
    variants: variantRows.map((v) => ({
      ...{ id: v.id, colourId: v.colourId, size: v.size, sku: v.sku, stock: v.stock, sort: v.sort, waiting: v.waiting, waitingForSms: v.waitingForSms, hidden: v.hidden },
      offered: offered(v),
      toPack: toPack.get(v.id) ?? { quantity: 0, orders: [] },
    })),
    images: imageRows.map((i) => ({ id: i.id, src: i.src, width: i.width, height: i.height, alt: i.alt, caption: i.caption, role: i.role, colourId: i.colourId, credit: i.credit, position: i.position, sort: i.sort })),
    stockTotal: variantRows.filter(offered).reduce((sum, v) => sum + Math.max(0, v.stock), 0),
    version: p.version,
    everPublished: p.status === 'active' || sold.length > 0 || published,
    publishProblems: problemsOf(p, {
      hasMainImage: imageRows.some((i) => i.role === 'main' && (i.colourId == null || variantRows.some((v) => v.colourId === i.colourId && offered(v)))),
      sizes: variantRows.filter(offered).length,
    }),
  }
}

/** What a stored product still needs before it can be published. */
function problemsOf(p: typeof products.$inferSelect, parts: { hasMainImage: boolean; sizes: number }): PublishProblem[] {
  const { description, composition, countryOfOrigin } = p.details
  return publishProblems({ details: { fabricLine: p.fabricLine, summary: p.summary, description, composition, countryOfOrigin, hsn: p.hsn }, price: p.price, ...parts })
}

/** Whether a size was ever on an order or sent in an exchange: it then stays for them, hidden if need be. */
const variantSold = sql<boolean>`(exists (select 1 from ${orderLines} l where l.variant_id = ${variants}.${sql.identifier('id')}) or exists (select 1 from ${stockMovements} m where m.variant_id = ${variants}.${sql.identifier('id')} and m.reason in ('order', 'exchange')))`

/** Whether the product was ever published (a draft or archived now, but once in the shop): the audit log says so, or it was offered at a price. */
async function wasPublished(productId: number, conn: Tx | typeof db = db): Promise<boolean> {
  const rows = await conn.execute<{ found: number }>(
    sql`select 1 as found from staff_actions where entity = 'product' and (action = 'product.published' or (action in ('product.archived', 'product.unpublished') and detail->>'from' = 'active')) and detail->>'productId' = ${String(productId)}
        union all select 1 from product_prices where product_id = ${productId} limit 1`,
  )
  return rows.length > 0
}

/**
 * A product's history in the office, newest first: every change recorded against it by its id, so
 * it reads whole after the web address of a draft changes, and includes SKU changes (recorded
 * against the size). Stock adjustments are in each size's history (Stock) instead.
 */
export async function productHistory(productId: number, limit = 40): Promise<AuditEntry[]> {
  const rows = await db
    .select({
      id: staffActions.id,
      action: staffActions.action,
      entity: staffActions.entity,
      entityId: staffActions.entityId,
      detail: staffActions.detail,
      createdAt: staffActions.createdAt,
      staffId: staffMembers.id,
      staffName: staffMembers.name,
    })
    .from(staffActions)
    .innerJoin(staffMembers, eq(staffMembers.id, staffActions.staffId))
    .where(and(inArray(staffActions.entity, ['product', 'variant']), sql`${staffActions.detail}->>'productId' = ${String(productId)}`))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(Math.min(Math.max(limit, 1), 200))
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    label: auditLabel(r.action),
    entity: r.entity,
    entityId: r.entityId,
    detail: r.detail,
    createdAt: r.createdAt,
    staff: { id: r.staffId, name: r.staffName },
  }))
}

/**
 * The choices the product form offers: the categories (with whether each is hidden from the shop,
 * Catalogue, Categories), fabrics, the products for Complete the look, the live size charts' sizes,
 * which a new product starts with, and the swatch each colour name in the shop has, for a new colour of that name.
 */
export async function productFormOptions() {
  const [categoryRows, fabricRows, productRows, charts, swatchRows] = await Promise.all([
    db
      .select({ id: categories.id, slug: categories.slug, name: categories.name, hidden: categories.hidden, newProduct: categories.newProduct })
      .from(categories)
      .where(eq(categories.side, 'men'))
      .orderBy(asc(categories.sort), asc(categories.id)),
    db.select({ id: fabrics.id, name: fabrics.name }).from(fabrics).orderBy(asc(fabrics.sort)),
    db
      .select({
        slug: products.slug,
        name: products.name,
        fabricLine: products.fabricLine,
        label: products.label,
        measurements: sql<GarmentMeasurement[] | null>`${products.details}->'measurements'`,
      })
      .from(products)
      .where(ne(products.status, 'archived'))
      .orderBy(asc(products.name)),
    getSizeCharts(),
    db.select({ name: sql<string>`lower(${productColours.name})`, hex: productColours.hex }).from(productColours).orderBy(asc(productColours.id)),
  ])
  return {
    // Every badge in use, to suggest beside the shop's usual ones.
    labels: [...new Set([...PRODUCT_LABELS, ...productRows.flatMap((p) => (p.label ? [p.label] : []))])],
    charts,
    // `sizeSystem`: the size chart a new product in the category starts with.
    categories: categoryRows.map(({ newProduct, ...c }) => ({ ...c, sizeSystem: newProductValues({ slug: c.slug, newProduct }).sizeSystem })),
    fabrics: fabricRows,
    products: productRows.map(({ slug, name, fabricLine, measurements }) => ({ slug, name, fabricLine, measurements: measurements ?? [] })),
    chartSizes: Object.fromEntries(sizeSystemOptions(charts).map(({ value }) => [value, chartSizes(value, charts)])) as ChartSizeNames,
    sizeSystems: sizeSystemOptions(charts),
    // The latest one, where a name has had several.
    swatches: Object.fromEntries(swatchRows.map((c) => [c.name, c.hex])) as SwatchesUsed,
  }
}

/* ───────────────────────── Writing ───────────────────────── */

/** The product's row, locked, once any sale of it that has started or ended meanwhile is settled. */
export async function lockProduct(tx: Tx, slug: string) {
  const [row] = await tx.select().from(products).where(eq(products.slug, slug)).for('update')
  return row ? settleProduct(tx, row) : null
}

/**
 * Keeps the addresses of products for a step that gives one: two people who do so at the same moment wait for one
 * another, before either holds a product. So the second is told of an address just taken, and two products that name
 * each other in Complete the look both move.
 */
async function holdAddresses(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.product-addresses'))`)
}

const NOT_FOUND = 'This product could not be found. Please go back to Products.'

/** The details as the products table and its `details` column keep them. */
function detailsColumns(input: ProductDetailsInput, previous?: ProductDetails) {
  const details: ProductDetails = {
    // Fields the office does not edit (yet) are kept as they were.
    ...(previous ?? {}),
    genericName: input.genericName ?? undefined,
    description: input.description,
    features: input.features.length ? input.features : undefined,
    composition: input.composition,
    outer: input.outer,
    lining: input.lining,
    care: input.care,
    careNote: input.careNote,
    countryOfOrigin: input.countryOfOrigin,
    manufactureMonth: input.manufactureMonth,
    importMonth: input.importMonth,
    styleCode: input.styleCode,
    fit: input.fit,
    guideNote: input.guideNote,
    model: input.modelHeight !== undefined && input.modelSize ? { heightCm: input.modelHeight, size: input.modelSize, note: input.modelNote } : undefined,
    measurements: input.measurements.length ? input.measurements : undefined,
    completeTheLook: input.completeTheLook.length ? input.completeTheLook : undefined,
    alsoLike: input.alsoLike.length ? input.alsoLike : undefined,
    maker: input.makerName && input.makerAddress ? { name: input.makerName, address: input.makerAddress } : undefined,
    piecesInPack: input.piecesInPack,
    facts: input.facts.length ? input.facts : undefined,
    ...returnsKept(input.returns),
    sharing: input.shareTitle || input.shareDescription || input.shareImageId ? { title: input.shareTitle, description: input.shareDescription, imageId: input.shareImageId ?? undefined } : undefined,
  }
  // Undefined keys are left out of the stored JSON.
  for (const key of Object.keys(details) as (keyof ProductDetails)[]) if (details[key] === undefined) delete details[key]
  return {
    name: input.name,
    fabricLine: input.fabricLine,
    side: input.side,
    categoryId: input.categoryId,
    fabricId: input.fabricId,
    summary: input.summary,
    searchWords: input.searchWords,
    sizeSystem: input.sizeSystem,
    hsn: input.hsn,
    gstRule: gstRuleOf(input),
    label: input.label,
    isNew: input.isNew,
    details,
  }
}

/** The lists of other products a product keeps by their address. */
const CHOSEN_LISTS = ['completeTheLook', 'alsoLike'] as const

/** Problems with the choices that need the database: the category (one of the shop's), the fabric, the products for Complete the look; and with its sizes: the size system and the model's size. */
async function checkChoices(tx: Tx, input: ProductDetailsInput, sizes: readonly string[], ownSlug: string): Promise<Record<string, string>> {
  const errors: Record<string, string> = {}
  const system = oneSizeProblem(input.sizeSystem, sizes.length) ?? (await sizeSystemProblem(input.sizeSystem))
  if (system) errors.sizeSystem = system
  if (input.modelSize && !sizes.includes(input.modelSize)) errors.modelSize = 'Choose one of the product’s sizes.'
  const [category] = await tx.select({ side: categories.side }).from(categories).where(eq(categories.id, input.categoryId))
  if (!category || category.side !== input.side) errors.categoryId = 'Choose a category.'
  if (input.fabricId) {
    const [fabric] = await tx.select({ id: fabrics.id }).from(fabrics).where(eq(fabrics.id, input.fabricId))
    if (!fabric) errors.fabricId = 'Choose a fabric from the list, or None.'
  }
  if (input.shareImageId) {
    const [image] = await tx
      .select({ id: productImages.id })
      .from(productImages)
      .innerJoin(products, eq(products.id, productImages.productId))
      .where(and(eq(productImages.id, input.shareImageId), eq(products.slug, ownSlug)))
    if (!image) errors.shareImageId = 'Choose one of the product’s photographs.'
  }
  const chosen = [...input.completeTheLook, ...input.alsoLike]
  const found = chosen.length ? await tx.select({ slug: products.slug }).from(products).where(inArray(products.slug, chosen)) : []
  for (const [field, slugs] of [['look', input.completeTheLook], ['alsoLike', input.alsoLike]] as const) {
    slugs.forEach((slug, index) => {
      if (slug === ownSlug) errors[`${field}.${index}`] = 'Choose a product other than this one.'
      else if (!found.some((f) => f.slug === slug)) errors[`${field}.${index}`] = NOT_THERE.product
    })
  }
  return errors
}

/** What a new product in a category starts with (Catalogue, Categories); null when there is no such category. */
export async function newProductStart(categoryId: number) {
  if (!Number.isSafeInteger(categoryId) || categoryId < 1 || categoryId > MAX_ID) return null
  const [category] = await db
    .select({ slug: categories.slug, newProduct: categories.newProduct, fabric: fabrics.id })
    .from(categories)
    .leftJoin(fabrics, sql`${fabrics.id}::text = ${categories.newProduct}->>'fabricId'`)
    .where(eq(categories.id, categoryId))
  // A fabric removed since the category was given it is left out.
  return category ? { ...newProductValues(category), fabricId: category.fabric } : null
}
const MAX_ID = 2_147_483_647

export interface NewProductInput {
  /** Its name and category, and any other details already known. */
  details: ProductDetailsInput
  slug: string
  /** Null when the price is set later. */
  prices: PriceInput | null
  /** The first colour with its sizes and what is in stock of each; null when they are added later. */
  colour: { name: string; hex: string; sizes: string[]; stock?: OpeningStock } | null
}

/**
 * Adds a product as a draft, with no stock: a name and a category are enough, and the rest may
 * follow before it is published. A style code left blank is made from the name. Needs
 * products.create (and products.price for its price).
 */
export async function createProduct(staff: Staff, input: NewProductInput): Promise<AdminResult<{ slug: string }>> {
  const refusal = denied(staff, 'products.create') ?? (input.prices ? (denied(staff, 'products.price') ?? priceRefusal(input.prices)) : null)
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    await holdAddresses(tx)
    const [taken] = await tx.select({ id: products.id }).from(products).where(eq(products.slug, input.slug))
    if (taken) return { ok: false as const, message: 'Please check the details.', fieldErrors: { slug: 'This web address is already in use. Please choose another.' } }
    const errors = await checkChoices(tx, input.details, input.colour?.sizes ?? [], input.slug)
    if (Object.keys(errors).length) return { ok: false as const, message: 'Please check the details.', fieldErrors: errors }
    const { first, next } = await newPlace(tx)
    const details = { ...input.details, styleCode: input.details.styleCode || (await freeStyleCode(tx, input.details.name, next)) }
    const [product] = await tx
      .insert(products)
      // A price still to come is kept as 0, which only a draft has (publishProblems asks for it).
      .values({ slug: input.slug, ...detailsColumns(details), ...storedPrices(input.prices?.price ?? 0, input.prices?.salePrice ?? null), status: 'draft', sort: first })
      .returning({ id: products.id })
    if (input.colour) {
      const colourId = await insertColour(tx, { id: product!.id, styleCode: details.styleCode }, input.colour, 0, input.colour.sizes.map((size, sort) => ({ size, sort })))
      await addOpeningStock(tx, staff, (await variantsOf(tx, colourId)).map((v) => ({ id: v.id, quantity: input.colour!.stock?.[v.size] })))
    }
    await recordAction(tx, staff, 'product.created', 'product', input.slug, {
      productId: product!.id,
      name: details.name,
      ...(input.prices ?? {}),
      ...(input.colour ? { sizes: input.colour.sizes, colour: input.colour.name } : {}),
    })
    return { ok: true as const, slug: input.slug, message: `${details.name} saved as a draft.` }
  })
}

/** A style code no product has, made from a new product's name. */
async function freeStyleCode(tx: Tx, name: string, from: number): Promise<string> {
  for (let n = from; ; n++) {
    const code = styleCodeFor(name, n)
    const [used] = await tx.select({ id: products.id }).from(products).where(sql`upper(${products.details}->>'styleCode') = ${code}`).limit(1)
    if (!used) return code
  }
}

/** Where a new product goes: first in the shop's order, before every other; `next` numbers its style code, from 1. */
async function newPlace(tx: Tx): Promise<{ first: number; next: number }> {
  const [row] = await tx.select({ first: sql<number>`coalesce(min(${products.sort}), 1)::int - 1`, next: sql<number>`count(*)::int + 1` }).from(products)
  return row!
}

/** Writes a colour with each size at no stock, and SKUs from the style code and the colour's place. */
async function insertColour(
  tx: Tx,
  product: { id: number; styleCode: string },
  colour: { name: string; hex: string; family?: string | null; hidden?: boolean },
  place: number,
  sizes: readonly { size: string; sort: number; hidden?: boolean; sizeHidden?: boolean }[],
  sort = place,
) {
  const { name, hex, family, hidden } = colour
  const [row] = await tx.insert(productColours).values({ productId: product.id, name, hex, family, hidden, sort }).returning({ id: productColours.id })
  const skus = await uniqueSkus(
    tx,
    sizes.map((s) => skuFor(product.styleCode, place, s.size)),
  )
  if (sizes.length) await tx.insert(variants).values(sizes.map((s, index) => ({ productId: product.id, colourId: row!.id, size: s.size, sku: skus[index]!, stock: 0, hidden: s.hidden, sizeHidden: s.sizeHidden, sort: s.sort })))
  return row!.id
}

/** What is in stock when a colour or a size is added, by size (for a new colour) or by the colour's id (for a new size). */
export type OpeningStock = Readonly<Record<string, number>>

/** Writes the stock typed with new sizes to the ledger, as received. Answers how many pieces. */
async function addOpeningStock(tx: Tx, staff: Staff, sizes: readonly { id: number; quantity: number | undefined }[]): Promise<number> {
  let total = 0
  for (const { id, quantity } of sizes) {
    if (!quantity) continue
    await moveStock(tx, { variantId: id, delta: quantity, reason: 'received', staffId: staff.id, note: 'Opening stock' })
    total += quantity
  }
  return total
}

async function variantsOf(tx: Tx, colourId: number) {
  return tx.select({ id: variants.id, size: variants.size, colourId: variants.colourId }).from(variants).where(eq(variants.colourId, colourId)).orderBy(asc(variants.sort))
}

/** ", with 0 in stock" or ", with 12 in stock". */
const inStockWords = (quantity: number) => `, with ${quantity.toLocaleString('en-IN')} in stock`

/** SKUs that are free: a wanted SKU already in use gets -2, -3… */
async function uniqueSkus(tx: Tx, wanted: string[]): Promise<string[]> {
  const taken = new Set((await tx.select({ sku: variants.sku }).from(variants).where(inArray(variants.sku, wanted.length ? wanted : ['']))).map((r) => r.sku))
  const result: string[] = []
  for (const sku of wanted) {
    let candidate = sku
    for (let n = 2; taken.has(candidate) || result.includes(candidate); n++) {
      candidate = `${sku}-${n}`
      if (!taken.has(candidate) && !result.includes(candidate)) {
        const [inUse] = await tx.select({ id: variants.id }).from(variants).where(eq(variants.sku, candidate))
        if (inUse) taken.add(candidate)
      }
    }
    result.push(candidate)
  }
  return result
}

/** Gives the SKUs made from a style code the new one, "OS-14-01-M" → "OX-101-01-M"; SKUs typed by staff stay. */
async function renameSkus(tx: Tx, productId: number, from: string, to: string) {
  const rows = (await tx.select({ id: variants.id, sku: variants.sku }).from(variants).where(eq(variants.productId, productId)).orderBy(asc(variants.id))).filter((v) => v.sku.startsWith(`${from}-`))
  const skus = await uniqueSkus(
    tx,
    rows.map((v) => to + v.sku.slice(from.length)),
  )
  for (const [index, row] of rows.entries()) await tx.update(variants).set({ sku: skus[index]! }).where(eq(variants.id, row.id))
}

/** Whether the product is on any order. */
async function wasOrdered(tx: Tx, productId: number): Promise<boolean> {
  return (await tx.select({ id: orderLines.id }).from(orderLines).where(eq(orderLines.productId, productId)).limit(1)).length > 0
}

/** Which details changed, by field, for the audit log. */
function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return Object.keys(after).filter((key) => inOrder(before[key]) !== inOrder(after[key]))
}

/** A value as text to compare, its keys in order (the database keeps an object's keys in an order of its own). */
function inOrder(value: unknown): string {
  return JSON.stringify(value ?? null, (_, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v))
}

/** The log entries that change a product's details, which name each of its sizes. */
const DETAILS_CHANGED = or(inArray(staffActions.action, ['product.updated', 'product.part_deleted']), and(eq(staffActions.action, 'variant.updated'), sql`${staffActions.detail} ? 'size'`))!

/** The changes other members of staff are previewing, without this one's; null when there are none. */
function previewsWithout(staffId: string, previews: Record<string, unknown> | null): Record<string, unknown> | null {
  const others = Object.entries(previews ?? {}).filter(([id]) => id !== staffId)
  return others.length ? Object.fromEntries(others) : null
}

/** Set with a change nobody outside the office can see, so the product's "Last updated" stays. */
const unchangedTime = { updatedAt: sql`${products.updatedAt}` }

/**
 * Keeps the details form as this member of staff has typed it, for their Preview changes: the shop,
 * the product and what others are previewing do not change. Their next save clears it. Needs
 * products.edit.
 */
export async function previewProductDetails(staff: Staff, slug: string, input: ProductDetailsInput): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const sizes = (await sizesOf(tx, product.id)).map((s) => s.size)
    const errors = await checkChoices(tx, input, sizes, slug)
    if (Object.keys(errors).length) return { ok: false as const, message: 'Please check the details.', fieldErrors: errors }
    await tx
      .update(products)
      .set({ previewDetails: { ...product.previewDetails, [staff.id]: detailsColumns(input, product.details) }, ...unchangedTime })
      .where(eq(products.id, product.id))
    return { ok: true as const }
  })
}

/**
 * Saves a product's words and settings (not its price or status). Needs products.edit. The
 * web address can change only while the product has never been in the shop.
 */
export async function updateProductDetails(
  staff: Staff,
  slug: string,
  input: ProductDetailsInput & { newSlug?: string },
  version: number,
): Promise<ProductResult<{ slug: string; version: number }>> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  const result = await db.transaction(async (tx) => {
    if (input.newSlug && input.newSlug !== slug) await holdAddresses(tx)
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    if (product.version !== version) return changedSince(tx, staff, product.id, DETAILS_CHANGED)
    const sizes = await sizesOf(tx, product.id)
    const errors = await checkChoices(
      tx,
      input,
      sizes.map((s) => s.size),
      slug,
    )
    // A published product keeps everything the shop shows; a draft may be saved half done.
    if (product.status === 'active') for (const missing of missingDetails(input)) errors[missing.field] ??= missing.message
    if (!input.styleCode) errors.styleCode = 'Enter the style code, for example OX-101.'
    let nextSlug = slug
    const newDetails = (input.newSlug && input.newSlug !== slug) || input.styleCode !== product.details.styleCode
    const everOut = newDetails && (product.status === 'active' || (await wasOrdered(tx, product.id)) || (await wasPublished(product.id, tx)))
    if (input.newSlug && input.newSlug !== slug) {
      if (everOut) {
        errors.slug = 'The product has been published since. Change its web address on the product’s own page.'
      } else {
        const [taken] = await tx.select({ id: products.id }).from(products).where(eq(products.slug, input.newSlug))
        if (taken) errors.slug = 'This web address is already in use. Please choose another.'
        else nextSlug = input.newSlug
      }
    }
    if (Object.keys(errors).length) return { ok: false as const, message: 'Please check the details.', fieldErrors: errors }
    const columns = detailsColumns(input, product.details)
    // A detail cleared is a change too, though the stored details no longer name it.
    const cleared = Object.fromEntries(Object.keys(product.details).map((key) => [key, undefined]))
    const changed = changedFields({ ...product, ...product.details }, { ...columns, ...cleared, ...columns.details }).filter((key) => key !== 'details')
    const previewDetails = previewsWithout(staff.id, product.previewDetails)
    if (!changed.length && nextSlug === slug) {
      if (product.previewDetails) await tx.update(products).set({ previewDetails, ...unchangedTime }).where(eq(products.id, product.id))
      return { ok: true as const, slug, version: product.version, message: 'No changes to save.' }
    }
    await tx
      .update(products)
      .set({ ...columns, slug: nextSlug, previewDetails, version: product.version + 1 })
      .where(eq(products.id, product.id))
    // Until a product has been in the shop, its SKUs follow the style code they were made from.
    if (!everOut && input.styleCode !== product.details.styleCode) await renameSkus(tx, product.id, product.details.styleCode, input.styleCode)
    const notified = columns.categoryId === product.categoryId ? 0 : await recordCategoryChange(tx, product, columns.categoryId)
    const moved = nextSlug === slug ? null : await moveProduct(tx, staff, slug, nextSlug, false)
    await recordAction(tx, staff, 'product.updated', 'product', nextSlug, {
      productId: product.id,
      changed,
      ...(nextSlug !== slug ? { slug: { from: slug, to: nextSlug } } : {}),
      ...(notified ? { notified } : {}),
    })
    return { ok: true as const, slug: nextSlug, version: product.version + 1, message: `${input.name} saved.${notified ? ` ${queuedMessages(notified)} to say it is in stock.` : ''}${moved?.stayedIn ? movedLine(moved) : ''}` }
  })
  if (result.ok && result.slug !== slug) expireAddresses()
  return result
}

/**
 * What follows a product to the category it has just been given: moved to a hidden one it leaves the
 * shop, and to one that is shown it goes on sale, so its record of prices follows; in the shop again,
 * customers who asked to be notified about a size now in stock hear of it, as when it is published.
 * Used wherever a category changes (the product's details, several products at once). `product` is the
 * product as it was; answers with how many messages were queued.
 */
export async function recordCategoryChange(tx: Tx, product: typeof products.$inferSelect, categoryId: number): Promise<number> {
  await recordOffering(tx, { ...product, categoryId })
  if (product.status !== 'active' || !(await hiddenCategoryOf(tx, product.categoryId))) return 0
  const { sizes } = await offeredNow(tx, product.id)
  return notifyBackInStock(tx, sizes.filter((v) => v.stock > 0).map((v) => v.id))
}

/** What names a product by its address follows a new one: other products' Complete the look and You may also like, every link and choice in the site's content and, for one that has been `out` in the shop, the visitors of its old address. */
async function moveProduct(tx: Tx, staff: Staff, slug: string, nextSlug: string, out: boolean) {
  for (const list of CHOSEN_LISTS) {
    await tx.execute(sql`
      update products set details = jsonb_set(details, array[${list}]::text[], (
        select coalesce(jsonb_agg(case when value = to_jsonb(${slug}::text) then to_jsonb(${nextSlug}::text) else value end), '[]'::jsonb)
        from jsonb_array_elements(details->${list}::text)))
      where details->${list}::text @> to_jsonb(array[${slug}::text])`)
  }
  return moveAddress(tx, staff, { from: `/products/${slug}`, to: `/products/${nextSlug}` }, out)
}

/**
 * Gives a product that has been in the shop another web address: links to it and orders of it
 * follow, and the old address sends visitors to the new one. (Until then the address is one of its
 * details.) Needs products.edit.
 */
export async function changeProductAddress(staff: Staff, slug: string, typed: string, version: number): Promise<ProductResult<{ slug: string }>> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  const next = slugField.safeParse(typed)
  const problem = (message: string) => ({ ok: false as const, message: 'Please check the highlighted field. The web address has not been changed.', fieldErrors: { slug: message } })
  if (!next.success) return problem(next.error.issues[0]!.message)
  const result = await db.transaction(async (tx) => {
    await holdAddresses(tx)
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    if (product.version !== version) return changedSince(tx, staff, product.id, DETAILS_CHANGED)
    if (next.data === slug) return problem('This is the address it has now. Enter another.')
    const [taken] = await tx.select({ id: products.id }).from(products).where(eq(products.slug, next.data))
    if (taken) return problem('This web address is already in use. Please choose another.')
    await tx.update(products).set({ slug: next.data, version: product.version + 1 }).where(eq(products.id, product.id))
    const moved = await moveProduct(tx, staff, slug, next.data, true)
    await tx.update(orderLines).set({ productSlug: next.data }).where(eq(orderLines.productId, product.id))
    await recordAction(tx, staff, 'product.address_changed', 'product', next.data, { productId: product.id, changed: ['slug'], slug: { from: slug, to: next.data } })
    return { ok: true as const, slug: next.data, message: `The web address is now /products/${next.data}.${movedLine(moved)}` }
  })
  if (result.ok) expireAddresses()
  return result
}

/** What staff do to a product's price and its sale, for the history. */
const PRICE_STEPS = ['product.price_changed', 'product.sale_ended']

/** The refusal of a price typed on a page opened before a sale began or ended as it was set (`until`), which nobody in the office did then; null when it was somebody's change, then or since. */
async function saleTurnedSince(tx: Tx, productId: number, seen: string, until: Date | null, now: { price: number; salePrice: number | null }): Promise<ProductFailure | null> {
  if (!until || until > new Date() || seen.split(',')[0] !== asSeen(now.price, null).split(',')[0]) return null
  const since = and(sql`${staffActions.detail}->>'productId' = ${String(productId)}`, inArray(staffActions.action, PRICE_STEPS), gte(staffActions.createdAt, until))
  if (await tx.$count(staffActions, since)) return null
  const turned =
    now.salePrice === null
      ? `The sale ended as scheduled after you opened this page, so the price is now ${formatINR(now.price)}.`
      : `The sale began as scheduled after you opened this page, so the sale price is now ${formatINR(now.salePrice)}.`
  return { ok: false, conflict: true, message: `${turned} Open the latest version to change it.` }
}

/**
 * Sets the price and sale price, with the "was" price the shop may show and the record of prices
 * offered (../price-history.ts). `seen` is the price and sale price the form was opened with
 * (`asSeen`): refused when someone has changed them since, or a sale has begun or ended as set
 * (`seenUntil`, the next such moment then). Needs products.price.
 */
export async function updateProductPrice(staff: Staff, slug: string, input: PriceInput, seen?: string, seenUntil?: Date | null): Promise<ProductResult> {
  const refusal = denied(staff, 'products.price') ?? priceRefusal(input)
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const before = officePrices(product)
    if (product.nextSalePrice !== null && product.nextSalePrice >= input.price) {
      return { ok: false as const, message: 'Please check the price.', fieldErrors: { price: `A sale at ${formatINR(product.nextSalePrice)} is set to start. Enter a higher price, or cancel that sale first.` } }
    }
    if (before.price === input.price && before.salePrice === input.salePrice) return { ok: true as const, message: 'No changes to save.' }
    if (seen !== undefined && seen !== asSeen(before.price, before.salePrice)) {
      return (await saleTurnedSince(tx, product.id, seen, seenUntil ?? null, before)) ?? changedSince(tx, staff, product.id, inArray(staffActions.action, PRICE_STEPS))
    }
    // With no sale price there is nothing left to end by itself.
    if (input.salePrice == null && !product.saleStartsAt) await tx.update(products).set({ saleEndsAt: null }).where(eq(products.id, product.id))
    const reduction = await recordPrice(tx, product, storedPrices(input.price, input.salePrice))
    const hiddenWith = await hiddenCategoryOf(tx, product.categoryId)
    const onSale = product.status === 'active' && !hiddenWith
    // The "was" price each side showed, while the product was on sale to show it.
    const was = onSale ? { from: { priorPrice: product.priorPrice }, to: { priorPrice: reduction?.priorPrice ?? null } } : { from: {}, to: {} }
    await recordAction(tx, staff, 'product.price_changed', 'product', slug, {
      productId: product.id,
      from: { price: before.price, salePrice: before.salePrice, ...was.from },
      to: { price: input.price, salePrice: input.salePrice, ...was.to },
    })
    const now = formatINR(input.salePrice ?? input.price)
    if (input.salePrice == null) return { ok: true as const, message: `Price saved. ${product.name} is now ${now}.` }
    if (!onSale) {
      const when = product.status === 'active' ? `when ${hiddenWith} is shown in the shop` : 'when it is published'
      return { ok: true as const, message: `Price saved. ${product.name} is now ${now}. Its “was” price is calculated ${when}.` }
    }
    return {
      ok: true as const,
      message: reduction ? `Price saved. ${product.name} is now ${now}, was ${formatINR(reduction.priorPrice)}, and appears in Sale.` : `Price saved. ${product.name} is now ${now}, with no “was” price.`,
    }
  })
}

/**
 * Moves a product between draft, active (in the shop) and archived. Needs products.publish. A
 * product goes in the shop only with what `publishProblems` asks for (with no stock it shows as sold
 * out); once it does, the Notify me requests for sizes that are in stock are sent (they could not buy
 * it before). In a hidden category it is published and ready, and appears in the shop when the
 * category is shown.
 */
export async function setProductStatus(staff: Staff, slug: string, status: ProductStatus): Promise<AdminResult<{ notified: number }>> {
  const refusal = denied(staff, 'products.publish')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    if (product.status === status) return { ok: true as const, notified: 0, message: `${product.name} is already ${statusWords(status)}.` }
    let notified = 0
    let hiddenWith: string | null = null
    let soldOut = false
    if (status === 'active') {
      const { hasMainImage, sizes: variantRows } = await offeredNow(tx, product.id)
      const problems = problemsOf(product, { hasMainImage, sizes: variantRows.length })
      if (problems.length) return refused(notReadyLine(product.name, problems))
      soldOut = !variantRows.some((v) => v.stock > 0)
      const { offered } = await recordPublished(tx, product)
      if (!offered) hiddenWith = await hiddenCategoryOf(tx, product.categoryId)
      notified = await notifyBackInStock(
        tx,
        variantRows.filter((v) => v.stock > 0).map((v) => v.id),
      )
    } else {
      await recordWithdrawn(tx, product, status)
    }
    const action = status === 'active' ? 'product.published' : status === 'archived' ? 'product.archived' : 'product.unpublished'
    await recordAction(tx, staff, action, 'product', slug, { productId: product.id, from: product.status, to: status, ...(notified ? { notified } : {}) })
    const message =
      status === 'active' && hiddenWith
        ? `${product.name} published. It will appear in the shop when you show ${hiddenWith}.`
        : status === 'active'
          ? `${product.name} published.${soldOut ? ' It shows as sold out until stock is added.' : ''}${notified ? ` ${queuedMessages(notified)} to say it is in stock.` : ''}`
        : status === 'archived'
          ? `${product.name} archived.${product.status === 'active' ? ' It is no longer visible to customers.' : ''}`
          : product.status === 'active'
            ? `${product.name} unpublished. It is no longer visible to customers.`
            : `${product.name} moved to draft.`
    return { ok: true as const, notified, message }
  })
}

/** What the shop would show of a product: whether a main photograph is of a colour offered, and the sizes offered with their stock. */
async function offeredNow(tx: Tx, productId: number) {
  const [images, sizes] = await Promise.all([
    tx.select({ id: productImages.id }).from(productImages).where(and(eq(productImages.productId, productId), eq(productImages.role, 'main'), photographOffered)).limit(1),
    tx.select({ id: variants.id, stock: variants.stock }).from(variants).where(and(eq(variants.productId, productId), variantOffered)),
  ])
  return { hasMainImage: images.length > 0, sizes }
}

/** The name of a product's category while it is hidden from the shop, or null while it is shown. */
async function hiddenCategoryOf(tx: Tx, categoryId: number): Promise<string | null> {
  const [category] = await tx.select({ name: categories.name, hidden: categories.hidden }).from(categories).where(eq(categories.id, categoryId))
  return category?.hidden ? category.name : null
}

function statusWords(status: ProductStatus): string {
  return status === 'active' ? 'published' : status === 'archived' ? 'archived' : 'a draft'
}

/* ───────────────────────── Duplicating and deleting ───────────────────────── */

/**
 * Adds a draft with a product's words, regular price, colours, sizes, measurements, care, GST and
 * Complete the look, under a name, an address and a style code of its own; no stock, sale price or
 * badge, and its photographs only when asked for (the files are shared, their descriptions take the
 * new name). Needs products.create and products.price.
 */
export async function duplicateProduct(staff: Staff, slug: string, input: DuplicateInput): Promise<AdminResult<{ slug: string }>> {
  const refusal = denied(staff, 'products.create') ?? denied(staff, 'products.price')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    await holdAddresses(tx)
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const [taken] = await tx.select({ id: products.id }).from(products).where(eq(products.slug, input.slug))
    if (taken) return { ok: false as const, message: 'Please check the details.', fieldErrors: { slug: 'This web address is already in use. Please choose another.' } }
    // Details saved before the two were compared are corrected first, not copied.
    const composition = compositionProblem(product.details)
    if (composition) return refused(`${product.name} cannot be duplicated yet. ${composition}`)
    const { first, next } = await newPlace(tx)
    const styleCode = input.styleCode || (await freeStyleCode(tx, input.name, next))
    const { fabricLine, side, categoryId, fabricId, gstRule, hsn, sizeSystem, summary, searchWords, details } = product
    const [copy] = await tx
      .insert(products)
      .values({
        ...{ fabricLine, side, categoryId, fabricId, gstRule, hsn, sizeSystem, summary, searchWords },
        slug: input.slug,
        name: input.name,
        price: officePrices(product).price,
        // Its title and picture for search engines are the first product's own.
        details: { ...details, styleCode, sharing: undefined },
        isNew: true,
        status: 'draft',
        sort: first,
      })
      .returning({ id: products.id })
    const colours = await tx.select().from(productColours).where(eq(productColours.productId, product.id)).orderBy(asc(productColours.sort), asc(productColours.id))
    const sizes = await tx.select().from(variants).where(eq(variants.productId, product.id)).orderBy(asc(variants.sort), asc(variants.id))
    const colourIds = new Map<number, number>()
    for (const [place, colour] of colours.entries()) {
      colourIds.set(colour.id, await insertColour(tx, { id: copy!.id, styleCode }, colour, place, sizes.filter((v) => v.colourId === colour.id)))
    }
    if (input.photographs) {
      const images = await tx.select().from(productImages).where(eq(productImages.productId, product.id)).orderBy(asc(productImages.sort), asc(productImages.id))
      // "The Oxford Shirt" at the start of a description, "the Oxford Shirt" inside one.
      const named = (text: string) => text.split(product.name).map((part) => part.split(inSentence(product.name)).join(inSentence(input.name))).join(input.name)
      if (images.length) {
        await tx.insert(productImages).values(
          images.map(({ src, width, height, role, credit, position, sort, ...image }) => ({
            ...{ src, width, height, role, credit, position, sort },
            productId: copy!.id,
            colourId: image.colourId == null ? null : (colourIds.get(image.colourId) ?? null),
            alt: named(image.alt),
            caption: image.caption && named(image.caption),
          })),
        )
      }
    }
    await recordAction(tx, staff, 'product.duplicated', 'product', input.slug, { productId: copy!.id, name: input.name, from: { productId: product.id, slug, name: product.name }, photographs: input.photographs })
    return { ok: true as const, slug: input.slug, message: `${input.name} saved as a draft, copied from ${inSentence(product.name)}.` }
  })
}

interface NamedSize {
  id: number
  size: string
  colourId: number
  colour: string
}

/** What the sizes about to be deleted are called, by their numbers: History names them by these from then on (subjectsOf, src/server/admin/audit-subjects.ts). */
function titlesKept(product: string, deleted: readonly NamedSize[], all: readonly NamedSize[]): Record<string, string> {
  const colours = new Set(all.map((v) => v.colourId)).size
  return Object.fromEntries(deleted.map((v) => [v.id, variantTitle(product, v.size, colours > 1 ? v.colour : null)]))
}

/**
 * Deletes a product that was never published or ordered, with its colours, sizes, stock and
 * photographs; its history stays in the audit log. Refused while a page of the site shows it; other
 * products' Complete the look and You may also like simply leave it out. Needs products.create.
 */
export async function deleteProduct(staff: Staff, slug: string): Promise<AdminResult> {
  const refusal = denied(staff, 'products.create')
  if (refusal) return refusal
  const places = await whereProductShown(slug)
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    if (product.status === 'active' || (await wasOrdered(tx, product.id)) || (await wasPublished(product.id, tx))) {
      return refused(`${product.name} has been published, so it cannot be deleted. Archive it instead.`)
    }
    if (places.length) return refused(`${product.name} cannot be deleted while it is chosen in ${placesSentence(places)}. Remove it there first.`)
    for (const list of CHOSEN_LISTS) {
      await tx.execute(sql`
        update products set details = jsonb_set(details, array[${list}]::text[], (details->${list}::text) - ${slug}::text)
        where details->${list}::text ? ${slug}::text`)
    }
    const sizes = await tx
      .select({ id: variants.id, size: variants.size, colourId: variants.colourId, colour: productColours.name })
      .from(variants)
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
      .where(eq(variants.productId, product.id))
    await tx.delete(products).where(eq(products.id, product.id))
    await recordAction(tx, staff, 'product.deleted', 'product', slug, { productId: product.id, name: product.name, styleCode: product.details.styleCode, sizes: titlesKept(product.name, sizes, sizes) })
    return { ok: true as const, message: `${product.name} deleted.` }
  })
}

/* ───────────────────────── Colours and sizes ───────────────────────── */

/**
 * Adds a colour with every size the product has, and the stock typed for each; a product's first
 * colour brings its sizes. Photographs without a colour go to the colour there was, so the new one
 * does not show them as its own. On a published product it starts hidden, so that customers never
 * meet it sold out and without photographs: staff show it when it is ready. Needs products.edit.
 */
export async function addColour(staff: Staff, slug: string, colour: { name: string; hex: string; family?: string | null; sizes?: string[]; stock?: OpeningStock }): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const colours = await tx.select().from(productColours).where(eq(productColours.productId, product.id)).orderBy(asc(productColours.sort))
    if (colours.some((c) => c.name.toLowerCase() === colour.name.toLowerCase())) {
      return { ok: false as const, message: 'Please check the colour.', fieldErrors: { name: `This product already has the colour ${colour.name}.` } }
    }
    if (colours.length >= 12) return refused('A product can have up to 12 colours.')
    let sizes: { size: string; sort: number; sizeHidden?: boolean }[] = await sizesOf(tx, product.id)
    if (!sizes.length) {
      if (!colour.sizes?.length) return { ok: false as const, message: 'Please check the sizes.', fieldErrors: { sizes: 'Enter the sizes, separated by commas, for example S, M, L, XL, XXL, 3XL.' } }
      sizes = colour.sizes.map((size, sort) => ({ size, sort }))
      const oneSize = oneSizeProblem(product.sizeSystem, sizes.length)
      if (oneSize) return { ok: false as const, message: 'Please check the sizes.', fieldErrors: { sizes: 'This product is sold in one size. Enter a single size, or choose Shirt sizes or T-shirt sizes under Edit details, Size and fit.' } }
    }
    if (colours.length === 1) await givePhotographsTo(tx, product.id, colours[0]!.id)
    const hidden = product.status === 'active'
    const colourId = await insertColour(tx, { id: product.id, styleCode: product.details.styleCode }, { ...colour, hidden }, colours.length, sizes, (colours.at(-1)?.sort ?? -1) + 1)
    const stock = await addOpeningStock(tx, staff, (await variantsOf(tx, colourId)).map((v) => ({ id: v.id, quantity: colour.stock?.[v.size] })))
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.colour_added', 'product', slug, { productId: product.id, colour: colour.name, hex: colour.hex, ...(stock ? { stock } : {}) })
    const later = hidden ? ' It is hidden from the shop: add its photographs, then choose Show.' : ''
    return { ok: true as const, message: `${colour.name} added in ${sizes.length === 1 ? '1 size' : `all ${sizes.length} sizes`}${inStockWords(stock)}.${later}` }
  })
}

/**
 * Changes a colour's name, its swatch and the family the colour filter lists it under. `seen` is
 * those three as the form was opened with them (`asSeen`): refused when someone has changed them
 * since. Needs products.edit.
 */
export async function updateColour(staff: Staff, slug: string, colourId: number, colour: { name: string; hex: string; family: string | null }, seen?: string): Promise<ProductResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const colours = await tx.select().from(productColours).where(eq(productColours.productId, product.id))
    const current = colours.find((c) => c.id === colourId)
    if (!current) return refused('This colour could not be found. Please reload the page.')
    if (current.name === colour.name && current.hex === colour.hex && current.family === colour.family) return { ok: true as const, message: 'No changes to save.' }
    if (seen !== undefined && seen !== asSeen(current.name, current.hex, current.family)) {
      return changedSince(tx, staff, product.id, and(eq(staffActions.action, 'product.colour_changed'), sql`${staffActions.detail}->'to'->>'name' = ${current.name}`)!)
    }
    if (colours.some((c) => c.id !== colourId && c.name.toLowerCase() === colour.name.toLowerCase())) {
      return { ok: false as const, message: 'Please check the colour.', fieldErrors: { name: `This product already has the colour ${colour.name}.` } }
    }
    await tx.update(productColours).set({ name: colour.name, hex: colour.hex, family: colour.family }).where(eq(productColours.id, colourId))
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.colour_changed', 'product', slug, {
      productId: product.id,
      from: { name: current.name, hex: current.hex, family: current.family },
      to: { name: colour.name, hex: colour.hex, family: colour.family },
    })
    return { ok: true as const, message: current.name === colour.name ? `${colour.name} saved.` : `${current.name} renamed to ${colour.name}.` }
  })
}

/** Moves a colour one place earlier or later (the first colour is the one shown first). Needs products.edit. */
export async function moveColour(staff: Staff, slug: string, colourId: number, direction: 'up' | 'down'): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const colours = await tx.select().from(productColours).where(eq(productColours.productId, product.id)).orderBy(asc(productColours.sort), asc(productColours.id))
    const index = colours.findIndex((c) => c.id === colourId)
    if (index < 0) return refused('This colour could not be found. Please reload the page.')
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= colours.length) return { ok: true as const, message: `${colours[index]!.name} is already ${direction === 'up' ? 'first' : 'last'}.` }
    const order = [...colours]
    ;[order[index], order[target]] = [order[target]!, order[index]!]
    for (const [sort, colour] of order.entries()) await tx.update(productColours).set({ sort }).where(eq(productColours.id, colour.id))
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.colours_reordered', 'product', slug, { productId: product.id, order: order.map((c) => c.name) })
    return { ok: true as const, message: `${colours[index]!.name} moved to position ${target + 1} of ${colours.length}.` }
  })
}

async function sizesOf(tx: Tx, productId: number): Promise<{ size: string; sort: number; sizeHidden: boolean }[]> {
  const rows = await tx.select({ size: variants.size, sort: sql<number>`min(${variants.sort})::int`, sizeHidden: sql<boolean>`bool_and(${variants.sizeHidden})` }).from(variants).where(eq(variants.productId, productId)).groupBy(variants.size)
  return rows.sort((a, b) => a.sort - b.sort)
}

/** Adds a size to every colour, after the others, with the stock typed for each. Needs products.edit. */
export async function addSize(staff: Staff, slug: string, size: string, stock: OpeningStock = {}): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const sizes = await sizesOf(tx, product.id)
    if (sizes.some((s) => s.size.toLowerCase() === size.toLowerCase())) return { ok: false as const, message: 'Please check the size.', fieldErrors: { size: `This product already has size ${size}.` } }
    if (sizes.length >= 12) return refused('A product can have up to 12 sizes.')
    if (sizes.length && product.sizeSystem === 'one-size') return refused('This product is sold in one size. To add more, first choose another size system under Edit details, Size and fit.')
    const colours = await tx.select().from(productColours).where(eq(productColours.productId, product.id)).orderBy(asc(productColours.sort), asc(productColours.id))
    if (!colours.length) return refused('Add a colour before adding sizes.')
    const sort = (sizes.at(-1)?.sort ?? -1) + 1
    const skus = await uniqueSkus(
      tx,
      colours.map((_, index) => skuFor(product.details.styleCode, index, size)),
    )
    const added = await tx
      .insert(variants)
      .values(colours.map((c, index) => ({ productId: product.id, colourId: c.id, size, sku: skus[index]!, stock: 0, sort })))
      .returning({ id: variants.id, colourId: variants.colourId })
    const total = await addOpeningStock(tx, staff, added.map((v) => ({ id: v.id, quantity: stock[String(v.colourId)] })))
    await touch(tx, product.id)
    await recordAction(tx, staff, 'variant.created', 'product', slug, { productId: product.id, size, colours: colours.length, ...(total ? { stock: total } : {}) })
    return { ok: true as const, message: `Size ${size} added${colours.length > 1 ? ` in all ${colours.length} colours` : ''}${inStockWords(total)}.` }
  })
}

/**
 * Renames a size in every colour (its stock, history and Notify me requests stay with it), in
 * wishlists that keep it, in exchanges whose new size is still to be handed over or sent, and in the
 * measurements and the model's size. Orders keep the size they were placed with. Needs products.edit.
 */
export async function renameSize(staff: Staff, slug: string, from: string, to: string): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    if (from === to) return { ok: true as const, message: 'No changes to save.' }
    const sizes = await sizesOf(tx, product.id)
    if (!sizes.some((s) => s.size === from)) return refused('This size could not be found. Please reload the page.')
    if (sizes.some((s) => s.size !== from && s.size.toLowerCase() === to.toLowerCase())) return { ok: false as const, message: 'Please check the size.', fieldErrors: { size: `This product already has size ${to}.` } }
    await tx.update(variants).set({ size: to }).where(and(eq(variants.productId, product.id), eq(variants.size, from)))
    // A wishlist keeps the size a customer chose; it would otherwise name a size the product no longer has.
    await tx.update(wishlistItems).set({ size: to }).where(and(eq(wishlistItems.productId, product.id), eq(wishlistItems.size, from)))
    // So does an exchange until its new size has left the shop: it is looked for in stock by its name.
    await tx
      .update(returnLines)
      .set({ exchangeSize: to })
      .where(
        and(
          eq(returnLines.exchangeSize, from),
          inArray(returnLines.orderLineId, tx.select({ id: orderLines.id }).from(orderLines).where(eq(orderLines.productId, product.id))),
          inArray(returnLines.returnId, tx.select({ id: returns.id }).from(returns).where(newSizeToCome)),
        ),
      )
    const details: ProductDetails = { ...product.details }
    if (details.measurements) {
      details.measurements = details.measurements.map((m) => {
        const bySize: Record<string, number> = {}
        for (const [size, value] of Object.entries(m.bySize)) bySize[size === from ? to : size] = value
        return { ...m, bySize }
      })
    }
    if (details.model?.size === from) details.model = { ...details.model, size: to }
    // The details form names every size: one opened before this is refused rather than bringing the old name back.
    await tx
      .update(products)
      .set({ details, version: product.version + 1 })
      .where(eq(products.id, product.id))
    await recordAction(tx, staff, 'variant.updated', 'product', slug, { productId: product.id, size: { from, to } })
    return { ok: true as const, message: `Size ${from} renamed to ${to}.` }
  })
}

/** Moves a size one place earlier or later in every colour. Needs products.edit. */
export async function moveSize(staff: Staff, slug: string, size: string, direction: 'up' | 'down'): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const sizes = await sizesOf(tx, product.id)
    const index = sizes.findIndex((s) => s.size === size)
    if (index < 0) return refused('This size could not be found. Please reload the page.')
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= sizes.length) return { ok: true as const, message: `Size ${size} is already ${direction === 'up' ? 'first' : 'last'}.` }
    const order = sizes.map((s) => s.size)
    ;[order[index], order[target]] = [order[target]!, order[index]!]
    for (const [sort, name] of order.entries()) {
      await tx.update(variants).set({ sort }).where(and(eq(variants.productId, product.id), eq(variants.size, name)))
    }
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.sizes_reordered', 'product', slug, { productId: product.id, order })
    return { ok: true as const, message: `Size ${size} moved to position ${target + 1} of ${sizes.length}.` }
  })
}

/** A colour, a size in every colour, or one colour in one size. */
export type OfferedPart = { colourId: number } | { size: string } | { variantId: number }

/** Refuses (and undoes) a change that would leave a published product with nothing to show or to buy. */
async function keepOnShow(tx: Tx, product: { id: number; name: string; status: ProductStatus }) {
  if (product.status !== 'active') return
  const { hasMainImage, sizes } = await offeredNow(tx, product.id)
  if (!sizes.length) throw new Refusal(refused(`${product.name} is published and needs at least one colour and size in the shop. Unpublish the product instead.`))
  if (!hasMainImage) throw new Refusal(refused(`${product.name} is published and needs a main photograph of a colour in the shop. Add one to another colour first.`))
}

/**
 * Shows or hides a colour, a size in every colour, or one colour in one size (../off-shop.ts). Hidden,
 * it is nowhere in the shop and stays in the office with its stock, for orders and history; shown
 * again, customers waiting for a size in stock are notified. Needs products.edit.
 */
export async function setOffered(staff: Staff, slug: string, part: OfferedPart, offered: boolean): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return transact(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const rows = await tx
      .select({ id: variants.id, size: variants.size, stock: variants.stock, colourId: productColours.id, colour: productColours.name })
      .from(variants)
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
      .where(eq(variants.productId, product.id))
    const own = rows.filter((v) => ('colourId' in part ? v.colourId === part.colourId : 'size' in part ? v.size === part.size : v.id === part.variantId))
    if (!own.length) return refused('This colour or size could not be found. Please reload the page.')
    const ids = own.map((v) => v.id)
    const hidden = !offered
    if ('colourId' in part) await tx.update(productColours).set({ hidden }).where(eq(productColours.id, part.colourId))
    else await tx.update(variants).set('size' in part ? { sizeHidden: hidden } : { hidden }).where(inArray(variants.id, ids))
    await keepOnShow(tx, product)
    const notified = offered ? await notifyBackInStock(tx, own.filter((v) => v.stock > 0).map((v) => v.id)) : 0
    const { colour, size } = own[0]!
    const name = 'colourId' in part ? colour : 'size' in part ? `Size ${size}` : `${colour}, size ${size}`
    await touch(tx, product.id)
    await recordAction(tx, staff, offered ? 'product.part_shown' : 'product.part_hidden', 'product', slug, { productId: product.id, part: name, ...(notified ? { notified } : {}) })
    const told = notified ? ` ${queuedMessages(notified)} to say it is in stock.` : ''
    const message =
      product.status === 'active'
        ? `${name} is now ${offered ? 'shown in' : 'hidden from'} the shop.${told}`
        : `${name} will ${offered ? 'be shown in the shop' : 'stay hidden'} when the product is published.`
    return { ok: true as const, message }
  })
}

/**
 * Deletes a colour (with its photographs) or a size in every colour, when none of its pieces was
 * ever sold and none is in stock: a mistake, or something never made. Anything else is hidden
 * instead, and kept for its orders. Needs products.edit.
 */
export async function deletePart(staff: Staff, slug: string, part: { colourId: number } | { size: string }): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return transact(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const rows = await tx
      .select({ id: variants.id, size: variants.size, stock: variants.stock, sold: variantSold, colourId: productColours.id, colour: productColours.name })
      .from(variants)
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
      .where(eq(variants.productId, product.id))
      .for('update', { of: variants })
    const own = rows.filter((v) => ('colourId' in part ? v.colourId === part.colourId : v.size === part.size))
    if (!own.length) return refused('This colour or size could not be found. Please reload the page.')
    const name = 'colourId' in part ? own[0]!.colour : `Size ${part.size}`
    if (own.length === rows.length) return refused(`${name} is the only ${'colourId' in part ? 'colour' : 'size'} of this product, so it cannot be deleted.`)
    if (own.some((v) => v.sold || v.stock > 0)) return refused(`${name} has been sold or is in stock, so it cannot be deleted. Hide it instead.`)
    if ('colourId' in part) {
      await tx.delete(productImages).where(eq(productImages.colourId, part.colourId))
      await tx.delete(productColours).where(eq(productColours.id, part.colourId))
    } else {
      if (product.details.model?.size === part.size) return refused(`The model wears size ${part.size}. Choose another size under Edit details, Size and fit, first.`)
      const measurements = product.details.measurements?.flatMap((m) => {
        const kept = Object.entries(m.bySize).filter(([size]) => size !== part.size)
        return kept.length ? [{ ...m, bySize: Object.fromEntries(kept) }] : []
      })
      await tx.delete(variants).where(inArray(variants.id, own.map((v) => v.id)))
      await tx
        .update(products)
        .set({ details: measurements ? { ...product.details, measurements } : product.details, version: product.version + 1 })
        .where(eq(products.id, product.id))
    }
    await keepOnShow(tx, product)
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.part_deleted', 'product', slug, { productId: product.id, part: name, sizes: titlesKept(product.name, own, rows) })
    return { ok: true as const, message: `${name} deleted.` }
  })
}

/** Changes one size's SKU (unique across the shop). Needs products.edit. */
export async function updateSku(staff: Staff, slug: string, variantId: number, sku: string): Promise<AdminResult> {
  const refusal = denied(staff, 'products.edit')
  if (refusal) return refusal
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const [variant] = await tx.select().from(variants).where(and(eq(variants.id, variantId), eq(variants.productId, product.id)))
    if (!variant) return refused('This size could not be found. Please reload the page.')
    if (variant.sku === sku) return { ok: true as const, message: 'No changes to save.' }
    const [taken] = await tx.select({ id: variants.id }).from(variants).where(and(eq(variants.sku, sku), ne(variants.id, variantId)))
    if (taken) return { ok: false as const, message: 'Please check the SKU.', fieldErrors: { sku: `SKU ${sku} is already in use. Please enter another.` } }
    await tx.update(variants).set({ sku }).where(eq(variants.id, variantId))
    await recordAction(tx, staff, 'variant.updated', 'variant', variantId, { productId: product.id, sku: { from: variant.sku, to: sku } })
    return { ok: true as const, message: `SKU for size ${variant.size} changed to ${sku}.` }
  })
}

/** Marks the product as changed (its updated time), for the list's "Last updated". */
async function touch(tx: Tx, productId: number) {
  await tx.update(products).set({ updatedAt: new Date() }).where(eq(products.id, productId))
}

/** For tests and checks: the product's id by its address. */
export async function productIdOf(slug: string): Promise<number | null> {
  const [row] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug))
  return row?.id ?? null
}

