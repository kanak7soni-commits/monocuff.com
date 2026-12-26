import 'server-only'

import { and, asc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { addressInline, sameAddress } from '@/lib/address'
import { countLabel } from '@/lib/admin-format'
import { cancelReasonLabel, daysBetween, istDateValue, lineTitle } from '@/lib/admin-orders'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { splitTax } from '@/lib/gst'
import { orderSeller } from '@/lib/invoice'
import { formatINR, type Paise } from '@/lib/money'
import { isReplacement, needsReference, OFFICE_PAYMENTS, OFFICE_PROVIDER, type OfficePayment } from '@/lib/office-orders'
import { detailsSeen, itemSeen, lineLess, lineOf, orderFigures } from '@/lib/order-changes'
import { arrivalLabel, paidBy } from '@/lib/order-summary'
import { refundRoutes, type RefundDestinationInput, type RefundRoute } from '@/lib/refunds'
import { formatMobile, normaliseMobile } from '../auth'
import { customerReach } from '../customer-reach'
import type { Tx } from '../db/client'
import { orderLines, orderNotes, orders, payments, staff as staffTable, type AddressSnapshot, type PaymentEvent } from '../db/schema'
import { creditNotesOf } from '../invoices'
import { sendOrderItemsChanged, sendOrderUpdated } from '../messages'
import { addressSchema, confirmOrdered, EMAIL_PROBLEM, gstinField, MOBILE_PROBLEM, snapshot, withdrawOpenPayments } from '../orders'
import { getSettings } from '../site'
import { moveStock, notPutBack } from '../stock-movements'
import { recordAction } from './audit'
import { checkDestination } from './order-address'
import { officeItems } from './order-items'
import {
  arrivalField,
  changedSince,
  CHECK_DETAILS,
  checkArrival,
  denied,
  DETAIL_STEPS,
  fieldProblem,
  ITEM_STEPS,
  lockOrder,
  ORDER_NOT_FOUND,
  orderIs,
  orderNumber,
  parcelOf,
  reasonField,
  recipientOf,
  seenField,
  tickField,
  toldAfter,
  toldWhenAsked,
  type OrderRow,
} from './order-step'
import { can } from './permissions'
import { recordRefund, refundState, type Actor } from './refunds'
import { notifyBackInStock } from './stock'
import { Refusal, transact } from './tx'

/*
 * What staff change on an order before it is dispatched: its details (Edit details), what is in it
 * (cancel an item, change a size), a hold, and how it is paid while it waits for its payment. Each
 * runs in one transaction with its history, keeps the old value there, and tells the customer what
 * changed for them.
 */

type LineRow = typeof orderLines.$inferSelect

/** The order, while it is with us: not dispatched yet, or to be sent again; a refusal otherwise ("…, so {soWhat}."). */
async function beforeDispatch(tx: Tx, number: string, soWhat: string): Promise<{ ok: true; order: OrderRow } | { ok: false; result: AdminResult }> {
  const order = await lockOrder(tx, number)
  if (!order) return { ok: false, result: refused(ORDER_NOT_FOUND) }
  if (order.status !== 'confirmed' && order.status !== 'packed') return { ok: false, result: refused(`${orderIs(order)}, so ${soWhat}.`) }
  return { ok: true, order }
}

/** Whether a parcel of the order has left before: it came back, or was lost, and the order is to be sent again. */
const hasLeft = async (tx: Tx, order: OrderRow): Promise<boolean> => (await parcelOf(tx, order)) !== null

/**
 * Whether something has been taken off the order's GST invoice already (a refund paid once it was
 * packed). An invoice follows its order until the parcel leaves, when the customer is sent it; a
 * credit note names the invoice's rows and tax, so from then on they stay as they are.
 */
async function isCredited(tx: Tx, order: OrderRow): Promise<boolean> {
  return order.invoiceNumber !== null && (await creditNotesOf(order.id, tx)).length > 0
}

/* ───────────────────────── Edit details ───────────────────────── */

const detailsSchema = addressSchema.extend({
  number: orderNumber,
  /** detailsSeen */
  seen: seenField,
  mobile: z.string().refine((m) => !!normaliseMobile(m), MOBILE_PROBLEM),
  email: z.string().trim().toLowerCase().max(254, EMAIL_PROBLEM).email(EMAIL_PROBLEM).or(z.literal('')),
  billingName: z
    .string()
    .trim()
    .max(80, 'Use 80 characters or fewer.')
    .refine((v) => v.length !== 1, 'Enter the full name.'),
  gstin: gstinField,
  arrives: arrivalField,
  tell: tickField,
})

/** One corrected detail, as History keeps it. */
interface Change {
  field: string
  from: string
  to: string
}

const invoiceSent = (what: string) => `The GST invoice for this order has been sent, so its ${what} can no longer be changed. Cancel the order and place a new one.`

/**
 * Correct an order before it is dispatched: the name, mobile, address, email, billing name, GSTIN and
 * delivery date. The address follows checkout's rules (the PIN code, its state, where the shop, express
 * and cash on delivery go). An address in another state changes how the GST splits, which is worked out
 * again from the order's own GST; its prices and fees stay as charged. Refused from a page opened before
 * someone else changed the details (`seen`), so theirs are never undone unseen.
 *
 * Its GST invoice went to the customer with the first parcel. For an order to be sent again it goes on
 * reading as they received it: the state, the billing name and the GSTIN stay, and a corrected delivery
 * name or address leaves the invoice made out to the first. Needs orders.edit.
 */
export async function correctOrder(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.edit')
  if (no) return no
  const parsed = detailsSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const settings = await getSettings()

  return transact(async (tx): Promise<AdminResult> => {
    const found = await beforeDispatch(tx, input.number, 'its details can no longer be changed')
    if (!found.ok) return found.result
    const { order } = found
    if (input.seen !== undefined && input.seen !== detailsSeen(order)) return changedSince(tx, actor, order, DETAIL_STEPS)
    const was = order.shippingAddress
    if (!input.email && order.email && order.source === 'shop') return fieldProblem('email', EMAIL_PROBLEM)
    if (input.arrives !== order.estimatedDelivery) {
      const wrong = checkArrival(input.arrives, now, order.estimatedDelivery)
      if (wrong) return wrong
    }
    const mobile = normaliseMobile(input.mobile)!
    const shipping = snapshot(input, mobile)
    const moved = !sameAddress(was, shipping)
    if (moved) {
      const checked = await checkDestination({ pin: input.pin, stateCode: input.stateCode, express: order.deliveryMethod === 'express', cashOnDelivery: order.paymentMethod === 'cod' }, settings)
      if (!checked.ok) return checked
    }
    // The billing address: the delivery address, or the order's own, which goes only when its name is cleared and moves with the delivery address while it is the same.
    const oldBilling = order.billingAddress
    const gstin = input.gstin || null
    const sent = !isReplacement(order) && (await hasLeft(tx, order))
    let billing: AddressSnapshot | null =
      !input.billingName || (!oldBilling && input.billingName === shipping.fullName)
        ? null
        : { ...(oldBilling && !sameAddress(oldBilling, was) ? oldBilling : shipping), fullName: input.billingName, mobile }
    if (sent) {
      const billedTo = oldBilling ?? was
      const problems = {
        ...(shipping.stateCode !== order.placeOfSupply ? { stateCode: invoiceSent('state') } : {}),
        ...((input.billingName || (oldBilling ? '' : was.fullName)) !== billedTo.fullName ? { billingName: invoiceSent('billing name') } : {}),
        ...((gstin ?? '') !== (order.gstin ?? '') ? { gstin: invoiceSent('GSTIN') } : {}),
      }
      if (Object.keys(problems).length) return { ok: false, message: CHECK_DETAILS, fieldErrors: problems }
      billing = oldBilling ?? (moved || shipping.fullName !== was.fullName ? was : null)
    }

    const changes: Change[] = []
    const note = (field: string, from: string | null, to: string | null) => {
      if ((from ?? '') !== (to ?? '')) changes.push({ field, from: from || 'None', to: to || 'None' })
    }
    note('Name', was.fullName, shipping.fullName)
    note('Mobile', formatMobile(order.mobile), formatMobile(mobile))
    note('Email', order.email, input.email)
    note('Address', addressInline(was), addressInline(shipping))
    note('Landmark', was.landmark ?? null, shipping.landmark ?? null)
    if (!sent) {
      const billedTo = (b: AddressSnapshot | null) => (b ? b.fullName : 'Same as delivery')
      note('Billing name', billedTo(oldBilling), billedTo(billing))
      note('GSTIN', order.gstin, gstin)
    }
    note('Delivery date', arrivalLabel(order.estimatedDelivery), arrivalLabel(input.arrives))
    if (!changes.length) return refused('Nothing has been changed.')

    const newState = shipping.stateCode !== order.placeOfSupply
    if (newState && order.cgst + order.sgst + order.igst !== order.taxTotal) {
      return fieldProblem('stateCode', 'The GST on this order cannot be recalculated for another state. Cancel the order and place a new one.')
    }
    if (newState && (await isCredited(tx, order))) return fieldProblem('stateCode', 'A credit note has been issued for this order, so its state can no longer be changed. Cancel the order and place a new one.')
    const split = newState ? splitTax(order.taxTotal, orderSeller(order).stateCode, shipping.stateCode) : null
    if (split && split.igst !== order.igst) note('GST', order.igst ? 'IGST' : 'CGST and SGST', split.igst ? 'IGST' : 'CGST and SGST')

    await tx
      .update(orders)
      .set({ mobile, email: input.email, shippingAddress: shipping, billingAddress: billing, gstin, estimatedDelivery: input.arrives, ...(split ? { ...split, placeOfSupply: shipping.stateCode } : {}) })
      .where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.details_changed', 'order', order.number, { changes, told: input.tell })

    const changed = (field: string) => changes.some((c) => c.field === field)
    const to = await recipientOf({ ...order, email: input.email, mobile }, tx)
    if (input.tell) {
      // Only the ways its messages reach the customer are named; a mobile number none is sent to is for the courier.
      const reach = customerReach(to, settings)
      const updates = [reach.email ? input.email : null, reach.mobile ? formatMobile(mobile) : null].filter((way) => way !== null)
      const sentences = [
        changed('Name') || changed('Address') || changed('Landmark') ? `It will be delivered to ${shipping.fullName}, ${addressInline(shipping)}${shipping.landmark ? ` (landmark: ${shipping.landmark})` : ''}.` : null,
        changed('Mobile') && !reach.mobile ? `The mobile number for delivery is now ${formatMobile(mobile)}.` : null,
        updates.length && (changed('Email') || (changed('Mobile') && reach.mobile)) ? `Updates will be sent to ${updates.join(' and ')}.` : null,
        changed('Billing name') || changed('GSTIN') ? `The invoice will be made out to ${(billing ?? shipping).fullName}${gstin ? `, GSTIN ${gstin}` : ''}.` : null,
        changed('Delivery date') ? `It will arrive on ${arrivalLabel(input.arrives)}${daysBetween(order.estimatedDelivery, input.arrives) > 0 ? `, instead of ${arrivalLabel(order.estimatedDelivery)}` : ''}.` : null,
      ].filter((s) => s !== null)
      await sendOrderUpdated({ ...to, changes: sentences }, tx)
    }
    const reprint = order.status === 'packed' ? ` It is already packed: print its label${isReplacement(order) || sent ? '' : ' and GST invoice'} again.` : ''
    return { ok: true, message: `Order ${order.number} updated.${await toldWhenAsked(input.tell, to)}${reprint}` }
  })
}

/* ───────────────────────── Items ───────────────────────── */

/** Why an item leaves an order: the same words as cancelling the order. */
export const ITEM_CANCEL_REASONS = ['customer', 'unavailable', 'other'] as const

const wholeNumber = (message: string) => z.string().trim().regex(/^\d{1,3}$/, message).transform(Number).refine((n) => n > 0, message)

const cancelItemSchema = z.object({
  number: orderNumber,
  line: z.coerce.number().int().positive(),
  /** itemSeen */
  seen: seenField,
  quantity: wholeNumber('Enter how many to cancel.'),
  reason: z.enum(ITEM_CANCEL_REASONS, { message: 'Choose a reason.' }),
  restock: tickField,
})

/** The line and its order, while its items can still be changed (never dispatched), and the line is still as the page showed it (`seen`). */
async function changeableLine(tx: Tx, actor: Actor, number: string, lineId: number, seen: string | undefined): Promise<{ ok: true; order: OrderRow; lines: LineRow[]; line: LineRow } | { ok: false; result: AdminResult }> {
  const found = await beforeDispatch(tx, number, 'its items can no longer be changed')
  if (!found.ok) return found
  const { order } = found
  if (await hasLeft(tx, order)) return { ok: false, result: refused(`Order ${order.number} has been dispatched before, so its items can no longer be changed. Send it again as it is, or cancel it.`) }
  if (await isCredited(tx, order)) return { ok: false, result: refused(`A credit note has been issued for order ${order.number}, so its items can no longer be changed. Cancel the order and place a new one.`) }
  const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id))
  const line = lines.find((l) => l.id === lineId)
  if (!line) return { ok: false, result: refused('This item is no longer in the order. Please reload the page.') }
  if (seen !== undefined && seen !== itemSeen(line)) return { ok: false, result: await changedSince(tx, actor, order, ITEM_STEPS) }
  return { ok: true, order, lines, line }
}

