import 'server-only'

import { and, desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import {
  canCancelReturn,
  carriers,
  daysBetween,
  exchangedOf,
  inReturn,
  isAwb,
  istDateValue,
  istDayStart,
  itemsOfRefund,
  itemsToSendBack,
  newSizeGone,
  newSizesToSend,
  nextReturnStep,
  normaliseAwb,
  RETURN_CLOSE_REASONS,
  returnEnded,
  type ReturnCloseReason,
  type ReturnFacts,
} from '@/lib/admin-orders'
import { asSeen } from '@/lib/admin-products'
import { invalid, refused, type AdminFailure, type AdminResult } from '@/lib/admin-result'
import { courierInSentence, OWN_DELIVERY, parcelCourier } from '@/lib/courier'
import { formatWeekdayDate, istDay } from '@/lib/dates'
import { isOrderNumber } from '@/lib/ids'
import { orderReturnTerms } from '@/lib/invoice'
import { formatINR, sum } from '@/lib/money'
import { piecesInSentence } from '@/lib/order-summary'
import { isPinCode } from '@/lib/pin-code'
import { onlyLeft } from '@/lib/product-display'
import { payeeOf, refundAccountFields } from '@/lib/refund-account'
import { maskedAccount } from '@/lib/refunds'
import { courierChargeOf, isOurFault, itemChoices, sentenceCase, type ReturnReason, type ReturnTerms } from '@/lib/return-terms'
import { forNewSize, newSizesHave, newSizesNoun, ONE_SIZE } from '@/lib/sizes'
import type { PoliciesSettings, SiteSettings } from '@/lib/site/settings'
import { whenPhrase } from '@/lib/site/versions'
import { normaliseMobile } from '../auth'
import { db, type Tx } from '../db/client'
import { orderLines, orderNotes, orders, refunds, returnLines, returns, shipments, staff, staffActions, variants, type AddressSnapshot } from '../db/schema'
import {
  sendCustomerSends,
  sendPickupChanged,
  sendReturnChanged,
  sendReturnParcel,
  sendReturnScheduled,
  type ReturnRecipient,
} from '../messages'
import { exchangeOffered } from '../off-shop'
import { sentBefore, transactOnce } from '../once'
import { addressSchema, snapshot } from '../orders'
import { lookupPinCode, type PinCodeInfo } from '../pincode'
import { deliveredOn, insertReturn, leftToRefund, problemWithItems, recountReturns, returnableLines, returnsCloseOn, staffPickupDates, type ReturnableLine, type ReturnItem } from '../returns'
import { getSettings } from '../site'
import { recordAction } from './audit'
import { checkDestination } from './order-address'
import { can, type StaffRole } from './permissions'
import { returnToldAfter } from './order-step'
import type { Actor } from './refunds'
import { allExchanged, denied, exchangeStockFor, linesOf, lockReturn, refundDue, refundsPaid, returnIs, returnNumber, takeNewSizes, type ReturnDetail, type ReturnLineView } from './returns'
import { transact } from './tx'

/*
 * What staff change on a return besides its steps (./returns.ts): booking one for a customer, an
 * item's outcome, the pickup, a parcel the customer sends, the new size sent on its own, items
 * refused and sent back, closing without a refund, the account a refund goes to, and notes. Each
 * works as the steps do: one transaction with the order locked first, written to History, and the
 * customer told when something changes for them.
 */

type ReturnRow = typeof returns.$inferSelect

const NOT_FOUND = 'This return could not be found. Please reload the page.'

/** What staff give by phone to a customer no message can reach. */
const TRACKING = 'the tracking details'
const PARCEL_ADDRESS = 'the address for the parcel'

const check = (fieldErrors: Record<string, string>): AdminFailure => ({ ok: false, message: 'Please check the details.', fieldErrors })

/** Who the return's messages go to, and whether the customer reads "return" or "exchange". */
function recipient(ret: ReturnRow, order: typeof orders.$inferSelect, lines: Awaited<ReturnType<typeof linesOf>>): ReturnRecipient {
  return { email: order.email, mobile: order.mobile, returnNumber: ret.number, kind: allExchanged(lines) ? 'exchange' : 'return' }
}

/** A refund recorded for the return and not paid yet: it is settled before anything it covers changes. */
async function refundWaiting(tx: Tx, returnId: string): Promise<boolean> {
  const [row] = await tx.select({ id: refunds.id }).from(refunds).where(and(eq(refunds.returnId, returnId), eq(refunds.status, 'pending'))).limit(1)
  return Boolean(row)
}

/** What a form's page showed when it was opened (`asSeen`), sent back with it: a page of the office always sends it. */
const seenField = z.string().optional()

/**
 * The refusal for a form opened before a change it would undo: who made that change, and when, from the
 * return's history. `steps` are the ones it may have been. The dialog shows it with a button that opens
 * the latest version (ConfirmDialog).
 */
async function changedSince(tx: Tx, ret: ReturnRow, steps: readonly string[]): Promise<AdminResult> {
  const [last] = await tx
    .select({ name: staff.name, at: staffActions.createdAt })
    .from(staffActions)
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
    .where(and(eq(staffActions.entity, 'return'), eq(staffActions.entityId, ret.number), inArray(staffActions.action, [...steps])))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(1)
  const who = last ? `${last.name} changed this return ${whenPhrase(last.at)}` : 'This return has been changed since you opened it'
  return { ok: false, conflict: true, message: `${who}. Open the latest version to see ${last ? 'their' : 'the'} changes.` }
}

/* ───────────────────────── A parcel's courier and tracking number ───────────────────────── */

const awbField = z
  .string()
  .trim()
  .max(60)
  .optional()
  .transform((v) => normaliseAwb(v ?? ''))

/** A courier named with or without its AWB: either may be learned later, so both may be blank. */
const optionalParcel = {
  carrier: z.string().trim().max(60, 'Use 60 characters or fewer.').optional().transform((v) => v || null),
  awb: awbField.refine((v) => !v || isAwb(v), 'Enter the AWB as printed on the receipt: 6 to 30 letters and digits.').transform((v) => v || null),
}

/** A parcel we send: one of the shop's couriers with its AWB, or its own delivery without. */
const ourParcel = z
  .object({ number: returnNumber, carrier: z.string().trim().min(1, 'Choose the courier.'), awb: awbField })
  .superRefine((value, ctx) => {
    if (value.carrier === OWN_DELIVERY) return
    if (!value.awb) ctx.addIssue({ code: 'custom', path: ['awb'], message: 'Enter the AWB from the courier’s label.' })
    else if (!isAwb(value.awb)) ctx.addIssue({ code: 'custom', path: ['awb'], message: 'Enter the AWB as printed on the label: 6 to 30 letters and digits.' })
  })

/* ───────────────────────── An address given with a return ───────────────────────── */

/** Whether an address says where: a sale handed over at a stall, and a return of one that the customer sends, keep a name and a mobile number alone. */
export const hasAddress = (address: Pick<AddressSnapshot, 'line1'>) => Boolean(address.line1)

/** An address as the dialogs of a return take it: Change pickup, and Change outcome while the return has none. */
const addressFields = {
  fullName: z.string().trim().min(2, 'Enter the full name.').max(80, 'Use 80 characters or fewer.'),
  mobile: z.string().refine((m) => !!normaliseMobile(m), 'Enter a 10-digit mobile number, for example 98200 41873.'),
  line1: z.string().trim().min(3, 'Enter the flat or house number and building.').max(120, 'Use 120 characters or fewer.'),
  line2: z.string().trim().min(3, 'Enter the street, area or locality.').max(120, 'Use 120 characters or fewer.'),
  landmark: z.string().trim().max(120, 'Use 120 characters or fewer.').optional().transform((v) => v || null),
  city: z.string().trim().min(2, 'Enter the city.').max(60, 'Use 60 characters or fewer.'),
  pin: z.string().refine((pin) => isPinCode(pin.replace(/\s/g, '')), 'Enter a 6-digit PIN code, for example 400050.'),
}
const addressTyped = z.object(addressFields)

const PIN_NOT_FOUND = { pin: 'This PIN code could not be found. Check it and try again.' }

/** The address typed there, as a return keeps it: the state is the PIN code's. */
const addressAt = (typed: z.output<typeof addressTyped>, { pin, state }: PinCodeInfo): AddressSnapshot => ({
  fullName: typed.fullName,
  mobile: normaliseMobile(typed.mobile)!,
  pin,
  line1: typed.line1,
  line2: typed.line2,
  landmark: typed.landmark,
  city: typed.city,
  stateCode: state.code,
  stateName: state.name,
})

/** Where a new size is to be sent, from the dialog's fields: a place the shop delivers to, as for an order. */
async function addressForNewSize(raw: unknown, settings: SiteSettings): Promise<{ ok: true; address: AddressSnapshot } | AdminFailure> {
  const typed = addressTyped.safeParse(raw)
  if (!typed.success) return invalid(typed.error)
  const pin = await lookupPinCode(typed.data.pin)
  if (!pin) return check(PIN_NOT_FOUND)
  const address = addressAt(typed.data, pin)
  const place = await checkDestination({ pin: address.pin, stateCode: address.stateCode, express: false, cashOnDelivery: false }, settings)
  return place.ok ? { ok: true, address } : place
}

/* ───────────────────────── Booking a return for a customer ───────────────────────── */

export interface BookableLine extends ReturnableLine {
  /** The sizes in stock in the same colour, in the product's order, and how many of each; the size bought is sent again only when the fault is ours. */
  sizes: SizeInStock[]
}

export interface BookableReturn {
  order: {
    number: string
    customer: string
    city: string
    /** Blank for an order taken without one. */
    email: string
    /** False for an order handed over at a stall: a pickup or a new size needs an address first. */
    hasAddress: boolean
    /** For a replacement, sent free of charge: the order it was sent for, on which any refund is issued. */
    replaces: string | null
  }
  deliveredOn: Date
  closesOn: Date
  open: boolean
  terms: ReturnTerms
  reasons: ReturnReason[]
  lines: BookableLine[]
  /** The most a return booked now can refund. */
  refundable: number
  /** The days staff can choose, and the one offered first (Settings, Policies, First pickup day). */
  pickupDates: string[]
  firstPickup: string
}

async function bookable(number: string, now: Date) {
  if (!isOrderNumber(number)) return null
  const [order] = await db.select().from(orders).where(eq(orders.number, number)).limit(1)
  if (!order) return null
  const [lines, [shipment], settings, [first]] = await Promise.all([
    db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(orderLines.id),
    db.select({ events: shipments.events }).from(shipments).where(eq(shipments.orderId, order.id)).limit(1),
    getSettings(),
    order.replacesOrderId ? db.select({ number: orders.number }).from(orders).where(eq(orders.id, order.replacesOrderId)) : [],
  ])
  const facts = { ...order, shipment: shipment ?? null }
  return {
    order: { ...order, lines },
    replaces: first?.number ?? null,
    settings,
    delivered: deliveredOn(facts),
    closesOn: returnsCloseOn(facts),
    lines: await returnableLines({ id: order.id, lines }),
    reasons: settings.policies.returnReasons.filter((r) => r.on),
    ...staffPickupDates(settings, now),
  }
}

/** What the Book a return page shows of a delivered order, or null when there is nothing to return from it. */
export async function getBookable(number: string, now = new Date()): Promise<BookableReturn | null> {
  const found = await bookable(number, now)
  if (!found?.delivered || !found.closesOn) return null
  const { order, settings } = found
  const lines = await Promise.all(
    found.lines.map(async (line) => {
      const bought = order.lines.find((l) => l.id === line.orderLineId)!
      return { ...line, sizes: await sizesInStock(bought) }
    }),
  )
  return {
    order: { number: order.number, customer: order.shippingAddress.fullName, city: order.shippingAddress.city, email: order.email, hasAddress: hasAddress(order.shippingAddress), replaces: found.replaces },
    deliveredOn: found.delivered,
    closesOn: found.closesOn,
    open: found.closesOn > now,
    terms: orderReturnTerms(order, settings.policies),
    reasons: found.reasons,
    lines,
    refundable: await leftToRefund(order.id),
    pickupDates: found.pickupDates,
    firstPickup: found.firstPickup,
  }
}

export interface SizeInStock {
  size: string
  stock: number
}

/** The sizes of an item bought, in its colour, that are in stock and offered, in the product's order: the size bought among them, or not (`ownToo`). */
async function variantsInStock(bought: Pick<typeof orderLines.$inferSelect, 'productId' | 'variantId'>, ownToo: boolean, tx: Tx | typeof db = db): Promise<(SizeInStock & { id: number })[]> {
  if (!bought.productId || !bought.variantId) return []
  const [own] = await tx.select({ colourId: variants.colourId }).from(variants).where(eq(variants.id, bought.variantId)).limit(1)
  if (!own) return []
  const rows = await tx
    .select({ id: variants.id, size: variants.size, stock: variants.stock })
    .from(variants)
    .where(and(eq(variants.productId, bought.productId), eq(variants.colourId, own.colourId), exchangeOffered))
    .orderBy(variants.sort)
  return rows.filter((r) => r.stock > 0 && (ownToo || r.id !== bought.variantId))
}

/** `variantsInStock`, as a form needs them. */
export async function sizesInStock(bought: Pick<typeof orderLines.$inferSelect, 'productId' | 'variantId'>, ownToo = true): Promise<SizeInStock[]> {
  return (await variantsInStock(bought, ownToo)).map(({ size, stock }) => ({ size, stock }))
}

const bookSchema = z.object({
  number: z.string().trim(),
  lines: z
    .array(
      z.object({
        orderLineId: z.coerce.number().int(),
        quantity: z.coerce.number({ error: 'Enter the quantity.' }).int('Enter a whole number.').min(1, 'Enter 1 or more.'),
        reason: z.string().trim(),
        comment: z.string().trim().max(500, 'Use 500 characters or fewer.').optional().transform((v) => v || null),
        /** "refund", or the size to send instead. */
        outcome: z.string().trim().min(1),
      }),
    )
    .min(1, 'Choose at least one item.'),
  sentBy: z.enum(['pickup', 'customer'], { message: 'Choose how the items will be returned.' }),
  pickupDate: z.string().optional(),
  ...optionalParcel,
  lateReason: z.string().trim().max(300, 'Use 300 characters or fewer.').optional().transform((v) => v || null),
  /** Where to collect from, or to send a new size, for an order without an address of its own: checked as an address when it is needed. */
  fullName: z.string().optional(),
  pin: z.string().optional(),
  line1: z.string().optional(),
  line2: z.string().optional(),
  landmark: z.string().optional(),
  city: z.string().optional(),
  stateCode: z.string().optional(),
})

export type BookReturnInput = z.input<typeof bookSchema>

/**
 * Book a return for a customer who called or wrote: the same booking the customer makes, with the
 * same rules. A manager or an owner may also accept one against the policy (after the return window,
 * or an item sold as not returnable), with the reason, kept with the return. An order handed over at a
 * stall has no address, so a pickup or a new size asks for one. Needs returns.process.
 */
export async function bookReturn(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult<{ returnNumber?: string }>> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = bookSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const before = await sentBefore<{ returnNumber?: string }>(raw, input)
  if (before) return before
  const found = await bookable(input.number, now)
  if (!found) return refused('This order could not be found. Please reload the page.')
  const { order, settings, closesOn } = found
  if (!closesOn) return refused(`Order ${order.number} has not been delivered, so nothing in it can be returned.`)
  const terms = orderReturnTerms(order, settings.policies)

  const errors: Record<string, string> = {}
  const items: ReturnItem[] = []
  const against: string[] = closesOn > now ? [] : ['the return window has closed']
  input.lines.forEach((line, index) => {
    const item = found.lines.find((l) => l.orderLineId === line.orderLineId)
    const reason = found.reasons.find((r) => r.words === line.reason)
    if (!reason) errors[`lines.${index}.reason`] = 'Choose a reason.'
    if (!item || line.quantity > item.quantity) errors[`lines.${index}.quantity`] = item?.quantity ? `Enter ${item.quantity} or fewer.` : 'This item has already been returned.'
    if (!reason || !item) return
    const exchangeSize = line.outcome === 'refund' ? null : line.outcome
    const choices = itemChoices(item, reason.fault, terms.exchanges)
    if (!choices[exchangeSize ? 'exchange' : 'refund']) against.push(`${piecesInSentence([item.name])} ${item.noReturns ? 'was sold as not returnable' : exchangeSize ? 'cannot be exchanged while exchanges are not offered' : 'was sold for exchange only'}`)
    items.push({ orderLineId: line.orderLineId, quantity: line.quantity, reason, comment: line.comment, exchangeSize })
  })
  if (input.sentBy === 'pickup' && !found.pickupDates.includes(input.pickupDate ?? '')) errors.pickupDate = 'Choose a pickup date.'
  let address = order.shippingAddress
  if (!hasAddress(order.shippingAddress) && (input.sentBy === 'pickup' || input.lines.some((l) => l.outcome !== 'refund'))) {
    const given = addressSchema.safeParse(input)
    const place = given.success ? await checkDestination({ pin: given.data.pin, stateCode: given.data.stateCode, express: false, cashOnDelivery: false }, settings) : null
    if (!given.success) Object.assign(errors, invalid(given.error).fieldErrors)
    else if (place && !place.ok) Object.assign(errors, place.fieldErrors)
    else address = snapshot(given.data, order.mobile)
  }
  if (Object.keys(errors).length) return check(errors)
  if (against.length) {
    if (!can(actor.role, 'returns.cancel')) return refused(`This return is outside the policy: ${against.join(', and ')}. A manager or owner can book it.`)
    if (!input.lateReason) return check({ lateReason: `This return is outside the policy: ${against.join(', and ')}. Enter why it is accepted.` })
  }
  const problem = await problemWithItems(order.lines, found.lines, items)
  if (problem) return refused(problem)

  return transactOnce(raw, input, async (tx): Promise<AdminResult<{ returnNumber?: string }>> => {
    const exchangeAt = input.sentBy === 'customer' ? 'after' : settings.policies.exchangeHandover
    const booked = await insertReturn(tx, { ...order, closesOn }, items, {
      pickupDate: input.sentBy === 'pickup' ? input.pickupDate! : null,
      pickupAddress: address,
      exchangeAt,
      sentBy: input.sentBy,
      carrier: input.sentBy === 'customer' ? input.carrier : null,
      awb: input.sentBy === 'customer' ? input.awb : null,
      bookedBy: actor.id,
      lateReason: against.length ? input.lateReason : null,
    })
    if (!booked.ok) return booked
    const { ret } = booked
    await recordAction(tx, actor, 'return.booked', 'return', ret.number, {
      order: order.number,
      sentBy: input.sentBy,
      ...(input.sentBy === 'pickup' ? { pickup: input.pickupDate } : {}),
      ...(against.length ? { lateReason: input.lateReason } : {}),
    })
    await sendReturnScheduled(
      {
        email: order.email,
        mobile: order.mobile,
        returnNumber: ret.number,
        pickup: input.sentBy === 'pickup' ? dayWords(input.pickupDate!) : null,
        parcel: input.sentBy === 'customer' && input.carrier ? { carrier: input.carrier, awb: input.awb } : null,
        courierCharge: { cap: terms.courierCap, fault: items.some((l) => l.reason.fault) },
        newSizes: exchangedOf(items),
        exchangeOnly: items.every((l) => l.exchangeSize),
        exchangeAt,
        refundAmount: ret.refundAmount,
        returnFee: ret.fee,
      },
      tx,
    )
    const byPhone = ['the return number', ...(input.sentBy === 'pickup' ? ['the pickup date'] : input.carrier ? [] : [PARCEL_ADDRESS])]
    return { ok: true, returnNumber: ret.number, message: `Return ${ret.number} booked. ${await returnToldAfter(order, [], byPhone)}` }
  })
}

const dayWords = (day: string) => formatWeekdayDate(new Date(`${day}T12:00:00+05:30`))

/* ───────────────────────── Changing an item ───────────────────────── */

const itemSchema = z.object({ number: returnNumber, lineId: z.coerce.number().int(), seen: seenField, outcome: z.string().trim().min(1, 'Choose a refund or a size.') })

/** An item's outcome can change until its parcel is collected, and after that while its new size has not been sent: also when the other items were refunded first. */
export function canChangeItem(ret: Pick<ReturnRow, 'status' | 'exchangeAt' | 'exchangeSentOn'>, line: { exchangeSize: string | null; accepted: boolean | null; receivedQuantity: number | null }): boolean {
  if (canCancelReturn(ret.status)) return true
  const back = ret.status === 'picked_up' || ret.status === 'received' || ret.status === 'refunded'
  return back && Boolean(line.exchangeSize) && line.accepted !== false && line.receivedQuantity !== 0 && !newSizeGone(ret)
}

/** What Change outcome was opened with, as the page sends it back (`seen`): the size the item is exchanged for, and whether the return has an address, as the dialog asks for one when it has none. */
export function itemSeen({ pickupAddress }: Pick<ReturnRow, 'pickupAddress'>, { exchangeSize }: Pick<ReturnLineView, 'exchangeSize'>): string {
  return asSeen(exchangeSize, Number(hasAddress(pickupAddress)))
}

/** An item of a return, by what decides the sizes it can be changed to. */
type ItemToChange = Pick<ReturnLineView, 'id' | 'productId' | 'variantId' | 'quantity' | 'receivedQuantity' | 'accepted' | 'exchangeSize' | 'ourFault'>

/** How many of an item are to be exchanged: those that came, or, until its parcel has been checked, those booked. */
const unitsOf = (item: Pick<ItemToChange, 'quantity' | 'receivedQuantity'>) => item.receivedQuantity ?? item.quantity

/** The sizes in stock that an item of a return can be changed to, and how many are left for it (`left`) once the return's other items to be exchanged for the same size have theirs. */
async function sizesFor(item: ItemToChange, items: readonly ItemToChange[], tx: Tx | typeof db = db): Promise<(SizeInStock & { left: number })[]> {
  const others = items.filter((other) => other.id !== item.id && other.exchangeSize && inReturn(other))
  const theirs = await exchangeStockFor(others.map((other) => ({ id: other.id, ordered: other, exchangeSize: other.exchangeSize })), tx)
  const sizes = await variantsInStock(item, item.ourFault, tx)
  return sizes.map(({ id, size, stock }) => ({ size, stock, left: stock - sum(others.filter((other) => theirs.get(other.id)?.variantId === id).map(unitsOf)) }))
}

/** What the office offers to change each item of a return to, while it can be changed: a refund, or a size with enough left. A manager or an owner may go against the policy it was sold with. */
export async function changesOffered({ ret, lines }: Pick<ReturnDetail, 'ret' | 'lines'>, role: StaffRole, { exchangesOn }: Pick<PoliciesSettings, 'exchangesOn'>): Promise<Map<number, { value: string; label: string }[]>> {
  const changes = new Map<number, { value: string; label: string }[]>()
  if (!can(role, 'returns.process')) return changes
  const any = can(role, 'returns.cancel')
  for (const line of lines.filter((l) => canChangeItem(ret, l))) {
    const offered = itemChoices(line, line.ourFault, exchangesOn)
    const sizes = offered.exchange || any ? (await sizesFor(line, lines)).filter(({ size, left }) => size !== line.exchangeSize && left >= unitsOf(line)) : []
    const options = [
      ...(line.exchangeSize && (offered.refund || any) ? [{ value: 'refund', label: 'Refund' }] : []),
      ...sizes.map(({ size }) => ({ value: size, label: `Exchange${forNewSize(size)}` })),
    ]
    if (options.length) changes.set(line.id, options)
  }
  return changes
}

/**
 * Change an item to a refund, or to another size with enough left, when the customer changes their mind
 * or a size sells out before it is handed over. What is refunded follows: a return refunded for its other
 * items is received again, with only what was paid for the rest due. An item sold for exchange only is
 * changed to a refund by a manager or an owner. A return without an address (a stall sale's, which the
 * customer sends) is given one with the new size, which has to be sent somewhere. Refused when someone
 * has changed the item, or given an address, since the page was opened (`seen`). The customer is told.
 * Needs returns.process.
 */
export async function changeReturnItem(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = itemSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const settings = await getSettings()
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused(NOT_FOUND)
    const { ret, order } = found
    const items = (await linesOf(tx, ret.id)).map(({ line, ordered }) => ({ ...line, ordered, productId: ordered.productId, variantId: ordered.variantId, ourFault: isOurFault(line) }))
    const line = items.find(({ id }) => id === input.lineId)
    if (!line) return refused('The items in this return have changed. Please reload the page and try again.')
    const { ordered } = line
    if (!canChangeItem(ret, line)) return refused(`${returnIs(ret)}, so this item can no longer be changed.`)
    if (input.seen !== undefined && input.seen !== itemSeen(ret, line)) return changedSince(tx, ret, ['return.item_changed', 'return.pickup_changed'])
    if (await refundWaiting(tx, ret.id)) return refused('A refund for this return is already due. Pay it before changing an item.')
    const size = input.outcome === 'refund' ? null : input.outcome
    if (size === line.exchangeSize) return check({ outcome: 'Choose a different outcome.' })
    if (size) {
      const found = (await sizesFor(line, items, tx)).find((s) => s.size === size)
      if (!found || found.left < unitsOf(line)) {
        return check({ outcome: `${found ? onlyLeft(found.stock, size) : `${size === ONE_SIZE ? 'This item' : `Size ${size}`} is not in stock`}. Choose ${size === ONE_SIZE ? '' : 'another size or '}a refund.` })
      }
    }
    if (!itemChoices(ordered, line.ourFault, settings.policies.exchangesOn)[size ? 'exchange' : 'refund'] && !can(actor.role, 'returns.cancel')) {
      return refused('This is outside the policy the item was sold with. A manager or owner can change it.')
    }
    const to = size && !hasAddress(ret.pickupAddress) ? await addressForNewSize(raw, settings) : null
    if (to && !to.ok) return to
    if (to) await tx.update(returns).set({ pickupAddress: to.address }).where(eq(returns.id, ret.id))
    await tx.update(returnLines).set({ exchangeSize: size }).where(eq(returnLines.id, line.id))
    const after = ret.status !== 'refunded' ? (await recountReturns(tx, order)).get(ret.id)! : size ? ret : await refundOneMore(tx, ret, order, line.id)
    await recordAction(tx, actor, 'return.item_changed', 'return', ret.number, { order: order.number, name: ordered.name, size, ...(to ? { address: true } : {}) })
    await sendReturnChanged(
      recipient(ret, order, await linesOf(tx, ret.id)),
      {
        item: ordered,
        exchangeSize: size,
        received: ret.status === 'received' || ret.status === 'refunded',
        refund: await refundDue(tx, order, after),
      },
      tx,
    )
    return { ok: true, message: `Item changed to ${size ? `an exchange${forNewSize(size)}` : 'a refund'}. ${await returnToldAfter(order)}` }
  })
}

