import 'server-only'

import { and, asc, eq, inArray, isNull, ne, notExists, notInArray, or, sql, type AnyColumn } from 'drizzle-orm'
import { z } from 'zod'
import { exchangedOf, inReturn, RETURN_ENDS, returnEnded } from '@/lib/admin-orders'
import { addDays, endOfDay, formatWeekdayDate } from '@/lib/dates'
import { paidForUnits, type DiscountedLine } from '@/lib/discounts'
import { returnNumberFor } from '@/lib/ids'
import { sum } from '@/lib/money'
import { MAX_RETURN_COMMENT, RETURN_COMMENT_LONG } from '@/lib/order-limits'
import { piecesInSentence } from '@/lib/order-summary'
import { orderReturnDays, orderReturnTerms } from '@/lib/invoice'
import { returnsThroughCare } from '@/lib/office-orders'
import { onlyLeft } from '@/lib/product-display'
import { needsRefundAccount, ownRefundAccountFields, payeeOf } from '@/lib/refund-account'
import { feesLeft, maskedAccount, type RefundPayee } from '@/lib/refunds'
import { EXCHANGE_ONLY_SENTENCE, isOurFault, itemChoices, itemReturnsSentence, newSizesBy, noMoreReturns, returnRefund, type ReturnReason, type ReturnTerms } from '@/lib/return-terms'
import type { PoliciesSettings } from '@/lib/site/settings'
import { ONE_SIZE } from '@/lib/sizes'
import { addWorkingDays, istDay, type WorkingCalendar } from '@/lib/working-days'
import { db, type Tx } from './db/client'
import { orderLines, orders, payments, refunds, returnLines, returns, shipments, variants } from './db/schema'
import { recordAction } from './admin/audit'
import type { ReturnedItem } from './message-details'
import { sendReturnScheduled } from './messages'
import { noticeReturnBooked } from './office-notices'
import { exchangeOffered } from './off-shop'
import { firstAnswer, transactOnce } from './once'
import { getOrderForViewer, type OrderView } from './orders'
import { getSignedInUser } from './session'
import { getSettings } from './site'

/** The parts of an order the return window depends on (an OrderView or an order from listOrdersForUser). */
type DeliveryFacts = Pick<OrderView, 'status' | 'estimatedDelivery'> & { shipment: Pick<NonNullable<OrderView['shipment']>, 'events'> | null }

/** The day the order was delivered (from tracking), or null if it has not been. */
export function deliveredOn(order: DeliveryFacts): Date | null {
  if (order.status !== 'delivered') return null
  const delivered = order.shipment?.events.findLast((e) => e.label === 'Delivered')
  return delivered ? new Date(delivered.at) : new Date(`${order.estimatedDelivery}T12:00:00+05:30`)
}

/**
 * When an order can no longer be returned: at the end of the last day of the window promised when it was placed
 * (orderReturnDays, src/lib/invoice.ts), counted from the day it was delivered. Null before it is delivered.
 */
export function returnsCloseOn(order: DeliveryFacts & { returnDays?: number | null }): Date | null {
  const d = deliveredOn(order)
  return d ? endOfDay(addDays(d, orderReturnDays(order))) : null
}

/* ───────────────────────── What is still to be done ───────────────────────── */

const someItem = (is: string) => sql`exists (select 1 from return_lines l where l.return_id = ${returns.id} and coalesce(l.received_quantity, l.quantity) > 0 and ${sql.raw(is)})`

/**
 * A return whose parcel to the customer is still to be sent: the new size of an exchange, or the items
 * not accepted. The same as `newSizesToSend` and `itemsToSendBack` (src/lib/admin-orders.ts), for a query.
 */
export const parcelToSend = or(
  and(
    or(inArray(returns.status, ['received', 'refunded']), and(eq(returns.status, 'picked_up'), eq(returns.sentBy, 'pickup'))),
    eq(returns.exchangeAt, 'after'),
    isNull(returns.exchangeSentOn),
    someItem('l.exchange_size is not null and l.accepted is not false'),
  ),
  and(inArray(returns.status, ['received', 'refunded']), isNull(returns.sentBackAt), isNull(returns.notWantedAt), someItem('l.accepted is false')),
)!

