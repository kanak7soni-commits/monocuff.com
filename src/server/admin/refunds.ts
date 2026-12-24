import 'server-only'

import { and, asc, desc, eq, inArray, lt, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { itemsOfRefund, refundReasonLabel, REFUND_REASONS } from '@/lib/admin-orders'
import { invalid, refused, type AdminFailure, type AdminResult } from '@/lib/admin-result'
import { formatWeekdayDate } from '@/lib/dates'
import { isOrderNumber } from '@/lib/ids'
import { formatINR, type Paise } from '@/lib/money'
import { OFFICE_PROVIDER } from '@/lib/office-orders'
import { paymentMethodDetail } from '@/lib/order-summary'
import { listed } from '@/lib/pay-methods'
import { accountFields, checkAccount, payeeOf } from '@/lib/refund-account'
import {
  feesInWords,
  maskAccount,
  maskUpiId,
  parseRupees,
  REFUND_BEING_PAID,
  refundDestination,
  refundedInCash,
  refundExpectedBy,
  refundSpeed,
  refundSummary,
  type OrderFees,
  type RefundMethod,
  type RefundPayee,
  type RefundSummary,
} from '@/lib/refunds'
import { feeDeducted } from '@/lib/return-terms'
import { db, type Tx } from '../db/client'
import { orders, payments, refunds, returnLines, returns, staff as staffTable, type PaymentEvent } from '../db/schema'
import { isTestPayments } from '../env'
import { creditRefund } from '../invoices'
import { sendRefundIssued } from '../messages'
import { noticeRefundDue } from '../office-notices'
import { keepAnswer, transactOnce } from '../once'
import { REFUND_DUE, paymentProvider } from '../orders'
import { recountReturns } from '../returns'
import { getSettings } from '../site'
import { recordAction, THE_CUSTOMER } from './audit'
import { changedSince } from './changed-since'
import { tellByPhone, tickField } from './order-step'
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

/** The payment took money (captured, perhaps for an order that no longer wanted it). */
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

/**
 * SQL: the refunds paid on some orders, each with what it takes off its order's total (`off_total`),
 * as a table of `order_id`, `amount`, `off_total` and `processed_at`. The total less these is the
 * money kept for the order. `which` is a condition on `r.order_id`.
 *
 * Money that is not in the total takes nothing off it: a payment made twice or too late, and what was
 * paid for an item cancelled before dispatch, which left the total then. That item's money may go back
 * as the refund recorded with the cancellation or, once that has been withdrawn, as any other: so the
 * first refunds paid beyond the returns give back what the order took above its total. A GST invoice
 * is credited by the same rule (`creditForRefund`, src/lib/credit-note.ts).
 */
export function refundsOffTotal(which: SQL): SQL {
  const [captured, due] = ['captured', REFUND_DUE].map((type) => JSON.stringify([{ type }]))
  return sql`(
    select r.order_id, r.amount, r.processed_at,
      case r.gives_back when 'return' then r.amount when 'other' then greatest(0, least(r.amount, r.so_far - greatest(0, r.above_total))) else 0 end as off_total
    from (
      select r.*, sum(r.amount) over (partition by r.order_id, r.gives_back order by r.processed_at, r.created_at, r.id) as so_far
      from (
        select r.id, r.order_id, r.amount, r.processed_at, r.created_at,
          case when r.return_id is not null then 'return'
            when r.reason = 'items_cancelled' then 'cancelled item'
            when r.reason = 'duplicate_payment' or p.events @> ${due}::jsonb then 'second payment'
            else 'other' end as gives_back,
          (select coalesce(sum(own.amount), 0) from payments own
            where own.order_id = o.id and (own.status = 'captured' or own.events @> ${captured}::jsonb) and not own.events @> ${due}::jsonb)
            - o.total - (select coalesce(sum(c.amount), 0) from refunds c where c.order_id = o.id and c.reason = 'items_cancelled') as above_total
        from refunds r join orders o on o.id = r.order_id left join payments p on p.id = r.payment_id
        where r.status = 'processed' and ${which}
      ) r
    ) r
  )`
}

/** What the refunds paid take off the totals of these orders (`refundsOffTotal`), by order; an order without any is left out. */
export async function refundedOffTotals(orderIds: readonly string[]): Promise<Map<string, Paise>> {
  if (!orderIds.length) return new Map()
  const rows = (await db.execute(sql`select r.order_id, sum(r.off_total) as amount from ${refundsOffTotal(inArray(sql`r.order_id`, [...orderIds]))} r group by r.order_id`)) as unknown as { order_id: string; amount: string }[]
  return new Map(rows.map((r) => [r.order_id, Number(r.amount)]))
}

/**
 * The payment a refund goes against: the one asked for; for a duplicate payment, one marked refund
 * due, so that the order's own stays paid; else the order's own payment with the most left to refund.
 */
function paymentToRefund(state: RefundState, { paymentId, reason }: Pick<NewRefund, 'paymentId' | 'reason'>): PaymentRow | null {
  if (paymentId) return state.payments.find((p) => p.id === paymentId && paymentTook(p)) ?? null
  const left = (p: PaymentRow) => state.summary.payments.find((s) => s.id === p.id)?.refundable ?? 0
  const candidates = state.payments.filter((p) => paymentTook(p) && left(p) > 0)
  const meant = candidates.filter((p) => paymentRefundDue(p) === (reason === 'duplicate_payment'))
  return [...(meant.length ? meant : candidates)].sort((a, b) => left(b) - left(a))[0] ?? null
}

/** "₹68,500 was paid, ₹12,800 has already been refunded and a refund of ₹4,900 is already due", for refusals. */
function paidAndRefunded({ paid, processed, pending }: RefundSummary): string {
  return listed(
    [
      `${formatINR(paid)} was paid`,
      ...(processed ? [`${formatINR(processed)} has already been refunded`] : []),
      ...(pending ? [`a refund of ${formatINR(pending)} is already due`] : []),
    ],
    'and',
  )
}

/* ───────────────────────── Input ───────────────────────── */

export const amountField = z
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

export const referenceField = z
  .string()
  .trim()
  .max(64, 'Enter a reference of up to 64 characters.')
  .regex(/^[\w./-]*$/, 'Enter the reference as issued, using letters, digits, hyphens and slashes.')
  .optional()
  .transform((value) => value || undefined)

/** Where a refund goes: the way, its account, and the transfer's reference. */
const routeShape = {
  method: z.enum(['original', 'upi', 'bank'], { message: 'Choose a refund method.' }),
  ...accountFields,
  reference: referenceField,
}
type RefundRoute = z.infer<z.ZodObject<typeof routeShape>>

function checkRoute(value: RefundRoute, ctx: z.RefinementCtx): void {
  checkAccount('the customer’s')(value, ctx)
  if (value.method !== 'original' && !value.reference) {
    ctx.addIssue({
      code: 'custom',
      path: ['reference'],
      message: 'Make the transfer first, then enter its reference (UTR).',
    })
  }
}

/**
 * The fields every refund form sends: the amount (rupees, as typed) and where it goes. Field names
 * match the forms.
 */
export const refundRouteFields = z.object({ amount: amountField, ...routeShape }).superRefine(checkRoute)

/** What the audit log keeps of a payee: never a full UPI ID or account number. */
export function payeeForAudit(payee: RefundPayee | null): Record<string, string> | undefined {
  if (!payee) return undefined
  return payee.kind === 'upi' ? { upiId: maskUpiId(payee.upiId) } : { account: maskAccount(payee.accountNumber), ifsc: payee.ifsc }
}

/* ───────────────────────── Paying a refund ───────────────────────── */

/** What the customer is told once a refund is paid, written to the outbox in the refund's transaction. */
type RefundNotice = Parameters<typeof sendRefundIssued>[0]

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
 * reference it gave, and the provider must not be asked again). A payment the office recorded itself
 * (UPI, a bank transfer, cash) never went through a provider: staff send that money back themselves.
 */