/** " (quantity 1 of 2)": how many of an item are cancelled or changed, when the order has more than one of it. */
const howMany = (quantity: number, line: Pick<LineRow, 'quantity'>) => (line.quantity > 1 ? ` (quantity ${quantity}${quantity < line.quantity ? ` of ${line.quantity}` : ''})` : '')

/** Writes the order's figures again over its lines as they are now, and puts a packed order back in To pack. */
async function refigure(tx: Tx, order: OrderRow, lines: readonly Pick<LineRow, 'quantity' | 'unitPrice' | 'discount' | 'gstRate' | 'tax'>[]): Promise<Paise> {
  const figures = orderFigures(lines, order, { seller: orderSeller(order).stateCode, placeOfSupply: order.placeOfSupply })
  await tx
    .update(orders)
    .set({ ...figures, ...(order.status === 'packed' ? { status: 'confirmed' as const, packedAt: null } : {}) })
    .where(eq(orders.id, order.id))
  // Cash on delivery: what the courier is to collect follows the total.
  if (figures.total !== order.total) {
    await tx
      .update(payments)
      .set({ amount: figures.total })
      .where(and(eq(payments.orderId, order.id), eq(payments.method, 'cod'), inArray(payments.status, ['created', 'pending'])))
  }
  return figures.total
}

