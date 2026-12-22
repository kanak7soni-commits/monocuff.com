import 'server-only'

import { and, asc, count, eq, gt, inArray, isNull, ne, not, or, sql, type SQL } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import {
  CODE_PATTERN,
  decide,
  offersFor,
  refusal,
  type CodeStanding,
  type Discount,
  type DiscountDecision,
  type DiscountLine,
} from '@/lib/discounts'
import { db, type Tx } from './db/client'
import { discounts, orders, products, users } from './db/schema'

/**
 * Discount codes and offers as the shop reads them (STITCHFORD.md §6). The rules themselves are
 * src/lib/discounts.ts: this reads the terms from the database, counts how often a code was used,
 * and asks the rules which discount some lines get. The bag, checkout and the order placed all ask
 * here, so they agree; the office's Discounts section writes the rows and expires DISCOUNTS_TAG.
 */

/** Every cached read of codes and offers carries it; the office expires it with each change. */
export const DISCOUNTS_TAG = 'discounts'

type Row = typeof discounts.$inferSelect

export function discountOf(row: Row): Discount {
  return {
    id: row.id,
    kind: row.kind,
    code: row.code,
    rule: row.rule,
    goods: row.goods,
    minimumGoods: row.minimumGoods,
    firstOrderOnly: row.firstOrderOnly,
    categoryIds: row.categoryIds,
    includesSale: row.includesSale,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
  }
}

/** The offers switched on that have not ended, with those still to start. */
async function currentOffers(now: Date): Promise<Discount[]> {
  const rows = await db
    .select()
    .from(discounts)
    .where(and(eq(discounts.kind, 'offer'), discounts.active, or(isNull(discounts.endsAt), gt(discounts.endsAt, now))))
    .orderBy(asc(discounts.id))
  return rows.map(discountOf)
}

/**
 * The offers for the bag, checkout and orders. Cached until one changes in the office; each reader
 * checks the times itself (`isRunning`), so an offer starts and stops on the moment set.
 */
export async function getOffers(): Promise<Discount[]> {
  'use cache'
  cacheLife('hours')
  cacheTag(DISCOUNTS_TAG)
  return currentOffers(new Date())
}

const FIVE_MINUTES = 300
const ONE_HOUR = 3_600

/**
 * What a product page says of the offers that cover its product: "Any 2 shirts for ₹1,799". Part of
 * the page's static shell, so it is kept only until the next offer starts or stops (and at least
 * five minutes, below which a page could no longer hold it; the bag itself always follows the clock).
 */
export async function getOfferLines(productId: number): Promise<string[]> {
  'use cache'
  cacheTag('catalog', DISCOUNTS_TAG)
  const now = new Date()
  const [offers, [product]] = await Promise.all([
    currentOffers(now),
    db.select({ unitPrice: products.price, categoryId: products.categoryId, priorPrice: products.priorPrice }).from(products).where(eq(products.id, productId)),
  ])
  const moments = offers.flatMap((offer) => [offer.startsAt, offer.endsAt]).filter((moment): moment is Date => moment !== null && moment > now)
  const seconds = moments.length ? Math.ceil((Math.min(...moments.map(Number)) - now.getTime()) / 1000) : Infinity
  const expire = Math.min(24 * ONE_HOUR, Math.max(FIVE_MINUTES, seconds))
  cacheLife({ stale: FIVE_MINUTES, revalidate: Math.min(ONE_HOUR, expire - 1), expire })
  return product ? offersFor(offers, { ...product, onSale: product.priorPrice !== null }, now) : []
}

/* ───────────────────────── A code and who uses it ───────────────────────── */

/** Who is ordering: the account signed in, this browser, and the mobile number once it is given. */
export interface DiscountCustomer {
  userId: string | null
  sessionId: string | null
  mobile: string | null
}

/**
 * An order that counts as a use of its code: every one but those cancelled, and those this customer
 * has yet to pay for, which their next order replaces (`releaseUnpaidOrdersOf`, src/server/orders.ts).
 */
function counts(customer: DiscountCustomer): SQL | undefined {
  const own = [customer.userId ? eq(orders.userId, customer.userId) : undefined, customer.sessionId ? eq(orders.sessionId, customer.sessionId) : undefined].filter((c) => c !== undefined)
  return and(ne(orders.status, 'cancelled'), own.length ? not(and(eq(orders.status, 'pending_payment'), or(...own))!) : undefined)
}

/** The orders of this customer: the account's, and those with their mobile number. Undefined while neither is known. */
function customerOrders(customer: DiscountCustomer): SQL | undefined {
  const known = [
    customer.userId ? eq(orders.userId, customer.userId) : undefined,
    customer.userId ? inArray(orders.mobile, db.select({ mobile: sql<string>`${users.mobile}` }).from(users).where(eq(users.id, customer.userId))) : undefined,
    customer.mobile ? eq(orders.mobile, customer.mobile) : undefined,
  ].filter((c) => c !== undefined)
  return known.length ? or(...known) : undefined
}

/**
 * What is known of a code for this customer; null for a code that does not exist. `lock` holds the
 * code's row until the transaction ends, so two orders placed at once cannot both take its last use.
 */
export async function standingOf(code: string, customer: DiscountCustomer, options: { tx?: Tx; lock?: boolean } = {}): Promise<CodeStanding | null> {
  if (!CODE_PATTERN.test(code)) return null
  const from = options.tx ?? db
  const query = from.select().from(discounts).where(and(eq(discounts.kind, 'code'), eq(discounts.code, code)))
  const [row] = await (options.lock ? query.for('update') : query)
  if (!row) return null
  const theirs = customerOrders(customer)
  const [used] = await from
    .select({ all: count(), theirs: theirs ? sql<number>`count(*) filter (where ${theirs})`.mapWith(Number) : sql<number>`0`.mapWith(Number) })
    .from(orders)
    .where(and(eq(orders.discountId, row.id), counts(customer)))
  const [earlier] =
    row.firstOrderOnly && theirs
      ? await from
          .select({ id: orders.id })
          .from(orders)
          .where(and(theirs, counts(customer)))
          .limit(1)
      : []
  return {
    discount: discountOf(row),
    active: row.active,
    uses: used?.all ?? 0,
    totalLimit: row.totalLimit,
    customerUses: used?.theirs ?? 0,
    customerLimit: row.customerLimit,
    hasOrdered: Boolean(earlier),
  }
}

/** The discount some lines get now: the best offer or the code entered, whichever saves more, and what became of the code. */
export async function discountFor(lines: readonly DiscountLine[], code: string | null, customer: DiscountCustomer, now = new Date()): Promise<DiscountDecision> {
  const [offers, standing] = await Promise.all([getOffers(), code ? standingOf(code, customer) : null])
  return decide(lines, offers, code ? { code, standing } : null, now)
}

/**
 * Inside the order's transaction, with the code's row locked: why the code can no longer be used for
 * these lines, or null while it can. Its last use may have gone to another order meanwhile, or the
 * office may have paused it.
 */
export async function codeRefusedNow(tx: Tx, code: string, customer: DiscountCustomer, lines: readonly DiscountLine[], now: Date): Promise<string | null> {
  return refusal(await standingOf(code, customer, { tx, lock: true }), lines, now)
}

