import 'server-only'

import { and, asc, desc, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import { carriers, isAwb, lineTitle, normaliseAwb } from '@/lib/admin-orders'
import { asSeen } from '@/lib/admin-products'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { courierInSentence, OWN_DELIVERY, parcelCourier } from '@/lib/courier'
import { isInTransit } from '@/lib/order-status'
import { arrivalLabel } from '@/lib/order-summary'
import {
  ATTEMPT_REASONS,
  attemptLabel,
  BACK_LABEL,
  COMING_BACK_LABEL,
  currentScans,
  dateToPutBack,
  deliveryStays,
  dispatchScan,
  isLateScan,
  LOST_LABEL,
  removableScan,
  stateAfter,
  type AttemptReason,
} from '@/lib/parcels'
import type { Tx } from '../db/client'
import { orderLines, orders, payments, refunds, returns, shipments, staffActions, type TrackingEvent } from '../db/schema'
import { sendDeliveredWithdrawn, sendDeliveryAttempted, sendOrderSentAgain, sendParcelChanged } from '../messages'
import { transactOnce } from '../once'
import { getSettings } from '../site'
import { moveStock } from '../stock-movements'
import { recordAction } from './audit'
import { closeOrder, type CancelOutcome } from './orders'
import {
  arrivalField,
  changedSince,
  checkArrival,
  dateChangedSince,
  denied,
  fieldProblem,
  handedOver,
  heldRefusal,
  isUniqueViolation,
  lockOrder,
  optionalArrivalField,
  ORDER_NOT_FOUND,
  orderIs,
  orderNumber,
  PARCEL_STEPS,
  reasonField,
  recipientOf,
  seenField,
  stampFrom,
  stillStands,
  tickField,
  toldAfter,
  toldWhenAsked,
  type OrderRow,
} from './order-step'
import type { Actor } from './refunds'
import { Refusal, transact } from './tx'

/*
 * What happens to a parcel after it is dispatched, when it does not simply arrive: a delivery attempt
 * that failed, the parcel back with us, or lost by the courier; and putting right a step recorded by
 * mistake (packed, the courier or AWB, the latest tracking update, delivered). src/lib/parcels.ts has
 * the states and the words the customer reads.
 *
 *   dispatched → returning to us → returned to us: the order is packed again, to send again
 *     (shipOrder, with the new parcel's AWB) or to cancel (cancelOrder: refunded, or closed unpaid)
 *   dispatched → lost: the items are sent again from stock (the order is confirmed again), or it is
 *     cancelled and refunded
 */

type ShipmentRow = typeof shipments.$inferSelect

async function shipmentOf(tx: Tx, order: OrderRow): Promise<ShipmentRow | null> {
  const [shipment] = await tx.select().from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
  return shipment ?? null
}

/** The order and its parcel, while the courier has it; a refusal otherwise ("…, so {soWhat}."). */
async function onItsWay(tx: Tx, number: string, soWhat: string): Promise<{ ok: true; order: OrderRow; shipment: ShipmentRow } | { ok: false; result: AdminResult }> {
  const order = await lockOrder(tx, number)
  if (!order) return { ok: false, result: refused(ORDER_NOT_FOUND) }
  const shipment = await shipmentOf(tx, order)
  if (!isInTransit(order.status) || !shipment) return { ok: false, result: refused(`${orderIs(order)}, so ${soWhat}.`) }
  return { ok: true, order, shipment }
}

const scan = (at: Date, label: string, location?: string): TrackingEvent => ({ at: at.toISOString(), label, ...(location ? { location } : {}) })

/* ───────────────────────── Delivery attempt failed ───────────────────────── */

const attemptSchema = z.object({
  number: orderNumber,
  reason: z.enum(ATTEMPT_REASONS.map((r) => r.value) as [AttemptReason, ...AttemptReason[]], { message: 'Choose a reason.' }),
  next: z.enum(['again', 'back'], { message: 'Choose what happens next.' }),
  at: z.string().trim().optional(),
  arrives: optionalArrivalField,
})

/**
 * Delivery attempt failed: a tracking line with the reason, and what happens next: the courier tries
 * again (perhaps on a new day), or the parcel is on its way back to us. The customer is told. An attempt
 * made before an update already on record, after which the courier tries again, only joins the tracking:
 * the order stays where the latest update says it is, with its delivery date, and there is nothing to
 * tell. Needs orders.fulfil.
 */
export async function recordAttempt(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = attemptSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const comingBack = input.next === 'back'
  return transactOnce(raw, input, async (tx): Promise<AdminResult> => {
    const found = await onItsWay(tx, input.number, 'a delivery attempt cannot be recorded')
    if (!found.ok) return found.result
    const { order, shipment } = found
    const wrong = input.arrives && !comingBack ? checkArrival(input.arrives, now, order.estimatedDelivery) : null
    if (wrong) return wrong
    const stamp = stampFrom(input.at, now, handedOver(shipment), 'at')
    if (!stamp.ok) return stamp.result
    const attempt = scan(stamp.at, attemptLabel(input.reason), order.shippingAddress.city)
    const late = isLateScan(currentScans([...shipment.events, attempt]))
    const newDay = !comingBack && input.arrives && input.arrives !== order.estimatedDelivery ? input.arrives : null
    const moved = late ? null : newDay
    const events: TrackingEvent[] = [
      ...shipment.events,
      { ...attempt, ...(moved ? { moved: { from: order.estimatedDelivery, to: moved } } : {}) },
      // The parcel turned back after the latest update, whenever the attempt was.
      ...(comingBack ? [scan(late ? now : stamp.at, COMING_BACK_LABEL)] : []),
    ]
    const after = stateAfter(events)
    await tx.update(shipments).set({ events, state: after.parcel }).where(eq(shipments.id, shipment.id))
    await tx
      .update(orders)
      .set({ status: after.status, ...(moved ? { estimatedDelivery: moved } : {}) })
      .where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.delivery_attempted', 'order', order.number, {
      reason: input.reason,
      at: stamp.at.toISOString(),
      ...(comingBack ? { comingBack } : {}),
      ...(moved ? { arrives: moved, estimateWas: order.estimatedDelivery } : {}),
    })
    const recorded = `Delivery attempt recorded for order ${order.number}.`
    if (late && !comingBack) {
      return { ok: true, message: `${recorded} ${stillStands(after)}${newDay ? ', and its delivery date has not changed' : ''}. No message is sent to the customer.` }
    }
    const to = await recipientOf(order, tx)
    await sendDeliveryAttempted(
      { ...to, because: ATTEMPT_REASONS.find((r) => r.value === input.reason)!.line, comingBack, arrives: moved ? arrivalLabel(moved) : null },
      tx,
    )
    return { ok: true, message: `${recorded}${comingBack ? ' Its parcel is being returned to us.' : ''} ${await toldAfter(to)}` }
  })
}

