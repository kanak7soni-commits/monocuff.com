import 'server-only'

import { and, asc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm'
import { likePattern } from '@/lib/admin-orders'
import type { GstRule } from '@/lib/gst'
import type { Paise } from '@/lib/money'
import { leadPhotographs } from '@/lib/product-photos'
import { itemReturns } from '@/lib/return-terms'
import { packedSizeLabel, sizeLabel } from '@/lib/size-chart'
import { asSizeSystem } from '@/lib/sizes'
import { sellableWhere } from '../catalog'
import { db, type Tx } from '../db/client'
import { categories, productColours, productImages, products, variants } from '../db/schema'
import { variantOffered } from '../off-shop'
import { settleSales } from '../sale-dates'
import { getSettings, getSizeCharts } from '../site'
import { getShopScope } from '../site/sides'

/*
 * The sizes staff put into an order in the office (New order, Change size), read live as the bag reads
 * them: what an order line keeps of each, its price and stock, and whether it is on sale now. A sale
 * set to start or end by now does so first (settleSales); officeItems is read inside a transaction, so
 * its callers settle before they open one.
 */

export interface OfficeItem {
  variantId: number
  productId: number
  productSlug: string
  categoryId: number
  name: string
  fabricLine: string
  colourId: number
  colourName: string
  size: string
  sizeLabel: string
  sku: string
  stock: number
  price: Paise
  /** In the sale: some offers leave sale items out. */
  onSale: boolean
  gstRule: GstRule
  hsn: string
  /** Sold as not returnable, or for exchange only, now (src/lib/return-terms.ts, itemReturns). */
  noReturns: boolean
  exchangeOnly: boolean
  image: { src: string; alt: string }
  /** On sale in the shop now: its product, category, colour and size are all shown. */
  sellable: boolean
}

async function readItems(reader: Tx | typeof db, where: SQL | undefined): Promise<OfficeItem[]> {
  const [scope, charts, { policies }] = await Promise.all([getShopScope(), getSizeCharts(), getSettings()])
  const rows = await reader
    .select({
      variant: variants,
      product: products,
      colour: productColours,
      sellable: sql<boolean>`(${sellableWhere(scope)} and ${variantOffered})`,
      sizeCount: sql<number>`(select count(distinct s.size) from ${variants} s where s.product_id = ${products}.${sql.identifier('id')})::int`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(where)
    .orderBy(asc(products.name), asc(productColours.sort), asc(variants.sort))
  const productIds = [...new Set(rows.map((r) => r.product.id))]
  const images = productIds.length
    ? await reader
        .select()
        .from(productImages)
        .where(and(inArray(productImages.productId, productIds), eq(productImages.role, 'main')))
    : []
  return rows.map(({ variant, product, colour, sellable, sizeCount }) => {
    const onSale = product.priorPrice !== null
    const terms = itemReturns({ details: product.details, onSale }, policies)
    const main = leadPhotographs(
      images.filter((i) => i.productId === product.id),
      [],
      colour.id,
    ).main
    return {
      variantId: variant.id,
      productId: product.id,
      productSlug: product.slug,
      categoryId: product.categoryId,
      name: product.name,
      fabricLine: product.fabricLine,
      colourId: colour.id,
      colourName: colour.name,
      size: variant.size,
      sizeLabel: packedSizeLabel(sizeLabel(asSizeSystem(product.sizeSystem, sizeCount), variant.size, charts), product.details.piecesInPack),
      sku: variant.sku,
      stock: variant.stock,
      price: product.price,
      onSale,
      gstRule: product.gstRule,
      hsn: product.hsn,
      noReturns: terms.noReturns ?? false,
      exchangeOnly: terms.exchangeOnly ?? false,
      image: main ? { src: main.src, alt: main.alt } : { src: '/images/products/placeholders/shirt.svg', alt: product.name },
      sellable: Boolean(sellable),
    }
  })
}

/** These sizes, by id: those the catalogue no longer has are left out. */
export async function officeItems(ids: readonly number[], reader: Tx | typeof db = db): Promise<Map<number, OfficeItem>> {
  if (!ids.length) return new Map()
  const rows = await readItems(reader, inArray(variants.id, [...ids]))
  return new Map(rows.map((r) => [r.variantId, r]))
}

/** Every size on sale of the same product and colour, in their order. */
export async function otherSizes(item: { productId: number; colourId: number }): Promise<OfficeItem[]> {
  await settleSales()
  const rows = await readItems(db, and(eq(variants.productId, item.productId), eq(variants.colourId, item.colourId)))
  return rows.filter((r) => r.sellable)
}

/** What the New order search finds, and whether more matches than it shows. */
export interface ItemsFound {
  items: OfficeItem[]
  more: boolean
}

/** The sizes on sale whose product, colour or SKU matches what staff type, for the New order search: up to `limit` colours of products, each with all its sizes. */
export async function searchItems(typed: string, limit = 8): Promise<ItemsFound> {
  const words = typed.trim().split(/\s+/).filter(Boolean).slice(0, 6)
  if (!words.length) return { items: [], more: false }
  await settleSales()
  const matches = words.map((word) => {
    const pattern = likePattern(word)
    return or(ilike(products.name, pattern), ilike(products.fabricLine, pattern), ilike(productColours.name, pattern), ilike(variants.sku, pattern))!
  })
  const rows = (await readItems(db, and(eq(products.status, 'active'), ...matches))).filter((r) => r.sellable)
  const found = [...new Set(rows.map((r) => `${r.productId}:${r.colourId}`))]
  // Every size of each product and colour found, so an SKU search still offers the other sizes.
  const groups = await Promise.all(found.slice(0, limit).map((key) => otherSizes({ productId: Number(key.split(':')[0]), colourId: Number(key.split(':')[1]) })))
  return { items: groups.flat(), more: found.length > limit }
}