const packAgain = (order: OrderRow) => (order.status === 'packed' ? ' It was packed, so it is back in To pack.' : '')

/**
 * Cancel an item, or some of its quantity, before the order is dispatched. What stays keeps its share
 * of the order's discount, and the fees stay as charged; the totals and GST are worked out again
 * (src/lib/order-changes.ts). A paid order leaves a refund to pay for what was paid for the items; a
 * cash on delivery order has less to collect. The customer is told. Needs orders.cancel.
 */
export async function cancelItem(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.cancel')
  if (no) return no
  const parsed = cancelItemSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const found = await changeableLine(tx, actor, input.number, input.line, input.seen)
    if (!found.ok) return found.result
    const { order, lines, line } = found
    if (input.quantity > line.quantity) return fieldProblem('quantity', `The order has ${line.quantity} of this item.`)
    if (lines.length === 1 && input.quantity === line.quantity) return refused('These are all the items in the order. Cancel the order instead.')

    const kept = lineLess(line, input.quantity)
    if (kept) await tx.update(orderLines).set({ quantity: kept.quantity, discount: kept.discount, taxable: kept.taxable, tax: kept.tax }).where(eq(orderLines.id, line.id))
    else await tx.delete(orderLines).where(eq(orderLines.id, line.id))
    const total = await refigure(tx, order, lines.flatMap((l) => (l.id !== line.id ? [l] : kept ? [kept] : [])))

    let restocked = 0
    if (input.restock && line.variantId) {
      const moved = await moveStock(tx, { variantId: line.variantId, delta: input.quantity, reason: 'order_cancelled', orderId: order.id, staffId: actor.id, note: cancelReasonLabel(input.reason) })
      if (moved.ok) {
        restocked = input.quantity
        if (moved.backInStock) await notifyBackInStock(tx, [line.variantId])
      }
    }

    const back = await refundLess(tx, actor, order, order.total - total)
    const item = lineTitle(line)
    await recordAction(tx, actor, 'order.item_cancelled', 'order', order.number, {
      item,
      quantity: input.quantity,
      reason: input.reason,
      restocked,
      ...notPutBack([{ variantId: line.variantId, quantity: input.quantity - restocked }]),
      total,
      totalWas: order.total,
      ...(back ? { refund: back.amount } : {}),
    })
    const what = `${item.replace(/^The /, 'the ')}${howMany(input.quantity, line)}`
    const because = input.reason === 'customer' ? ' at your request' : input.reason === 'unavailable' ? ', as it is no longer available' : ''
    const to = await recipientOf(order, tx)
    await sendOrderItemsChanged(
      {
        ...to,
        change: `${input.reason === 'customer' ? 'We have cancelled' : 'We are sorry, but we have had to cancel'} ${what}${because}.`,
        total: total === order.total ? null : total,
        refund: back,
        cashOnDelivery: order.paymentMethod === 'cod',
      },
      tx,
    )
    const money = back ? ` A refund of ${formatINR(back.amount)} is due. Pay it under Payment and refunds.` : order.paymentMethod === 'cod' ? (total ? ` The amount to collect is now ${formatINR(total)}.` : ' Nothing is left to collect on delivery.') : ''
    return {
      ok: true,
      message: `${countLabel(input.quantity, 'item')} cancelled${restocked ? ' and returned to stock' : ', with nothing returned to stock'}.${money}${packAgain(order)} ${await toldAfter(to)}`,
    }
  })
}