/* ───────────────────────── Returned to us ───────────────────────── */

const backSchema = z.object({ number: orderNumber, at: z.string().trim().optional() })

/**
 * Returned to us: the parcel is back. The order is packed again: it is sent again (Mark as
 * dispatched, with a new AWB) or cancelled, which refunds it and asks which items go back into stock.
 * Nothing moves in stock until then. Needs orders.fulfil.
 */
export async function markReturnedToUs(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = backSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const found = await onItsWay(tx, parsed.data.number, 'its parcel cannot be marked as returned to us')
    if (!found.ok) return found.result
    const { order, shipment } = found
    const stamp = stampFrom(parsed.data.at, now, handedOver(shipment), 'at')
    if (!stamp.ok) return stamp.result
    await tx
      .update(shipments)
      .set({ events: [...shipment.events, scan(stamp.at, BACK_LABEL)], state: 'back' })
      .where(eq(shipments.id, shipment.id))
    await tx.update(orders).set({ status: 'packed' }).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.returned_to_us', 'order', order.number, { at: stamp.at.toISOString(), carrier: shipment.carrier, ...(shipment.awb ? { awb: shipment.awb } : {}) })
    return { ok: true, message: `Order ${order.number} marked as returned to us. Send it again, or cancel it.` }
  })
}

/* ───────────────────────── Lost by the courier ───────────────────────── */

