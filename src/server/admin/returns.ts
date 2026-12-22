import 'server-only'

import { and, asc, count, desc, eq, gte, ilike, inArray, lt, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import {
  RETURN_CANCEL_REASONS,
  canCancelReturn,
  istDayStart,
  isReturnNumber,
  likePattern,
  lineTitle,
  orderNumberFromSearch,
  refundBackTo,
  returnNumberFromSearch,
  type ReturnCancelReason,
} from '@/lib/admin-orders'
import { countLabel } from '@/lib/admin-format'
import { pageWindow, type SortState } from '@/lib/admin-query'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { addDays, formatWeekdayDate } from '@/lib/dates'
import { formatINR, type Paise } from '@/lib/money'
import { refundDestination, refundSummary, type OrderFees, type RefundSummary } from '@/lib/refunds'
import { statusChip } from '@/ui/admin/StatusChip'
import { inSentence } from '@/ui/ShopTheLook/words'
import { db, type Tx } from '../db/client'
import { orderLines, orders, payments, refunds, returnLines, returns, shipments, variants } from '../db/schema'
import { sendReturnCancelled, sendReturnPickedUp, sendReturnReceived } from '../messages'
import { deliveredOn, returnWindowOf } from '../returns'
import { moveStock, restockReturned } from '../stock-movements'
import { listActions, recordAction, type AuditEntry } from './audit'
import { can, type Permission } from './permissions'
import { listRefunds, payeeOf, paymentRefundDue, paymentTook, recordAndPay, refundRouteFields, type Actor, type RefundView } from './refunds'
import { refusalFor } from './session'
import { notifyBackInStock } from './stock'
import { Refusal, transact } from './tx'

/*
 * Returns in the office (ADMIN.md, screen 4). A customer books a return from their account
 * (src/server/returns.ts), which schedules the pickup and moves no stock. Then:
 *
 *   pickup_scheduled → picked_up (exchange sizes handed over at the same visit leave stock)
 *     → received (each piece restocked or not, with its condition)
 *     → refunded (the refund is paid; src/server/admin/refunds.ts) or exchanged (nothing to refund)
 *   requested | pickup_scheduled → cancelled
 *
 * Each step checks the permission, validates with zod, locks the order and then the return in one
 * transaction, moves stock through the ledger, writes the audit log, and writes the customer's
 * message to the outbox in that same transaction. The Server Actions (src/app/actions/admin/returns.ts) refresh the shop.
 */

type ReturnRow = typeof returns.$inferSelect
type ReturnStatus = ReturnRow['status']

/* ───────────────────────── The list ───────────────────────── */

export const RETURN_PAGE_SIZE = 50
export const RETURN_SORTS = ['requested', 'pickup', 'amount'] as const
export type ReturnSort = (typeof RETURN_SORTS)[number]
export const RETURN_STATUSES = returns.status.enumValues

export interface ReturnFilter {
  /** Return or order number, customer name, mobile or email. */
  q?: string
  status?: ReturnStatus
  /** Requested on or after / on or before (YYYY-MM-DD, IST). */
  from?: string
  to?: string
  sort?: SortState<ReturnSort>
  page?: number
  pageSize?: number
}

export interface ReturnListRow {
  id: string
  number: string
  orderNumber: string
  customer: string
  city: string
  status: ReturnStatus
  resolution: 'refund' | 'exchange'
  items: number
  refundAmount: Paise
  pickupDate: string | null
  createdAt: Date
}

function listConditions(filter: ReturnFilter): SQL | undefined {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    const returnNumber = returnNumberFromSearch(q)
    const orderNumber = orderNumberFromSearch(q)
    const digits = q.replace(/\D/g, '')
    const match = [
      ilike(returns.number, likePattern(q)),
      ilike(orders.number, likePattern(q)),
      ilike(orders.email, likePattern(q)),
      sql`${orders.shippingAddress}->>'fullName' ilike ${likePattern(q)}`,
    ]
    if (returnNumber) match.push(eq(returns.number, returnNumber))
    if (orderNumber) match.push(eq(orders.number, orderNumber))
    if (digits.length >= 4 && /^[\d\s+()-]+$/.test(q)) match.push(ilike(orders.mobile, likePattern(digits.length > 10 ? digits.slice(-10) : digits)))
    where.push(or(...match)!)
  }
  if (filter.status) where.push(eq(returns.status, filter.status))
  const from = istDayStart(filter.from)
  const to = istDayStart(filter.to)
  if (from) where.push(gte(returns.createdAt, from))
  if (to) where.push(lt(returns.createdAt, addDays(to, 1)))
  return where.length ? and(...where) : undefined
}