/**
 * One more item of a refunded return is to be refunded: the items refunded already are marked with the
 * refund that paid for them, and the return is received again, with only what was paid for the rest due.
 * What it was refunded stays when nothing is.
 */
async function refundOneMore(tx: Tx, ret: ReturnRow, order: typeof orders.$inferSelect, lineId: number): Promise<ReturnRow> {
  const { id: refundId } = (await refundsPaid(tx, ret.id)).at(-1)!
  const others = (await linesOf(tx, ret.id)).map(({ line }) => line).filter((line) => line.id !== lineId)
  await tx.update(returnLines).set({ refundId }).where(inArray(returnLines.id, itemsOfRefund(others, refundId).map((line) => line.id)))
  await tx.update(returns).set({ status: 'received' }).where(eq(returns.id, ret.id))
  const after = (await recountReturns(tx, order)).get(ret.id)!
  if (after.refundAmount > 0) return after
  const [asBefore] = await tx.update(returns).set({ status: ret.status, refundAmount: ret.refundAmount }).where(eq(returns.id, ret.id)).returning()
  return asBefore!
}

/* ───────────────────────── The pickup ───────────────────────── */

/** The steps that change how a return comes to us. */
const PICKUP_STEPS = ['return.pickup_changed', 'return.sent_by_customer'] as const

