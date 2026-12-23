import 'server-only'

import { and, asc, desc, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm'
import type { Paise } from '@/lib/money'
import { db } from '../../db/client'
import { categories, productImages, products } from '../../db/schema'
import { photographOffered } from '../../off-shop'
import { settleSales } from '../../sale-dates'

/**
 * Products for the office's product picker (a home page's look, the gifts, "Shop the story", a
 * shop-the-look row): the published products and the drafts, found by name, fabric or address, with
 * their main photograph. A draft, or a product whose category is hidden, can be chosen ready for when
 * it is shown, and is marked so (`inShop`, `hiddenWith`); the shop leaves it out meanwhile.
 */

export interface PickedProduct {
  /** Its number; absent for one that is gone from the catalogue, which a document still names by its address. */
  id?: number
  slug: string
  name: string
  fabricLine: string
  price: Paise
  /** The "was" price shown with it; null while no reduction is announced. */
  priorPrice?: Paise | null
  /** The badge on its card, in the owner's words. */
  badge?: string | null
  side: 'women' | 'men' | 'unisex'
  /** The main photograph, for the list (null when it has none). */
  image: { src: string; width: number; height: number; alt: string } | null
  /** Published: a draft or archived product shows nowhere on the shop. */
  inShop: boolean
  /** The name of its category while that is hidden from the shop, and the product with it; null while it is shown. */
  hiddenWith: string | null
  /** False for one a page knows only by its address (src/ui/admin/ProductPicker/named.ts): its price is not known. */
  known?: false
}

async function withImages(rows: { id: number; slug: string; name: string; fabricLine: string; price: number; priorPrice: number | null; label: string | null; side: 'women' | 'men' | 'unisex'; status: string; category: string; categoryHidden: boolean }[]): Promise<PickedProduct[]> {
  if (!rows.length) return []
  const images = await db
    .select({ productId: productImages.productId, src: productImages.src, width: productImages.width, height: productImages.height, alt: productImages.alt })
    .from(productImages)
    .where(and(inArray(productImages.productId, rows.map((r) => r.id)), eq(productImages.role, 'main'), photographOffered))
    // The first colour's main photograph, the one the shop shows for the product: reversed, so it is the one kept.
    .orderBy(desc(productImages.sort), desc(productImages.id))
  const main = new Map(images.map((i) => [i.productId, i]))
  return rows.map((r) => {
    const image = main.get(r.id)
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      fabricLine: r.fabricLine,
      price: r.price as Paise,
      priorPrice: r.priorPrice as Paise | null,
      badge: r.label,
      side: r.side,
      image: image ? { src: image.src, width: image.width, height: image.height, alt: image.alt } : null,
      inShop: r.status === 'active',
      hiddenWith: r.categoryHidden ? r.category : null,
    }
  })
}

const columns = { id: products.id, slug: products.slug, name: products.name, fabricLine: products.fabricLine, price: products.price, priorPrice: products.priorPrice, label: products.label, side: products.side, status: products.status, category: categories.name, categoryHidden: categories.hidden }

/** Products found at a time. */
const FOUND = 20

/**
 * Published products, then drafts, whose name, fabric or address matches `q` (all of them when
 * empty), by name: twenty from place `from`, with how many there are.
 */
export async function searchShopProducts(q: string, from = 0): Promise<{ products: PickedProduct[]; total: number }> {
  await settleSales()
  const term = q.trim()
  const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
  const matching = and(ne(products.status, 'archived'), term ? or(ilike(products.name, like), ilike(products.fabricLine, like), ilike(products.slug, like)) : undefined)
  const [rows, total] = await Promise.all([
    db
      .select(columns)
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(matching)
      .orderBy(asc(sql`${products.status} <> 'active'`), asc(products.name), asc(products.id))
      .limit(FOUND)
      .offset(from),
    db.$count(products, matching),
  ])
  return { products: await withImages(rows), total }
}

/** The products chosen in a document, in the order given (any no longer in the shop marked so). */
export async function pickedProducts(slugs: readonly string[]): Promise<PickedProduct[]> {
  return inOrder(slugs, inArray(products.slug, [...new Set(slugs)]), (product) => product.slug)
}

/** The products a discount covers one by one, in the order given; one removed or archived since is left out. */
export async function pickedProductsById(ids: readonly number[]): Promise<PickedProduct[]> {
  return inOrder(ids, and(inArray(products.id, [...new Set(ids)]), ne(products.status, 'archived')), (product) => product.id)
}

async function inOrder<Key>(keys: readonly Key[], which: SQL | undefined, keyOf: (product: PickedProduct) => Key | undefined): Promise<PickedProduct[]> {
  if (!keys.length) return []
  await settleSales()
  const rows = await db.select(columns).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(which)
  const found = new Map((await withImages(rows)).map((product) => [keyOf(product), product]))
  return keys.flatMap((key) => found.get(key) ?? [])
}