/** One page of returns, newest first unless sorted otherwise, and how many match. */
export async function listReturns(filter: ReturnFilter = {}): Promise<{ rows: ReturnListRow[]; total: number }> {
  const where = listConditions(filter)
  const sort = filter.sort ?? { key: 'requested', dir: 'desc' }
  const column = sort.key === 'pickup' ? returns.pickupDate : sort.key === 'amount' ? returns.refundAmount : returns.createdAt
  const { offset, limit } = pageWindow(filter.page ?? 1, filter.pageSize ?? RETURN_PAGE_SIZE)
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        id: returns.id,
        number: returns.number,
        orderNumber: orders.number,
        address: orders.shippingAddress,
        status: returns.status,
        resolution: returns.resolution,
        refundAmount: returns.refundAmount,
        pickupDate: returns.pickupDate,
        createdAt: returns.createdAt,
        items: sql<number>`(select coalesce(sum(rl.quantity), 0) from return_lines rl where rl.return_id = "returns"."id")::int`,
      })
      .from(returns)
      .innerJoin(orders, eq(orders.id, returns.orderId))
      .where(where)
      .orderBy(sort.dir === 'asc' ? sql`${column} asc nulls last` : sql`${column} desc nulls last`, desc(returns.number))
      .offset(offset)
      .limit(limit),
    db.select({ total: count() }).from(returns).innerJoin(orders, eq(orders.id, returns.orderId)).where(where),
  ])
  return {
    rows: rows.map((r) => ({
      id: r.id,
      number: r.number,
      orderNumber: r.orderNumber,
      customer: r.address.fullName,
      city: r.address.city,
      status: r.status,
      resolution: r.resolution,
      items: Number(r.items),
      refundAmount: r.refundAmount,
      pickupDate: r.pickupDate,
      createdAt: r.createdAt,
    })),
    total: counted?.total ?? 0,
  }
}

/** How many returns wait at each step, for the shortcuts above the list. */
export async function returnQueueCounts(): Promise<Record<'toPickUp' | 'pickedUp' | 'received', number>> {
  const rows = await db
    .select({ status: returns.status, n: count() })
    .from(returns)
    .where(inArray(returns.status, ['requested', 'pickup_scheduled', 'picked_up', 'received']))
    .groupBy(returns.status)
  const of = (status: ReturnStatus) => rows.find((r) => r.status === status)?.n ?? 0
  return { toPickUp: of('requested') + of('pickup_scheduled'), pickedUp: of('picked_up'), received: of('received') }
}

/* ───────────────────────── One return ───────────────────────── */

export interface ReturnLineView {
  id: number
  orderLineId: number
  variantId: number | null
  name: string
  fabricLine: string
  colourName: string
  size: string
  sizeLabel: string
  imageSrc: string
  imageAlt: string
  /** What was paid for these units, after the order's discount. */
  paid: Paise
  quantity: number
  reason: string
  comment: string | null
  /** For an exchange: the size the customer wants instead, and how many are in stock now. */
  exchangeSize: string | null
  exchangeStock: number | null
  /** Once received: whether it went back into stock, and the condition noted. */
  received: { restocked: boolean; note: string | null } | null
}