/** What Change pickup and The customer sends it were opened with, as the page sends it back (`seen`): who sends the parcel and when, with which courier, and where it is collected. */
export function pickupSeen({ sentBy, pickupDate, carrier, awb, pickupAddress: at }: Pick<ReturnRow, 'sentBy' | 'pickupDate' | 'carrier' | 'awb' | 'pickupAddress'>): string {
  return asSeen(sentBy, pickupDate, carrier, awb, at.fullName, at.mobile, at.line1, at.line2, at.landmark || null, at.city, at.pin)
}

const pickupSchema = z.object({
  number: returnNumber,
  seen: seenField,
  pickupDate: z.string().trim(),
  ...optionalParcel,
  ...addressFields,
})

/**
 * Change pickup: the day, the address and mobile number it is collected from, and the courier and AWB
 * once it is arranged. Refused when someone has changed them since the page was opened (`seen`), so
 * that an old page never puts an old address back. The customer is told when the day or the address
 * changes, not of the courier's details alone. For a return the customer was to send, it books a pickup
 * instead. Needs returns.process.
 */
export async function changePickup(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = pickupSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const [settings, pin] = await Promise.all([getSettings(), lookupPinCode(input.pin)])
  if (!pin) return check(PIN_NOT_FOUND)
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused(NOT_FOUND)
    const { ret, order } = found
    if (!canCancelReturn(ret.status)) return refused(`${returnIs(ret)}, so the pickup can no longer be changed.`)
    if (input.seen !== undefined && input.seen !== pickupSeen(ret)) return changedSince(tx, ret, PICKUP_STEPS)
    if (input.pickupDate !== ret.pickupDate && !staffPickupDates(settings, now).pickupDates.includes(input.pickupDate)) return check({ pickupDate: 'Choose a day on which the courier collects.' })
    const address = addressAt(input, pin)
    const old = ret.pickupAddress
    const moved = (Object.keys(address) as (keyof typeof address)[]).some((key) => (address[key] || null) !== (old[key] || null))
    const told = ret.sentBy === 'customer' || input.pickupDate !== ret.pickupDate || moved
    // The message names the day: one that has gone is kept only while the courier's details alone are added.
    if (told && input.pickupDate < istDay(now)) return check({ pickupDate: 'This day has passed. Choose the day on which the courier will collect the parcel.' })
    if (!told && input.carrier === ret.carrier && input.awb === ret.awb) return refused('Nothing has been changed.')
    await tx
      .update(returns)
      .set({
        sentBy: 'pickup',
        status: 'pickup_scheduled',
        pickupDate: input.pickupDate,
        pickupAddress: address,
        carrier: input.carrier,
        awb: input.awb,
        ...(ret.sentBy === 'customer' ? { exchangeAt: settings.policies.exchangeHandover } : {}),
      })
      .where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.pickup_changed', 'return', ret.number, { order: order.number, pickup: input.pickupDate, carrier: input.carrier, awb: input.awb, ...(moved ? { address: true } : {}) })
    if (told) {
      const place = [address.fullName, address.line1, address.line2, `${address.city} ${address.pin}`].join(', ')
      await sendPickupChanged(recipient(ret, order, await linesOf(tx, ret.id)), { pickup: dayWords(input.pickupDate), address: place, booked: ret.sentBy === 'customer' }, tx)
    }
    return { ok: true, message: `Pickup saved.${told ? ` ${await returnToldAfter(order)}` : ''}` }
  })
}

