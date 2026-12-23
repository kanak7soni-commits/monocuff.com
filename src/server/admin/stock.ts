import 'server-only'

import { and, asc, count, desc, eq, gt, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm'
import { pageWindow, type SortState } from '@/lib/admin-query'
import { refused, type AdminResult } from '@/lib/admin-result'
import { ledgerReason, shortShelfLine, stockDelta, variantTitle, type AdjustReason, type ProductStockInput, type StockAdjustInput, type ToPack } from '@/lib/admin-products'
import type { SizeSystem } from '@/lib/sizes'
import { db, type Tx } from '../db/client'
import { categories, notifyRequests, orderLines, orders, productColours, products, returns, staff, stockMovements, variants, type StockReason } from '../db/schema'
import { notifyBackInStock, queuedMessages } from '../back-in-stock'
import { categoryShown, variantOffered } from '../off-shop'
import { transactOnce } from '../once'
import { reaches } from '../senders'
import { getSettings } from '../site'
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

/** Low stock in the office: this many or fewer of a size (Settings, Policies; 3 to start with). */
export async function officeLowStock(): Promise<number> {
  return (await getSettings()).policies.officeLowStock
}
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
  /** Offered in the shop: neither it, its size nor its colour is hidden (../off-shop.ts). */
  offered: boolean
  /** Notify me requests waiting for this size. */
  waiting: number
  /** Those of them left with a mobile number while the shop sends no SMS: they wait until it does (../back-in-stock.ts). */
  waitingForSms: number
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
const waitingForSms = reaches('sms')
  ? sql<number>`0`
  : sql<number>`(select count(*) from ${notifyRequests} n where n.variant_id = ${variantIdColumn} and n.notified_at is null and n.contact not like '%@%')::int`
const colourCount = sql<number>`(select count(*) from ${productColours} c where c.product_id = ${products}.${sql.identifier('id')})::int`
const hiddenWith = sql<string | null>`(select hc.name from ${categories} hc where hc.id = ${products}.${sql.identifier('category_id')} and hc.hidden)`

function stockWhere(filter: StockFilter, low: number): SQL | undefined {
  const where: SQL[] = []
  if (!filter.all && !filter.product) where.push(eq(products.status, 'active'), categoryShown, variantOffered)
  const q = filter.q?.trim()
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
    where.push(or(ilike(products.name, like), ilike(products.slug, like), ilike(variants.sku, like), ilike(productColours.name, like))!)
  }
  if (filter.side) where.push(eq(products.side, filter.side))
  if (filter.product) where.push(eq(products.slug, filter.product))
  if (filter.state === 'low') where.push(and(gt(variants.stock, 0), lte(variants.stock, low))!)
  if (filter.state === 'sold_out') where.push(lte(variants.stock, 0))
  if (filter.state === 'waiting') where.push(sql`${waitingCount} > 0`)
  return where.length ? and(...where) : undefined
}

/** Every size with its stock, filtered, sorted and a page at a time. */
export async function listStock(filter: StockFilter): Promise<{ rows: StockRow[]; total: number }> {
  const where = stockWhere(filter, await officeLowStock())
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
        offered: sql<boolean>`${variantOffered}`,
        waiting: waitingCount,
        waitingForSms,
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
  const low = await officeLowStock()
  const [row] = await db
    .select({
      low: sql<number>`count(*) filter (where ${variants.stock} between 1 and ${low})::int`,
      soldOut: sql<number>`count(*) filter (where ${variants.stock} <= 0)::int`,
      waiting: sql<number>`count(*) filter (where ${waitingCount} > 0)::int`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.status, 'active'), categoryShown, variantOffered))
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

const movementColumns = {
  id: stockMovements.id,
  delta: stockMovements.delta,
  stockAfter: stockMovements.stockAfter,
  reason: stockMovements.reason,
  note: stockMovements.note,
  createdAt: stockMovements.createdAt,
  staff: staff.name,
  orderNumber: orders.number,
  returnNumber: returns.number,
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
      offered: sql<boolean>`${variantOffered}`,
      waiting: waitingCount,
      waitingForSms,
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
      .select(movementColumns)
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

export interface MovementRow extends StockMovementEntry {
  variantId: number
  productSlug: string
  productName: string
  colourName: string
  colours: number
  size: string
}

export interface MovementFilter {
  /** A product's name, its colour or a SKU. */
  q?: string
  reason?: StockReason
  /** The staff member who made the change. */
  staffId?: string
  page?: number
}

/** Every change to the stock of every size, newest first: /admin/stock/movements. */
export async function listMovements(filter: MovementFilter): Promise<{ rows: MovementRow[]; total: number }> {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
    where.push(or(ilike(products.name, like), ilike(variants.sku, like), ilike(productColours.name, like))!)
  }
  if (filter.reason) where.push(eq(stockMovements.reason, filter.reason))
  if (filter.staffId) where.push(eq(stockMovements.staffId, filter.staffId))
  const { offset, limit } = pageWindow(filter.page ?? 1, STOCK_PAGE_SIZE)
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        ...movementColumns,
        variantId: variants.id,
        productSlug: products.slug,
        productName: products.name,
        colourName: productColours.name,
        colours: colourCount,
        size: variants.size,
      })
      .from(stockMovements)
      .innerJoin(variants, eq(variants.id, stockMovements.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
      .leftJoin(staff, eq(staff.id, stockMovements.staffId))
      .leftJoin(orders, eq(orders.id, stockMovements.orderId))
      .leftJoin(returns, eq(returns.id, stockMovements.returnId))
      .where(and(...where))
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: count() })
      .from(stockMovements)
      .innerJoin(variants, eq(variants.id, stockMovements.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .innerJoin(productColours, eq(productColours.id, variants.colourId))
      .where(and(...where)),
  ])
  return { rows, total: totals?.total ?? 0 }
}