export interface ReturnDetail {
  ret: ReturnRow
  order: {
    id: string
    number: string
    status: (typeof orders.$inferSelect)['status']
    email: string
    mobile: string
    userId: string | null
    customer: string
    paymentMethod: (typeof orders.$inferSelect)['paymentMethod']
    /** "the card ending 4417": where a refund back the way the customer paid goes, for staff. */
    refundsTo: string
    /** The last day to return from this order, or null before delivery. */
    returnUntil: Date | null
    /** The delivery and cash on delivery fees the order was charged: refunded by hand when the fault is ours (feesToRefundByHand). */
    fees: OrderFees
  }
  lines: ReturnLineView[]
  /** The refunds recorded for this return. */
  refunds: RefundView[]
  /** What the order's payments took and what can still be refunded. */
  money: RefundSummary
  history: AuditEntry[]
}

/** What one receive recorded for each line, kept in the audit entry. */
interface ReceivedLine {
  id: number
  restocked: boolean
  note: string | null
}

/** Everything the return's page shows, or null for an unknown number. */
export async function getReturnDetail(number: string): Promise<ReturnDetail | null> {
  if (!isReturnNumber(number)) return null
  const [ret] = await db.select().from(returns).where(eq(returns.number, number)).limit(1)
  if (!ret) return null
  const [[order], lineRows, paymentRows, allRefunds, history, [shipment]] = await Promise.all([
    db.select().from(orders).where(eq(orders.id, ret.orderId)).limit(1),
    db
      .select({ line: returnLines, ordered: orderLines })
      .from(returnLines)
      .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
      .where(eq(returnLines.returnId, ret.id))
      .orderBy(asc(returnLines.id)),
    db.select().from(payments).where(eq(payments.orderId, ret.orderId)).orderBy(asc(payments.createdAt)),
    listRefunds(ret.orderId),
    listActions({ entity: 'return', entityId: ret.number }, { limit: 100 }),
    db.select({ events: shipments.events }).from(shipments).where(eq(shipments.orderId, ret.orderId)).limit(1),
  ])
  if (!order) return null

  const exchangeStock = await exchangeStockFor(lineRows.map(({ line, ordered }) => ({ id: line.id, ordered, exchangeSize: line.exchangeSize })))
  const received = (history.find((h) => h.action === 'return.received')?.detail.lines ?? []) as ReceivedLine[]
  const captured = paymentRows.find((p) => p.status === 'captured' && !paymentRefundDue(p))
  const delivered = deliveredOn({ status: order.status, estimatedDelivery: order.estimatedDelivery, shipment: shipment ?? null })
  return {
    ret,
    order: {
      id: order.id,
      number: order.number,
      status: order.status,
      email: order.email,
      mobile: order.mobile,
      userId: order.userId,
      customer: order.shippingAddress.fullName,
      paymentMethod: order.paymentMethod,
      refundsTo: refundBackTo(captured ?? (order.paymentMethod ? { method: order.paymentMethod } : null)),
      returnUntil: delivered ? addDays(delivered, returnWindowOf(order)) : null,
      fees: { delivery: order.deliveryFee, cod: order.codFee },
    },
    lines: lineRows.map(({ line, ordered }) => {
      const got = received.find((r) => r.id === line.id)
      return {
        id: line.id,
        orderLineId: line.orderLineId,
        variantId: ordered.variantId,
        name: ordered.name,
        fabricLine: ordered.fabricLine,
        colourName: ordered.colourName,
        size: ordered.size,
        sizeLabel: ordered.sizeLabel,
        imageSrc: ordered.imageSrc,
        imageAlt: ordered.imageAlt,
        paid: line.paid,
        quantity: line.quantity,
        reason: line.reason,
        comment: line.comment,
        exchangeSize: line.exchangeSize,
        exchangeStock: exchangeStock.get(line.id)?.stock ?? null,
        received: got ? { restocked: got.restocked, note: got.note } : null,
      }
    }),
    refunds: allRefunds.filter((r) => r.returnId === ret.id),
    money: refundSummary(
      paymentRows.map((p) => ({ id: p.id, amount: p.amount, method: p.method, taken: paymentTook(p), refundDue: paymentRefundDue(p) })),
      allRefunds.map((r) => ({ paymentId: r.paymentId, amount: r.amount, status: r.status })),
    ),
    history,
  }
}

