import 'server-only'

import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { refundReasonLabel, REFUND_REASONS } from '@/lib/admin-orders'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { formatWeekdayDate } from '@/lib/dates'
import { isOrderNumber } from '@/lib/ids'
import { formatINR, type Paise } from '@/lib/money'
import {
  maskAccount,
  parseRupees,
  refundDestination,
  refundExpectedBy,
  refundSpeed,
  refundSummary,
  refundWindow,
  type RefundMethod,
  type RefundPayee,
  type RefundSummary,
} from '@/lib/refunds'
import { db, type Tx } from '../db/client'
import { orders, payments, refunds, returns, staff as staffTable, type PaymentEvent } from '../db/schema'
import { sendRefundIssued } from '../messages'
import { REFUND_DUE, paymentProvider } from '../orders'
import { isUpiId } from '../payments/types'
import { recordAction } from './audit'
import { can, type StaffRole } from './permissions'
import { refusalFor } from './session'

/**
 * Money given back (ADMIN.md: refunds). A refund is recorded against one of the order's payments
 * and never takes the order's refunds past what was paid (src/lib/refunds.ts does the sums, from
 * the stored payments and refunds, never from the order's lines).
 *
 * - `pending` ("To pay"): recorded, not yet paid back. Cancelling a paid order leaves one; so does
 *   a payment provider that did not answer.
 * - `processed` ("Paid back"): sent. Back the way the customer paid (`original`, through the
 *   payment provider, which gives the reference), or for cash on delivery to a UPI ID or a bank
 *   account (`upi`, `bank`) once staff have made the transfer and typed its reference.
 *
 * Once a refund is paid the customer is told how much, where it goes and the day it arrives by;
 * a return's refund also marks the return refunded. A payment marked refund due by the order
 * engine (REFUND_DUE) is owed back until refunds recorded against it cover it.
 */

export interface Actor {
  id: string
  role: StaffRole
}

type PaymentRow = typeof payments.$inferSelect
type RefundRow = typeof refunds.$inferSelect

/** The payment took money (captured, perhaps after its order had closed). */
export function paymentTook(payment: Pick<PaymentRow, 'status' | 'events'>): boolean {
  return payment.status === 'captured' || payment.events.some((e) => e.type === 'captured')
}

/** The order engine marked the payment for a refund: money taken for an order that no longer wanted it. */
export function paymentRefundDue(payment: Pick<PaymentRow, 'events'>): boolean {
  return payment.events.some((e) => e.type === REFUND_DUE)
}

export interface RefundState {
  payments: PaymentRow[]
  refunds: RefundRow[]
  summary: RefundSummary
}

/** An order's payments and refunds, and what can still be refunded (inside the caller's transaction, after locking the order). */
export async function refundState(tx: Tx | typeof db, orderId: string): Promise<RefundState> {
  const [paymentRows, refundRows] = await Promise.all([
    tx.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(asc(payments.createdAt)),
    tx.select().from(refunds).where(eq(refunds.orderId, orderId)).orderBy(asc(refunds.createdAt)),
  ])
  const summary = refundSummary(
    paymentRows.map((p) => ({ id: p.id, amount: p.amount, method: p.method, taken: paymentTook(p), refundDue: paymentRefundDue(p) })),
    refundRows.map((r) => ({ paymentId: r.paymentId, amount: r.amount, status: r.status })),
  )
  return { payments: paymentRows, refunds: refundRows, summary }
}

/** The payment a refund goes against: the one asked for, else the order's own payment with the most left to refund. */
function paymentToRefund(state: RefundState, paymentId?: string | null): PaymentRow | null {
  if (paymentId) return state.payments.find((p) => p.id === paymentId && paymentTook(p)) ?? null
  const left = (p: PaymentRow) => state.summary.payments.find((s) => s.id === p.id)?.refundable ?? 0
  const candidates = state.payments.filter((p) => paymentTook(p) && left(p) > 0)
  const own = candidates.filter((p) => !paymentRefundDue(p))
  return [...(own.length ? own : candidates)].sort((a, b) => left(b) - left(a))[0] ?? null
}

