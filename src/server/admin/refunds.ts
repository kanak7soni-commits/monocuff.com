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
  type RefundMethod,
  type RefundPayee,
  type RefundSummary,
} from '@/lib/refunds'
import { db, type Tx } from '../db/client'
import { orders, payments, refunds, returns, staff as staffTable, type PaymentEvent } from '../db/schema'
import { isTestPayments } from '../env'
import { sendRefundIssued } from '../messages'
import { REFUND_DUE, paymentProvider } from '../orders'
import { getSettings } from '../site'
import { isUpiId } from '../payments/types'
import { recordAction } from './audit'
import { can, type StaffRole } from './permissions'
import { refusalFor } from './session'
import { Refusal, transact } from './tx'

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
      ctx.addIssue({ code: 'custom', message: 'Enter the amount in rupees, for example 1149 or 1,149.' })
      return z.NEVER
    }
    return paise
  })

const referenceField = z
  .string()
  .trim()
  .max(64, 'Enter a reference of up to 64 characters.')
  .regex(/^[\w./-]*$/, 'Enter the reference as issued, using letters, digits, hyphens and slashes.')
  .optional()
  .transform((value) => value || undefined)

/**
 * The fields every refund form sends: the amount (rupees, as typed), where it goes, the details a
 * UPI ID or bank account needs, and the transfer's reference. Field names match the forms.
 */
