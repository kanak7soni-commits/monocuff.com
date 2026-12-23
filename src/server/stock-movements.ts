import 'server-only'

import { and, eq, inArray, sql } from 'drizzle-orm'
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
}

/**
 * Puts returned pieces back into stock when a return is received, inside the caller's transaction:
 * the units of each chosen line that can be sold again go back to the size it was bought in, written to the ledger as
 * `returned` with the return, the staff member and the condition note. A customer's return request
 * itself never moves stock (src/server/returns.ts): the pieces are not on the shelf until they arrive.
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
  lines: readonly { returnLineId: number; quantity: number; note?: string | null }[],
  staffId: string | null,
): Promise<RestockedLine[]> {
  if (!lines.length) return []
  const ids = lines.map((l) => l.returnLineId)
  const rows = await tx
    .select({ id: returnLines.id, booked: returnLines.quantity, variantId: orderLines.variantId })
    .from(returnLines)
    .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
    .where(and(eq(returnLines.returnId, returnId), inArray(returnLines.id, ids)))
    // Sizes are changed in variant order, as the order engine does, so concurrent changes queue instead of deadlocking.
    .orderBy(orderLines.variantId)
  if (rows.length !== new Set(ids).size) throw new RangeError('restockReturned: a line is not part of this return')
  const restocked: RestockedLine[] = []
  for (const row of rows) {
    const { quantity, note = null } = lines.find((l) => l.returnLineId === row.id)!
    if (quantity > row.booked) throw new RangeError('restockReturned: more units than the return holds')
    if (!row.variantId || quantity <= 0) {
      restocked.push({ returnLineId: row.id, variantId: null, quantity, backInStock: false })
      continue
    }
    const moved = await moveStock(tx, { variantId: row.variantId, delta: quantity, reason: 'returned', returnId, staffId, note })
    restocked.push({
      returnLineId: row.id,
      variantId: moved.ok ? row.variantId : null,
      quantity,
      backInStock: moved.ok && moved.backInStock,
    })
  }
  return restocked
}
