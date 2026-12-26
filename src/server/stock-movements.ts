import 'server-only'

import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm'
import type { Tx } from './db/client'
import { orderLines, returnLines, staffActions, stockMovements, variants, type StockReason } from './db/schema'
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

/** An item of a return as it was put back into stock. What became of its size as a whole is told once, with the first item of that size. */
export interface RestockedLine {
  returnLineId: number
  /** Null when the size has since been deleted from the catalogue: nothing could be put back. */
  variantId: number | null
  quantity: number
  /** The size went from none to some (send the waiting Notify me requests their message). */
  backInStock: boolean
  /** The size is sold out without the units a check before had put there: the customers told of them wait again (`waitAgain`). */
  soldOut: boolean
  /** Units of the size a check before had put there, which are not to stay and had been sold. */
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
 * What an order gave up without its coming back into stock, before its parcel had left: cancelled, one of its items cancelled, or
 * changed to another size. Kept with the step in History, by size (`soldBeforehand`): nobody waits for these pieces any more.
 */
export function notPutBack(pieces: readonly { variantId: number | null; quantity: number }[]): { notPutBack?: Record<string, number> } {
  const sizes = new Map<number, number>()
  for (const { variantId, quantity } of pieces) if (variantId && quantity) sizes.set(variantId, (sizes.get(variantId) ?? 0) + quantity)
  return sizes.size ? { notPutBack: Object.fromEntries(sizes) } : {}
}

/**
 * How many pieces of a size a return has put into stock beyond the `kept` ones its items count there from the check before: put
 * there by a receipt marked by mistake, or by a check corrected since, and sold before they could be taken out again. The orders
 * that bought them wait for them, but for those given up since (`notPutBack`). A count since has found the stock without them.
 */
async function soldBeforehand(tx: Tx, returnId: string, variantId: number, kept: number): Promise<number> {
  const [put] = await tx
    .select({ units: sql<number>`coalesce(sum(${stockMovements.delta}), 0)::int`, since: sql<string | null>`min(${stockMovements.createdAt})::text` })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.variantId, variantId),
        eq(stockMovements.returnId, returnId),
        eq(stockMovements.reason, 'returned'),
        gt(stockMovements.id, sql`coalesce((select max(m.id) from ${stockMovements} m where m.variant_id = ${variantId} and m.reason = 'correction'), 0)`),
      ),
    )
  const sold = put!.units - kept
  if (sold <= 0) return 0
  const [given] = await tx
    .select({ units: sql<number>`coalesce(sum((${staffActions.detail} -> 'notPutBack' ->> ${String(variantId)})::int), 0)::int` })
    .from(staffActions)
    .where(and(eq(staffActions.entity, 'order'), sql`${staffActions.createdAt} >= ${put!.since}::timestamptz`))
  return Math.max(0, sold - given!.units)
}

/**
 * Puts returned pieces back into stock when a return is received, inside the caller's transaction:
 * the units of each chosen line that can be sold again go back to the size it was bought in, written to the ledger as
 * `returned` with the return, the staff member and the condition note. A customer's return request
 * itself never moves stock (src/server/returns.ts): the pieces are not on the shelf until they arrive.
 * Received once more, a return moves only the difference: `already` of a line are in stock from the check before
 * (Check items again), and with them as many as were sold before they could be taken out of it (`soldBeforehand`).
 * Each size is counted as a whole, as two items of a return can be of one size: the pieces that wait for it do not
 * depend on which of the two is in good condition.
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
  const rows = (await sizesReturned(tx, returnId, lines.map((l) => l.returnLineId))).map((row) => ({ ...lines.find((l) => l.returnLineId === row.id)!, ...row }))
  if (rows.some((row) => row.quantity > row.booked)) throw new RangeError('restockReturned: more units than the return holds')
  const restocked: RestockedLine[] = []
  for (const variantId of new Set(rows.map((row) => row.variantId))) {
    const items = rows.filter((row) => row.variantId === variantId)
    const all = (units: (row: (typeof rows)[number]) => number) => items.reduce((total, row) => total + units(row), 0)
    // Kept from other changes first: a count saved at the same moment is then read with the size's movements.
    const left = variantId ? await stockOf(tx, variantId) : undefined
    const size = { variantId: left === undefined ? null : variantId, backInStock: false, soldOut: false, gone: 0 }
    if (variantId && left !== undefined) {
      const [quantity, kept] = [all((row) => row.quantity), all((row) => row.already ?? 0)]
      const there = Math.min(kept + (await soldBeforehand(tx, returnId, variantId, kept)), Math.max(kept, all((row) => row.booked)))
      // More than are there go in; those that are not to stay come out, as many as have not been sold.
      const delta = Math.max(quantity - there, -left)
      // The words written of the pieces that go in: what is said of a damaged one explains only what comes out.
      const note = [...new Set(items.flatMap((row) => (delta < 0 || row.quantity ? (row.note ?? []) : [])))].join('; ') || (delta > 0 ? 'Returned in good condition' : 'Items checked again')
      if (delta) await moveStock(tx, { variantId, delta, reason: 'returned', returnId, staffId, note })
      size.backInStock = left <= 0 && delta > 0
      size.soldOut = delta < 0 && left + delta === 0
      size.gone = there + delta - quantity
    }
    items.forEach((row, i) => restocked.push({ returnLineId: row.id, quantity: row.quantity, ...(i ? { ...size, backInStock: false, soldOut: false, gone: 0 } : size) }))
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