/**
 * The size an exchange sends out, for each exchange line: the same product in the colour bought,
 * in the size asked for. Read with `tx` to lock nothing; the pickup locks what it takes.
 */
async function exchangeStockFor(
  lines: readonly { id: number; ordered: typeof orderLines.$inferSelect; exchangeSize: string | null }[],
  tx: Tx | typeof db = db,
): Promise<Map<number, { variantId: number; stock: number }>> {
  const out = new Map<number, { variantId: number; stock: number }>()
  for (const { id, ordered, exchangeSize } of lines) {
    if (!exchangeSize || !ordered.variantId || !ordered.productId) continue
    const [bought] = await tx.select({ colourId: variants.colourId }).from(variants).where(eq(variants.id, ordered.variantId)).limit(1)
    if (!bought) continue
    const [other] = await tx
      .select({ id: variants.id, stock: variants.stock })
      .from(variants)
      .where(and(eq(variants.productId, ordered.productId), eq(variants.colourId, bought.colourId), eq(variants.size, exchangeSize)))
      .limit(1)
    if (other) out.set(id, { variantId: other.id, stock: other.stock })
  }
  return out
}

/* ───────────────────────── Shared pieces of the steps ───────────────────────── */

const returnNumber = z.string().trim().refine(isReturnNumber, 'This return could not be found. Please reload the page.')

function denied(actor: Actor, permission: Permission): AdminResult | null {
  return can(actor.role, permission) ? null : refused(refusalFor(permission))
}

/** Locks the return's order, then the return (the order engine's order of locks), and reads both. */
async function lockReturn(tx: Tx, number: string): Promise<{ ret: ReturnRow; order: typeof orders.$inferSelect } | null> {
  const [ref] = await tx.select({ orderId: returns.orderId }).from(returns).where(eq(returns.number, number)).limit(1)
  if (!ref) return null
  const [order] = await tx.select().from(orders).where(eq(orders.id, ref.orderId)).for('update')
  const [ret] = await tx.select().from(returns).where(eq(returns.number, number)).for('update')
  return order && ret ? { ret, order } : null
}

function returnIs(ret: ReturnRow): string {
  return `Return ${ret.number} is ${statusChip('return', ret.status).label.toLowerCase()}`
}

/** The return's lines with what was bought, inside the caller's transaction. */
async function linesOf(tx: Tx, returnId: string) {
  return tx
    .select({ line: returnLines, ordered: orderLines })
    .from(returnLines)
    .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
    .where(eq(returnLines.returnId, returnId))
    .orderBy(asc(returnLines.id))
}

/** "your card ending 4417": where the order's refund goes back to, for the customer's messages. */
async function refundsTo(tx: Tx, order: typeof orders.$inferSelect): Promise<string> {
  const rows = await tx.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(asc(payments.createdAt))
  const captured = rows.find((p) => p.status === 'captured' && !paymentRefundDue(p))
  if ((captured?.method ?? order.paymentMethod) === 'cod') return 'the UPI ID or bank account you give us'
  return refundDestination({ method: 'original', paidBy: captured?.method ?? order.paymentMethod, cardLast4: captured?.cardLast4, upiId: captured?.upiId })
}

/* ───────────────────────── Mark picked up ───────────────────────── */

const pickSchema = z.object({ number: returnNumber })

/**
 * Mark picked up: the courier has collected the return. Exchange sizes are handed over at the
 * same visit, so they leave stock now (a size that has sold out meanwhile is refused, and nothing
 * changes). The customer is told what happens next. Needs returns.process.
 */