/** A return under way whose new sizes have not left the shop, at the pickup or in a parcel of their own: `newSizeGone` (src/lib/admin-orders.ts), for a query. */
export const newSizeToCome = and(
  notInArray(returns.status, ['exchanged', 'closed', 'cancelled']),
  or(and(eq(returns.exchangeAt, 'pickup'), inArray(returns.status, ['requested', 'pickup_scheduled'])), and(eq(returns.exchangeAt, 'after'), isNull(returns.exchangeSentOn))),
)!

/** A return with something still to be done for the customer: not completed, or completed but for a parcel to send. */
export const returnOpen = or(notInArray(returns.status, [...RETURN_ENDS]), parcelToSend)!

export interface ReturnableLine {
  orderLineId: number
  name: string
  fabricLine: string
  colourName: string
  /** The size bought, by the name the product has for it now: the sizes it can be exchanged for are told from it. */
  size: string
  /** As the order names it. */
  sizeLabel: string
  imageSrc: string
  imageAlt: string
  /** What was paid for the whole line, after the order's discount. */
  paid: number
  /** How many of this line can still be returned. */
  quantity: number
  /** What is refunded for one of them, for two, and so on up to `quantity`: what was paid for those units. */
  refunds: number[]
  /** Sold as not returnable, or for exchange only: taken back otherwise only when the fault is ours (src/lib/return-terms.ts, itemChoices). */
  noReturns: boolean
  exchangeOnly: boolean
  /** Set when the line is already part of a return. */
  inReturn: { number: string; status: string } | null
}

/**
 * What was paid for `count` more units of an order line, when `before` of them are already in live
 * returns worth `paid`: every return of a line together refunds exactly what was paid for it,
 * whatever order they come in and whichever are cancelled between.
 */
function refundFor(line: DiscountedLine, count: number, before: { quantity: number; paid: number }): number {
  return Math.max(0, paidForUnits(line, before.quantity + count) - before.paid)
}

const inReturns = (rows: readonly { orderLineId: number; quantity: number; paid: number }[], orderLineId: number) =>
  rows.filter((r) => r.orderLineId === orderLineId).reduce((t, r) => ({ quantity: t.quantity + r.quantity, paid: t.paid + r.paid }), { quantity: 0, paid: 0 })

/** How many units of an item its return takes: those that came, or are booked until it is received, and never fewer than the customer has been given a new size for. */
const unitsTaken = sql<number>`greatest(coalesce(${returnLines.receivedQuantity}, ${returnLines.quantity}), ${returnLines.newSizeQuantity})::int`

/** The items of a return that count as sent back (`unitsTaken`), and whether one was not accepted and goes back to the customer. A cancelled return gives its items back. */
async function takenBack(orderId: string, tx: Tx | typeof db) {
  return tx
    .select({
      orderLineId: returnLines.orderLineId,
      quantity: unitsTaken,
      paid: returnLines.paid,
      number: returns.number,
      status: returns.status,
      refused: sql<boolean>`(${returnLines.accepted} is false and ${returns.notWantedAt} is null)`,
      // As `exchangedOf` counts them (src/lib/admin-orders.ts).
      exchangeAt: returns.exchangeAt,
      pickupDate: returns.pickupDate,
      sentOn: returns.exchangeSentOn,
      newSize: sql<boolean | null>`(${returnLines.exchangeSize} <> ${ONE_SIZE} and coalesce(${returnLines.newSizeQuantity}, case when ${returnLines.accepted} is false then 0 else ${unitsTaken} end) > 0)`,
    })
    .from(returnLines)
    .innerJoin(returns, eq(returns.id, returnLines.returnId))
    .where(and(eq(returns.orderId, orderId), ne(returns.status, 'cancelled')))
}

/** How many pieces of each of an order's lines the customer still has: not those in a return, unless they were refused there and go back to them. */
export async function piecesKept(orderId: string, lines: readonly { id: number; quantity: number }[]): Promise<Map<number, number>> {
  const gone = (await takenBack(orderId, db)).filter((item) => !item.refused)
  return new Map(lines.map(({ id, quantity }) => [id, Math.max(0, quantity - inReturns(gone, id).quantity)]))
}

