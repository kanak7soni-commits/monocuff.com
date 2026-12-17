import 'server-only'

import { eq } from 'drizzle-orm'
import type { ProductSide } from '@/lib/sides'
import { db } from './db/client'
import { products } from './db/schema'

/** A product's address (its slug) with the side it belongs to. */
export interface ProductPath {
  slug: string
  side: ProductSide
}

/**
 * The product addresses the shop answers to (/products/the-oxford-shirt…): every active product, each
 * with its side, whatever the sides open, so src/proxy.ts can tell a product of a side that is off
 * (the closed-side page, spec/SIDES.md §18.2) from an unknown or archived one (the ordinary 404).
 * Read straight from the database, without 'use cache', because src/proxy.ts calls it before any
 * page renders: by the time a product page could call notFound(), its prerendered shell (header,
 * breadcrumb space, buy box frame) has already gone out with a 200.
 */
export async function readProductPaths(): Promise<ProductPath[]> {
  return db.select({ slug: products.slug, side: products.side }).from(products).where(eq(products.status, 'active'))
}

/** The addresses of every active product (readProductPaths without the sides). */
export async function readProductSlugs(): Promise<string[]> {
  return (await readProductPaths()).map((row) => row.slug)
}