function providerPays(refund: Pick<RefundRow, 'method'>, payment: PaymentRow | undefined, reference: string | undefined): payment is PaymentRow {
  return refund.method === 'original' && !reference && Boolean(paymentProvider().refund) && Boolean(payment) && payment!.provider !== OFFICE_PROVIDER
}

/** How a payment goes back, for the dialogs that ask: through the provider that took it, or by staff's own hand when the office recorded it. */
export function refundsBack(payment: Pick<PaymentRow, 'provider' | 'method' | 'upiId' | 'cardLast4'> | null | undefined): { original: string; byHand: 'transfer' | 'cash' | null } {
  if (!payment) return { original: 'The original payment method', byHand: null }
  if (payment.provider !== OFFICE_PROVIDER) return { original: `${paymentMethodDetail(payment)}, through the payment provider`, byHand: null }
  return payment.method === 'cash' ? { original: 'Cash', byHand: 'cash' } : { original: paymentMethodDetail(payment), byHand: 'transfer' }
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
  const paidBy = payment?.method ?? order.paymentMethod
  const inCash = refundedInCash(refund.method, paidBy)
  // Cash handed back has no reference of its own.
  const providerRef = paidRef ?? (inCash ? 'Cash' : undefined)
  if (!providerRef) {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: {
        reference:
          refund.method === 'original' && payment?.provider !== OFFICE_PROVIDER
            ? 'Make the refund in the payment provider’s dashboard, then enter its reference.'
            : 'Make the transfer first, then enter its reference (UTR).',
      },
    }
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

  const speed = refundSpeed(refund.method, paidBy)
  // By the refund times the store promises now (Settings, Policies); null for cash, which the customer already has.
  const expectedBy = inCash ? null : refundExpectedBy(now, speed, (await getSettings()).policies.promises)
  // On an order already invoiced, a credit note takes it off the invoice.
  const creditNote = await creditRefund(tx, order.id, refund, now)
  let returnNumber: string | null = null
  let courierPaid = 0
  let returnFee = 0
  const fees = refund.deliveryFee + refund.codFee
  if (refund.returnId) {
    // An item refunded after the others: the return is worth both refunds.
    const before = state.refunds.filter((r) => r.returnId === refund.returnId && r.status === 'processed' && r.id !== refund.id)
    const itemsBefore = before.reduce((t, r) => t + r.amount - r.deliveryFee - r.codFee, 0)
    const [ret] = await tx
      .update(returns)
      .set({ status: 'refunded', refundedAt: now, refundExpectedBy: expectedBy?.toISOString().slice(0, 10) ?? null, refundAmount: itemsBefore + refund.amount - fees })
      .where(and(eq(returns.id, refund.returnId), eq(returns.status, 'received')))
      .returning({ number: returns.number, fee: returns.fee, courierPaid: returns.courierPaid, courierPaidAt: returns.courierPaidAt })
    returnNumber = ret?.number ?? null
    // The message names the customer's courier charge once: with the refund it was paid back with.
    courierPaid = ret?.courierPaidAt && before.every((r) => r.processedAt! < ret.courierPaidAt!) ? ret.courierPaid : 0
    // The fee is taken once, from the first refund of the return; staff can leave some of it out.
    if (ret?.fee && !before.length) {
      const lines = itemsOfRefund(await tx.select().from(returnLines).where(eq(returnLines.returnId, refund.returnId)), refund.id)
      returnFee = feeDeducted(ret.fee, lines.reduce((t, l) => t + l.paid, 0), refund.amount - fees)
    }
    if (ret) await recordAction(tx, actor, 'return.refunded', 'return', ret.number, { amount: refund.amount, refund: refund.id })
  }
  await recordAction(tx, actor, 'refund.processed', 'order', order.number, {
    refund: refund.id,
    amount: refund.amount,
    method: refund.method,
    ...(payeeForAudit(refund.payee) ? { payee: payeeForAudit(refund.payee) } : {}),
    reference: providerRef,
    ...(fees ? { fees } : {}),
    ...(returnNumber ? { returnNumber } : {}),
    ...(creditNote ? { creditNote } : {}),
  })

  return {
    ok: true,
    notice: {
      email: order.email,
      mobile: order.mobile,
      orderNumber: order.number,
      returnNumber,
      amount: refund.amount,
      ...(expectedBy
        ? {
            destination: refundDestination({ method: refund.method, paidBy, cardLast4: payment?.cardLast4, upiId: payment?.upiId, payee: refund.payee }),
            expectedBy: formatWeekdayDate(expectedBy),
            dependsOnBank: speed === 'slow',
          }
        : { destination: null }),
      fees: feesInWords({ delivery: refund.deliveryFee, cod: refund.codFee }),
      returnFee,
      lowerBecause: refund.customerNote,
      courierPaid,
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
  /** The parts of the amount that give the order's fees back (with a return's items). */
  fees?: OrderFees
  /** Why it is less than the price of the items, for the customer. */
  customerNote?: string | null
}

export type RecordedRefund = { ok: true; refund: RefundRow } | { ok: false; message: string; fieldErrors?: Record<string, string> }

/**
 * Records a refund for a locked order inside the caller's transaction, as pending, after checking
 * it against what is left to refund: on the whole order, and on the payment it goes against. What the
 * order's other returns are to refund follows (recountReturns). Used
 * by cancelling (src/server/admin/orders.ts), returns (./returns.ts) and issueRefund below.
 */
export async function recordRefund(tx: Tx, actor: Actor | null, order: typeof orders.$inferSelect, input: NewRefund): Promise<RecordedRefund> {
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
  const payment = paymentToRefund(state, input)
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
      deliveryFee: input.fees?.delivery ?? 0,
      codFee: input.fees?.cod ?? 0,
      customerNote: input.customerNote ?? null,
      status: 'pending',
      staffId: actor?.id ?? null,
    })
    .returning()
  await recountReturns(tx, order)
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

/** How long the payment provider may take to answer. */
const ANSWERS_WITHIN = 2 * 60_000

/**
 * Why a refund is not paid by hand, or withdrawn, once the payment provider has been asked to pay it: the
 * customer would have the money twice. Nobody can while its answer may still come; after that, only staff who
 * have looked the refund up in its dashboard (`checked`). Asking the provider again needs neither.
 */
function perhapsPaid({ askedUntil }: Pick<RefundRow, 'askedUntil'>, checked: boolean, now: Date): AdminFailure | null {
  if (!askedUntil) return null
  if (askedUntil > now) return refused(REFUND_BEING_PAID)
  return checked ? null : refused('The payment provider may have made this refund. Please look it up in the provider’s dashboard, then tick the box to confirm that it has not been made.')
}

/**
 * Asks the payment provider to pay a refund that is already recorded as to pay, outside any
 * transaction (no row stays locked while it answers), then marks it paid and writes the customer's
 * message in one transaction. The refund's id is the provider's idempotency key, so asking again
 * after a failure, or two people paying at once, never pays twice. If the provider does not
 * answer, the refund stays unpaid ("Refund due" on the order) and can be paid later: by asking again, or by
 * hand once staff have made sure that the provider has not paid it (`askedUntil`, perhapsPaid).
 */
async function payThroughProvider(actor: Actor, refundId: string, now: Date, form?: unknown): Promise<RefundOutcome> {
  const [refund] = await db.select().from(refunds).where(eq(refunds.id, refundId))
  if (!refund) return refused('This refund could not be found. Please reload the page.')
  const payment = await paymentOf(db, refund)
  const provider = paymentProvider()
  if (!payment || !provider.refund) return refused('This refund cannot be paid from here. Please make it in the payment provider’s dashboard, then enter the refund reference.')
  // Said before it is asked, so that nobody pays the refund another way while it answers.
  const askedUntil = new Date(now.getTime() + ANSWERS_WITHIN)
  const [asked] = await db
    .update(refunds)
    .set({ askedUntil })
    .where(and(eq(refunds.id, refund.id), eq(refunds.status, 'pending')))
    .returning({ id: refunds.id })
  if (!asked) return refused('This refund has already been paid or withdrawn. Please reload the page.')
  let providerRef: string
  try {
    providerRef = (await provider.refund({ refundId: refund.id, paymentId: payment.id, paymentRef: payment.providerRef, amount: refund.amount })).providerRef
  } catch (error) {
    console.error(`[refunds] ${refund.id}: the payment provider did not confirm the refund`, error)
    // The answer has come, unless someone else has asked since.
    await db
      .update(refunds)
      .set({ askedUntil: now })
      .where(and(eq(refunds.id, refund.id), eq(refunds.askedUntil, askedUntil)))
    return { ok: false, message: `${PROVIDER_DID_NOT_ANSWER}. The refund of ${formatINR(refund.amount)} is still due. Please try again in a few minutes.` }
  }
  return transact(async (tx): Promise<RefundOutcome> => {
    const found = await stillToPay(tx, actor, refund, providerRef)
    if (!found.ok) return found
    const { order, refund: locked } = found
    const settled = await settle(tx, actor, locked, order, providerRef, now)
    if (!settled.ok) throw new Refusal(settled)
    await sendRefundIssued(settled.notice, tx)
    const paid = { ok: true, message: `${formatINR(locked.amount)} refunded on order ${order.number}.${isTestPayments ? ' Payments are in test mode, so no money was sent.' : ''}${await tellByPhone(order)}`, refundId: locked.id } as const
    await keepAnswer(tx, form, paid)
    return paid
  })
}

/**
 * The refund as it stands once the payment provider has made it (`providerRef`), and its order, locked. It took
 * longer than it may, and staff who found nothing in its dashboard went on without it: a refund withdrawn is recorded
 * again, as the money has gone; one paid by hand meanwhile has reached the customer twice, which the order's
 * history then says.
 */
async function stillToPay(tx: Tx, actor: Actor, refund: RefundRow, providerRef: string): Promise<{ ok: true; order: typeof orders.$inferSelect; refund: RefundRow } | AdminFailure> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, refund.orderId)).for('update')
  if (!order) return refused(REFUND_NOT_FOUND)
  const [stored] = await tx.select().from(refunds).where(eq(refunds.id, refund.id)).for('update')
  if (stored?.status === 'pending') return { ok: true, order, refund: stored }
  if (stored?.providerRef?.toLowerCase() === providerRef.toLowerCase()) return refused('This refund has already been paid.')
  const { method, amount, reason, payee, paymentId, returnId, customerNote } = refund
  const again = stored ? null : await recordRefund(tx, actor, order, { method, amount, reason, payee, paymentId, returnId, customerNote, fees: { delivery: refund.deliveryFee, cod: refund.codFee } })
  if (again?.ok) return { ok: true, order, refund: again.refund }
  console.error(`[refunds] ${refund.id}: made by the payment provider (${providerRef}) after it had been ${stored ? `paid another way (${stored.providerRef})` : 'withdrawn'}`)
  await recordAction(tx, actor, 'refund.also_sent', 'order', order.number, { refund: refund.id, amount, reference: providerRef })
  return refused(`The payment provider has made this refund, with the reference ${providerRef}, after it had been ${stored ? 'recorded as paid' : 'withdrawn'}. Please check whether the customer has been refunded twice.`)
}