export async function markPickedUp(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = pickSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)

  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, parsed.data.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    if (ret.status === 'picked_up') return refused(`Return ${ret.number} is already marked as picked up.`)
    if (ret.status !== 'requested' && ret.status !== 'pickup_scheduled') return refused(`${returnIs(ret)}, so it cannot be marked as picked up.`)

    const lines = await linesOf(tx, ret.id)
    const sizes = await exchangeStockFor(lines.map(({ line, ordered }) => ({ id: line.id, ordered, exchangeSize: line.exchangeSize })), tx)
    const handed: string[] = []
    // Sizes in variant order, as everywhere stock moves.
    const exchanges = lines.filter(({ line }) => line.exchangeSize).sort((a, b) => (sizes.get(a.line.id)?.variantId ?? 0) - (sizes.get(b.line.id)?.variantId ?? 0))
    for (const { line, ordered } of exchanges) {
      const size = sizes.get(line.id)
      const named = lineTitle({ name: ordered.name, colourName: ordered.colourName, size: line.exchangeSize! })
      const title = inSentence(named)
      if (!size) throw new Refusal(refused(`${named} is no longer available, so the exchange cannot be completed. Please contact the customer to offer a refund instead.`))
      const moved = await moveStock(tx, {
        variantId: size.variantId,
        delta: -line.quantity,
        reason: 'exchange',
        returnId: ret.id,
        orderId: order.id,
        staffId: actor.id,
        note: `Exchange for size ${ordered.size}, return ${ret.number}`,
      })
      if (!moved.ok) {
        throw new Refusal(
          refused(
            `${moved.stock === 0 ? `${named} is out of stock` : `Only ${moved.stock} of ${title} ${moved.stock === 1 ? 'is' : 'are'} in stock`}, so the exchange cannot be completed. Adjust the stock if more items have arrived, or contact the customer to offer a refund.`,
          ),
        )
      }
      for (let n = 0; n < line.quantity; n++) handed.push(line.exchangeSize!)
    }

    await tx.update(returns).set({ status: 'picked_up' }).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.picked_up', 'return', ret.number, { order: order.number, ...(handed.length ? { handedOver: handed } : {}) })
    const exchangeOnly = lines.every(({ line }) => line.exchangeSize)
    await sendReturnPickedUp(
      {
        email: order.email,
        mobile: order.mobile,
        returnNumber: ret.number,
        newSizes: handed,
        exchangeOnly,
        refund: ret.refundAmount > 0 ? { amount: ret.refundAmount, destination: await refundsTo(tx, order) } : null,
      },
      tx,
    )
    return {
      ok: true,
      message: `Return ${ret.number} marked as picked up.${handed.length ? ` ${countLabel(handed.length, 'exchange item')} deducted from stock.` : ''} The customer has been notified.`,
    }
  })
}

/* ───────────────────────── Mark received ───────────────────────── */

const receiveSchema = z.object({
  number: returnNumber,
  lines: z
    .array(
      z.object({
        id: z.coerce.number().int().positive(),
        restock: z.boolean(),
        note: z
          .string()
          .trim()
          .max(200, 'Use 200 characters or fewer.')
          .optional()
          .transform((v) => v || null),
      }),
    )
    .min(1, 'Confirm the items received.'),
})

export type ReceiveInput = z.input<typeof receiveSchema>

/**
 * Mark received: the return has reached us and been checked. Each piece goes back into
 * stock or not (a damaged piece stays out), with a note of its condition; sizes that come back
 * send their Notify me messages. The customer is told the refund follows. Needs returns.process.
 */
