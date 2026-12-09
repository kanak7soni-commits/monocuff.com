import 'server-only'

import { and, asc, eq, ilike, inArray, or } from 'drizzle-orm'
import type { Paise } from '@/lib/money'
import { db } from '../../db/client'
import { productImages, products } from '../../db/schema'

/**
 * Products for the office's product picker (a home page's look, the gifts, "Shop the story", a
 * shop-the-look row): the products in the shop, found by name, fabric or address, with their main
 * photograph. Only products in the shop can be chosen (the copy checks refuse others).
 */

export interface PickedProduct {
  slug: string
  name: string
  fabricLine: string
  price: Paise
  side: 'women' | 'men' | 'unisex'
  /** The main photograph, for the list (null when it has none). */
  image: { src: string; width: number; height: number; alt: string } | null
  inShop: boolean
}

async function withImages(rows: { id: number; slug: string; name: string; fabricLine: string; price: number; side: 'women' | 'men' | 'unisex'; status: string }[]): Promise<PickedProduct[]> {
  if (!rows.length) return []
  const images = await db
    .select({ productId: productImages.productId, src: productImages.src, width: productImages.width, height: productImages.height, alt: productImages.alt })
    .from(productImages)
    .where(and(inArray(productImages.productId, rows.map((r) => r.id)), eq(productImages.role, 'main')))
  const main = new Map(images.map((i) => [i.productId, i]))
  return rows.map((r) => {
    const image = main.get(r.id)
    return {
      slug: r.slug,
      name: r.name,
      fabricLine: r.fabricLine,
      price: r.price as Paise,
      side: r.side,
      image: image ? { src: image.src, width: image.width, height: image.height, alt: image.alt } : null,
      inShop: r.status === 'active',
    }
  })
}

const columns = { id: products.id, slug: products.slug, name: products.name, fabricLine: products.fabricLine, price: products.price, side: products.side, status: products.status }

/** Products in the shop whose name, fabric or address matches `q` (the first 20 by name when empty). */
export async function searchShopProducts(q: string): Promise<PickedProduct[]> {
  const term = q.trim()
  const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
  const rows = await db
    .select(columns)
    .from(products)
    .where(and(eq(products.status, 'active'), term ? or(ilike(products.name, like), ilike(products.fabricLine, like), ilike(products.slug, like)) : undefined))
    .orderBy(asc(products.name))
    .limit(20)
  return withImages(rows)
}

/** The products chosen in a document, in the order given (any no longer in the shop marked so). */
export async function pickedProducts(slugs: readonly string[]): Promise<PickedProduct[]> {
  if (!slugs.length) return []
  const rows = await db.select(columns).from(products).where(inArray(products.slug, [...new Set(slugs)]))
  const found = new Map((await withImages(rows)).map((p) => [p.slug, p]))
  return slugs.flatMap((slug) => {
    const product = found.get(slug)
    return product ? [product] : []
  })
}