/**
 * Records a refund and pays it: to a UPI ID or bank account (or in the payment provider's
 * dashboard) with the reference staff typed, in one transaction; or back the way the customer paid
 * through the payment provider, which is asked only once the refund is saved as to pay (see
 * payThroughProvider). If the provider does not answer, the refund stays as to pay and the result
 * says so (`pending`), so pressing again cannot record it twice. Nor can the same form sent again (`form`, with
 * its key: ../once.ts), which gets the answer of the first time.
 */
export async function recordAndPay(
  actor: Actor,
  number: string,
  input: NewRefund & { reference?: string },
  /**
   * `lockReturn` checks, under the order's lock, what else the refund depends on (a return still
   * waiting for it): a sentence refuses it, `{ field, message }` puts the problem beside a field, and a whole
   * refusal is given as it is.
   * `alsoRecord` writes what is kept with the refund, once it is recorded. `seen` is what could be refunded on the
   * order when the form was opened: with another amount now, someone else has refunded it since. `form` is what
   * was sent, and `entered` what the person filled in.
   */
  options: { lockReturn?: (tx: Tx) => Promise<string | { field: string; message: string } | AdminFailure | null>; alsoRecord?: (tx: Tx) => Promise<void>; seen?: string; form?: unknown; entered?: unknown } = {},
  now = new Date(),
): Promise<RefundOutcome> {
  const toPay = (refund: RefundRow): RefundOutcome => ({
    ok: true,
    pending: true,
    refundId: refund.id,
    message: `A refund of ${formatINR(refund.amount)} is due on order ${number}. The payment provider did not confirm it. Please pay it from the order in a few minutes.`,
  })
  const recorded = await transactOnce(options.form, options.entered, async (tx): Promise<RefundOutcome | { ok: true; viaProvider: RefundRow }> => {
    const [order] = await tx.select().from(orders).where(eq(orders.number, number)).for('update')
    if (!order) return refused('This order could not be found. Please reload the page.')
    if (options.seen !== undefined && options.seen !== String((await refundState(tx, order.id)).summary.refundable)) return changedSince(tx, actor, 'order', number, REFUND_STEPS)
    if (options.lockReturn) {
      const problem = await options.lockReturn(tx)
      if (typeof problem === 'string') return refused(problem)
      if (problem) return 'field' in problem ? { ok: false, message: 'Please check the details.', fieldErrors: { [problem.field]: problem.message } } : problem
    }
    const made = await recordRefund(tx, actor, order, input)
    if (!made.ok) return made
    await options.alsoRecord?.(tx)
    if (providerPays(made.refund, await paymentOf(tx, made.refund), input.reference)) return { ok: true, viaProvider: made.refund }
    const settled = await settle(tx, actor, made.refund, order, input.reference, now)
    // Nothing is kept when the transfer's details are missing.
    if (!settled.ok) throw new Refusal(settled)
    await sendRefundIssued(settled.notice, tx)
    return { ok: true, message: `${formatINR(input.amount)} refunded on order ${order.number}.${await tellByPhone(order)}`, refundId: made.refund.id }
  }, (made) => ('viaProvider' in made ? toPay(made.viaProvider) : made))
  if (!recorded.ok || !('viaProvider' in recorded)) return recorded
  const paid = await payThroughProvider(actor, recorded.viaProvider.id, now, options.form)
  if (paid.ok || !paid.message.startsWith(PROVIDER_DID_NOT_ANSWER)) return paid
  // Recorded, not yet paid: the dialog closes and the order shows the refund to pay.
  await noticeRefundDue({ amount: recorded.viaProvider.amount, orderNumber: number, why: 'The payment provider did not confirm it.' })
  return toPay(recorded.viaProvider)
}