const customerSchema = z.object({ number: returnNumber, seen: seenField, ...optionalParcel })

/**
 * The customer sends it: with no pickup, the parcel comes with their own courier, whose name and AWB
 * can be added when they are known. A new size is then sent once it has arrived. Refused, as Change
 * pickup is, from a page opened before someone else's change. The customer is told where to send it, or
 * that their parcel is noted. Needs returns.process.
 */
export async function customerSends(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = customerSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { number, seen, carrier, awb } = parsed.data
  if (awb && !carrier) return check({ carrier: 'Enter the courier’s name.' })
  const { policies } = await getSettings()
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, number)
    if (!found) return refused(NOT_FOUND)
    const { ret, order } = found
    if (!canCancelReturn(ret.status)) return refused(`${returnIs(ret)}, so this can no longer be changed.`)
    if (seen !== undefined && seen !== pickupSeen(ret)) return changedSince(tx, ret, PICKUP_STEPS)
    if (ret.sentBy === 'customer' && carrier === ret.carrier && awb === ret.awb) return refused('Nothing has been changed.')
    await tx.update(returns).set({ sentBy: 'customer', status: 'pickup_scheduled', pickupDate: null, carrier, awb, exchangeAt: 'after' }).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.sent_by_customer', 'return', ret.number, { order: order.number, carrier, awb })
    const lines = await linesOf(tx, ret.id)
    const courierCharge = courierChargeOf(order.returnCourierCap, lines.map(({ line }) => line), policies)
    await sendCustomerSends(recipient(ret, order, lines), { parcel: carrier ? { carrier, awb } : null, courierCharge }, tx)
    return { ok: true, message: `Saved. ${await returnToldAfter(order, [], carrier ? [] : [PARCEL_ADDRESS])}` }
  })
}