const lostSchema = z
  .object({
    number: orderNumber,
    next: z.enum(['again', 'refund'], { message: 'Choose what happens next.' }),
    arrives: z.string().trim().optional(),
    /** The delivery date the page showed. */
    seen: seenField,
    note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  })
  .superRefine((value, ctx) => {
    if (value.next === 'again' && !arrivalField.safeParse(value.arrives).success) {
      ctx.addIssue({ code: 'custom', path: ['arrives'], message: 'Enter the new delivery date, for example 31 October.' })
    }
  })

/**
 * Lost by the courier: the same items are sent again at no charge (taken from stock again, and the
 * order is confirmed again, to pack), or the order is cancelled and what was paid is refunded. Nothing
 * comes back into stock either way. The customer is told. Needs orders.cancel (owners and managers).
 */
export async function reportLost(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult<Partial<CancelOutcome>>> {
  const no = denied(actor, 'orders.cancel')
  if (no) return no
  const parsed = lostSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return transact(async (tx): Promise<AdminResult<Partial<CancelOutcome>>> => {
    const found = await onItsWay(tx, input.number, 'its parcel cannot be recorded as lost')
    if (!found.ok) return found.result
    const { order, shipment } = found
    const wrong = input.next === 'again' ? ((await dateChangedSince(tx, order, { arrives: input.arrives!, seen: input.seen })) ?? checkArrival(input.arrives!, now, order.estimatedDelivery)) : null
    if (wrong) return wrong
    const lost = { carrier: shipment.carrier, ...(shipment.awb ? { awb: shipment.awb } : {}), ...(input.note ? { note: input.note } : {}) }
    await tx
      .update(shipments)
      .set({ events: [...shipment.events, scan(now, LOST_LABEL)], state: 'lost' })
      .where(eq(shipments.id, shipment.id))
    if (input.next === 'refund') {
      await recordAction(tx, actor, 'order.lost', 'order', order.number, { ...lost, next: 'refund' })
      return closeOrder(tx, actor, order, { reason: 'lost', restock: [] })
    }

    // The same items again, from stock, sizes in variant order (as the order engine takes them).
    const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.variantId))
    for (const line of lines) {
      const moved = line.variantId
        ? await moveStock(tx, { variantId: line.variantId, delta: -line.quantity, reason: 'order', orderId: order.id, staffId: actor.id, note: 'Sent again: the first parcel was lost' })
        : { ok: false as const, stock: 0 }
      if (!moved.ok) {
        throw new Refusal(refused(`${lineTitle(line)}: ${moved.stock ? `only ${moved.stock} left` : 'none left'} in stock, so the order cannot be sent again. Cancel and refund it instead.`))
      }
    }
    await tx
      .update(orders)
      .set({ status: 'confirmed', packedAt: null, estimatedDelivery: input.arrives! })
      .where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.lost', 'order', order.number, { ...lost, next: 'again', arrives: input.arrives!, estimateWas: order.estimatedDelivery })
    const to = await recipientOf(order, tx)
    await sendOrderSentAgain({ ...to, arrives: arrivalLabel(input.arrives!) }, tx)
    return { ok: true, message: `Order ${order.number} is ready to pack again. ${await toldAfter(to)}` }
  })
}

/* ───────────────────────── Putting a step right ───────────────────────── */

const undoSchema = z.object({ number: orderNumber, reason: reasonField })

/** Back to To pack: an order packed by mistake, or to be packed differently. Needs orders.fulfil. */
export async function undoPacked(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = undoSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, parsed.data.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    if (order.status !== 'packed') return refused(`${orderIs(order)}, so it cannot be moved back to To pack.`)
    const shipment = await shipmentOf(tx, order)
    if (shipment?.state === 'back') return refused(`The parcel of order ${order.number} has been returned to us. Send the order again, or cancel it.`)
    await tx.update(orders).set({ status: 'confirmed', packedAt: null }).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.unpacked', 'order', order.number, { reason: parsed.data.reason })
    return { ok: true, message: `Order ${order.number} is back in To pack.` }
  })
}