export const refundRouteFields = z
  .object({
    amount: amountField,
    method: z.enum(['original', 'upi', 'bank'], { message: 'Choose a refund method.' }),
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
        message: 'Make the transfer first, then enter its reference (UTR).',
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

/** What the customer is told once a refund is paid, written to the outbox in the refund's transaction. */
interface RefundNotice {
  email: string
  mobile: string
  orderNumber: string
  returnNumber: string | null
  amount: Paise
  destination: string
  expectedBy: string
  dependsOnBank: boolean
}

type Settled = { ok: true; notice: RefundNotice } | { ok: false; message: string; fieldErrors?: Record<string, string> }

/** The payment a refund goes against, if it still exists. */
async function paymentOf(tx: Tx | typeof db, refund: Pick<RefundRow, 'paymentId'>): Promise<PaymentRow | undefined> {
  if (!refund.paymentId) return undefined
  const [payment] = await tx.select().from(payments).where(eq(payments.id, refund.paymentId))
  return payment
}

/**
 * Whether the payment provider pays this refund itself: back the way the customer paid, through a
 * provider that can refund, and not already made by staff in its dashboard (they then type the
 * reference it gave, and the provider must not be asked again).
 */
function providerPays(refund: Pick<RefundRow, 'method'>, payment: PaymentRow | undefined, reference: string | undefined): payment is PaymentRow {
  return refund.method === 'original' && !reference && Boolean(paymentProvider().refund) && Boolean(payment)
}

/**
 * Pays a pending refund inside the caller's transaction, with the refund and its order locked,
 * once the money has gone: `paidRef` is the payment provider's reference for it, or the reference
 * staff typed for a transfer or a refund made in the provider's dashboard. Then the order's payment
 * status, the return (if it refunds one) and the audit log follow, and the customer's message is
 * returned to write in the same transaction. Never calls the provider: that happens outside any
 * transaction (payThroughProvider), so no row stays locked while it answers.
 */
async function settle(
  tx: Tx,
  actor: Actor,
  refund: RefundRow,
  order: typeof orders.$inferSelect,
  paidRef: string | undefined,
  now: Date,
): Promise<Settled> {
  const payment = await paymentOf(tx, refund)
  if (!paidRef) {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: {
        reference:
          refund.method === 'original'
            ? 'Make the refund in the payment provider’s dashboard, then enter its reference.'
            : 'Enter the transfer reference (UTR).',
      },
    }
  }
  const providerRef = paidRef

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
  // The refund times the store promises now (Settings, Policies).
  const { policies, delivery } = await getSettings()
  const windows = policies.promises
  const expectedBy = refundExpectedBy(now, speed, windows, delivery)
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
      dependsOnBank: speed === 'slow',
    },
  }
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
  if (summary.paid <= 0) return refused(`No payment has been received for order ${order.number}, so no refund can be issued.`)
  if (summary.refundable <= 0) return refused(`No refundable amount remains on order ${order.number}: ${paidAndRefunded(summary)}.`)
  if (input.amount > summary.refundable) {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { amount: `The maximum refund is ${formatINR(summary.refundable)}: ${paidAndRefunded(summary)}.` },
    }
  }
  const payment = paymentToRefund(state, input.paymentId)
  if (!payment) return refused('No money was received with this payment, so it cannot be refunded.')
  const left = summary.payments.find((p) => p.id === payment.id)?.refundable ?? 0
  if (input.amount > left) {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { amount: `The maximum refund for this payment is ${formatINR(left)}.` },
    }
  }
  if (input.method === 'original' && payment.method === 'cod') {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { method: 'Cash payments cannot be refunded to the original payment method. Choose a UPI ID or bank account in the customer’s name.' },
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

/** What a refund paid (or left to pay) hands back: its id, and `pending` when it is waiting to be paid. */
export type RefundOutcome = AdminResult<{ refundId?: string; pending?: boolean }>

const PROVIDER_DID_NOT_ANSWER = 'The payment provider did not confirm the refund'

/**
 * Asks the payment provider to pay a refund that is already recorded as to pay, outside any
 * transaction (no row stays locked while it answers), then marks it paid and writes the customer's
 * message in one transaction. The refund's id is the provider's idempotency key, so asking again
 * after a failure, or two people paying at once, never pays twice. If the provider does not
 * answer, the refund stays as to pay ("Refund to pay" on the order) and can be paid later.
 */
async function payThroughProvider(actor: Actor, refundId: string, now: Date): Promise<RefundOutcome> {
  const [refund] = await db.select().from(refunds).where(eq(refunds.id, refundId))
  if (!refund) return refused('This refund could not be found. Please reload the page.')
  const payment = await paymentOf(db, refund)
  const provider = paymentProvider()
  if (!payment || !provider.refund) return refused('This refund cannot be paid from here. Please make it in the payment provider’s dashboard, then enter the refund reference.')
  let providerRef: string
  try {
    providerRef = (await provider.refund({ refundId: refund.id, paymentId: payment.id, paymentRef: payment.providerRef, amount: refund.amount })).providerRef
  } catch (error) {
    console.error(`[refunds] ${refund.id}: the payment provider refused the refund`, error)
    return { ok: false, message: `${PROVIDER_DID_NOT_ANSWER}. The refund of ${formatINR(refund.amount)} is still due. Please try again in a few minutes.` }
  }
  return transact(async (tx): Promise<RefundOutcome> => {
    // The order first, then the refund, as everywhere else.
    const [order] = await tx.select().from(orders).where(eq(orders.id, refund.orderId)).for('update')
    const [locked] = await tx.select().from(refunds).where(eq(refunds.id, refund.id)).for('update')
    if (!order || !locked) return refused('This refund could not be found. Please reload the page.')
    if (locked.status !== 'pending') return refused('This refund has already been paid.')
    const settled = await settle(tx, actor, locked, order, providerRef, now)
    if (!settled.ok) throw new Refusal(settled)
    await sendRefundIssued(settled.notice, tx)
    return { ok: true, message: `${formatINR(locked.amount)} refunded on order ${order.number}.${isTestPayments ? ' Payments are in test mode, so no money was sent.' : ''}`, refundId: locked.id }
  })
}

/**
 * Records a refund and pays it: to a UPI ID or bank account (or in the payment provider's
 * dashboard) with the reference staff typed, in one transaction; or back the way the customer paid
 * through the payment provider, which is asked only once the refund is saved as to pay (see
 * payThroughProvider). If the provider does not answer, the refund stays as to pay and the result
 * says so (`pending`), so pressing again cannot record it twice.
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
): Promise<RefundOutcome> {
  const recorded = await transact(async (tx): Promise<RefundOutcome | { ok: true; viaProvider: RefundRow }> => {
    const [order] = await tx.select().from(orders).where(eq(orders.number, number)).for('update')
    if (!order) return refused('This order could not be found. Please reload the page.')
    if (options.lockReturn) {
      const problem = await options.lockReturn(tx)
      if (typeof problem === 'string') return refused(problem)
      if (problem) return { ok: false, message: 'Please check the details.', fieldErrors: { [problem.field]: problem.message } }
    }
    const made = await recordRefund(tx, actor, order, input)
    if (!made.ok) return made
    if (providerPays(made.refund, await paymentOf(tx, made.refund), input.reference)) return { ok: true, viaProvider: made.refund }
    const settled = await settle(tx, actor, made.refund, order, input.reference, now)
    // Nothing is kept when the transfer's details are missing.
    if (!settled.ok) throw new Refusal(settled)
    await sendRefundIssued(settled.notice, tx)
    return { ok: true, message: `${formatINR(input.amount)} refunded on order ${order.number}.`, refundId: made.refund.id }
  })
  if (!recorded.ok || !('viaProvider' in recorded)) return recorded
  const paid = await payThroughProvider(actor, recorded.viaProvider.id, now)
  if (paid.ok || !paid.message.startsWith(PROVIDER_DID_NOT_ANSWER)) return paid
  // Recorded, not yet paid: the dialog closes and the order shows the refund to pay.
  return {
    ok: true,
    pending: true,
    refundId: recorded.viaProvider.id,
    message: `A refund of ${formatINR(recorded.viaProvider.amount)} is due on order ${number}. The payment provider did not confirm it. Please pay it from the order in a few minutes.`,
  }
}

const issueSchema = z
  .object({
    number: z.string().trim().refine(isOrderNumber, 'This order could not be found. Please reload the page.'),
    paymentId: z
      .string()
      .uuid()
      .optional()
      .or(z.literal('').transform(() => undefined)),
    reason: z.enum(REFUND_REASONS.map((r) => r.value) as [string, ...string[]], { message: 'Choose a reason.' }),
    note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  })
  .and(refundRouteFields)

/**
 * Issue refund, from an order's page (owners and managers): full or partial, never more than was
 * paid less what has been refunded; for cash on delivery to a UPI ID or a bank account. `paymentId`
 * refunds one payment (a payment marked refund due).
 */
export async function issueRefund(actor: Actor, raw: unknown, now = new Date()): Promise<RefundOutcome> {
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

const paySchema = z.object({ refundId: z.string().uuid('This refund could not be found. Please reload the page.'), reference: referenceField })

/**
 * Pays a refund recorded as to pay (a cancelled order's, or one the provider did not answer): back
 * the way the customer paid through the payment provider, or with the reference staff typed for a
 * transfer or a refund they made in the provider's dashboard (the provider is then not asked again).
 */
export async function payRefund(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  if (!can(actor.role, 'refunds.issue')) return refused(refusalFor('refunds.issue'))
  const parsed = paySchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { refundId, reference } = parsed.data
  const [found] = await db.select().from(refunds).where(eq(refunds.id, refundId))
  if (!found) return refused('This refund could not be found. Please reload the page.')
  if (found.status !== 'pending') return refused('This refund has already been paid.')
  if (providerPays(found, await paymentOf(db, found), reference)) return payThroughProvider(actor, found.id, now)
  return transact(async (tx): Promise<AdminResult> => {
    // The order first, then the refund, as everywhere else.
    const [order] = await tx.select().from(orders).where(eq(orders.id, found.orderId)).for('update')
    const [refund] = await tx.select().from(refunds).where(eq(refunds.id, refundId)).for('update')
    if (!order || !refund) return refused('This refund could not be found. Please reload the page.')
    if (refund.status !== 'pending') return refused('This refund has already been paid.')
    const settled = await settle(tx, actor, refund, order, reference, now)
    if (!settled.ok) return settled
    await sendRefundIssued(settled.notice, tx)
    return { ok: true, message: `${formatINR(refund.amount)} refunded on order ${order.number}.` }
  })
}

/* ───────────────────────── Reading ───────────────────────── */

export interface RefundView {
  id: string
  amount: Paise
  method: RefundMethod
  payee: RefundPayee | null
  reason: string
  /** "Order cancelled" */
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
