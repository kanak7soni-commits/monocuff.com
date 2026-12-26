import 'server-only'

import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm'
import type { Tx } from './db/client'
import { orderLines, returnLines, stockMovements, variants, type StockReason } from './db/schema'
import { noticeSoldOut } from './office-notices'

/**
 * The stock ledger. Every change to a size's stock is written to stock_movements in the same
 * transaction as the change itself, with the stock after it, so a size's history always adds up
 * to its stock: the order engine's sales and releases (src/server/orders.ts), restocked returns,
 * exchanges and the office's adjustments.
 */

export type { StockReason }

export interface StockMovement {
  variantId: number
  /** Pieces added (positive) or taken (negative). Never zero. */
  delta: number
  reason: StockReason
  /** The variant's stock once the change was applied. */
  stockAfter: number
  staffId?: string | null
  orderId?: string | null
  returnId?: string | null
  note?: string | null
}

/** Writes movements for stock changes the caller has already made in `tx`. */
export async function recordStockMovements(tx: Tx, movements: readonly StockMovement[]): Promise<void> {
  const rows = movements.filter((m) => m.delta !== 0)
  if (!rows.length) return
  await tx.insert(stockMovements).values(
    rows.map((m) => ({
      variantId: m.variantId,
      delta: m.delta,
      reason: m.reason,
      stockAfter: m.stockAfter,
      staffId: m.staffId ?? null,
      orderId: m.orderId ?? null,
      returnId: m.returnId ?? null,
      note: m.note?.trim() || null,
    })),
  )
  // The office's own changes (a count, damage) are known there already: only what an order takes is told.
  await noticeSoldOut(tx, rows.filter((m) => m.reason === 'order' && m.stockAfter <= 0).map((m) => m.variantId))
}

export type MoveStockResult =
  | {
      ok: true
      before: number
      after: number
      /** The size went from none to some: waiting Notify me requests should hear it is back. */
      backInStock: boolean
    }
  | { ok: false; reason: 'not-found' | 'below-zero'; stock: number }

/**
 * Changes one size's stock by `delta` and records why, inside the caller's transaction. Refuses
 * a change that would take the stock below zero (and changes nothing). The row is updated in one
 * statement, so two changes at the same moment both count.
 *
 *   await db.transaction(async (tx) => {
 *     const moved = await moveStock(tx, { variantId, delta: 3, reason: 'received', staffId: staff.id })
 *     if (!moved.ok) …
 *     await recordAction(tx, staff, 'stock.adjusted', 'variant', String(variantId), { delta: 3 })
 *   })
 */
export async function moveStock(tx: Tx, movement: Omit<StockMovement, 'stockAfter'>): Promise<MoveStockResult> {
  if (!Number.isSafeInteger(movement.delta) || movement.delta === 0) throw new RangeError('moveStock needs a whole, non-zero delta')
  const [row] = await tx
    .update(variants)
    .set({ stock: sql`${variants.stock} + ${movement.delta}` })
    .where(and(eq(variants.id, movement.variantId), sql`${variants.stock} + ${movement.delta} >= 0`))
    .returning({ stock: variants.stock })
  if (!row) {
    const [current] = await tx.select({ stock: variants.stock }).from(variants).where(eq(variants.id, movement.variantId))
    return current ? { ok: false, reason: 'below-zero', stock: current.stock } : { ok: false, reason: 'not-found', stock: 0 }
  }
  await recordStockMovements(tx, [{ ...movement, stockAfter: row.stock }])
  const before = row.stock - movement.delta
  return { ok: true, before, after: row.stock, backInStock: before <= 0 && row.stock > 0 }
}

export interface RestockedLine {
  returnLineId: number
  /** Null when the size has since been deleted from the catalogue: nothing could be put back. */
  variantId: number | null
  quantity: number
  /** The size went from none to some (send the waiting Notify me requests their message). */
  backInStock: boolean
  /** Units a check before had put there, which are not to stay and had been sold. */
  gone: number
}

/** The size each of these items of a return was bought in, and how many were booked. In variant order, as the order engine changes stock, so concurrent changes queue instead of deadlocking. */
async function sizesReturned(tx: Tx, returnId: string, ids: readonly number[]) {
  const rows = await tx
    .select({ id: returnLines.id, booked: returnLines.quantity, variantId: orderLines.variantId })
    .from(returnLines)
    .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
    .where(and(eq(returnLines.returnId, returnId), inArray(returnLines.id, [...ids])))
    .orderBy(orderLines.variantId)
  if (rows.length !== new Set(ids).size) throw new RangeError('A line is not part of this return')
  return rows
}

/** A size's stock, kept from other changes until the transaction ends; undefined for a size deleted since. */
async function stockOf(tx: Tx, variantId: number): Promise<number | undefined> {
  const [row] = await tx.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variantId)).for('update')
  return row?.stock
}

/**
 * How many pieces of a size a return marked as received by mistake had put into stock and could not take out again, sold as
 * they were by then (`takeOutReturned`): those orders wait for them. A count since has found the stock without them.
 */