/** The steps after which another amount may be refunded than the form was opened with. */
export const REFUND_STEPS = ['refund.issued', 'refund.withdrawn'] as const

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
    /** What could be refunded when the form was opened, in paise: the office's own form always sends it. */
    seen: z.string().optional(),
  })
  .and(refundRouteFields)

/**
 * Issue refund, from an order's page (owners and managers): full or partial, never more than was
 * paid less what has been refunded; for cash on delivery to a UPI ID or a bank account. `paymentId`
 * refunds one payment (a payment marked refund due). Refused when someone else has refunded the order
 * since the form was opened: two people would otherwise both give the customer the money back.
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
    { seen: input.seen, form: raw, entered: input },
    now,
  )
}

const refundIdField = z.string().uuid('This refund could not be found. Please reload the page.')
const REFUND_NOT_FOUND = 'This refund could not be found. Please reload the page.'

/** Staff have looked the refund up in the payment provider's dashboard, and it has not been made (NOT_MADE_BY_PROVIDER). */
const checkedField = { checked: tickField }

const paySchema = z.object({ refundId: refundIdField, ...checkedField, ...routeShape, method: routeShape.method.default('original') }).superRefine(checkRoute)

/**
 * Pays a refund recorded as to pay (a cancelled order's, or one the provider did not answer): back
 * the way the customer paid through the payment provider; with the reference staff typed for a
 * refund they made in the provider's dashboard (the provider is then not asked again); or to a UPI ID
 * or bank account instead, once staff have made the transfer. One the provider was asked to pay is paid by hand
 * only once it is sure that it has not (perhapsPaid).
 */