/** Records the refund of what was paid for items that left a paid order: to pay, back the way the customer paid. Null when nothing was paid, or nothing is left to refund. */
async function refundLess(tx: Tx, actor: Actor, order: OrderRow, amount: Paise): Promise<(RefundRoute & { amount: Paise }) | null> {
  const { payments: rows, summary } = await refundState(tx, order.id)
  let left = amount
  const made: RefundDestinationInput[] = []
  for (const state of summary.payments) {
    const row = rows.find((p) => p.id === state.id)!
    const part = Math.min(left, state.refundable)
    if (part <= 0 || state.refundDue || row.method === 'cod') continue
    const recorded = await recordRefund(tx, actor, order, { method: 'original', amount: part, reason: 'items_cancelled', payee: null, paymentId: state.id })
    if (!recorded.ok) throw new Refusal(recorded)
    left -= part
    made.push({ method: 'original', paidBy: row.method, cardLast4: row.cardLast4, upiId: row.upiId })
  }
  const route = refundRoutes(made)
  return route ? { amount: amount - left, ...route } : null
}

const sizeSchema = z.object({
  number: orderNumber,
  line: z.coerce.number().int().positive(),
  /** itemSeen */
  seen: seenField,
  variant: z.coerce.number({ message: 'Choose the new size.' }).int().positive('Choose the new size.'),
  quantity: wholeNumber('Enter how many to change.'),
  restock: tickField,
})