/** What the pages of an order say of returns in place of the promise once no other can be asked for (`noMoreReturns`, src/lib/return-terms.ts); null while one can, and before it is delivered. */
export async function returnsOver(order: Parameters<typeof returnsCloseOn>[0] & { id: string; lines: readonly { id: number; quantity: number }[] }, now = new Date()): Promise<string | null> {
  const closesOn = returnsCloseOn(order)
  if (!closesOn) return null
  const taken = await takenBack(order.id, db)
  const left = order.lines.some((line) => line.quantity > inReturns(taken, line.id).quantity)
  return noMoreReturns({ left, refused: taken.some((item) => item.refused), newSizeBy: newSizesBy(taken.filter((item) => item.newSize)), closesOn }, now)
}

/** The live returns of an order line besides this one: how many units each takes and what it refunds for them. */
export async function otherReturnsOf(tx: Tx, returnId: string, orderLineId: number) {
  return tx
    .select({ number: returns.number, orderLineId: returnLines.orderLineId, quantity: unitsTaken, paid: returnLines.paid })
    .from(returnLines)
    .innerJoin(returns, eq(returns.id, returnLines.returnId))
    .where(and(eq(returnLines.orderLineId, orderLineId), ne(returns.id, returnId), ne(returns.status, 'cancelled')))
    .orderBy(asc(returns.createdAt), asc(returns.number))
}

/** What the units of one line of a return are worth, beside the order's other live returns: for counting them again when fewer came than were booked. */
export async function paidForReturned(tx: Tx, returnId: string, bought: typeof orderLines.$inferSelect, count: number): Promise<number> {
  return refundFor(bought, count, inReturns(await otherReturnsOf(tx, returnId, bought.id), bought.id))
}

/** An order's items, with how many of each can still be returned and what is refunded for them. */
export async function returnableLines(order: { id: string; lines: readonly (typeof orderLines.$inferSelect)[] }): Promise<ReturnableLine[]> {
  const [existing, sizes] = await Promise.all([
    takenBack(order.id, db),
    db.select({ id: variants.id, size: variants.size }).from(variants).where(inArray(variants.id, order.lines.flatMap((l) => l.variantId ?? []))),
  ])
  return order.lines.map((l) => {
    const ret = existing.find((r) => r.orderLineId === l.id)
    const before = inReturns(existing, l.id)
    const quantity = l.quantity - before.quantity
    return {
      orderLineId: l.id,
      name: l.name,
      fabricLine: l.fabricLine,
      colourName: l.colourName,
      size: sizes.find((v) => v.id === l.variantId)?.size ?? l.size,
      sizeLabel: l.sizeLabel,
      imageSrc: l.imageSrc,
      imageAlt: l.imageAlt,
      paid: l.unitPrice * l.quantity - l.discount,
      quantity,
      refunds: Array.from({ length: Math.max(0, quantity) }, (_, i) => refundFor(l, i + 1, before)),
      noReturns: l.noReturns,
      exchangeOnly: l.exchangeOnly,
      inReturn: ret ? { number: ret.number, status: ret.status } : null,
    }
  })
}

/* ───────────────────────── What a return refunds ───────────────────────── */

/** What was received for an order, less the refunds recorded on it. A payment that came too late is never `captured`: it is owed back by itself, whatever is returned. */
async function leftOfPayments(orderId: string, tx: Tx | typeof db): Promise<number> {
  const total = (amount: AnyColumn) => ({ paise: sql<number>`coalesce(sum(${amount}), 0)::int` })
  const [[received], [refunded]] = await Promise.all([
    tx.select(total(payments.amount)).from(payments).where(and(eq(payments.orderId, orderId), eq(payments.status, 'captured'))),
    tx
      .select(total(refunds.amount))
      .from(refunds)
      .leftJoin(payments, eq(payments.id, refunds.paymentId))
      .where(and(eq(refunds.orderId, orderId), or(isNull(refunds.paymentId), eq(payments.status, 'captured')))),
  ])
  return Math.max(0, received!.paise - refunded!.paise)
}