/* ───────────────────────── Parcels to the customer ───────────────────────── */

const newSizeSchema = ourParcel.and(z.object({ sentOn: z.string().trim().refine((v) => istDayStart(v) !== null, 'Enter the date it was sent.') }))

/**
 * Send the new size: an exchange's new sizes leave stock and go out in a parcel of their own, once
 * the old item has been collected or received. The customer is sent the tracking details. A return
 * already received, with nothing else due, is then exchanged. Needs returns.process.
 */
export async function sendNewSize(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = newSizeSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const { delivery } = await getSettings()
  if (!carriers(delivery.couriers).includes(input.carrier)) return check({ carrier: 'Choose the courier.' })
  const today = istDateValue(now)
  if (daysBetween(input.sentOn, today) < 0) return check({ sentOn: 'The date cannot be in the future.' })
  const awb = input.carrier === OWN_DELIVERY ? null : input.awb
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused(NOT_FOUND)
    const { ret, order } = found
    const lines = await linesOf(tx, ret.id)
    const facts = { ...ret, lines: lines.map(({ line }) => line) }
    const exchanged = exchangedOf(facts.lines)
    const newSizes = newSizesNoun(exchanged)
    if (ret.exchangeSentOn) return refused(`The ${newSizesHave(exchanged)} already been sent for return ${ret.number}.`)
    if (!newSizesToSend(facts)) {
      return refused(canCancelReturn(ret.status) ? `Return ${ret.number} has not been ${ret.sentBy === 'customer' ? 'received' : 'collected'} yet, so its ${newSizes} cannot be sent.` : `Return ${ret.number} has no ${newSizes} to send.`)
    }
    if (daysBetween(istDateValue(ret.createdAt), input.sentOn) < 0) return check({ sentOn: 'Enter a date after the return was booked.' })
    const sizes = await takeNewSizes(tx, actor, ret, lines)
    const sent = { exchangeCarrier: input.carrier, exchangeAwb: awb, exchangeSentOn: input.sentOn }
    const done = nextReturnStep({ ...facts, ...sent }) === 'exchange'
    await tx.update(returns).set({ ...sent, ...(done ? { status: 'exchanged' as const } : {}) }).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.new_size_sent', 'return', ret.number, { order: order.number, sizes, carrier: input.carrier, awb })
    await sendReturnParcel(recipient(ret, order, lines), { what: 'new-size', sizes: exchanged, parcel: { ...parcelCourier({ carrier: input.carrier, awb }, delivery), carrier: input.carrier } }, tx)
    return { ok: true, message: `${sentenceCase(newSizes)} dispatched with ${courierInSentence(input.carrier)}. ${await returnToldAfter(order, [TRACKING], [TRACKING])}` }
  })
}

