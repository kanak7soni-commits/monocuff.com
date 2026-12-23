import 'server-only'

import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Paise } from '@/lib/money'
import { reductionAfterChange, reductionOnPublish, type OfferedPrice, type PriceState, type Reduction } from '@/lib/prior-price'
import type { db, Tx } from './db/client'
import { categories, productPrices, products } from './db/schema'

/*
 * The record of the prices each product was offered at, and the "was" price worked out from it
 * (E-Commerce Rules 2020, rule 4(13) as amended in 2026; the rule itself is src/lib/prior-price.ts).
 *
 * These functions are the only way a product's price, its sale price or its place in the shop
 * changes: each writes the product and its record together, in the caller's transaction, with the
 * product's row locked by the caller, so the record can never miss a price. A product is offered
 * while it is active and its category is shown on the shop (STITCHFORD.md §4.6): it then has exactly
 * one open period, at the price customers pay now and with the "was" price shown beside it. A draft,
 * an archived product and an active product of a hidden category have none, so a price nobody could
 * pay never counts towards a "was" price.
 *
 * Locks: the product's row first, then its category's (`isOffered`), so publishing a product and
 * showing or hiding its category at the same moment queue instead of missing each other.
 */

type Database = typeof db | Tx

/** What a product's row says about its price, as the caller read it under the lock. */
export type PricedProduct = Pick<typeof products.$inferSelect, 'id' | 'status' | 'categoryId' | 'price' | 'compareAtPrice' | 'priorPrice' | 'reducedSince'>

/** One period of the record: the price, the "was" price shown with it, from when until when. */
export interface RecordedPrice extends OfferedPrice {
  priorPrice: Paise | null
}

/** Every price the product was offered at in the shop, oldest first. */
export async function recordedPrices(database: Database, productId: number): Promise<RecordedPrice[]> {
  return database
    .select({ price: productPrices.price, priorPrice: productPrices.priorPrice, from: productPrices.startsAt, until: productPrices.endsAt })
    .from(productPrices)
    .where(eq(productPrices.productId, productId))
    .orderBy(asc(productPrices.startsAt), asc(productPrices.id))
}

/** The price state of a product's row, as the rule reads it. */
export function priceStateOf(product: Omit<PricedProduct, 'id' | 'status' | 'categoryId'>): PriceState {
  return {
    price: product.price,
    onSale: product.compareAtPrice != null,
    reduction: product.priorPrice != null && product.reducedSince ? { priorPrice: product.priorPrice, since: product.reducedSince } : null,
  }
}

/**
 * The moment a change is recorded at: now, or the moment the last period began or ended when this
 * server's clock is behind the one that wrote it, so that periods never overlap or run backwards.
 */
function momentAfter(history: readonly RecordedPrice[], now = new Date()): Date {
  const last = history[history.length - 1]
  const latest = last ? (last.until ?? last.from).getTime() : 0
  return new Date(Math.max(now.getTime(), latest))
}

/** Whether customers can buy the product now: it is active, and its category (read under a shared lock) is shown on the shop. */
async function isOffered(tx: Tx, product: Pick<PricedProduct, 'status' | 'categoryId'>): Promise<boolean> {
  if (product.status !== 'active') return false
  const [category] = await tx.select({ hidden: categories.hidden }).from(categories).where(eq(categories.id, product.categoryId)).for('share')
  return category?.hidden === false
}

async function closePeriod(tx: Tx, productId: number, at: Date) {
  await tx
    .update(productPrices)
    .set({ endsAt: at })
    .where(and(eq(productPrices.productId, productId), isNull(productPrices.endsAt)))
}

async function openPeriod(tx: Tx, productId: number, price: Paise, priorPrice: Paise | null, at: Date) {
  await tx.insert(productPrices).values({ productId, price, priorPrice, startsAt: at })
}

/**
 * Stores a new price (what customers pay, and the regular price while a sale price is set) with the
 * reduction it may announce. While the product is on sale, its record closes the last price and
 * opens the new one; otherwise nothing was offered, so nothing is recorded, and the reduction is
 * judged when it goes back on sale (recordPublished, recordOffering). Answers with the reduction
 * announced now. `on` is the moment the change belongs to when it was set beforehand
 * (./sale-dates.ts); now otherwise.
 */
export async function recordPrice(tx: Tx, product: PricedProduct, stored: { price: Paise; compareAtPrice: Paise | null }, on?: Date): Promise<Reduction | null> {
  const history = await recordedPrices(tx, product.id)
  const at = momentAfter(history, on)
  const offered = await isOffered(tx, product)
  const reduction = reductionAfterChange(priceStateOf(product), { price: stored.price, onSale: stored.compareAtPrice != null }, history, at, offered)
  await tx
    .update(products)
    .set({ price: stored.price, compareAtPrice: stored.compareAtPrice, priorPrice: reduction?.priorPrice ?? null, reducedSince: reduction?.since ?? null })
    .where(eq(products.id, product.id))
  if (offered && (stored.price !== product.price || (reduction?.priorPrice ?? null) !== product.priorPrice)) {
    await closePeriod(tx, product.id, at)
    await openPeriod(tx, product.id, stored.price, reduction?.priorPrice ?? null, at)
  }
  return reduction
}

/**
 * Publishes a product: judges its reduction and opens its period at its stored price. In a hidden
 * category it is ready but not on sale, so nothing is judged or recorded until the category is shown
 * (recordOffering). Answers with whether it is on sale now and the reduction announced.
 */
export async function recordPublished(tx: Tx, product: PricedProduct): Promise<{ offered: boolean; reduction: Reduction | null }> {
  await tx.update(products).set({ status: 'active' }).where(eq(products.id, product.id))
  return recordOffering(tx, { ...product, status: 'active' })
}

/**
 * Makes a product's record agree with whether customers can buy it now, after its category was shown
 * or hidden, it moved to another category, or it was published. Going on sale judges its reduction
 * and opens its period; going off closes it, and its price and reduction stay with it. Does nothing
 * when the record agrees already, so it can be called after any such change.
 */
export async function recordOffering(tx: Tx, product: PricedProduct): Promise<{ offered: boolean; reduction: Reduction | null }> {
  const offered = await isOffered(tx, product)
  const history = await recordedPrices(tx, product.id)
  const open = history.some((period) => period.until === null)
  const at = momentAfter(history)
  if (offered && !open) {
    const reduction = reductionOnPublish(priceStateOf(product), history, at)
    await tx
      .update(products)
      .set({ priorPrice: reduction?.priorPrice ?? null, reducedSince: reduction?.since ?? null })
      .where(eq(products.id, product.id))
    await openPeriod(tx, product.id, product.price, reduction?.priorPrice ?? null, at)
    return { offered, reduction }
  }
  if (!offered && open) await closePeriod(tx, product.id, at)
  return { offered, reduction: priceStateOf(product).reduction }
}

/** Takes a product out of the shop (a draft again, or archived): its period ends. Its price and reduction stay with it. */
export async function recordWithdrawn(tx: Tx, product: PricedProduct, status: 'draft' | 'archived') {
  const history = await recordedPrices(tx, product.id)
  await tx.update(products).set({ status }).where(eq(products.id, product.id))
  await closePeriod(tx, product.id, momentAfter(history))
}