const parcelSchema = z
  .object({
    number: orderNumber,
    /** The courier and AWB the page showed (asSeen). */
    seen: seenField,
    carrier: z.string().trim().min(1, 'Choose the courier.'),
    awb: z
      .string()
      .trim()
      .max(60)
      .optional()
      .transform((v) => normaliseAwb(v ?? '')),
    reason: reasonField,
    tell: tickField,
  })
  .superRefine((value, ctx) => {
    if (value.carrier !== OWN_DELIVERY && !isAwb(value.awb)) ctx.addIssue({ code: 'custom', path: ['awb'], message: 'Enter the AWB as printed on the label: 6 to 30 letters and digits.' })
  })

/** Change the courier or AWB of a parcel on its way; the customer is told when staff ask for it. Needs orders.fulfil. */
export async function changeParcel(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = parcelSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const { delivery } = await getSettings()
  const awb = input.carrier === OWN_DELIVERY ? null : input.awb
  return transact(async (tx): Promise<AdminResult> => {
    const found = await onItsWay(tx, input.number, 'its courier and AWB cannot be changed')
    if (!found.ok) return found.result
    const { order, shipment } = found
    if (input.seen !== undefined && input.seen !== asSeen(shipment.carrier, shipment.awb)) return changedSince(tx, order, PARCEL_STEPS)
    if (input.carrier !== shipment.carrier && !carriers(delivery.couriers).includes(input.carrier)) return fieldProblem('carrier', 'Choose the courier.')
    if (input.carrier === shipment.carrier && awb === shipment.awb) return fieldProblem('awb', 'Change the courier or the AWB, or close this without saving.')
    const [taken] = awb
      ? await tx
          .select({ number: orders.number })
          .from(shipments)
          .innerJoin(orders, eq(orders.id, shipments.orderId))
          .where(and(eq(shipments.awb, awb), ne(shipments.orderId, order.id)))
          .limit(1)
      : []
    if (taken) return fieldProblem('awb', `This AWB is already used for order ${taken.number}. Please check the label.`)
    // The tracking page of the courier it is with, as it is now (kept with the parcel, as shipOrder does).
    const trackingAddress = input.carrier === shipment.carrier ? shipment.trackingAddress : delivery.couriers.find((c) => c.name === input.carrier)?.trackingUrl || null
    // The scan that names the courier follows it.
    const dispatched = dispatchScan(shipment.events)
    const events = shipment.events.map((e) => (e === dispatched ? { ...e, label: `Dispatched with ${courierInSentence(input.carrier)}` } : e))
    try {
      await tx.update(shipments).set({ carrier: input.carrier, awb, trackingAddress, events }).where(eq(shipments.id, shipment.id))
    } catch (error) {
      if (isUniqueViolation(error)) throw new Refusal(fieldProblem('awb', 'This AWB is already used for another order. Please check the label.'))
      throw error
    }
    await recordAction(tx, actor, 'order.parcel_changed', 'order', order.number, {
      carrier: input.carrier,
      ...(awb ? { awb } : {}),
      was: { carrier: shipment.carrier, awb: shipment.awb },
      reason: input.reason,
      told: input.tell,
    })
    const to = await recipientOf(order, tx)
    if (input.tell) await sendParcelChanged({ ...to, ...parcelCourier({ carrier: input.carrier, awb, trackingAddress }, delivery), carrier: input.carrier }, tx)
    const number = awb ? ['the new tracking number'] : []
    return {
      ok: true,
      message: `Order ${order.number} is now with ${courierInSentence(input.carrier)}${awb ? `, AWB ${awb}` : ''}.${await toldWhenAsked(input.tell, to, number, number)}`,
    }
  })
}

const removeScanSchema = z.object({
  number: orderNumber,
  /** The update the page showed as the latest, so a newer one is never removed in its place. */
  at: z.string().min(1),
  label: z.string().min(1),
  reason: reasonField,
})

/**
 * Remove the latest tracking update, added by mistake: the order goes back to where the updates left say
 * it is, and to the delivery date the update moved. Not Returned to us while the order is on hold: it
 * would be on its way again. The customer is not told. Needs orders.fulfil.
 */