/** An order's returns still to be refunded, the first booked first. Not one whose refund is recorded and still to be paid: it is among the order's refunds. */
async function openReturns(orderId: string, tx: Tx | typeof db) {
  const recorded = tx.select({ id: refunds.id }).from(refunds).where(and(eq(refunds.returnId, returns.id), eq(refunds.status, 'pending')))
  return tx
    .select()
    .from(returns)
    .where(and(eq(returns.orderId, orderId), notInArray(returns.status, [...RETURN_ENDS]), notExists(recorded)))
    .orderBy(asc(returns.createdAt), asc(returns.number))
}

/** What can be refunded for another return of an order: what is left of its payments, less what its open returns are to refund. */
export async function leftToRefund(orderId: string): Promise<number> {
  const [left, open] = await Promise.all([leftOfPayments(orderId, db), openReturns(orderId, db)])
  return Math.max(0, left - sum(open.map((r) => r.refundAmount)))
}

/**
 * Counts again what each open return of an order refunds, whenever the items of one, or the refunds on the order,
 * change: what was paid for every unit to be refunded (accepted, or not yet received) and not refunded before, less
 * the fee the order was sold with, and never more than is left of what was received for the order, the first return
 * booked coming first. The fee is taken once, from the first refund of a return, and not charged when the fault is
 * ours. Stored with each return; the answer holds them by id.
 */
export async function recountReturns(tx: Tx, order: Pick<typeof orders.$inferSelect, 'id' | 'returnFee'>): Promise<Map<string, typeof returns.$inferSelect>> {
  const counted = new Map<string, typeof returns.$inferSelect>()
  let left = await leftOfPayments(order.id, tx)
  for (const ret of await openReturns(order.id, tx)) {
    const lines = await tx.select().from(returnLines).where(eq(returnLines.returnId, ret.id))
    const feeTaken = lines.some((l) => l.refundId)
    const items = lines.filter((l) => inReturn(l) && !l.refundId).map((l) => ({ paid: l.paid, refund: !l.exchangeSize, fault: isOurFault(l) }))
    const due = returnRefund(items, feeTaken ? 0 : order.returnFee, left)
    const [updated] = await tx
      .update(returns)
      .set({ refundAmount: due.amount, fee: feeTaken ? ret.fee : due.fee, resolution: lines.every((l) => l.exchangeSize) ? 'exchange' : 'refund' })
      .where(eq(returns.id, ret.id))
      .returning()
    counted.set(ret.id, updated!)
    left -= due.amount
  }
  return counted
}

/* ───────────────────────── Asking for a return ───────────────────────── */

export async function getReturnable(orderNumber: string, now = new Date()) {
  const order = await getOrderForViewer(orderNumber)
  if (!order) return null
  const closes = returnsCloseOn(order)
  const [lines, refundable, { policies, delivery }] = await Promise.all([returnableLines(order), leftToRefund(order.id), getSettings()])
  const terms: ReturnTerms = orderReturnTerms(order, policies)
  return {
    order,
    open: !!closes && closes > now && !returnsThroughCare(order),
    closesOn: closes,
    /** The days, the fee and the way back promised with the order; exchanges as offered now. */
    terms,
    /** When the new size of an exchange arrives (Settings, Policies): without a pickup there is no visit at which to hand it over. */
    exchangeAt: terms.by === 'customer' ? ('after' as const) : policies.exchangeHandover,
    /** The most a return booked now can refund. */
    refundable,
    /** The order's fees, refunded too when the fault is ours, unless an earlier return gave them back. */
    fees: feesLeft({ delivery: order.deliveryFee, cod: order.codFee }, order.refunds.map((r) => ({ delivery: r.deliveryFee, cod: r.codFee }))),
    /** Paid in cash: the refund needs a UPI ID or a bank account to go to. */
    needsAccount: needsRefundAccount(order.payments.find((p) => p.status === 'captured')?.method ?? order.paymentMethod),
    /** The reasons offered now (Settings, Policies). */
    reasons: policies.returnReasons.filter((r) => r.on),
    lines,
    /** The days the courier can collect on; none when the customer sends the parcel. */
    pickupDates: terms.by === 'customer' ? [] : pickupDates(delivery, now, { from: policies.firstPickupDay }),
  }
}

/** Days on which the courier collects (Settings, Delivery), as YYYY-MM-DD in IST: three, from the first pickup day (Settings, Policies). */
export function pickupDates(calendar: WorkingCalendar, now = new Date(), { from = 1, count = 3 } = {}): string[] {
  return Array.from({ length: count }, (_, i) => i + from).map((days) => istDay(addWorkingDays(now, days, 'courier', calendar)))
}