export async function markReceived(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = receiveSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data

  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    if (ret.status === 'received') return refused(`Return ${ret.number} is already marked as received.`)
    if (ret.status === 'requested' || ret.status === 'pickup_scheduled') return refused(`Return ${ret.number} has not been picked up yet. Mark it as picked up first.`)
    if (ret.status !== 'picked_up') return refused(`${returnIs(ret)}, so it cannot be marked as received.`)

    const lines = await linesOf(tx, ret.id)
    const ids = new Set(lines.map(({ line }) => line.id))
    const given = new Set(input.lines.map((l) => l.id))
    if (given.size !== input.lines.length || given.size !== ids.size || [...given].some((id) => !ids.has(id))) {
      return refused('The items in this return have changed. Please reload the page and try again.')
    }

    const restock = input.lines.filter((l) => l.restock).map((l) => ({ returnLineId: l.id, note: l.note ?? 'Returned in good condition' }))
    const restocked = await restockReturned(tx, ret.id, restock, actor.id)
    const notified = await notifyBackInStock(
      tx,
      restocked.filter((r) => r.backInStock && r.variantId).map((r) => r.variantId!),
    )
    await tx.update(returns).set({ status: 'received' }).where(eq(returns.id, ret.id))
    const pieces = restocked.filter((r) => r.variantId !== null).reduce((n, r) => n + r.quantity, 0)
    await recordAction(tx, actor, 'return.received', 'return', ret.number, {
      order: order.number,
      lines: input.lines.map((l): ReceivedLine & { name: string } => ({
        id: l.id,
        name: lines.find(({ line }) => line.id === l.id)!.ordered.name,
        restocked: l.restock && restocked.some((r) => r.returnLineId === l.id && r.variantId !== null),
        note: l.note,
      })),
      restocked: pieces,
      ...(notified ? { notified } : {}),
    })
    const exchangeOnly = lines.every(({ line }) => line.exchangeSize)
    await sendReturnReceived(
      {
        email: order.email,
        mobile: order.mobile,
        returnNumber: ret.number,
        newSizes: lines.filter(({ line }) => line.exchangeSize).map(({ line }) => line.exchangeSize!),
        exchangeOnly,
        refund: ret.refundAmount > 0 ? { amount: ret.refundAmount, destination: await refundsTo(tx, order) } : null,
      },
      tx,
    )
    const next = ret.refundAmount > 0 ? ` Next, refund ${formatINR(ret.refundAmount)}.` : ' Next, mark it as exchanged.'
    return {
      ok: true,
      message: `Return ${ret.number} marked as received, ${pieces ? `${countLabel(pieces, 'item')} returned to stock` : 'no items returned to stock'}.${next}`,
    }
  })
}

/* ───────────────────────── Refund a return ───────────────────────── */

const refundReturnSchema = z
  .object({
    number: returnNumber,
    note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  })
  .and(refundRouteFields)

/**
 * Refund a received return: records the refund against the order (never more than the value of
 * the items returned, nor more than is left to refund on the order) and pays it, back the way
 * the customer paid, or for cash on delivery to a UPI ID or bank account with the transfer's
 * reference. The return is then refunded and the customer told how much, where and by when.
 * Needs refunds.issue (owners and managers).
 */