async function soldBeforehand(tx: Tx, returnId: string, variantId: number): Promise<number> {
  const [row] = await tx
    .select({ units: sql<number>`coalesce(sum(${stockMovements.delta}), 0)::int` })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.variantId, variantId),
        eq(stockMovements.returnId, returnId),
        eq(stockMovements.reason, 'returned'),
        gt(stockMovements.id, sql`coalesce((select max(m.id) from ${stockMovements} m where m.variant_id = ${variantId} and m.reason = 'correction'), 0)`),
      ),
    )
  return Math.max(0, row!.units)
}

/**
 * Puts returned pieces back into stock when a return is received, inside the caller's transaction:
 * the units of each chosen line that can be sold again go back to the size it was bought in, written to the ledger as
 * `returned` with the return, the staff member and the condition note. A customer's return request
 * itself never moves stock (src/server/returns.ts): the pieces are not on the shelf until they arrive.
 * Received once more, a return moves only the difference: `already` of a line are in stock from the check before
 * (Check items again), or as many as were sold before their parcel had come (`soldBeforehand`).
 * Lines that are not part of `returnId` are refused (nothing is changed).
 *
 *   await db.transaction(async (tx) => {
 *     const restocked = await restockReturned(tx, ret.id, [{ returnLineId: 12, quantity: 1, note: 'As new' }], staff.id)
 *     await recordAction(tx, staff, 'return.received', 'return', ret.number, { restocked: restocked.length })
 *   })
 */
export async function restockReturned(
  tx: Tx,
  returnId: string,
  lines: readonly { returnLineId: number; quantity: number; already?: number | null; note?: string | null }[],
  staffId: string | null,
): Promise<RestockedLine[]> {
  if (!lines.length) return []
  const rows = await sizesReturned(tx, returnId, lines.map((l) => l.returnLineId))
  const restocked: RestockedLine[] = []
  // Of each size, shared among the lines that hold it.
  const sold = new Map<number, number>()
  for (const row of rows) {
    const { quantity, already = null, note = null } = lines.find((l) => l.returnLineId === row.id)!
    if (quantity > row.booked) throw new RangeError('restockReturned: more units than the return holds')
    const line = { returnLineId: row.id, variantId: row.variantId, quantity, backInStock: false, gone: 0 }
    if (!row.variantId) {
      restocked.push(line)
      continue
    }
    const before = already === null ? (sold.get(row.variantId) ?? (await soldBeforehand(tx, returnId, row.variantId))) : 0
    const there = already ?? Math.min(before, row.booked)
    sold.set(row.variantId, before - there)
    const movement = { variantId: row.variantId, reason: 'returned' as const, returnId, staffId, note }
    if (quantity >= there) {
      const moved = quantity > there ? await moveStock(tx, { ...movement, delta: quantity - there }) : null
      restocked.push(moved && !moved.ok ? { ...line, variantId: null } : { ...line, backInStock: moved?.backInStock ?? false })
    } else {
      const out = Math.min((await stockOf(tx, row.variantId)) ?? 0, there - quantity)
      if (out) await moveStock(tx, { ...movement, delta: -out, note: note ?? 'Items checked again' })
      restocked.push({ ...line, gone: there - quantity - out })
    }
  }
  return restocked
}

/**
 * Takes the pieces a return had put back (`restockReturned`) out of stock again, inside the caller's transaction, once
 * it turns out that they never came: as many as are left, since the others have been sold meanwhile. A size counted since
 * is left alone, as the count has found it without them. In the ledger it is `returned`, like the step it puts right.
 * Answers how many of each item were taken, which were counted, and the sizes that are sold out without them, a count
 * that found none included.
 */
export async function takeOutReturned(
  tx: Tx,
  returnId: string,
  lines: readonly { returnLineId: number; quantity: number }[],
  staffId: string | null,
  note: string,
): Promise<{ taken: Map<number, number>; counted: Set<number>; soldOut: number[] }> {
  const taken = new Map<number, number>()
  const counted = new Set<number>()
  const soldOut: number[] = []
  if (!lines.length) return { taken, counted, soldOut }
  for (const { id, variantId } of await sizesReturned(tx, returnId, lines.map((l) => l.returnLineId))) {
    const left = variantId ? await stockOf(tx, variantId) : undefined
    const [count] = left !== undefined
      ? await tx
          .select({ found: stockMovements.stockAfter })
          .from(stockMovements)
          .where(
            and(
              eq(stockMovements.variantId, variantId!),
              eq(stockMovements.reason, 'correction'),
              gt(stockMovements.id, sql`(select max(m.id) from ${stockMovements} m where m.variant_id = ${variantId} and m.return_id = ${returnId} and m.reason = 'returned' and m.delta > 0)`),
            ),
          )
          .orderBy(desc(stockMovements.id))
          .limit(1)
      : []
    if (count) counted.add(id)
    const out = count ? 0 : Math.min(left ?? 0, lines.find((l) => l.returnLineId === id)!.quantity)
    if (out) await moveStock(tx, { variantId: variantId!, delta: -out, reason: 'returned', returnId, staffId, note })
    if (left === out && (out || count?.found === 0)) soldOut.push(variantId!)
    taken.set(id, out)
  }
  return { taken, counted, soldOut }
}