/** What staff can choose from: every day the courier collects from the next one, well past the first pickup day, which is the one offered first. */
export function staffPickupDates({ delivery, policies }: { delivery: WorkingCalendar; policies: Pick<PoliciesSettings, 'firstPickupDay'> }, now = new Date()): { pickupDates: string[]; firstPickup: string } {
  const days = pickupDates(delivery, now, { count: 9 + policies.firstPickupDay })
  return { pickupDates: days, firstPickup: days[policies.firstPickupDay - 1]! }
}

const requestSchema = z.object({
  orderNumber: z.string(),
  lines: z
    .array(
      z.object({
        orderLineId: z.coerce.number().int(),
        quantity: z.coerce.number().int().min(1),
        reason: z.string(),
        comment: z.string().trim().max(MAX_RETURN_COMMENT, RETURN_COMMENT_LONG).optional().nullable(),
        resolution: z.enum(['refund', 'exchange']),
        exchangeSize: z.string().optional().nullable(),
      }),
    )
    .min(1, 'Choose at least one item to return.'),
  /** Left out when the customer sends the parcel. */
  pickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  // Refunds are made to the original payment method (STITCHFORD.md §5): there is no store credit to spend, so
  // a request for it is refused. The column keeps 'credit' for returns stored before.
  refundTo: z.literal('original', { error: 'Refunds are made to your original payment method.' }),
  /** Where to pay the refund of an order paid in cash; left out when the customer would rather give it by phone. */
  refundAccount: ownRefundAccountFields.nullish(),
})

/** `pickup` is null when the customer sends the parcel. */
export type ReturnResult = { ok: true; returnNumber: string; pickup: string | null } | { ok: false; message: string; fieldErrors?: Record<string, string> }

const GONE = 'One of the items can no longer be returned. Please reload the page and try again.'

/**
 * The customer's own request, booked at once. The form has a key (src/lib/form-key.ts): sent again because the
 * connection was lost, it gets the answer it missed, and nothing is booked twice.
 */
export async function requestReturn(raw: unknown, now = new Date()): Promise<ReturnResult> {
  const parsed = requestSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Please check your return details and try again.', ...accountErrors(parsed.error.issues.filter((i) => i.path[0] === 'refundAccount'), 1) }
  const input = parsed.data
  const info = await getReturnable(input.orderNumber, now)
  if (!info) return { ok: false, message: 'We could not find this order. Please reload the page and try again.' }
  const first = await firstAnswer<Omit<Extract<ReturnResult, { ok: true }>, 'ok'>>(raw, input)
  if (first?.same) return first.answer
  if (first?.answer.ok) return { ok: false, message: `Your return ${first.answer.returnNumber} has already been booked as you first requested it. To change it, please contact customer care.` }
  const { closesOn } = info
  if (!closesOn) return { ok: false, message: `Order ${input.orderNumber} has not been delivered, so a return cannot be requested.` }
  if (!info.open) return { ok: false, message: `The ${info.terms.days}-day return window for this order has closed. If an item has a manufacturing defect, please contact customer care.` }
  const pickupDate = info.terms.by === 'pickup' ? (input.pickupDate ?? '') : null
  if (pickupDate !== null && !info.pickupDates.includes(pickupDate)) return { ok: false, message: 'This pickup date is no longer available. Please reload the page and choose another date.' }

  const chosen: ReturnItem[] = []
  for (const line of input.lines) {
    const item = info.lines.find((l) => l.orderLineId === line.orderLineId)
    if (!item) return { ok: false, message: GONE }
    const reason = info.reasons.find((r) => r.words === line.reason)
    if (!reason) return { ok: false, message: `Choose a reason for returning ${piecesInSentence([item.name])}.` }
    const can = itemChoices(item, reason.fault, info.terms.exchanges)
    if (!can[line.resolution]) return { ok: false, message: refusedChoice(item, can) }
    if (line.resolution === 'exchange' && !line.exchangeSize) return { ok: false, message: 'Choose the new size you would like.' }
    chosen.push({ orderLineId: line.orderLineId, quantity: line.quantity, reason, comment: line.comment || null, exchangeSize: line.resolution === 'exchange' ? line.exchangeSize! : null })
  }
  const problem = await problemWithItems(info.order.lines, info.lines, chosen)
  if (problem) return { ok: false, message: problem }

  // Asked for only when the refund cannot go back the way the customer paid.
  const refundAccount = info.needsAccount && input.refundAccount && chosen.some((l) => !l.exchangeSize) ? payeeOf(input.refundAccount) : null
  return transactOnce(raw, input, async (tx): Promise<ReturnResult> => {
    const booked = await insertReturn(tx, { ...info.order, closesOn }, chosen, {
      refundAccount,
      pickupDate,
      pickupAddress: info.order.shippingAddress,
      sentBy: info.terms.by,
      exchangeAt: info.exchangeAt,
    })
    if (!booked.ok) return booked
    const { ret } = booked
    const pickup = pickupDate && formatWeekdayDate(new Date(`${pickupDate}T12:00:00+05:30`))
    await sendReturnScheduled(
      {
        mobile: info.order.mobile,
        email: info.order.email,
        returnNumber: ret.number,
        items: itemsNamed(info.order.lines, chosen),
        refundAmount: ret.refundAmount,
        returnFee: ret.fee,
        pickup,
        courierCharge: { cap: info.terms.courierCap, fault: chosen.some((l) => l.reason.fault) },
        newSizes: exchangedOf(chosen),
        exchangeOnly: chosen.every((l) => l.exchangeSize),
        exchangeAt: info.exchangeAt,
      },
      tx,
    )
    return { ok: true, returnNumber: ret.number, pickup }
  })
}