/** "₹68,500 was paid and ₹12,800 has already been refunded", for refusals. */
function paidAndRefunded(summary: RefundSummary): string {
  return summary.refunded > 0
    ? `${formatINR(summary.paid)} was paid and ${formatINR(summary.refunded)} has already been refunded`
    : `${formatINR(summary.paid)} was paid`
}

/* ───────────────────────── Input ───────────────────────── */

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/

const amountField = z
  .string()
  .trim()
  .min(1, 'Enter the amount to refund, in rupees.')
  .transform((value, ctx) => {
    const paise = parseRupees(value)
    if (paise === null || paise <= 0) {
      ctx.addIssue({ code: 'custom', message: 'Enter the amount in rupees, for example 12800 or 12,800.' })
      return z.NEVER
    }
    return paise
  })

const referenceField = z
  .string()
  .trim()
  .max(64, 'Enter a reference of up to 64 characters.')
  .regex(/^[\w./-]*$/, 'Enter the reference as the bank or payment provider gave it: letters, digits, dashes and slashes.')
  .optional()
  .transform((value) => value || undefined)

/**
 * The fields every refund form sends: the amount (rupees, as typed), where it goes, the details a
 * UPI ID or bank account needs, and the transfer's reference. Field names match the forms.
 */
export const refundRouteFields = z
  .object({
    amount: amountField,
    method: z.enum(['original', 'upi', 'bank'], { message: 'Choose where the refund goes.' }),
    upiId: z.string().trim().max(320).optional(),
    accountName: z.string().trim().max(120).optional(),
    accountNumber: z
      .string()
      .trim()
      .transform((v) => v.replace(/\s+/g, ''))
      .optional(),
    ifsc: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .optional(),
    reference: referenceField,
  })
  .superRefine((value, ctx) => {
    if (value.method === 'upi' && !isUpiId(value.upiId ?? '')) {
      ctx.addIssue({ code: 'custom', path: ['upiId'], message: 'Enter the customer’s UPI ID, for example name@okicici.' })
    }
    if (value.method === 'bank') {
      if ((value.accountName ?? '').length < 2) ctx.addIssue({ code: 'custom', path: ['accountName'], message: 'Enter the name on the bank account.' })
      if (!/^\d{9,18}$/.test(value.accountNumber ?? '')) {
        ctx.addIssue({ code: 'custom', path: ['accountNumber'], message: 'Enter the account number: 9 to 18 digits.' })
      }
      if (!IFSC.test(value.ifsc ?? '')) ctx.addIssue({ code: 'custom', path: ['ifsc'], message: 'Enter the 11-character IFSC, for example HDFC0000123.' })
    }
    if (value.method !== 'original' && !value.reference) {
      ctx.addIssue({
        code: 'custom',
        path: ['reference'],
        message: 'Make the transfer first, then enter its reference (the UTR), so the refund can be traced.',
      })
    }
  })

/** Where a UPI or bank refund is paid, from the form's fields. */
export function payeeOf(route: z.infer<typeof refundRouteFields>): RefundPayee | null {
  if (route.method === 'upi') return { kind: 'upi', upiId: route.upiId!.trim() }
  if (route.method === 'bank') return { kind: 'bank', accountName: route.accountName!, accountNumber: route.accountNumber!, ifsc: route.ifsc! }
  return null
}

/** What the audit log keeps of a payee: never a full account number. */
function payeeForAudit(payee: RefundPayee | null): Record<string, string> | undefined {
  if (!payee) return undefined
  return payee.kind === 'upi' ? { upiId: payee.upiId } : { account: maskAccount(payee.accountNumber), ifsc: payee.ifsc }
}

/* ───────────────────────── Paying a refund ───────────────────────── */

/** What the customer is told once a refund is paid; sent after the transaction. */
interface RefundNotice {
  email: string
  mobile: string
  orderNumber: string
  returnNumber: string | null
  amount: Paise
  destination: string
  expectedBy: string
  window: string
  dependsOnBank: boolean
}

