import 'server-only'

import { and, eq, sql } from 'drizzle-orm'
import type { Tx } from './db/client'
import { stockMovements, variants, type StockReason } from './db/schema'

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
