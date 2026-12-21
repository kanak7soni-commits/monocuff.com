import 'server-only'

import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Paise } from '@/lib/money'
import { reductionAfterChange, reductionOnPublish, type OfferedPrice, type PriceState, type Reduction } from '@/lib/prior-price'
import type { db, Tx } from './db/client'
import { productPrices, products } from './db/schema'

/*
 * The record of the prices each shirt was offered at, and the "was" price worked out from it
 * (E-Commerce Rules 2020, rule 4(13) as amended in 2026; the rule itself is src/lib/prior-price.ts).
 *
 * These functions are the only way a product's price, its sale price or its place in the shop
 * changes: each writes the product and its record together, in the caller's transaction, with the
 * product's row locked by the caller, so the record can never miss a price. A draft or archived
 * product is not offered, so it has no open period; a product in the shop has exactly one, at the
 * price customers pay now and with the "was" price shown beside it.
 */

type Database = typeof db | Tx

/** What a product's row says about its price, as the caller read it under the lock. */
export type PricedProduct = Pick<typeof products.$inferSelect, 'id' | 'status' | 'price' | 'compareAtPrice' | 'priorPrice' | 'reducedSince'>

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
export function priceStateOf(product: Omit<PricedProduct, 'id' | 'status'>): PriceState {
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
 * reduction it may announce. While the product is in the shop, its record closes the last price and
 * opens the new one; out of the shop nothing was offered, so nothing is recorded, and the reduction
 * is judged when it goes back in (recordPublished). Answers with the reduction announced now.
 */
export async function recordPrice(tx: Tx, product: PricedProduct, stored: { price: Paise; compareAtPrice: Paise | null }): Promise<Reduction | null> {
  const history = await recordedPrices(tx, product.id)
  const at = momentAfter(history)
  const offered = product.status === 'active'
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

/** Puts a product in the shop at its stored price: judges its reduction and opens its period. */
export async function recordPublished(tx: Tx, product: PricedProduct): Promise<Reduction | null> {
  const history = await recordedPrices(tx, product.id)
  const at = momentAfter(history)
  const reduction = reductionOnPublish(priceStateOf(product), history, at)
  await tx
    .update(products)
    .set({ status: 'active', priorPrice: reduction?.priorPrice ?? null, reducedSince: reduction?.since ?? null })
    .where(eq(products.id, product.id))
  // None is open while a product is out of the shop; closing first keeps to one open period whatever the row said.
  await closePeriod(tx, product.id, at)
  await openPeriod(tx, product.id, product.price, reduction?.priorPrice ?? null, at)
  return reduction
}

/** Takes a product out of the shop (a draft again, or archived): its period ends. Its price and reduction stay with it. */
export async function recordWithdrawn(tx: Tx, product: PricedProduct, status: 'draft' | 'archived') {
  const history = await recordedPrices(tx, product.id)
  await tx.update(products).set({ status }).where(eq(products.id, product.id))
  await closePeriod(tx, product.id, momentAfter(history))
}