/** Where a return stands once nothing is left to send back: closed or exchanged when that was all there was to do, else as it was. */
function completed(facts: ReturnFacts): ReturnFacts['status'] {
  const next = nextReturnStep(facts)
  return next === 'close' ? 'closed' : next === 'exchange' ? 'exchanged' : facts.status
}

/**
 * Sent back to the customer: the items not accepted when the return was checked, on their way back.
 * With nothing refunded or exchanged, that closes the return. The customer is sent the tracking
 * details. Needs returns.process.
 */
export async function sendBackRefused(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = ourParcel.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  const { delivery } = await getSettings()
  if (!carriers(delivery.couriers).includes(input.carrier)) return check({ carrier: 'Choose the courier.' })
  const awb = input.carrier === OWN_DELIVERY ? null : input.awb
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused(NOT_FOUND)
    const { ret, order } = found
    const lines = await linesOf(tx, ret.id)
    const facts = { ...ret, lines: lines.map(({ line }) => line) }
    if (ret.sentBackAt) return refused(`The items not accepted in return ${ret.number} have already been sent back.`)
    if (!itemsToSendBack(facts)) return refused(`Return ${ret.number} has no items to send back.`)
    await tx.update(returns).set({ sentBackCarrier: input.carrier, sentBackAwb: awb, sentBackAt: now, status: completed({ ...facts, sentBackAt: now }) }).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.sent_back', 'return', ret.number, { order: order.number, carrier: input.carrier, awb })
    const items = lines.filter(({ line }) => line.accepted === false).map(({ line, ordered }) => ({ ...ordered, quantity: line.receivedQuantity ?? line.quantity }))
    await sendReturnParcel(recipient(ret, order, lines), { what: 'sent-back', items, parcel: { ...parcelCourier({ carrier: input.carrier, awb }, delivery), carrier: input.carrier } }, tx)
    return { ok: true, message: `Items sent back with ${courierInSentence(input.carrier)}. ${await returnToldAfter(order, [TRACKING], [TRACKING])}` }
  })
}

