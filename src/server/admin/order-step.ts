import 'server-only'

import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { daysBetween, istDateTime, istDateValue, istDayStart, orderStands } from '@/lib/admin-orders'
import { refused, type AdminFailure } from '@/lib/admin-result'
import { addDays, formatWeekdayDate } from '@/lib/dates'
import { isOrderNumber } from '@/lib/ids'
import { parcelSeen } from '@/lib/order-changes'
import { statusName } from '@/lib/order-status'
import { arrivalDate, arrivalLabel } from '@/lib/order-summary'
import { dispatchScan, type ParcelState, type stateAfter } from '@/lib/parcels'
import { customerTold, isReached } from '@/lib/updates'
import { customerReach, returnReach } from '../customer-reach'
import { db, type Tx } from '../db/client'
import { orderLines, orders, shipments, users, type TrackingEvent } from '../db/schema'
import type { OrderRecipient } from '../messages'
import { getSettings } from '../site'
import { changedSince as changedSinceOpened } from './changed-since'
import { can, type Permission } from './permissions'
import type { Actor } from './refunds'
import { refusalFor } from './session'

/*
 * What every step of an order or a return shares (orders.ts, order-parcels.ts, order-changes.ts, new-order.ts,
 * courier-money.ts, returns.ts, return-changes.ts): the permission check, the lock, who the customer's message goes to and what the
 * office answers of it, and the dates staff type.
 */

export type OrderRow = typeof orders.$inferSelect
export type OrderStatus = OrderRow['status']

export const ORDER_NOT_FOUND = 'This order could not be found. Please reload the page.'
export const CHECK_DETAILS = 'Please check the details.'

export const orderNumber = z.string().trim().refine(isOrderNumber, ORDER_NOT_FOUND)

/** Why a step is taken, in staff's own words: kept in the order's history, never shown to the customer. */
export const reasonField = z.string().trim().min(3, 'Enter the reason.').max(300, 'Use 300 characters or fewer.')

/** A tick box's value in a form: sent only when it is ticked. */
export const tickField = z
  .string()
  .optional()
  .transform((v) => v === 'on')

/** A problem beside one field. */
export function fieldProblem(field: string, message: string): AdminFailure {
  return { ok: false, message: CHECK_DETAILS, fieldErrors: { [field]: message } }
}

/** The permission check every step starts with, as a refusal to return. */
export function denied(actor: Actor, permission: Permission): AdminFailure | null {
  return can(actor.role, permission) ? null : refused(refusalFor(permission))
}

export async function lockOrder(tx: Tx, number: string): Promise<OrderRow | null> {
  const [order] = await tx.select().from(orders).where(eq(orders.number, number)).for('update')
  return order ?? null
}

/** Where the order's parcel is; null while none has left. */
export async function parcelOf(tx: Tx, order: OrderRow): Promise<ParcelState | null> {
  const [parcel] = await tx.select({ state: shipments.state }).from(shipments).where(eq(shipments.orderId, order.id)).limit(1)
  return parcel?.state ?? null
}

/** "Order SF-0421 has been delivered", for refusals. */
export function orderIs(order: OrderRow): string {
  return `Order ${order.number} ${orderStands(order.status)}`
}

/** An order on hold is not packed or dispatched until it is released. */
export function heldRefusal(order: OrderRow): AdminFailure | null {
  return order.heldAt ? refused(`Order ${order.number} is on hold (${order.holdReason}). Release it first.`) : null
}

/** What the page showed when a form was opened (`asSeen`), sent back with it: a page of the office always sends it. */
export const seenField = z.string().optional()

/** The steps after which what a form was opened with may no longer be so: an order's details and its delivery date, its items, its parcel. */
export const DETAIL_STEPS = ['order.details_changed', 'order.shipped', 'order.tracking_added', 'order.out_for_delivery', 'order.delivery_attempted', 'order.tracking_removed', 'order.lost'] as const
export const ITEM_STEPS = ['order.item_cancelled', 'order.size_changed'] as const
export const PARCEL_STEPS = ['order.parcel_changed', 'order.shipped'] as const
/** The steps that change what goes into an order's parcel, or what its label says. */
const CONTENT_STEPS = ['order.details_changed', ...ITEM_STEPS] as const

/** The refusal for a form on an order's page that was opened before the change it would undo (./changed-since.ts). */
export const changedSince = (tx: Tx, actor: Actor, order: OrderRow, steps: readonly string[]): Promise<AdminFailure> => changedSinceOpened(tx, actor, 'order', order.number, steps)

/** The same for a delivery date a form was opened with (`seen`): sent back as it was, it would put the old date in place of the one the customer has been given since. */
export async function dateChangedSince(tx: Tx, actor: Actor, order: OrderRow, input: { arrives: string; seen?: string }): Promise<AdminFailure | null> {
  if (input.seen === undefined || input.seen === order.estimatedDelivery || input.arrives === order.estimatedDelivery) return null
  return { ...(await changedSince(tx, actor, order, DETAIL_STEPS)), fieldErrors: { arrives: `The delivery date is now ${arrivalLabel(order.estimatedDelivery)}.` } }
}

/**
 * The same for the parcel as staff packed it and wrote its label, from what the page showed
 * (`seenParcel`): with a size or an address changed since, the wrong item would be sent, or to the
 * wrong place.
 */
export async function parcelChangedSince(tx: Tx, actor: Actor, order: OrderRow, seenParcel: string | undefined): Promise<AdminFailure | null> {
  if (seenParcel === undefined) return null
  const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id))
  return seenParcel === parcelSeen(order, lines) ? null : changedSince(tx, actor, order, CONTENT_STEPS)
}

