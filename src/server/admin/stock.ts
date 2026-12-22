import 'server-only'

import { and, asc, count, desc, eq, gt, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm'
import { pageWindow, type SortState } from '@/lib/admin-query'
import { refused, type AdminResult } from '@/lib/admin-result'
import { ledgerReason, shortShelfLine, stockDelta, variantTitle, type StockAdjustInput, type ToPack } from '@/lib/admin-products'
import type { SizeSystem } from '@/lib/sizes'
import { db, type Tx } from '../db/client'
import { categories, notifyRequests, orderLines, orders, productColours, products, returns, staff, stockMovements, variants, type StockReason } from '../db/schema'
import { notifyBackInStock } from '../back-in-stock'
import { categoryShown } from '../off-shop'
import { moveStock } from '../stock-movements'
import { recordAction } from './audit'
import { can } from './permissions'
import { refusalFor, type StaffViewer } from './session'

/** In src/server/back-in-stock.ts, so the shop's order engine sends it too; exported here for the office's other sections. */
export { notifyBackInStock }

/*
 * The office's stock (ADMIN.md, screen 6): every size with its stock and waiting Notify me
 * requests, adjustments with a reason, and each size's history from the stock ledger
 * (stock_movements). Adjustments go through moveStock (src/server/stock-movements.ts), never an
 * update of variants.stock; a size that goes from none to some sends its waiting Notify me
 * requests their message in the same transaction.
 */

type Staff = Pick<StaffViewer, 'id' | 'role'>

/** Low stock is 3 or fewer pieces of a size (ADMIN.md, Overview). */
export const LOW_STOCK = 3
export const STOCK_PAGE_SIZE = 50
export const STOCK_SORTS = ['product', 'stock', 'waiting'] as const
export type StockSort = (typeof STOCK_SORTS)[number]
export const STOCK_STATES = ['low', 'sold_out', 'waiting'] as const
export type StockState = (typeof STOCK_STATES)[number]

export interface StockFilter {
  q?: string
  /** Low (1 to 3), sold out (0), or with Notify me requests waiting. */
  state?: StockState
  side?: 'women' | 'men' | 'unisex'
  /** One product's sizes, by its address. */
  product?: string
  /** Include draft and archived products and those of hidden categories (left out by default: their stock is not on sale). */
  all?: boolean
  sort?: SortState<StockSort>
  page?: number
}

export interface StockRow {
  variantId: number
  productId: number
  productSlug: string
  productName: string
  productStatus: 'draft' | 'active' | 'archived'
  /** The product's side: a size of a side that is off waits for it (spec/SIDES.md §20.7). */
  productSide: 'women' | 'men' | 'unisex'
  /** The name of its category while that is hidden from the shop, and the product with it (STITCHFORD.md §4.6); null while it is shown. */
  hiddenWith: string | null
  sizeSystem: SizeSystem
  colourName: string
  colourHex: string
  /** How many colours the product comes in (the colour is named only when there is a choice). */
  colours: number
  size: string
  sku: string
  stock: number
  /** Notify me requests waiting for this size. */
  waiting: number
  /** Pieces sold and still on the shelf (their orders are not packed yet): not part of `stock`. */
  toPack: ToPack
}

const NOTHING_TO_PACK: ToPack = { quantity: 0, orders: [] }

/**
 * The pieces of each size that are sold and still to be packed: in orders confirmed, or held while
 * their payment is awaited. Stock fell when each order was placed, but the pieces leave the shelf
 * only when it is packed, so a count of the shelf finds them there. Sizes with none are left out.
 */
export async function piecesToPack(reader: Tx | typeof db, variantIds: readonly number[]): Promise<Map<number, ToPack>> {
  const out = new Map<number, ToPack>()
  if (!variantIds.length) return out
  const rows = await reader
    .select({ variantId: orderLines.variantId, number: orders.number, quantity: orderLines.quantity })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .where(and(inArray(orders.status, ['pending_payment', 'confirmed']), inArray(orderLines.variantId, [...variantIds])))
    .orderBy(asc(orders.createdAt), asc(orders.number))
  for (const row of rows) {
    const entry = out.get(row.variantId!) ?? { quantity: 0, orders: [] }
    entry.quantity += row.quantity
    if (!entry.orders.includes(row.number)) entry.orders.push(row.number)
    out.set(row.variantId!, entry)
  }
  return out
}

/*
 * Ids written out in full ("variants"."id") in these subqueries: Drizzle leaves a column bare in
 * the select list of a query on one table, and a bare "id" would be the subquery's own row's id.
 */
const variantIdColumn = sql`${variants}.${sql.identifier('id')}`
const waitingCount = sql<number>`(select count(*) from ${notifyRequests} n where n.variant_id = ${variantIdColumn} and n.notified_at is null)::int`
const colourCount = sql<number>`(select count(*) from ${productColours} c where c.product_id = ${products}.${sql.identifier('id')})::int`
const hiddenWith = sql<string | null>`(select hc.name from ${categories} hc where hc.id = ${products}.${sql.identifier('category_id')} and hc.hidden)`

function stockWhere(filter: StockFilter): SQL | undefined {
  const where: SQL[] = []
  if (!filter.all && !filter.product) where.push(eq(products.status, 'active'), categoryShown)
  const q = filter.q?.trim()
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
    where.push(or(ilike(products.name, like), ilike(products.slug, like), ilike(variants.sku, like), ilike(productColours.name, like))!)
  }
  if (filter.side) where.push(eq(products.side, filter.side))
  if (filter.product) where.push(eq(products.slug, filter.product))
  if (filter.state === 'low') where.push(and(gt(variants.stock, 0), lte(variants.stock, LOW_STOCK))!)
  if (filter.state === 'sold_out') where.push(lte(variants.stock, 0))
  if (filter.state === 'waiting') where.push(sql`${waitingCount} > 0`)
  return where.length ? and(...where) : undefined
}