export async function refundReturn(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult<{ refundId?: string }>> {
  const no = denied(actor, 'refunds.issue')
  if (no) return no
  const parsed = refundReturnSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const [ref] = await db
    .select({ id: returns.id, orderNumber: orders.number, refundAmount: returns.refundAmount })
    .from(returns)
    .innerJoin(orders, eq(orders.id, returns.orderId))
    .where(eq(returns.number, input.number))
    .limit(1)
  if (!ref) return refused('This return could not be found. Please reload the page.')

  return recordAndPay(
    actor,
    ref.orderNumber,
    {
      method: input.method,
      amount: input.amount,
      payee: payeeOf(input),
      reference: input.reference,
      reason: 'returned',
      returnId: ref.id,
      note: input.note || null,
    },
    {
      // Under the order's lock: the return must still be waiting for its refund, and the amount within its items' value.
      lockReturn: async (tx) => {
        const [ret] = await tx.select().from(returns).where(eq(returns.id, ref.id)).for('update')
        if (!ret) return 'This return could not be found. Please reload the page.'
        if (ret.status === 'refunded') return `Return ${ret.number} has already been refunded.`
        if (ret.status !== 'received') {
          return ret.status === 'picked_up' || ret.status === 'requested' || ret.status === 'pickup_scheduled'
            ? `Return ${ret.number} has not been received and checked yet. Mark it as received first.`
            : `${returnIs(ret)}, so it cannot be refunded.`
        }
        // A refund the payment provider did not answer is paid as it is, never recorded again.
        const [waiting] = await tx
          .select({ amount: refunds.amount })
          .from(refunds)
          .where(and(eq(refunds.returnId, ret.id), eq(refunds.status, 'pending')))
          .limit(1)
        if (waiting) return `A refund of ${formatINR(waiting.amount)} is already due for return ${ret.number}. Pay that refund on this page instead.`
        if (input.amount > ret.refundAmount) {
          return { field: 'amount', message: `The maximum refund for this return is ${formatINR(ret.refundAmount)}, the value of the items returned for a refund.` }
        }
        return null
      },
    },
    now,
  )
}

/* ───────────────────────── Mark exchanged ───────────────────────── */

/**
 * Mark exchanged: a received return with nothing to refund (every item was exchanged, and the new
 * sizes were handed over at pickup) is closed. Needs returns.process.
 */
export async function markExchanged(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = pickSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, parsed.data.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    if (ret.status === 'exchanged') return refused(`Return ${ret.number} is already marked as exchanged.`)
    if (ret.status !== 'received') return refused(`${returnIs(ret)}. Mark it as received before completing the exchange.`)
    if (ret.refundAmount > 0) return refused(`Return ${ret.number} has a refund of ${formatINR(ret.refundAmount)} due. Issue the refund instead.`)
    await tx.update(returns).set({ status: 'exchanged' }).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.exchanged', 'return', ret.number, { order: order.number })
    return { ok: true, message: `Return ${ret.number} marked as exchanged.` }
  })
}

/* ───────────────────────── Cancel ───────────────────────── */

const cancelSchema = z.object({
  number: returnNumber,
  reason: z.enum(RETURN_CANCEL_REASONS.map((r) => r.value) as [ReturnCancelReason, ...ReturnCancelReason[]], {
    message: 'Choose a reason.',
  }),
  note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
})

/**
 * Cancel a return before the courier collects it: the pickup is called off and its items can be
 * returned again within the window. The customer is told. Needs returns.cancel (owners and managers).
 */
export async function cancelReturn(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'returns.cancel')
  if (no) return no
  const parsed = cancelSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data

  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused('This return could not be found. Please reload the page.')
    const { ret, order } = found
    if (ret.status === 'cancelled') return refused(`Return ${ret.number} is already cancelled.`)
    if (!canCancelReturn(ret.status)) return refused(`${returnIs(ret)}, so it can no longer be cancelled.`)
    await tx.update(returns).set({ status: 'cancelled' }).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.cancelled', 'return', ret.number, {
      order: order.number,
      reason: input.reason,
      ...(input.note ? { note: input.note } : {}),
    })
    const lines = await linesOf(tx, ret.id)
    const [shipment] = await tx.select({ events: shipments.events }).from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
    const delivered = deliveredOn({ status: order.status, estimatedDelivery: order.estimatedDelivery, shipment: shipment ?? null })
    const until = delivered ? addDays(delivered, returnWindowOf(order)) : null
    await sendReturnCancelled(
      {
        email: order.email,
        mobile: order.mobile,
        returnNumber: ret.number,
        newSizes: lines.filter(({ line }) => line.exchangeSize).map(({ line }) => line.exchangeSize!),
        exchangeOnly: lines.every(({ line }) => line.exchangeSize),
        askedByCustomer: input.reason === 'customer',
        returnUntil: until && until > now ? formatWeekdayDate(until) : null,
      },
      tx,
    )
    return { ok: true, message: `Return ${ret.number} cancelled. The pickup is cancelled and the customer has been notified.` }
  })
}
