import 'server-only'

import { eq } from 'drizzle-orm'
import { db } from './db/client'
import { products } from './db/schema'

/**
 * The product addresses the shop answers to (/products/the-ink-coat…): every product on sale.
 * Read straight from the database, without 'use cache', because src/proxy.ts calls it before any
 * page renders, to answer an unknown product with a real 404. By the time a product page could
 * call notFound(), its prerendered shell (header, breadcrumb space, buy box frame) has already
 * gone out with a 200.
 */
export async function readProductSlugs(): Promise<string[]> {
  const rows = await db.select({ slug: products.slug }).from(products).where(eq(products.status, 'active'))
  return rows.map((r) => r.slug)
}