/** The items of a return as its messages name them, from the order they are in. */
export const itemsNamed = (ordered: readonly { id: number; name: string; colourName: string; size: string; quantity: number }[], items: readonly Pick<ReturnItem, 'orderLineId' | 'quantity'>[]): ReturnedItem[] =>
  items.flatMap(({ orderLineId, quantity }) => {
    const line = ordered.find((l) => l.id === orderLineId)
    return line ? [{ name: line.name, colourName: line.colourName, size: line.size, quantity, ordered: line.quantity }] : []
  })

/** Why an item sold on other terms is not taken back as asked. */
function refusedChoice(item: ReturnableLine, can: { refund: boolean; exchange: boolean }): string {
  const terms = can.exchange ? EXCHANGE_ONLY_SENTENCE : itemReturnsSentence(item)
  return terms ? terms.replace('This item', item.name) : 'Exchanges are currently unavailable. You can return the item for a refund.'
}

/* ───────────────────────── The account for the refund ───────────────────────── */

export type RefundAccountResult = { ok: true; message: string } | { ok: false; message: string; fieldErrors?: Record<string, string> }

/** The problems of the account's fields, under their own names (`depth`: how deep they are in the form sent). */
function accountErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[], depth = 0): { fieldErrors?: Record<string, string> } {
  const fieldErrors = Object.fromEntries(issues.flatMap((i) => (i.path[depth] === undefined ? [] : [[String(i.path[depth]), i.message]])))
  return Object.keys(fieldErrors).length ? { fieldErrors } : {}
}

/** While the account of a return's refund can still be given or changed: something is to be refunded, and no refund of it is recorded yet. */
export function takesRefundAccount(ret: Pick<typeof returns.$inferSelect, 'status' | 'refundAmount' | 'refundAccount'>, paidBy: Parameters<typeof needsRefundAccount>[0], refundWaiting: boolean): boolean {
  return !returnEnded(ret.status) && ret.refundAmount > 0 && !refundWaiting && (ret.refundAccount !== null || needsRefundAccount(paidBy))
}

const ownAccountSchema = z.object({ returnNumber: z.string() }).and(ownRefundAccountFields)