/**
 * Change the size of an item, or of some of its quantity, before the order is dispatched: another size
 * on sale of the same product and colour, at the price already charged. The new size is taken from
 * stock, and the first goes back into it when staff tick that. The customer is told. Needs orders.edit.
 */
export async function changeItemSize(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.edit')
  if (no) return no
  const parsed = sizeSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const found = await changeableLine(tx, actor, input.number, input.line, input.seen)
    if (!found.ok) return found.result
    const { order, lines, line } = found
    if (input.quantity > line.quantity) return fieldProblem('quantity', `The order has ${line.quantity} of this item.`)
    const items = await officeItems([input.variant, ...(line.variantId ? [line.variantId] : [])], tx)
    const next = items.get(input.variant)
    const old = line.variantId ? items.get(line.variantId) : undefined
    if (!next || !old || next.variantId === old.variantId || next.productId !== old.productId || next.colourId !== old.colourId || !next.sellable) {
      return fieldProblem('variant', 'This size is no longer available. Please reload the page and choose another.')
    }

    // Sizes change in variant order, as the order engine takes them.
    const moves = [
      { variantId: next.variantId, delta: -input.quantity },
      ...(input.restock ? [{ variantId: old.variantId, delta: input.quantity }] : []),
    ].sort((a, b) => a.variantId - b.variantId)
    for (const move of moves) {
      const moved = await moveStock(tx, { ...move, reason: move.delta < 0 ? 'order' : 'order_cancelled', orderId: order.id, staffId: actor.id, note: `Size changed from ${line.size} to ${next.size}` })
      if (!moved.ok) throw new Refusal(fieldProblem('variant', moved.stock ? `Only ${moved.stock} left in size ${next.size}.` : `Size ${next.size} is out of stock.`))
      if (move.delta > 0 && moved.backInStock) await notifyBackInStock(tx, [move.variantId])
    }

    const size = { variantId: next.variantId, size: next.size, sizeLabel: next.sizeLabel }
    const kept = lineLess(line, input.quantity)
    if (kept) {
      const changed = lineOf(line, input.quantity)
      await tx.update(orderLines).set({ quantity: kept.quantity, discount: kept.discount, taxable: kept.taxable, tax: kept.tax }).where(eq(orderLines.id, line.id))
      await tx.insert(orderLines).values({ ...line, id: undefined, ...size, quantity: changed.quantity, discount: changed.discount, taxable: changed.taxable, tax: changed.tax })
      await refigure(tx, order, [...lines.filter((l) => l.id !== line.id), kept, changed])
    } else {
      await tx.update(orderLines).set(size).where(eq(orderLines.id, line.id))
      await refigure(tx, order, lines)
    }

    const product = `${line.name} in ${line.colourName}`
    await recordAction(tx, actor, 'order.size_changed', 'order', order.number, {
      item: product,
      quantity: input.quantity,
      from: line.size,
      to: next.size,
      restocked: input.restock,
      ...(input.restock ? {} : notPutBack([{ variantId: old.variantId, quantity: input.quantity }])),
    })
    const to = await recipientOf(order, tx)
    await sendOrderItemsChanged(
      {
        ...to,
        change: `You will now receive ${product.replace(/^The /, 'the ')} in size ${next.size} instead of size ${line.size}${howMany(input.quantity, line)}.`,
        total: null,
        refund: null,
        cashOnDelivery: order.paymentMethod === 'cod',
      },
      tx,
    )
    return { ok: true, message: `Size ${line.size} changed to size ${next.size}${kept ? ` for ${input.quantity} of ${line.quantity}` : ''}.${packAgain(order)} ${await toldAfter(to)}` }
  })
}