export async function payRefund(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  if (!can(actor.role, 'refunds.issue')) return refused(refusalFor('refunds.issue'))
  const parsed = paySchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { refundId, method, reference, checked } = parsed.data
  const [found] = await db.select().from(refunds).where(eq(refunds.id, refundId))
  if (!found) return refused(REFUND_NOT_FOUND)
  if (found.status !== 'pending') return refused('This refund has already been paid.')
  if (method === 'original' && providerPays(found, await paymentOf(db, found), reference)) return payThroughProvider(actor, found.id, now)
  return transact(async (tx): Promise<AdminResult> => {
    const locked = await lockRefund(tx, found)
    if (!locked) return refused(REFUND_NOT_FOUND)
    const { order } = locked
    let { refund } = locked
    if (refund.status !== 'pending') return refused('This refund has already been paid.')
    // With a reference from the provider's dashboard, they have looked it up.
    const perhaps = perhapsPaid(refund, checked || method === 'original', now)
    if (perhaps) return perhaps
    if (method !== 'original') {
      const [moved] = await tx.update(refunds).set({ method, payee: payeeOf(parsed.data) }).where(eq(refunds.id, refund.id)).returning()
      refund = moved!
    }
    const settled = await settle(tx, actor, refund, order, reference, now)
    if (!settled.ok) throw new Refusal(settled)
    await sendRefundIssued(settled.notice, tx)
    return { ok: true, message: `${formatINR(refund.amount)} refunded on order ${order.number}.${await tellByPhone(order)}` }
  })
}