/** The UPI ID or bank account for a refund, given or changed by the customer in their account until the refund is paid. Never logged or repeated in full. */
export async function giveRefundAccount(raw: unknown): Promise<RefundAccountResult> {
  const user = await getSignedInUser()
  if (!user) return { ok: false, message: 'Please sign in again to continue.' }
  const parsed = ownAccountSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Please check the details and try again.', ...accountErrors(parsed.error.issues) }
  const account = payeeOf(parsed.data)!
  return db.transaction(async (tx): Promise<RefundAccountResult> => {
    const missing = { ok: false as const, message: 'We could not find this return. Please reload the page and try again.' }
    const [ref] = await tx
      .select({ orderId: returns.orderId })
      .from(returns)
      .innerJoin(orders, eq(orders.id, returns.orderId))
      .where(and(eq(returns.number, parsed.data.returnNumber), eq(orders.userId, user.id)))
    if (!ref) return missing
    // The order first, then its return, as the office locks them.
    const [order] = await tx.select().from(orders).where(eq(orders.id, ref.orderId)).for('update')
    const [ret] = await tx.select().from(returns).where(eq(returns.number, parsed.data.returnNumber)).for('update')
    if (!order || !ret) return missing
    const [[paid], [waiting]] = await Promise.all([
      tx.select({ method: payments.method }).from(payments).where(and(eq(payments.orderId, order.id), eq(payments.status, 'captured'))).limit(1),
      tx.select({ id: refunds.id }).from(refunds).where(and(eq(refunds.returnId, ret.id), eq(refunds.status, 'pending'))).limit(1),
    ])
    if (!takesRefundAccount(ret, paid?.method ?? order.paymentMethod, Boolean(waiting))) {
      return { ok: false, message: 'The account for this refund can no longer be changed. Please contact customer care if you need help.' }
    }
    await tx.update(returns).set({ refundAccount: account }).where(eq(returns.id, ret.id))
    await recordAction(tx, null, 'return.account_saved', 'return', ret.number, { order: order.number, account: maskedAccount(account) })
    return { ok: true, message: `Saved. Your refund will be sent to ${maskedAccount(account).replace(/^Bank/, 'bank')}.` }
  })
}

/* ───────────────────────── Booking, for the customer and for staff ───────────────────────── */

/** One item to send back. An exchange names the new size: the same size again only when the fault is ours. */
export interface ReturnItem {
  orderLineId: number
  quantity: number
  reason: ReturnReason
  comment: string | null
  exchangeSize: string | null
}

/** What stops these items being booked, in words: one entry for each item, no more than are left, and enough in stock of each new size. */
export async function problemWithItems(bought: readonly (typeof orderLines.$inferSelect)[], lines: readonly ReturnableLine[], items: readonly ReturnItem[]): Promise<string | null> {
  // One entry per item: the same item twice could otherwise return more than was bought.
  if (new Set(items.map((l) => l.orderLineId)).size !== items.length) return GONE
  // Items exchanged for the same size of the same product take from the same stock.
  const asked = new Map<number, number>()
  for (const item of items) {
    const left = lines.find((l) => l.orderLineId === item.orderLineId)
    if (!left || item.quantity > left.quantity) return GONE
    const line = bought.find((l) => l.id === item.orderLineId)
    if (!item.exchangeSize) continue
    const next = line && (await exchangeVariant(line, item.exchangeSize, item.reason.fault))
    const oneSize = item.exchangeSize === ONE_SIZE
    if (!next?.stock) return oneSize ? 'This item is no longer in stock. Please choose a refund.' : `Size ${item.exchangeSize} is no longer in stock. Please choose another size or a refund.`
    const pieces = (asked.get(next.id) ?? 0) + item.quantity
    if (next.stock < pieces) return `${onlyLeft(next.stock, item.exchangeSize)}. Please reduce the quantity${oneSize ? ' or choose a refund' : ', or choose another size or a refund'}.`
    asked.set(next.id, pieces)
  }
  return null
}

/** How a return is booked, beside its items. */
export interface ReturnBooking {
  /** YYYY-MM-DD; null when the customer sends the parcel. */
  pickupDate: string | null
  pickupAddress: (typeof returns.$inferInsert)['pickupAddress']
  exchangeAt: PoliciesSettings['exchangeHandover']
  sentBy?: 'pickup' | 'customer'
  carrier?: string | null
  awb?: string | null
  trackingAddress?: string | null
  /** The account the customer gave for the refund. */
  refundAccount?: RefundPayee | null
  /** The staff member who booked it for the customer, and why it was accepted against the policy. */
  bookedBy?: string | null
  lateReason?: string | null
}