/* ───────────────────────── Hold ───────────────────────── */

const holdSchema = z.object({ number: orderNumber, reason: reasonField })

/** Hold an order: it leaves To pack and cannot be packed or dispatched until it is released. The customer is not told. Needs orders.fulfil. */
export async function holdOrder(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = holdSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const found = await beforeDispatch(tx, parsed.data.number, 'it cannot be put on hold')
    if (!found.ok) return found.result
    const { order } = found
    if (order.heldAt) return refused(`Order ${order.number} is already on hold.`)
    const reason = parsed.data.reason.replace(/[.\s]+$/, '')
    await tx.update(orders).set({ heldAt: now, holdReason: reason }).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.held', 'order', order.number, { reason })
    return { ok: true, message: `Order ${order.number} is on hold.` }
  })
}

/** Release an order from its hold: it goes back to the stage it was in. Needs orders.fulfil. */
export async function releaseHold(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = z.object({ number: orderNumber }).safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, parsed.data.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    if (!order.heldAt) return refused(`Order ${order.number} is not on hold.`)
    await tx.update(orders).set({ heldAt: null, holdReason: null }).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.hold_released', 'order', order.number, { heldSince: istDateValue(order.heldAt), reason: order.holdReason })
    return { ok: true, message: `Order ${order.number} released from hold.` }
  })
}

