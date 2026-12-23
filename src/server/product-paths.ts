import 'server-only'

import { and, eq } from 'drizzle-orm'
import type { ProductSide } from '@/lib/sides'
import { db } from './db/client'
import { products } from './db/schema'
import { categoryShown } from './off-shop'

/** A product's address (its slug) with the side it belongs to. */
export interface ProductPath {
  slug: string
  side: ProductSide
}

/**
 * The product addresses the shop answers to (/products/the-oxford-shirt…): every active product in a
 * category shown on the shop (STITCHFORD.md §4.6), each with its side, whatever the sides open, so
 * src/proxy.ts can tell a product of a side that is off from an unknown, archived or hidden one.
 * Read straight from the database, without 'use cache', because src/proxy.ts calls it before any
 * page renders: by the time a product page could call notFound(), its prerendered shell (header,
 * breadcrumb space, buy box frame) has already gone out with a 200.
 */
export async function readProductPaths(): Promise<ProductPath[]> {
  return db
    .select({ slug: products.slug, side: products.side })
    .from(products)
    .where(and(eq(products.status, 'active'), categoryShown))
}

/** The addresses of every active product in a category shown (readProductPaths without the sides). */
export async function readProductSlugs(): Promise<string[]> {
  return (await readProductPaths()).map((row) => row.slug)
}
