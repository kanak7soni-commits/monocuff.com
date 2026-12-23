import 'server-only'

import { and, asc, count, eq, gt, inArray, isNull, ne, not, or, sql, type SQL } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { orderTerms, type BagPricingLine, type DiscountChoices } from '@/lib/bag-pricing'
import {
  CODE_PATTERN,
  codesOnProduct,
  isRunning,
  offersFor,
  refusal,
  withCoverage,
  type CodeStanding,
  type Discount,
  type DiscountLine,
  type GoodsWords,
  type ShownCode,
  type ToldDiscount,
  type ToldProduct,
} from '@/lib/discounts'
import { sentenceName } from '@/lib/listing'
import { isShirt, itemWord } from '@/lib/product-page'
import { SETTINGS_TAG } from '@/lib/site/documents'
import { sellableWhere } from './catalog'
import { db, type Tx } from './db/client'
import { categories, collectionProducts, collections, discounts, orders, products, users } from './db/schema'
import { lifeUntil, settleSales } from './sale-dates'
import { getShopRules } from './site'
import { getShopScope } from './site/sides'

/**
 * Discount codes and offers as the shop reads them (STITCHFORD.md §6). The rules themselves are
 * src/lib/discounts.ts: this reads the terms from the database, with the products of a collection they
 * cover and the names of what they cover, counts how often a code was used, and hands the rules what an
 * order's discount is chosen from. The bag, checkout and the order placed all ask here and price with
 * src/lib/bag-pricing.ts, so they agree; the office's Discounts section writes the rows and expires
 * DISCOUNTS_TAG. A category or collection renamed, hidden or given other products expires 'catalog'.
 */

/** Every cached read of codes and offers carries it; the office expires it with each change. */
export const DISCOUNTS_TAG = 'discounts'

type Row = typeof discounts.$inferSelect

/** What stored terms are read with (`withCoverage`): the names the shop's items go by, and the products of each hand-picked collection. */
export interface CoverageNames {
  words: GoodsWords
  collections: { id: number; productIds: number[] }[]
}

export async function readCoverageNames(from: typeof db | Tx = db): Promise<CoverageNames> {
  const scope = await getShopScope()
  const [named, picked, members, sold] = await Promise.all([
    from.select({ id: categories.id, name: categories.name, inSentence: categories.inSentence, hidden: categories.hidden }).from(categories),
    from.select({ id: collections.id, name: collections.name, inSentence: collections.inSentence, hidden: collections.hidden }).from(collections).where(eq(collections.picked, true)),
    from.select({ collectionId: collectionProducts.collectionId, productId: collectionProducts.productId }).from(collectionProducts).orderBy(asc(collectionProducts.sort)),
    from
      .selectDistinct({ categoryId: products.categoryId, own: sql<string | null>`${products.details}->>'genericName'`, sizeSystem: products.sizeSystem, slug: categories.slug, itemName: categories.itemName })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(sellableWhere(scope)),
  ])
  // One hidden from the shop is not named there.
  const word = (one: { name: string; inSentence: string | null; hidden: boolean }) => (one.hidden ? null : sentenceName(one))
  const holds = (categoryId: number, shirts: boolean) => sold.some((item) => item.categoryId === categoryId && isShirt(itemWord(item.own ?? undefined, item, item.sizeSystem)) === shirts)
  return {
    words: {
      categories: named.map((one) => ({ id: one.id, word: word(one), shirts: holds(one.id, true), others: holds(one.id, false) })),
      collections: picked.map((one) => ({ id: one.id, word: word(one) })),
    },
    collections: picked.map(({ id }) => ({ id, productIds: members.filter((member) => member.collectionId === id).map((member) => member.productId) })),
  }
}

async function getCoverageNames(): Promise<CoverageNames> {
  'use cache'
  cacheLife('hours')
  cacheTag('catalog', DISCOUNTS_TAG)
  return readCoverageNames()
}

/** A stored discount as the rules read it. */
export function discountOf(row: Row, names: CoverageNames): Discount {
  const { id, kind, code, rule, goods, minimumGoods, firstOrderOnly, onlineOnly, categoryIds, collectionId, productIds, includesSale, startsAt, endsAt } = row
  return withCoverage(
    { id, kind, code, rule, goods, minimumGoods, firstOrderOnly, onlineOnly, categoryIds, collectionId, productIds, includesSale, startsAt, endsAt },
    names.words,
    (number) => names.collections.find((one) => one.id === number)?.productIds ?? [],
  )
}