/* ───────────────────────── Closing without a refund ───────────────────────── */

const closeSchema = z
  .object({
    number: returnNumber,
    reason: z.enum(RETURN_CLOSE_REASONS.map((r) => r.value) as [ReturnCloseReason, ...ReturnCloseReason[]], { message: 'Choose a reason.' }),
    note: z.string().trim().max(500, 'Use 500 characters or fewer.').optional().transform((v) => v || null),
  })
  .refine((v) => v.reason !== 'other' || v.note, { path: ['note'], message: 'Enter the reason.' })

/**
 * Close a received return without a refund: it was refunded already (from the order), or nothing is
 * due. Items not accepted are sent back first, unless the customer does not want them (`not_wanted`,
 * on a refunded return too): they stay with us, and the return is closed when nothing else is left to
 * do. No money moves and no message goes out: the customer has been told of either.
 * Needs returns.cancel (owners and managers).
 */
export async function closeReturn(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'returns.cancel')
  if (no) return no
  const parsed = closeSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const input = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, input.number)
    if (!found) return refused(NOT_FOUND)
    const { ret, order } = found
    const facts = { ...ret, lines: (await linesOf(tx, ret.id)).map(({ line }) => line) }
    const why = { order: order.number, reason: input.reason, ...(input.note ? { note: input.note } : {}) }
    if (input.reason === 'not_wanted') {
      if (!itemsToSendBack(facts)) return refused(`Return ${ret.number} has no items to send back.`)
      const status = completed({ ...facts, notWantedAt: now })
      await tx.update(returns).set({ notWantedAt: now, status }).where(eq(returns.id, ret.id))
      await recordAction(tx, actor, status === 'closed' ? 'return.closed' : 'return.not_sent_back', 'return', ret.number, why)
      return { ok: true, message: status === 'closed' ? `Return ${ret.number} closed without a refund.` : 'Saved. The items will not be sent back to the customer.' }
    }
    if (ret.status !== 'received') return refused(`${returnIs(ret)}, so it cannot be closed without a refund.`)
    if (await refundWaiting(tx, ret.id)) return refused('A refund for this return is already due. Pay it instead.')
    if (newSizesToSend(facts)) {
      const exchanged = exchangedOf(facts.lines)
      return refused(`First send the ${newSizesNoun(exchanged)} for return ${ret.number}, or change the ${exchanged.length > 1 ? 'items' : 'item'} to a refund.`)
    }
    if (itemsToSendBack(facts)) return refused(`The items not accepted in return ${ret.number} have not been sent back yet. First send them back, or record that the customer does not want them.`)
    // Refunded once for its other items, it stays refunded for those.
    const before = (await refundsPaid(tx, ret.id)).reduce((t, r) => t + r.amount - r.deliveryFee - r.codFee, 0)
    await tx.update(returns).set(before ? { status: 'refunded', refundAmount: before } : { status: 'closed', refundAmount: 0 }).where(eq(returns.id, ret.id))
    await recountReturns(tx, order)
    await recordAction(tx, actor, 'return.closed', 'return', ret.number, { ...why, ...(ret.refundAmount ? { value: ret.refundAmount } : {}) })
    return { ok: true, message: `Return ${ret.number} closed without a refund${ret.refundAmount ? ` of ${formatINR(ret.refundAmount)}` : ''}.` }
  })
}