/** The refund and its order, the order locked first, as everywhere else. */
async function lockRefund(tx: Tx, found: Pick<RefundRow, 'id' | 'orderId'>): Promise<{ order: typeof orders.$inferSelect; refund: RefundRow } | null> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, found.orderId)).for('update')
  const [refund] = await tx.select().from(refunds).where(eq(refunds.id, found.id)).for('update')
  return order && refund ? { order, refund } : null
}

const withdrawSchema = z.object({
  refundId: refundIdField,
  ...checkedField,
  reason: z.string().trim().min(3, 'Enter the reason.').max(300, 'Use 300 characters or fewer.'),
})

/**
 * Withdraws a refund recorded as to pay and not paid: the money can be refunded again, and the order
 * keeps who withdrew it and why. The customer is not told: nothing had been sent. One the payment provider was
 * asked to pay is withdrawn only once it is sure that it has not (perhapsPaid). Needs refunds.issue.
 */
export async function withdrawRefund(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  if (!can(actor.role, 'refunds.issue')) return refused(refusalFor('refunds.issue'))
  const parsed = withdrawSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { refundId, reason, checked } = parsed.data
  const [found] = await db.select().from(refunds).where(eq(refunds.id, refundId))
  if (!found) return refused(REFUND_NOT_FOUND)
  return transact(async (tx): Promise<AdminResult> => {
    const locked = await lockRefund(tx, found)
    if (!locked) return refused(REFUND_NOT_FOUND)
    const { order, refund } = locked
    if (refund.status !== 'pending') return refused('This refund has already been paid, so it cannot be withdrawn.')
    const perhaps = perhapsPaid(refund, checked, now)
    if (perhaps) return perhaps
    await tx.delete(refunds).where(eq(refunds.id, refund.id))
    await recountReturns(tx, order)
    await recordAction(tx, actor, 'refund.withdrawn', 'order', order.number, { amount: refund.amount, reason: refund.reason, note: reason })
    return { ok: true, message: `Refund of ${formatINR(refund.amount)} withdrawn from order ${order.number}.` }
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
  /** Of one not paid yet: the payment provider is being asked to pay it (`waiting`), or was asked and did not confirm it (`unconfirmed`). */
  asked: 'waiting' | 'unconfirmed' | null
  providerRef: string | null
  returnId: string | null
  returnNumber: string | null
  /** The parts of the amount that gave the order's fees back. */
  fees: OrderFees
  /** Why it is less than the price of the items, as the customer was told. */
  customerNote: string | null
  paymentId: string | null
  createdAt: Date
  processedAt: Date | null
  staffName: string
}

/** An order's refunds, newest first, with who recorded each and the return it refunds. */
export async function listRefunds(orderId: string, now = new Date()): Promise<RefundView[]> {
  const rows = await db
    .select({ refund: refunds, staffName: staffTable.name, returnNumber: returns.number })
    .from(refunds)
    .leftJoin(staffTable, eq(staffTable.id, refunds.staffId))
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
    asked: refund.status !== 'pending' || !refund.askedUntil ? null : refund.askedUntil > now ? 'waiting' : 'unconfirmed',
    providerRef: refund.providerRef,
    returnId: refund.returnId,
    returnNumber,
    fees: { delivery: refund.deliveryFee, cod: refund.codFee },
    customerNote: refund.customerNote,
    paymentId: refund.paymentId,
    createdAt: refund.createdAt,
    processedAt: refund.processedAt,
    staffName: staffName ?? THE_CUSTOMER,
  }))
}