/** The offers, or the codes shown in the shop, that are switched on and have not ended, with those still to start. */
async function currentRows(which: SQL, now: Date): Promise<Row[]> {
  return db
    .select()
    .from(discounts)
    .where(and(which, discounts.active, or(isNull(discounts.endsAt), gt(discounts.endsAt, now))))
    .orderBy(asc(discounts.id))
}

/**
 * The offers for the bag, checkout and orders. Cached until one changes in the office, or the products
 * they cover do; each reader checks the times itself (`isRunning`), so an offer starts and stops on the
 * moment set.
 */
export async function getOffers(): Promise<Discount[]> {
  'use cache'
  cacheLife('hours')
  cacheTag('catalog', DISCOUNTS_TAG)
  const [rows, names] = await Promise.all([currentRows(eq(discounts.kind, 'offer'), new Date()), getCoverageNames()])
  return rows.map((row) => discountOf(row, names))
}

/** A code with its switch and its limits: all that is known of it without its orders. */
interface CodeTerms {
  discount: Discount
  active: boolean
  totalLimit: number | null
  customerLimit: number | null
}

const codeTerms = (row: Row, names: CoverageNames): CodeTerms => ({ discount: discountOf(row, names), active: row.active, totalLimit: row.totalLimit, customerLimit: row.customerLimit })

/** The codes the office shows in the shop. Cached as the offers are: whether each can still be used is read at request time (`shownCodes`). */
async function getShownTerms(): Promise<CodeTerms[]> {
  'use cache'
  cacheLife('hours')
  cacheTag('catalog', DISCOUNTS_TAG)
  const [rows, names] = await Promise.all([currentRows(eq(discounts.shown, true), new Date()), getCoverageNames()])
  return rows.map((row) => codeTerms(row, names))
}

/** A product as its page asks about discounts; null once it is gone. */
async function toldProduct(productId: number): Promise<ToldProduct | null> {
  const [product] = await db.select({ unitPrice: products.price, categoryId: products.categoryId, priorPrice: products.priorPrice }).from(products).where(eq(products.id, productId))
  return product ? { unitPrice: product.unitPrice, productId, categoryId: product.categoryId, onSale: product.priorPrice !== null } : null
}

/** What a product page says of discounts in its static shell. */
export interface ProductOffers {
  /** The offers that cover its product: "Any 2 shirts for ₹1,799", with their conditions. */
  offers: ToldDiscount[]
  /** How many lines the codes shown in the shop that cover it take, their conditions included. Who can use them is read at request time, so none is named here (`getProductCodes`). */
  codeLines: number
}

/**
 * Part of the product page's static shell, so it is kept only until the next offer, code or sale starts
 * or stops (and at least five minutes: ./sale-dates.ts; the bag itself always follows the clock).
 */
export async function getProductOffers(productId: number): Promise<ProductOffers> {
  'use cache'
  cacheTag('catalog', DISCOUNTS_TAG, SETTINGS_TAG)
  const now = new Date()
  const saleChange = await settleSales(now)
  const [offers, shown, product, rules] = await Promise.all([getOffers(), getShownTerms(), toldProduct(productId), getShopRules()])
  const moments = [saleChange, ...[...offers, ...shown.map((code) => code.discount)].flatMap((discount) => [discount.startsAt, discount.endsAt])].filter((moment): moment is Date => moment !== null && moment > now)
  cacheLife(lifeUntil('hours', moments.length ? new Date(Math.min(...moments.map(Number))) : null, now))
  if (!product) return { offers: [], codeLines: 0 }
  const terms = orderTerms(rules)
  // As for a customer who has used none of them.
  const codes = codesOnProduct(shown.map((code) => ({ ...code, uses: 0, customerUses: 0, hasOrdered: false })), product, now, terms)
  return { offers: offersFor(offers, product, now, terms), codeLines: codes.reduce((lines, code) => lines + (code.conditions ? 2 : 1), 0) }
}