/* ───────────────────────── Paid another way ───────────────────────── */

/** A payment staff record themselves: how it came, and its reference (cash has none). */
export const officePaymentFields = z
  .object({
    paidBy: z.enum(OFFICE_PAYMENTS.map((p) => p.value) as [OfficePayment, ...OfficePayment[]], { message: 'Choose how it was paid.' }),
    reference: z
      .string()
      .trim()
      .max(64, 'Enter a reference of up to 64 characters.')
      .regex(/^[\w./-]*$/, 'Enter the reference as issued, using letters, digits, hyphens and slashes.')
      .optional()
      .transform((v) => v || null),
  })
  .superRefine((value, ctx) => {
    if (needsReference(value.paidBy) && !value.reference) ctx.addIssue({ code: 'custom', path: ['reference'], message: 'Enter the payment reference (UTR) from your bank or UPI app.' })
  })

/** Writes a payment that reached the shop outside its checkout, as received. */
export async function recordOfficePayment(tx: Tx, orderId: string, input: { paidBy: OfficePayment; reference: string | null; amount: Paise }, now: Date): Promise<void> {
  const at = now.toISOString()
  const events: PaymentEvent[] = [{ at, type: 'captured', detail: 'Recorded in the office' }]
  await tx.insert(payments).values({ orderId, provider: OFFICE_PROVIDER, method: input.paidBy, amount: input.amount, status: 'captured', providerRef: input.reference, events })
}

/**
 * Paid another way: an order still waiting for its payment was paid outside the checkout (to the
 * shop's UPI, by bank transfer or in cash). Its open payment is withdrawn, so approving it later
 * cannot pay twice, and the order is confirmed as any paid order is. Needs orders.edit.
 */
export async function markPaidAnotherWay(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.edit')
  if (no) return no
  const parsed = z.object({ number: orderNumber }).and(officePaymentFields).safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, input.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    if (order.status !== 'pending_payment') return refused(`Order ${order.number} is no longer awaiting payment. Please reload the page.`)
    await withdrawOpenPayments(tx, order.id)
    await recordOfficePayment(tx, order.id, { ...input, amount: order.total }, now)
    const paid = { status: 'confirmed' as const, paymentStatus: 'paid' as const, paymentMethod: input.paidBy, placedAt: now, paymentDueBy: null }
    await tx.update(orders).set(paid).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.paid_another_way', 'order', order.number, { method: input.paidBy, amount: order.total, ...(input.reference ? { reference: input.reference } : {}) })
    await confirmOrdered({ ...order, ...paid }, false, tx)
    return { ok: true, message: `Order ${order.number} confirmed: ${formatINR(order.total)} paid ${paidBy(input.paidBy)}. ${await toldAfter(await recipientOf(order, tx))}` }
  })
}

/* ───────────────────────── Notes ───────────────────────── */

const removeNoteSchema = z.object({ number: orderNumber, note: z.coerce.number().int().positive(), reason: reasonField })

/** Remove a note: its writer may, and managers and owners. History keeps who wrote it, who removed it and why, not its words. */
export async function removeOrderNote(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.note')
  if (no) return no
  const parsed = removeNoteSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const [note] = await tx
      .select({ id: orderNotes.id, staffId: orderNotes.staffId, writer: staffTable.name })
      .from(orderNotes)
      .innerJoin(orders, eq(orders.id, orderNotes.orderId))
      .innerJoin(staffTable, eq(staffTable.id, orderNotes.staffId))
      .where(and(eq(orderNotes.id, input.note), eq(orders.number, input.number)))
    if (!note) return refused('This note has already been removed. Please reload the page.')
    if (note.staffId !== actor.id && !can(actor.role, 'orders.edit')) return refused(`Only ${note.writer}, managers and owners can remove this note.`)
    await tx.delete(orderNotes).where(eq(orderNotes.id, note.id))
    await recordAction(tx, actor, 'order.note_removed', 'order', input.number, { writer: note.writer, reason: input.reason })
    return { ok: true, message: 'Note removed.' }
  })
}