type Settled = { ok: true; notice: RefundNotice } | { ok: false; message: string; fieldErrors?: Record<string, string> }

/**
 * Pays a pending refund inside the caller's transaction, with the refund and its order locked:
 * through the payment provider when it goes back the way the customer paid (the refund's id is the
 * provider's idempotency key, so a retry never pays twice), or with the reference of a transfer
 * staff have made. Then the order's payment status, the return (if it refunds one) and the audit
 * log follow, and the customer's message is returned to send.
 */
async function settle(
  tx: Tx,
  actor: Actor,
  refund: RefundRow,
  order: typeof orders.$inferSelect,
  reference: string | undefined,
  now: Date,
): Promise<Settled> {
  const [payment] = refund.paymentId ? await tx.select().from(payments).where(eq(payments.id, refund.paymentId)) : []
  let providerRef = reference ?? null
  if (refund.method === 'original') {
    const provider = paymentProvider()
    if (provider.refund && payment) {
      try {
        providerRef = (await provider.refund({ refundId: refund.id, paymentId: payment.id, paymentRef: payment.providerRef, amount: refund.amount })).providerRef
      } catch (error) {
        console.error(`[refunds] ${refund.id}: the payment provider refused the refund`, error)
        return refused('The payment provider did not accept the refund just now. It is kept as to pay; please try again in a few minutes.')
      }
    } else if (!reference) {
      return {
        ok: false,
        message: 'Please check the details.',
        fieldErrors: { reference: 'Make the refund in the payment provider’s dashboard, then enter the reference it gives.' },
      }
    }
  } else if (!reference) {
    return { ok: false, message: 'Please check the details.', fieldErrors: { reference: 'Enter the reference of the transfer (the UTR).' } }
  }

  const [paid] = await tx
    .update(refunds)
    .set({ status: 'processed', providerRef, processedAt: now })
    .where(and(eq(refunds.id, refund.id), eq(refunds.status, 'pending')))
    .returning()
  if (!paid) return refused('This refund has already been paid.')

  const state = await refundState(tx, order.id)
  if (state.summary.paymentStatus && state.summary.paymentStatus !== order.paymentStatus) {
    await tx.update(orders).set({ paymentStatus: state.summary.paymentStatus }).where(eq(orders.id, order.id))
  }

  const speed = refundSpeed(refund.method, payment?.method ?? order.paymentMethod)
  const expectedBy = refundExpectedBy(now, speed)
  let returnNumber: string | null = null
  if (refund.returnId) {
    const [ret] = await tx
      .update(returns)
      .set({ status: 'refunded', refundedAt: now, refundExpectedBy: expectedBy.toISOString().slice(0, 10), refundAmount: refund.amount })
      .where(and(eq(returns.id, refund.returnId), eq(returns.status, 'received')))
      .returning({ number: returns.number })
    returnNumber = ret?.number ?? null
    if (ret) await recordAction(tx, actor, 'return.refunded', 'return', ret.number, { amount: refund.amount, refund: refund.id })
  }
  await recordAction(tx, actor, 'refund.processed', 'order', order.number, {
    refund: refund.id,
    amount: refund.amount,
    method: refund.method,
    reference: providerRef,
    ...(returnNumber ? { returnNumber } : {}),
  })

  return {
    ok: true,
    notice: {
      email: order.email,
      mobile: order.mobile,
      orderNumber: order.number,
      returnNumber,
      amount: refund.amount,
      destination: refundDestination({
        method: refund.method,
        paidBy: payment?.method ?? order.paymentMethod,
        cardLast4: payment?.cardLast4,
        upiId: payment?.upiId,
        payee: refund.payee,
      }),
      expectedBy: formatWeekdayDate(expectedBy),
      window: refundWindow(speed),
      dependsOnBank: speed === 'slow',
    },
  }
}

async function notify(notice: RefundNotice) {
  await sendRefundIssued(notice)
}

/* ───────────────────────── Recording a refund ───────────────────────── */