/** The staff members who have changed stock, for the list's filter. */
export async function stockStaff(): Promise<{ id: string; name: string }[]> {
  return db.selectDistinct({ id: staff.id, name: staff.name }).from(stockMovements).innerJoin(staff, eq(staff.id, stockMovements.staffId)).orderBy(asc(staff.name))
}

const toPackOf = async (tx: Tx, variantId: number) => (await piecesToPack(tx, [variantId])).get(variantId) ?? NOTHING_TO_PACK

interface SizeChange {
  delta: number
  toPack: ToPack
  /** Pieces sold that the count did not find, in words. */
  short: string | null
}

/**
 * The change one size's adjustment makes, or why it cannot be made: a count typed against stock or
 * orders that have changed since, or more pieces removed than there are. The size is locked, so
 * what is judged here is what is changed.
 */
function judge(
  input: { reason: AdjustReason; quantity: number; expected: number | null; toPack?: number | null },
  stock: number,
  toPack: ToPack,
): ({ ok: true } & SizeChange) | { ok: false; message: string; problem: string } {
  if (input.reason === 'count' && input.expected != null && input.expected !== stock) {
    return { ok: false, message: 'The stock changed before your count was saved. Please count again.', problem: `The stock is now ${stock}. Enter the new quantity counted.` }
  }
  if (input.reason === 'count' && input.toPack != null && input.toPack !== toPack.quantity) {
    return {
      ok: false,
      message: 'Orders were packed before your count was saved. Please count again.',
      problem: `Now ${toPack.quantity} sold and not yet packed. Enter the new quantity on the shelf.`,
    }
  }
  const delta = stockDelta(input.reason, input.quantity, stock, toPack.quantity)
  if (stock + delta < 0) {
    return {
      ok: false,
      message: 'Please check the quantity.',
      problem: stock <= 0 ? 'There is no stock to remove.' : `Only ${stock} in stock. Enter ${stock === 1 ? '1' : `${stock} or fewer`}.`,
    }
  }
  return { ok: true, delta, toPack, short: input.reason === 'count' ? shortShelfLine(input.quantity, toPack) : null }
}

/** Makes a change `judge` allowed. */
async function move(tx: Tx, staffMember: Staff, variantId: number, input: { reason: AdjustReason; note: string | null }, change: SizeChange) {
  const moved = await moveStock(tx, { variantId, delta: change.delta, reason: ledgerReason(input.reason), staffId: staffMember.id, note: input.note })
  if (!moved.ok) throw new Error(`the stock of size ${variantId} changed while it was locked`)
  return moved
}

async function recordAdjustment(tx: Tx, staffMember: Staff, variantId: number, input: { reason: AdjustReason; quantity: number; note: string | null }, change: SizeChange, moved: { before: number; after: number }, notified = 0) {
  await recordAction(tx, staffMember, 'stock.adjusted', 'variant', variantId, {
    reason: ledgerReason(input.reason),
    delta: change.delta,
    from: moved.before,
    to: moved.after,
    ...(change.toPack.quantity ? { counted: input.quantity, toPack: change.toPack.quantity } : {}),
    ...(input.note ? { note: input.note } : {}),
    ...(notified ? { notified } : {}),
  })
}

/**
 * Stock for a whole product at once (/admin/products/<slug>/stock): one reason and one note for
 * every size given, all saved together or none. A size whose count matches is left as it is. The
 * rules are adjustStock's; customers waiting for any size in stock after it are notified. Needs stock.adjust.
 */