export async function removeTrackingUpdate(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.fulfil')
  if (no) return no
  const parsed = removeScanSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, input.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    const shipment = await shipmentOf(tx, order)
    const last = shipment ? removableScan(shipment.events) : null
    const open = isInTransit(order.status) || (order.status === 'packed' && shipment?.state === 'back')
    if (!shipment || !last || !open || last.at !== input.at || last.label !== input.label) return refused('This is no longer the latest tracking update. Please reload the page.')
    const held = heldRefusal(order)
    if (held) return held
    const events = shipment.events.slice(0, -1)
    const after = stateAfter(events)
    const arrives = dateToPutBack(last, order.estimatedDelivery)
    await tx.update(shipments).set({ events, state: after.parcel }).where(eq(shipments.id, shipment.id))
    await tx
      .update(orders)
      .set({ status: after.status, ...(arrives ? { estimatedDelivery: arrives } : {}) })
      .where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.tracking_removed', 'order', order.number, {
      label: last.label,
      ...(last.location ? { location: last.location } : {}),
      at: last.at,
      reason: input.reason,
      ...(arrives ? { arrives, estimateWas: order.estimatedDelivery } : {}),
    })
    return { ok: true, message: `Tracking update “${last.label}” removed from order ${order.number}.${arrives ? ` The delivery date is ${arrivalLabel(arrives)} again.` : ''}` }
  })
}

const undoDeliveredSchema = undoSchema.extend({ tell: tickField })

/**
 * Undo Delivered within a day of marking it, for an order marked by mistake: it is on its way again,
 * and cash on delivery is waiting to be collected again. Not once money has been refunded since, a
 * return has been requested, or the courier has paid the cash to the shop (`deliveryStays`). Needs
 * orders.edit.
 */
export async function undoDelivered(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'orders.edit')
  if (no) return no
  const parsed = undoDeliveredSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const order = await lockOrder(tx, input.number)
    if (!order) return refused(ORDER_NOT_FOUND)
    const shipment = await shipmentOf(tx, order)
    if (order.status !== 'delivered' || !shipment) return refused(`${orderIs(order)}, so its delivery cannot be undone.`)
    const [marked] = await tx
      .select({ at: staffActions.createdAt })
      .from(staffActions)
      .where(and(eq(staffActions.entity, 'order'), eq(staffActions.entityId, order.number), eq(staffActions.action, 'order.delivered')))
      .orderBy(desc(staffActions.createdAt))
      .limit(1)
    const refunded = await tx.select({ at: refunds.createdAt }).from(refunds).where(eq(refunds.orderId, order.id))
    const [ret] = await tx.select({ number: returns.number }).from(returns).where(and(eq(returns.orderId, order.id), ne(returns.status, 'cancelled'))).limit(1)
    const [cod] = await tx.select().from(payments).where(and(eq(payments.orderId, order.id), eq(payments.method, 'cod'), eq(payments.status, 'captured'))).limit(1)
    const stays = deliveryStays({ number: order.number, markedAt: marked?.at ?? null, refundedAt: refunded.map((r) => r.at), returnNumber: ret?.number ?? null, courierPaid: Boolean(cod?.courierPaymentId) }, now)
    if (stays) return refused(stays)

    const events = shipment.events.filter((e) => e.label !== 'Delivered')
    const after = stateAfter(events)
    await tx.update(shipments).set({ events, state: after.parcel }).where(eq(shipments.id, shipment.id))
    if (cod) {
      await tx
        .update(payments)
        .set({ status: 'created', amount: order.total, collectedAs: null, events: cod.events.filter((e) => e.type !== 'captured') })
        .where(eq(payments.id, cod.id))
    }
    await tx
      .update(orders)
      .set({ status: after.status, ...(cod ? { paymentStatus: 'cash_on_delivery' as const } : {}) })
      .where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'order.delivery_undone', 'order', order.number, { reason: input.reason, ...(cod ? { cashCollected: cod.amount } : {}), told: input.tell })
    const to = await recipientOf(order, tx)
    if (input.tell) await sendDeliveredWithdrawn({ ...to, comingBack: after.parcel === 'coming_back' }, tx)
    return { ok: true, message: `Order ${order.number} is ${after.parcel === 'coming_back' ? 'being returned to us' : 'on its way'} again.${await toldWhenAsked(input.tell, to)}` }
  })
}