export interface NewRefund {
  method: RefundMethod
  amount: Paise
  reason: string
  payee: RefundPayee | null
  paymentId?: string | null
  returnId?: string | null
  note?: string | null
}

export type RecordedRefund = { ok: true; refund: RefundRow } | { ok: false; message: string; fieldErrors?: Record<string, string> }

/**
 * Records a refund for a locked order inside the caller's transaction, as pending, after checking
 * it against what is left to refund: on the whole order, and on the payment it goes against. Used
 * by cancelling (src/server/admin/orders.ts), returns (./returns.ts) and issueRefund below.
 */
export async function recordRefund(tx: Tx, actor: Actor, order: typeof orders.$inferSelect, input: NewRefund): Promise<RecordedRefund> {
  const state = await refundState(tx, order.id)
  const { summary } = state
  if (summary.paid <= 0) return refused(`Nothing has been paid for order ${order.number}, so there is nothing to refund.`)
  if (summary.refundable <= 0) return refused(`Nothing is left to refund on order ${order.number}: ${paidAndRefunded(summary)}.`)
  if (input.amount > summary.refundable) {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { amount: `At most ${formatINR(summary.refundable)} can be refunded: ${paidAndRefunded(summary)}.` },
    }
  }
  const payment = paymentToRefund(state, input.paymentId)
  if (!payment) return refused('That payment took no money, so it cannot be refunded.')
  const left = summary.payments.find((p) => p.id === payment.id)?.refundable ?? 0
  if (input.amount > left) {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { amount: `At most ${formatINR(left)} can be refunded against this payment.` },
    }
  }
  if (input.method === 'original' && payment.method === 'cod') {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { method: 'Cash cannot be refunded the way it was paid. Refund it to a UPI ID or a bank account in the customer’s name.' },
    }
  }
  const [refund] = await tx
    .insert(refunds)
    .values({
      orderId: order.id,
      returnId: input.returnId ?? null,
      paymentId: payment.id,
      amount: input.amount,
      method: input.method,
      payee: input.payee,
      reason: input.reason,
      status: 'pending',
      staffId: actor.id,
    })
    .returning()
  await recordAction(tx, actor, 'refund.issued', 'order', order.number, {
    refund: refund!.id,
    amount: input.amount,
    method: input.method,
    reason: input.reason,
    ...(payeeForAudit(input.payee) ? { payee: payeeForAudit(input.payee) } : {}),
    ...(input.note ? { note: input.note } : {}),
  })
  return { ok: true, refund: refund! }
}

/**
 * Records a refund and pays it at once: back the way the customer paid through the payment
 * provider, or to a UPI ID or bank account with the transfer's reference. If the provider does not
 * answer, the refund stays as to pay and the refusal says so.
 */
export async function recordAndPay(
  actor: Actor,
  number: string,
  input: NewRefund & { reference?: string },
  /**
   * `lockReturn` checks, under the order's lock, what else the refund depends on (a return still
   * waiting for it): a sentence refuses it, `{ field, message }` puts the problem beside a field.
   */
  options: { lockReturn?: (tx: Tx) => Promise<string | { field: string; message: string } | null> } = {},
  now = new Date(),
): Promise<AdminResult<{ refundId?: string }>> {
  let notice: RefundNotice | null = null
  const result = await db.transaction(async (tx): Promise<AdminResult<{ refundId?: string }>> => {
    const [order] = await tx.select().from(orders).where(eq(orders.number, number)).for('update')
    if (!order) return refused('We could not find that order.')
    if (options.lockReturn) {
      const problem = await options.lockReturn(tx)
      if (typeof problem === 'string') return refused(problem)
      if (problem) return { ok: false, message: 'Please check the details.', fieldErrors: { [problem.field]: problem.message } }
    }
    const recorded = await recordRefund(tx, actor, order, input)
    if (!recorded.ok) return recorded
    const settled = await settle(tx, actor, recorded.refund, order, input.reference, now)
    if (!settled.ok) {
      // A provider that did not answer leaves the refund recorded as to pay (it is listed, and
      // can be paid from the order); anything else changes nothing.
      if (!settled.fieldErrors && input.method === 'original') return settled
      throw new KeepNothing(settled)
    }
    notice = settled.notice
    return { ok: true, message: `${formatINR(input.amount)} refunded on order ${order.number}.`, refundId: recorded.refund.id }
  }).catch((error: unknown) => {
    if (error instanceof KeepNothing) return error.result
    throw error
  })
  if (notice) await notify(notice)
  return result
}

