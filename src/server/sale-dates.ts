import 'server-only'

import { asc, eq, sql } from 'drizzle-orm'
import { cacheLife } from 'next/cache'
import { storedPrices } from '@/lib/admin-products'
import { db, type Tx } from './db/client'
import { products } from './db/schema'
import { recordPrice } from './price-history'

/*
 * Sales that start or end by themselves (Catalogue, Products, Set a sale). A product keeps the
 * price of a sale to come, when it starts and when a sale ends (products.next_sale_price,
 * sale_starts_at, sale_ends_at). No job runs at that moment: whoever reads a price next settles it
 * first (`settleSales`), and the change is written at the moment that was set, through the one
 * record of prices (./price-history.ts), so the "was" price is judged as if it had been saved then.
 *
 * Read prices like this: the shop's cached reads call `priceLife` (it settles, then keeps the
 * result no longer than the next start or end); a read at request time calls `settleSales` first;
 * a transaction that changes a product's price or its place in the shop settles the row it locked
 * (`settleProduct`).
 */

type ProductRow = typeof products.$inferSelect

const nextMoment = sql<Date | null>`least(${products.saleStartsAt}, ${products.saleEndsAt})`.mapWith(products.saleStartsAt)

const isDue = (moment: Date | null, now: Date) => moment !== null && moment <= now

/** Applies the start and the end of a sale that have passed to a product locked by the caller; answers with the row as it is then. */
export async function settleProduct(tx: Tx, product: ProductRow, now = new Date()): Promise<ProductRow> {
  let row = product
  if (isDue(row.saleStartsAt, now) && row.nextSalePrice !== null) {
    const { nextSalePrice, saleStartsAt, saleEndsAt } = row
    await tx.update(products).set({ nextSalePrice: null, saleStartsAt: null, saleEndsAt: null }).where(eq(products.id, row.id))
    await recordPrice(tx, row, storedPrices(row.compareAtPrice ?? row.price, nextSalePrice), saleStartsAt!)
    ;[row] = (await tx.update(products).set({ saleEndsAt }).where(eq(products.id, row.id)).returning()) as [ProductRow]
  }
  if (row.saleStartsAt === null && isDue(row.saleEndsAt, now)) {
    const endedAt = row.saleEndsAt!
    await tx.update(products).set({ saleEndsAt: null }).where(eq(products.id, row.id))
    await recordPrice(tx, row, storedPrices(row.compareAtPrice ?? row.price, null), endedAt)
    ;[row] = (await tx.select().from(products).where(eq(products.id, row.id))) as [ProductRow]
  }
  return row
}

/** Settles every sale whose start or end has passed. Answers with the next moment a price changes by itself, or null. */
export async function settleSales(now = new Date()): Promise<Date | null> {
  const planned = await db.select({ id: products.id, at: nextMoment }).from(products).where(sql`${nextMoment} is not null`).orderBy(asc(nextMoment))
  const due = planned.filter((product) => isDue(product.at, now))
  if (!due.length) return planned[0]?.at ?? null
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const [product] = await tx.select().from(products).where(eq(products.id, id)).for('update')
      if (product) await settleProduct(tx, product, now)
    })
  }
  return settleSales(now)
}

/** Next.js's own profiles (node_modules/next/dist/docs, cacheLife), in seconds. */
const PROFILES = {
  minutes: { stale: 300, revalidate: 60, expire: 3_600 },
  hours: { stale: 300, revalidate: 3_600, expire: 86_400 },
} as const

/** Below this a page can no longer hold a cached read, so the last minutes before a sale starts or ends may show for up to five more; the bag and checkout always follow the clock. */
const SHORTEST = 300

/** A cache life of `profile` that ends at `moment` when that comes sooner. */
export function lifeUntil(profile: keyof typeof PROFILES, moment: Date | null, now = new Date()): { stale: number; revalidate: number; expire: number } {
  const life = PROFILES[profile]
  if (!moment) return life
  const expire = Math.min(life.expire, Math.max(SHORTEST, Math.ceil((moment.getTime() - now.getTime()) / 1000)))
  return { ...life, revalidate: Math.min(life.revalidate, expire - 1), expire }
}

/** Inside a `'use cache'` function that reads prices: settles the sales due, and keeps the result until the next one starts or ends at the latest. */
export async function priceLife(profile: keyof typeof PROFILES): Promise<void> {
  cacheLife(lifeUntil(profile, await settleSales()))
}