export async function adjustProductStock(staffMember: Staff, slug: string, input: ProductStockInput, form?: unknown): Promise<AdminResult> {
  if (!can(staffMember.role, 'stock.adjust')) return refused(refusalFor('stock.adjust'))
  if (!input.sizes.length) return refused('Enter a quantity for at least one size.')
  return transactOnce(form, { slug, ...input, sizes: input.sizes.map((s) => [s.variantId, s.quantity]) }, async (tx): Promise<AdminResult> => {
    const ids = input.sizes.map((s) => s.variantId)
    const rows = await tx
      .select({ id: variants.id, stock: variants.stock, name: products.name })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.slug, slug), inArray(variants.id, ids)))
      .orderBy(asc(variants.id))
      .for('update', { of: variants })
    if (rows.length !== ids.length) return refused('The sizes of this product have changed. Please reload the page.')
    const packing = input.reason === 'count' ? await piecesToPack(tx, ids) : new Map<number, ToPack>()
    const errors: Record<string, string> = {}
    const changes: { id: number; quantity: number; change: SizeChange }[] = []
    let message = 'Please check the highlighted sizes.'
    for (const row of rows) {
      const size = input.sizes.find((s) => s.variantId === row.id)!
      const change = judge({ ...size, reason: input.reason }, row.stock, packing.get(row.id) ?? NOTHING_TO_PACK)
      if (change.ok) changes.push({ id: row.id, quantity: size.quantity, change })
      else {
        errors[`quantity.${row.id}`] = change.problem
        if (input.reason === 'count') message = change.message
      }
    }
    if (Object.keys(errors).length) return { ok: false as const, message, fieldErrors: errors }
    const changed = changes.filter((c) => c.change.delta !== 0)
    if (!changed.length) return refused('The stock already matches your count. Nothing was changed.')
    for (const { id, quantity, change } of changed) {
      const moved = await move(tx, staffMember, id, input, change)
      await recordAdjustment(tx, staffMember, id, { ...input, quantity }, change, moved)
    }
    // Of every size given: a count may leave one in stock with fewer pieces, or find it as it was.
    const notified = await notifyBackInStock(tx, ids)
    const short = changes.flatMap((c) => c.change.short ?? [])
    const parts = [
      `Stock of ${rows[0]!.name} updated in ${changed.length === 1 ? '1 size' : `${changed.length} sizes`}.`,
      ...short,
      notified ? `${queuedMessages(notified)}.` : null,
    ]
    return { ok: true as const, message: parts.filter(Boolean).join(' ') }
  })
}

/**
 * A stock change made by hand: pieces received, damaged or lost, or the number counted on the
 * shelf, less the pieces sold and still to be packed (piecesToPack). Written to the ledger with the
 * staff member and the note; refuses to go below zero, and refuses a count when the stock or those
 * pieces have changed since the form was opened (an order came in, or was packed). A size
 * left in stock sends its waiting Notify me requests their message (a size back from none, or one
 * whose requests were left waiting when an unpaid order's pieces went back). `form` is what was sent, with
 * its key: the same pieces are never received twice (../once.ts). Needs stock.adjust.
 */
export async function adjustStock(staffMember: Staff, input: StockAdjustInput, form?: unknown): Promise<AdminResult<{ stock: number; notified: number }>> {
  if (!can(staffMember.role, 'stock.adjust')) return refused(refusalFor('stock.adjust'))
  const { variantId, reason, quantity, note } = input
  return transactOnce(form, { variantId, reason, quantity, note }, async (tx): Promise<AdminResult<{ stock: number; notified: number }>> => {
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
    const change = judge(input, variant.stock, input.reason === 'count' ? await toPackOf(tx, variant.id) : NOTHING_TO_PACK)
    if (!change.ok) return { ok: false as const, message: change.message, fieldErrors: { quantity: change.problem } }
    const { delta, short, toPack } = change
    if (delta === 0) {
      const why = short ? `. ${short}` : toPack.quantity ? `: ${input.quantity} counted, less ${toPack.quantity} sold and not yet packed.` : '.'
      return { ok: false as const, message: 'Please check the quantity.', fieldErrors: { quantity: `The stock is already ${variant.stock}${why}` } }
    }
    const moved = await move(tx, staffMember, variant.id, input, change)
    // A size back in stock tells the customers waiting for it. So does any adjustment that leaves a
    // size in stock while requests still wait: the shop's order engine puts back an unpaid order's
    // pieces without a message, and those customers should not wait for the next delivery.
    const notified = moved.after > 0 ? await notifyBackInStock(tx, [variant.id]) : 0
    await recordAdjustment(tx, staffMember, variant.id, input, change, moved, notified)
    const customers = notified ? ` ${queuedMessages(notified)}.` : ''
    return {
      ok: true as const,
      stock: moved.after,
      notified,
      message: `Stock updated. ${title}, now has ${moved.after} in stock.${short ? ` ${short}` : ''}${customers}`,
    }
  })
}