/** Thrown inside a transaction to roll it back and hand a refusal out of it. */
class KeepNothing extends Error {
  constructor(readonly result: { ok: false; message: string; fieldErrors?: Record<string, string> }) {
    super(result.message)
  }
}

const issueSchema = z
  .object({
    number: z.string().trim().refine(isOrderNumber, 'We could not find that order.'),
    paymentId: z
      .string()
      .uuid()
      .optional()
      .or(z.literal('').transform(() => undefined)),
    reason: z.enum(REFUND_REASONS.map((r) => r.value) as [string, ...string[]], { message: 'Choose why the refund is given.' }),
    note: z.string().trim().max(500, 'Keep the note to 500 characters.').optional(),
  })
  .and(refundRouteFields)

/**
 * Issue refund, from an order's page (owners and managers): full or partial, never more than was
 * paid less what has been refunded; for cash on delivery to a UPI ID or a bank account. `paymentId`
 * refunds one payment (a payment marked refund due).
 */
export async function issueRefund(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult<{ refundId?: string }>> {
  if (!can(actor.role, 'refunds.issue')) return refused(refusalFor('refunds.issue'))
  const parsed = issueSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return recordAndPay(
    actor,
    input.number,
    {
      method: input.method,
      amount: input.amount,
      reason: input.reason,
      payee: payeeOf(input),
      paymentId: input.paymentId ?? null,
      note: input.note || null,
      reference: input.reference,
    },
    {},
    now,
  )
}

const paySchema = z.object({ refundId: z.string().uuid('We could not find that refund.'), reference: referenceField })

/**
 * Pays a refund recorded as to pay (a cancelled order's, or one the provider did not answer): back
 * the way the customer paid, or, for a transfer, with its reference.
 */
export async function payRefund(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  if (!can(actor.role, 'refunds.issue')) return refused(refusalFor('refunds.issue'))
  const parsed = paySchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  let notice: RefundNotice | null = null
  const result = await db.transaction(async (tx): Promise<AdminResult> => {
    const [ref] = await tx.select({ orderId: refunds.orderId }).from(refunds).where(eq(refunds.id, parsed.data.refundId))
    if (!ref) return refused('We could not find that refund.')
    // The order first, then the refund, as everywhere else.
    const [order] = await tx.select().from(orders).where(eq(orders.id, ref.orderId)).for('update')
    const [refund] = await tx.select().from(refunds).where(eq(refunds.id, parsed.data.refundId)).for('update')
    if (!order || !refund) return refused('We could not find that refund.')
    if (refund.status !== 'pending') return refused('This refund has already been paid.')
    const settled = await settle(tx, actor, refund, order, parsed.data.reference, now)
    if (!settled.ok) return settled
    notice = settled.notice
    return { ok: true, message: `${formatINR(refund.amount)} refunded on order ${order.number}.` }
  })
  if (notice) await notify(notice)
  return result
}

/* ───────────────────────── Reading ───────────────────────── */

export interface RefundView {
  id: string
  amount: Paise
  method: RefundMethod
  payee: RefundPayee | null
  reason: string
  /** "The order was cancelled" */
  reasonLabel: string
  status: 'pending' | 'processed'
  providerRef: string | null
  returnId: string | null
  returnNumber: string | null
  paymentId: string | null
  createdAt: Date
  processedAt: Date | null
  staffName: string
}

/** An order's refunds, newest first, with who recorded each and the return it refunds. */
export async function listRefunds(orderId: string): Promise<RefundView[]> {
  const rows = await db
    .select({ refund: refunds, staffName: staffTable.name, returnNumber: returns.number })
    .from(refunds)
    .innerJoin(staffTable, eq(staffTable.id, refunds.staffId))
    .leftJoin(returns, eq(returns.id, refunds.returnId))
    .where(eq(refunds.orderId, orderId))
    .orderBy(desc(refunds.createdAt))
  return rows.map(({ refund, staffName, returnNumber }) => ({
    id: refund.id,
    amount: refund.amount,
    method: refund.method,
    payee: refund.payee,
    reason: refund.reason,
    reasonLabel: refundReasonLabel(refund.reason),
    status: refund.status,
    providerRef: refund.providerRef,
    returnId: refund.returnId,
    returnNumber,
    paymentId: refund.paymentId,
    createdAt: refund.createdAt,
    processedAt: refund.processedAt,
    staffName,
  }))
}

export interface RefundOwed {
  orderNumber: string
  /** `pending`: a refund recorded as to pay. `refund_due`: a payment taken for an order that no longer wanted it. */
  kind: 'pending' | 'refund_due'
  amount: Paise
  since: Date
  refundId: string | null
  paymentId: string | null
}

/**
 * Money owed back to customers, oldest first: refunds recorded as to pay, and payments marked
 * refund due that refunds do not yet cover. Each stays here until it is refunded.
 */
export async function listRefundsOwed(limit = 100): Promise<RefundOwed[]> {
  const pending = await db
    .select({ id: refunds.id, amount: refunds.amount, createdAt: refunds.createdAt, paymentId: refunds.paymentId, orderNumber: orders.number })
    .from(refunds)
    .innerJoin(orders, eq(orders.id, refunds.orderId))
    .where(eq(refunds.status, 'pending'))
    .orderBy(asc(refunds.createdAt))
    .limit(limit)
  const due = await db
    .select({
      id: payments.id,
      amount: payments.amount,
      events: payments.events,
      createdAt: payments.createdAt,
      orderNumber: orders.number,
      covered: sql<number>`coalesce((select sum(${refunds.amount}) from ${refunds} where ${refunds.paymentId} = ${payments.id}), 0)::int`,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(sql`${payments.events} @> ${JSON.stringify([{ type: REFUND_DUE }])}::jsonb`)
    .orderBy(asc(payments.createdAt))
    .limit(limit)
  const owed: RefundOwed[] = [
    ...pending.map((r) => ({ orderNumber: r.orderNumber, kind: 'pending' as const, amount: r.amount, since: r.createdAt, refundId: r.id, paymentId: r.paymentId })),
    ...due
      .filter((p) => p.covered < p.amount)
      .map((p) => {
        const marked = (p.events as PaymentEvent[]).find((e) => e.type === REFUND_DUE)
        return {
          orderNumber: p.orderNumber,
          kind: 'refund_due' as const,
          amount: p.amount - p.covered,
          since: marked ? new Date(marked.at) : p.createdAt,
          refundId: null,
          paymentId: p.id,
        }
      }),
  ]
  return owed.sort((a, b) => a.since.getTime() - b.since.getTime()).slice(0, limit)
}

/** Orders (by id) with money owed back: a refund to pay, or a payment marked refund due not yet covered. */
export async function ordersWithRefundOwed(orderIds: readonly string[]): Promise<Set<string>> {
  if (!orderIds.length) return new Set()
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(inArray(orders.id, [...orderIds]), refundOwedCondition()))
  return new Set(rows.map((r) => r.id))
}

/** SQL: the order has a refund to pay, or a payment marked refund due that refunds do not cover. */
export function refundOwedCondition() {
  return sql`(exists (select 1 from ${refunds} r where r.order_id = ${orders.id} and r.status = 'pending')
    or exists (select 1 from ${payments} p where p.order_id = ${orders.id}
      and p.events @> ${JSON.stringify([{ type: REFUND_DUE }])}::jsonb
      and coalesce((select sum(r2.amount) from ${refunds} r2 where r2.payment_id = p.id), 0) < p.amount))`
}