/** Updates go by email, and by WhatsApp when the customer chose it for this order or for their account, otherwise by SMS. */
export async function recipientOf(order: OrderRow, tx: Tx | typeof db = db): Promise<OrderRecipient> {
  let whatsapp = order.whatsappUpdates
  if (!whatsapp && order.userId) {
    const [user] = await tx.select({ consent: users.marketingWhatsappConsentAt }).from(users).where(eq(users.id, order.userId)).limit(1)
    whatsapp = Boolean(user?.consent)
  }
  return { email: order.email, mobile: order.mobile, whatsapp, orderNumber: order.number }
}

/** The end of a step's answer: its message is queued, or none can reach this customer and staff are to tell them by phone (`customerTold`, src/lib/updates.ts). */
export async function toldAfter(to: OrderRecipient, message?: readonly string[], byPhone?: readonly string[]): Promise<string> {
  return customerTold(customerReach(to, await getSettings()), message, byPhone)
}

/** The same after a step of a return, whose messages go by email and SMS, never on WhatsApp. */
export async function returnToldAfter(order: Pick<OrderRow, 'email'>, message?: readonly string[], byPhone?: readonly string[]): Promise<string> {
  return customerTold(returnReach(order, await getSettings()), message, byPhone)
}

/** For a step of a return, or a refund, whose answer does not speak of its message: what staff are to do when none can reach the customer, after a space. */
export async function tellByPhone(order: Pick<OrderRow, 'email'>): Promise<string> {
  const reach = returnReach(order, await getSettings())
  return isReached(reach) ? '' : ` ${customerTold(reach)}`
}

/** The same after a step whose message staff may leave out (`tell`): blank for one left out, unless none could reach the customer anyway. */
export async function toldWhenAsked(tell: boolean, to: OrderRecipient, message?: readonly string[], byPhone?: readonly string[]): Promise<string> {
  return tell || !isReached(customerReach(to, await getSettings())) ? ` ${await toldAfter(to, message, byPhone)}` : ''
}

/** The earliest a typed time may be, and what happened then: "Enter a time after Thursday 29 October, when the order was packed." */
export interface NotBefore {
  at: Date
  when: string
}

/** A time typed by staff (IST), or now; refused when it is in the future or before `notBefore`. */
export function stampFrom(raw: string | undefined, now: Date, notBefore: NotBefore | null, field: string): { ok: true; at: Date } | { ok: false; result: AdminFailure } {
  if (!raw) return { ok: true, at: now }
  const at = istDateTime(raw)
  if (!at) return { ok: false, result: fieldProblem(field, 'Enter the date and time, for example 29 October at 2:15 pm.') }
  // A few minutes' grace for a clock that runs a little fast.
  if (at.getTime() > now.getTime() + 5 * 60_000) return { ok: false, result: fieldProblem(field, 'The time cannot be in the future.') }
  if (notBefore && at.getTime() < notBefore.at.getTime() - 60_000) {
    return { ok: false, result: fieldProblem(field, `Enter a time after ${formatWeekdayDate(notBefore.at)}, ${notBefore.when}.`) }
  }
  return { ok: true, at }
}

/** A delivery date typed by staff (checkArrival says how far ahead it may be). */
export const arrivalField = z
  .string()
  .trim()
  .refine((v) => istDayStart(v) !== null, 'Enter the delivery date, for example 31 October.')

/** The same, left blank when it has not changed. */
export const optionalArrivalField = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined)
  .refine((v) => v === undefined || istDayStart(v) !== null, 'Enter the new delivery date, for example 31 October.')

/** The most days staff may put a delivery date ahead: after today, or after the date the customer was given when that is later. */
const ARRIVAL_DAYS = 30

/** Why a delivery date typed by staff cannot be saved for an order due on `estimated` ("2026-10-29"), or null when it can. */
export function checkArrival(value: string, now: Date, estimated: string, field = 'arrives'): AdminFailure | null {
  const today = istDateValue(now)
  if (daysBetween(today, value) < 0) return fieldProblem(field, 'The delivery date cannot be in the past.')
  const toCome = daysBetween(today, estimated) > 0
  const from = toCome ? estimated : today
  if (daysBetween(from, value) <= ARRIVAL_DAYS) return null
  return fieldProblem(field, toCome ? `Enter a date no later than ${formatWeekdayDate(addDays(arrivalDate(from), ARRIVAL_DAYS))}.` : `Enter a date within the next ${ARRIVAL_DAYS} days.`)
}

/** When the courier collected the parcel now on its way. */
export function handedOver(shipment: { events: readonly TrackingEvent[]; createdAt: Date }): NotBefore {
  const scan = dispatchScan(shipment.events)
  return { at: scan ? new Date(scan.at) : shipment.createdAt, when: 'when the parcel was handed to the courier' }
}

/** The answer when an update made before one already on record has only joined the tracking: where the order still stands. The caller ends the sentence. */
export function stillStands({ status, parcel }: ReturnType<typeof stateAfter>): string {
  return `A later update is already recorded, so the order is still ${parcel === 'coming_back' ? 'being returned to us' : statusName(status).toLowerCase()}`
}

/** True for PostgreSQL's unique-violation error (23505), as thrown by the driver or wrapped by Drizzle. */
export function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null
  return e?.code === '23505' || e?.cause?.code === '23505'
}