export interface RefundOwed {
  orderNumber: string
  /** `pending`: a refund recorded as to pay. `refund_due`: a payment taken for an order that no longer wanted it. */
  kind: 'pending' | 'refund_due'
  /** Whether the order was placed: one cancelled before it was paid for was not (`whyRefundDue`). */
  placed: boolean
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
    .select({ id: refunds.id, amount: refunds.amount, createdAt: refunds.createdAt, paymentId: refunds.paymentId, orderNumber: orders.number, placedAt: orders.placedAt })
    .from(refunds)
    .innerJoin(orders, eq(orders.id, refunds.orderId))
    .where(eq(refunds.status, 'pending'))
    .orderBy(asc(refunds.createdAt))
    .limit(limit)
  const covered = sql<number>`coalesce((select sum(${refunds.amount}) from ${refunds} where ${refunds.paymentId} = ${payments.id}), 0)::int`
  const due = await db
    .select({
      id: payments.id,
      amount: payments.amount,
      events: payments.events,
      createdAt: payments.createdAt,
      orderNumber: orders.number,
      placedAt: orders.placedAt,
      covered,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(and(sql`${payments.events} @> ${JSON.stringify([{ type: REFUND_DUE }])}::jsonb`, lt(covered, payments.amount)))
    .orderBy(asc(payments.createdAt))
    .limit(limit)
  const owed: RefundOwed[] = [
    ...pending.map((r) => ({ orderNumber: r.orderNumber, kind: 'pending' as const, placed: r.placedAt !== null, amount: r.amount, since: r.createdAt, refundId: r.id, paymentId: r.paymentId })),
    ...due.map((p) => {
      const marked = (p.events as PaymentEvent[]).find((e) => e.type === REFUND_DUE)
      return {
        orderNumber: p.orderNumber,
        kind: 'refund_due' as const,
        placed: p.placedAt !== null,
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