/**
 * Books a return inside the caller's transaction, or says why it cannot be booked after all: what the caller read of
 * the order (`closesOn`, `returnsCloseOn`) is no longer so. Nothing is written then.
 */
export async function insertReturn(
  tx: Tx,
  order: { id: string; returnFee: number; closesOn: Date; lines: readonly (typeof orderLines.$inferSelect)[] },
  items: readonly ReturnItem[],
  booking: ReturnBooking,
): Promise<{ ok: true; ret: typeof returns.$inferSelect } | { ok: false; message: string }> {
  // One step on an order at a time. A second request sent at the same moment (a double click,
  // another tab) waits here, then finds the items already in this one and is refused, so the
  // same piece is never booked for collection twice; and so does one sent as staff undo Delivered.
  const [locked] = await tx.select().from(orders).where(eq(orders.id, order.id)).for('update')
  const [shipment] = await tx.select({ events: shipments.events }).from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
  if (returnsCloseOn({ ...locked!, shipment: shipment ?? null })?.getTime() !== order.closesOn.getTime()) {
    return { ok: false, message: 'The delivery of this order has just been changed. Please reload the page and try again.' }
  }
  const taken = await takenBack(order.id, tx)
  // What was paid for each item sent back, after the order's discount: refunded unless it is exchanged.
  const paid = new Map<number, number>()
  for (const item of items) {
    const bought = order.lines.find((l) => l.id === item.orderLineId)
    const before = inReturns(taken, item.orderLineId)
    if (!bought || item.quantity > bought.quantity - before.quantity) return { ok: false, message: GONE }
    paid.set(item.orderLineId, refundFor(bought, item.quantity, before))
  }

  const [{ n }] = (await tx.execute(sql`select nextval('return_number_seq')::int as n`)) as unknown as [{ n: number }]
  const returnNumber = returnNumberFor(n)
  const sentBy = booking.sentBy ?? 'pickup'
  const [ret] = await tx
    .insert(returns)
    .values({
      number: returnNumber,
      orderId: order.id,
      status: 'pickup_scheduled',
      // Counted from its items, below.
      resolution: 'refund',
      refundTo: 'original',
      refundAmount: 0,
      pickupDate: booking.pickupDate,
      pickupAddress: booking.pickupAddress,
      sentBy,
      carrier: booking.carrier ?? null,
      awb: booking.awb ?? null,
      trackingAddress: booking.trackingAddress ?? null,
      refundAccount: booking.refundAccount ?? null,
      bookedBy: booking.bookedBy ?? null,
      lateReason: booking.lateReason ?? null,
      // Without a pickup there is no visit at which to hand the new size over.
      exchangeAt: sentBy === 'customer' ? 'after' : booking.exchangeAt,
    })
    .returning()
  await tx.insert(returnLines).values(
    items.map((l) => ({
      returnId: ret!.id,
      orderLineId: l.orderLineId,
      quantity: l.quantity,
      paid: paid.get(l.orderLineId)!,
      reason: l.reason.words,
      ourFault: l.reason.fault,
      comment: l.comment,
      exchangeSize: l.exchangeSize,
    })),
  )
  await noticeReturnBooked(tx, { number: returnNumber, orderNumber: locked!.number, quantity: items.reduce((n, l) => n + l.quantity, 0) })
  return { ok: true, ret: (await recountReturns(tx, order)).get(ret!.id)! }
}

/** A size of the same item in the same colour, and how many are in stock now: what an exchange can send. The size bought itself only when the fault is ours. */
async function exchangeVariant(line: typeof orderLines.$inferSelect, size: string, fault: boolean): Promise<{ id: number; stock: number } | undefined> {
  if (!line.productId || !line.variantId) return undefined
  const [bought] = await db.select({ colourId: variants.colourId }).from(variants).where(eq(variants.id, line.variantId)).limit(1)
  if (!bought) return undefined
  const [other] = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .where(
      and(
        eq(variants.productId, line.productId),
        eq(variants.colourId, bought.colourId),
        eq(variants.size, size),
        exchangeOffered,
        fault ? undefined : ne(variants.id, line.variantId),
      ),
    )
    .limit(1)
  return other
}