/** Every size with its stock, filtered, sorted and a page at a time. */
export async function listStock(filter: StockFilter): Promise<{ rows: StockRow[]; total: number }> {
  const where = stockWhere(filter)
  const sort = filter.sort ?? { key: 'product', dir: 'asc' }
  const direction = sort.dir === 'desc' ? desc : asc
  const byProduct = [asc(products.name), asc(productColours.sort), asc(productColours.id), asc(variants.sort), asc(variants.id)]
  const order =
    sort.key === 'stock' ? [direction(variants.stock), ...byProduct] : sort.key === 'waiting' ? [direction(waitingCount), ...byProduct] : sort.dir === 'desc' ? [desc(products.name), ...byProduct.slice(1)] : byProduct
  const { offset, limit } = pageWindow(filter.page ?? 1, STOCK_PAGE_SIZE)
  const base = () =>
    db
      .select({
        variantId: variants.id,
        productId: products.id,
        productSlug: products.slug,
        productName: products.name,
        productStatus: products.status,
        productSide: products.side,
        hiddenWith,
        sizeSystem: products.sizeSystem,
        colourName: productColours.name,
        colourHex: productColours.hex,
        colours: colourCount,
        size: variants.size,
        sku: variants.sku,
        stock: variants.stock,
        waiting: waitingCount,
      })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
  const [rows, [totals]] = await Promise.all([
    base()
      .where(where)
      .orderBy(...order)
      .limit(limit)
      .offset(offset),
    db
      .select({ total: count() })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
      .where(where),
  ])
  const toPack = await piecesToPack(
    db,
    rows.map((r) => r.variantId),
  )
  return { rows: rows.map((r) => ({ ...r, toPack: toPack.get(r.variantId) ?? NOTHING_TO_PACK })), total: totals?.total ?? 0 }
}

/** How many sizes are low, sold out, and waited for, among products on sale: for the filter's labels. */
export async function stockCounts(): Promise<Record<StockState, number>> {
  const [row] = await db
    .select({
      low: sql<number>`count(*) filter (where ${variants.stock} between 1 and ${LOW_STOCK})::int`,
      soldOut: sql<number>`count(*) filter (where ${variants.stock} <= 0)::int`,
      waiting: sql<number>`count(*) filter (where ${waitingCount} > 0)::int`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.status, 'active'), categoryShown))
  return { low: row?.low ?? 0, sold_out: row?.soldOut ?? 0, waiting: row?.waiting ?? 0 }
}

export interface StockMovementEntry {
  id: number
  delta: number
  stockAfter: number
  reason: StockReason
  note: string | null
  createdAt: Date
  staff: string | null
  orderNumber: string | null
  returnNumber: string | null
}

export interface StockVariant extends StockRow {
  movements: StockMovementEntry[]
  /** The movements before the ones shown, if any (the history shows the latest first). */
  moreMovements: number
  /** When the oldest waiting Notify me request was made. */
  waitingSince: Date | null
}