/** The codes a product page tells this customer of, with their terms: those shown in the shop that they can use now. Request-time: render inside Suspense. */
export async function getProductCodes(productId: number, customer: DiscountCustomer): Promise<ShownCode[]> {
  await settleSales()
  const [shown, product, rules] = await Promise.all([shownCodes(customer), toldProduct(productId), getShopRules()])
  return product ? codesOnProduct(shown, product, new Date(), orderTerms(rules)) : []
}

/** The lines of a bag or an order as they are priced (src/lib/bag-pricing.ts), each with its product's category, GST rule and HSN code now. One whose product is gone is left out. */
export async function pricingLines(lines: readonly { id: number; productId: number | null; unitPrice: number; quantity: number }[]): Promise<(BagPricingLine & { hsn: string })[]> {
  const ids = [...new Set(lines.flatMap((line) => line.productId ?? []))]
  const rows = ids.length ? await db.select({ id: products.id, categoryId: products.categoryId, priorPrice: products.priorPrice, gstRule: products.gstRule, hsn: products.hsn }).from(products).where(inArray(products.id, ids)) : []
  const byId = new Map(rows.map((row) => [row.id, row]))
  return lines.flatMap(({ id: key, productId, unitPrice, quantity }) => {
    const product = productId === null ? undefined : byId.get(productId)
    if (!product) return []
    const { id, categoryId, priorPrice, gstRule, hsn } = product
    return [{ key, unitPrice, quantity, productId: id, categoryId, onSale: priorPrice !== null, gstRule, hsn }]
  })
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

/** Codes with what their orders say of them: how often each was used, by everyone and by this customer (`theirs`), and whether they have ordered at all. */
async function standingsOf(codes: readonly CodeTerms[], customer: DiscountCustomer, theirs: SQL | undefined, from: typeof db | Tx = db): Promise<CodeStanding[]> {
  if (!codes.length) return []
  const used = await from
    .select({ id: orders.discountId, all: count(), theirs: theirs ? sql<number>`count(*) filter (where ${theirs})`.mapWith(Number) : sql<number>`0`.mapWith(Number) })
    .from(orders)
    .where(and(inArray(orders.discountId, codes.map((code) => code.discount.id)), counts(customer)))
    .groupBy(orders.discountId)
  const [earlier] =
    codes.some((code) => code.discount.firstOrderOnly) && theirs
      ? await from
          .select({ id: orders.id })
          .from(orders)
          .where(and(theirs, counts(customer)))
          .limit(1)
      : []
  return codes.map((code) => {
    const uses = used.find((row) => row.id === code.discount.id)
    return { ...code, uses: uses?.all ?? 0, customerUses: uses?.theirs ?? 0, hasOrdered: Boolean(earlier) }
  })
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
  const [standing] = await standingsOf([codeTerms(row, await getCoverageNames())], customer, customerOrders(customer), from)
  return standing ?? null
}

/**
 * The codes shown in the shop that have started, with what is known of each for this customer. An order
 * placed in this browser counts as theirs here, before they sign in or give a mobile number, so nobody
 * is offered a code for a first order right after it.
 */
export async function shownCodes(customer: DiscountCustomer, now = new Date()): Promise<CodeStanding[]> {
  const started = (await getShownTerms()).filter((code) => isRunning(code.discount, now))
  return standingsOf(started, customer, or(customerOrders(customer), customer.sessionId ? eq(orders.sessionId, customer.sessionId) : undefined))
}

/** What an order's discount is chosen from (src/lib/bag-pricing.ts): the offers, and the code entered with what is known of it for this customer. */
export async function discountChoices(code: string | null, customer: DiscountCustomer): Promise<DiscountChoices> {
  const [offers, standing] = await Promise.all([getOffers(), code ? standingOf(code, customer) : null])
  return { offers, entered: code ? { code, standing } : null }
}

/**
 * Inside the order's transaction, with the code's row locked: why the code can no longer be used for
 * these lines, or null while it can. Its last use may have gone to another order meanwhile, or the
 * office may have paused it.
 */
export async function codeRefusedNow(tx: Tx, code: string, customer: DiscountCustomer, lines: readonly DiscountLine[], now: Date): Promise<string | null> {
  return refusal(await standingOf(code, customer, { tx, lock: true }), lines, now)
}