/* ───────────────────────── The refund's account, and notes ───────────────────────── */

const accountSchema = z.object({ number: returnNumber }).and(refundAccountFields)

/** Keeps the UPI ID or bank account the customer gave, for the refund to use: shown masked from then on. Needs returns.process. */
export async function saveRefundAccount(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'returns.process')
  if (no) return no
  const parsed = accountSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const account = payeeOf(parsed.data)!
  return transact(async (tx): Promise<AdminResult> => {
    const found = await lockReturn(tx, parsed.data.number)
    if (!found) return refused(NOT_FOUND)
    const { ret, order } = found
    if (returnEnded(ret.status)) return refused(`${returnIs(ret)}, so no refund is due.`)
    await tx.update(returns).set({ refundAccount: account }).where(eq(returns.id, ret.id))
    await recordAction(tx, actor, 'return.account_saved', 'return', ret.number, { order: order.number, account: maskedAccount(account) })
    return { ok: true, message: 'Refund account saved.' }
  })
}

const noteSchema = z.object({ number: returnNumber, body: z.string().trim().min(1, 'Enter a note.').max(1000, 'Use 1,000 characters or fewer.') })

/** An internal note on the return, shown on its order too and never to the customer. Needs orders.note. */
export async function addReturnNote(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.note')
  if (no) return no
  const parsed = noteSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transactOnce(raw, parsed.data, async (tx): Promise<AdminResult> => {
    const [ret] = await tx.select({ id: returns.id, number: returns.number, orderId: returns.orderId }).from(returns).where(eq(returns.number, parsed.data.number))
    if (!ret) return refused(NOT_FOUND)
    const [note] = await tx.insert(orderNotes).values({ orderId: ret.orderId, returnId: ret.id, staffId: actor.id, body: parsed.data.body }).returning({ id: orderNotes.id })
    await recordAction(tx, actor, 'return.note_added', 'return', ret.number, { note: note!.id })
    return { ok: true, message: 'Note added.' }
  })
}