/** One size with its history, newest first (the latest 100 movements). */
export async function getStockVariant(variantId: number): Promise<StockVariant | null> {
  const [row] = await db
    .select({
      variantId: variants.id,
      productId: products.id,
      productSlug: products.slug,
      productName: products.name,
      productStatus: products.status,
      productSide: products.side,
      hiddenWith,
      sizeSystem: products.sizeSystem,
      colourName: productColours.name,
      colourHex: productColours.hex,
      colours: colourCount,
      size: variants.size,
      sku: variants.sku,
      stock: variants.stock,
      waiting: waitingCount,
      waitingSince: sql<Date | null>`(select min(n.created_at) from ${notifyRequests} n where n.variant_id = ${variantIdColumn} and n.notified_at is null)`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(eq(variants.id, variantId))
  if (!row) return null
  const limit = 100
  const [movements, [total], toPack] = await Promise.all([
    db
      .select({
        id: stockMovements.id,
        delta: stockMovements.delta,
        stockAfter: stockMovements.stockAfter,
        reason: stockMovements.reason,
        note: stockMovements.note,
        createdAt: stockMovements.createdAt,
        staff: staff.name,
        orderNumber: orders.number,
        returnNumber: returns.number,
      })
      .from(stockMovements)
      .leftJoin(staff, eq(staff.id, stockMovements.staffId))
      .leftJoin(orders, eq(orders.id, stockMovements.orderId))
      .leftJoin(returns, eq(returns.id, stockMovements.returnId))
      .where(eq(stockMovements.variantId, variantId))
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(limit),
    db.select({ total: count() }).from(stockMovements).where(eq(stockMovements.variantId, variantId)),
    piecesToPack(db, [variantId]),
  ])
  const waitingSince = row.waitingSince ? new Date(row.waitingSince) : null
  return { ...row, waitingSince, toPack: toPack.get(variantId) ?? NOTHING_TO_PACK, movements, moreMovements: Math.max(0, (total?.total ?? 0) - movements.length) }
}

/**
 * A stock change made by hand: pieces received, damaged or lost, or the number counted on the
 * shelf, less the pieces sold and still to be packed (piecesToPack). Written to the ledger with the
 * staff member and the note; refuses to go below zero, and refuses a count when the stock or those
 * pieces have changed since the form was opened (an order came in, or was packed). A size
 * left in stock sends its waiting Notify me requests their message (a size back from none, or one
 * whose requests were left waiting when an unpaid order's pieces went back). Needs stock.adjust.
 */
export async function adjustStock(staffMember: Staff, input: StockAdjustInput): Promise<AdminResult<{ stock: number; notified: number }>> {
  if (!can(staffMember.role, 'stock.adjust')) return refused(refusalFor('stock.adjust'))
  return db.transaction(async (tx) => {
    const [variant] = await tx
      .select({
        id: variants.id,
        stock: variants.stock,
        size: variants.size,
        productName: products.name,
        colourName: productColours.name,
        colours: colourCount,
      })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
      .where(eq(variants.id, input.variantId))
      .for('update', { of: variants })
    if (!variant) return refused('This size could not be found. Please reload the page.')
    const title = variantTitle(variant.productName, variant.size, variant.colours > 1 ? variant.colourName : null)
    if (input.reason === 'count' && input.expected != null && input.expected !== variant.stock) {
      return {
        ok: false as const,
        message: 'The stock changed before your count was saved. Please count again.',
        fieldErrors: { quantity: `The stock is now ${variant.stock}. Enter the new quantity counted.` },
      }
    }
    const toPack = input.reason === 'count' ? ((await piecesToPack(tx, [variant.id])).get(variant.id) ?? NOTHING_TO_PACK) : NOTHING_TO_PACK
    if (input.reason === 'count' && input.toPack != null && input.toPack !== toPack.quantity) {
      return {
        ok: false as const,
        message: 'Orders were packed before your count was saved. Please count again.',
        fieldErrors: { quantity: `${toPack.quantity} sold and not yet packed now. Enter the new quantity on the shelf.` },
      }
    }
    const short = input.reason === 'count' ? shortShelfLine(input.quantity, toPack) : null
    const delta = stockDelta(input.reason, input.quantity, variant.stock, toPack.quantity)
    if (delta === 0) {
      const why = short ? `. ${short}` : toPack.quantity ? `: ${input.quantity} counted, less ${toPack.quantity} sold and not yet packed.` : '.'
      return { ok: false as const, message: 'Please check the quantity.', fieldErrors: { quantity: `The stock is already ${variant.stock}${why}` } }
    }
    const moved = await moveStock(tx, {
      variantId: variant.id,
      delta,
      reason: ledgerReason(input.reason),
      staffId: staffMember.id,
      note: input.note,
    })
    if (!moved.ok) {
      if (moved.stock <= 0) {
        return { ok: false as const, message: 'Please check the quantity.', fieldErrors: { quantity: 'There is no stock to remove.' } }
      }
      return {
        ok: false as const,
        message: 'Please check the quantity.',
        fieldErrors: { quantity: `Only ${moved.stock} in stock. Enter ${moved.stock === 1 ? '1' : `${moved.stock} or fewer`}.` },
      }
    }
    // A size back in stock tells the customers waiting for it. So does any adjustment that leaves a
    // size in stock while requests still wait: the shop's order engine puts back an unpaid order's
    // pieces without a message, and those customers should not wait for the next delivery.
    const notified = moved.after > 0 ? await notifyBackInStock(tx, [variant.id]) : 0
    await recordAction(tx, staffMember, 'stock.adjusted', 'variant', variant.id, {
      reason: ledgerReason(input.reason),
      delta,
      from: moved.before,
      to: moved.after,
      ...(toPack.quantity ? { counted: input.quantity, toPack: toPack.quantity } : {}),
      ...(input.note ? { note: input.note } : {}),
      ...(notified ? { notified } : {}),
    })
    const customers = notified ? ` ${notified === 1 ? '1 customer was' : `${notified} customers were`} notified.` : ''
    return {
      ok: true as const,
      stock: moved.after,
      notified,
      message: `Stock updated. ${title}, now has ${moved.after} in stock.${short ? ` ${short}` : ''}${customers}`,
    }
  })
}
