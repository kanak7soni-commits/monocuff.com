import { execSync } from 'node:child_process'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import {
  addNoteAction,
  addTrackingAction,
  cancelOrderAction,
  issueRefundAction,
  markDeliveredAction,
  markPackedAction,
  payRefundAction,
  shipOrderAction,
} from '@/app/actions/admin/orders'
import { cancelReturnAction, markExchangedAction, markPickedUpAction, markReceivedAction, refundReturnAction } from '@/app/actions/admin/returns'
import { istDateValue, istDateTimeValue } from '@/lib/admin-orders'
import { addDays } from '@/lib/dates'
import { trackingSteps } from '@/lib/tracking'
import { listActions } from '@/server/admin/audit'
import { signInStaff } from '@/server/admin/auth'
import { listMessages, messagesAbout } from '@/server/admin/messages'
import { recordAttempt, removeTrackingUpdate } from '@/server/admin/order-parcels'
import {
  addOrderNote,
  addTrackingEvent,
  cancelOrder,
  getOrderDetail,
  listOrders,
  markDelivered,
  markPacked,
  orderQueueCounts,
  shipOrder,
} from '@/server/admin/orders'
import type { StaffRole } from '@/server/admin/permissions'
import { issueRefund, listRefundsOwed, payRefund, type Actor } from '@/server/admin/refunds'
import { cancelReturn, getReturnDetail, listReturns, markExchanged, markPickedUp, markReceived, refundReturn } from '@/server/admin/returns'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import {
  notifyRequests,
  orders,
  outbox,
  payments,
  productColours,
  products,
  rateLimitHits,
  refunds,
  returnLines,
  returns,
  shipments,
  siteDocuments,
  staff,
  staffActions,
  stockMovements,
  variants,
} from '@/server/db/schema'
import { applyPaymentOutcome, expireStaleOrders, paymentProvider, placeOrder, REFUND_DUE } from '@/server/orders'
import { getReturnable, requestReturn } from '@/server/returns'
import { sendOrderCancelled, sendRefundIssued } from '@/server/messages'
import { moveStock } from '@/server/stock-movements'
import { trackOrder } from '@/server/track'

/*
 * Orders, returns, refunds and messages in the office against a real database: what each role may
 * do, the order of steps, the refunds' arithmetic, stock and its ledger, the audit log, and every
 * message the customer is sent, and what the customer then sees on Track an order.
 */

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }

async function actor(role: StaffRole): Promise<Actor> {
  const [row] = await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

/** A browser signed in to the office as one of the seeded staff. */
async function office(role: StaffRole): Promise<Browser> {
  const browser = newBrowser()
  const signedIn = await asBrowser(browser, () => signInStaff(EMAIL[role], 'stitchford-office-2026'))
  if (!signedIn.ok) throw new Error(signedIn.message)
  return browser
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

async function variant(slug: string, colour: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(eq(products.slug, slug), eq(productColours.name, colour), eq(variants.size, size)))
  if (!row) throw new Error(`no ${slug} ${colour} ${size}`)
  return row
}

async function stockOf(variantId: number): Promise<number> {
  const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variantId))
  return row!.stock
}

/** Sets a size's stock through the ledger, as a delivery or a count would. */
async function setStock(variantId: number, stock: number) {
  const now = await stockOf(variantId)
  if (now === stock) return
  await db.transaction((tx) => moveStock(tx, { variantId, delta: stock - now, reason: stock > now ? 'received' : 'correction', note: 'Test stock' }))
}

let customers = 0

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }

/** A customer of their own (email and mobile), so each test reads only its own messages. */
function contact() {
  customers += 1
  const tail = String(1000 + customers)
  return { email: `meera.${tail}@example.in`, mobile: `+9199001${tail.padStart(5, '0')}`, typed: `99001 ${tail.padStart(5, '0')}` }
}

interface Placed {
  number: string
  id: string
  total: number
  email: string
  mobile: string
  browser: Browser
  paymentId: string
}

/**
 * Places an order in a browser of its own (a guest) and, for anything but cash on delivery, has
 * the test gateway take the payment by card.
 */
async function place(lines: { id: number; quantity?: number }[], payment: Record<string, unknown> = { method: 'card' }, extra: Record<string, unknown> = {}): Promise<Placed> {
  const who = contact()
  const browser = newBrowser()
  for (const line of lines) if ((await stockOf(line.id)) < (line.quantity ?? 1)) await setStock(line.id, (line.quantity ?? 1) + 1)
  const placed = await asBrowser(browser, async () => {
    for (const line of lines) {
      const added = await addToBag(line.id, line.quantity ?? 1)
      if (!added.ok) throw new Error(added.message)
    }
    return placeOrder({
      mobile: who.typed,
      email: who.email,
      whatsappUpdates: false,
      newsletter: false,
      address,
      billingSame: true,
      deliveryMethod: 'standard',
      payment,
      ...extra,
    })
  })
  if (!placed.ok) throw new Error(placed.message)
  if (payment.method !== 'cod') await applyPaymentOutcome(placed.paymentId!, { kind: 'captured', cardLast4: '1111', detail: 'Test card' })
  const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
  return { number: order!.number, id: order!.id, total: order!.total, email: who.email, mobile: who.mobile, browser, paymentId: placed.paymentId! }
}

async function orderOf(number: string) {
  const [row] = await db.select().from(orders).where(eq(orders.number, number))
  return row!
}

/** Messages of one kind sent to a recipient, newest first. */
async function sent(recipient: string, template: string) {
  return db
    .select()
    .from(outbox)
    .where(and(eq(outbox.recipient, recipient), eq(outbox.template, template)))
    .orderBy(desc(outbox.createdAt))
}

async function auditOf(number: string, entity: 'order' | 'return' = 'order') {
  return (await listActions({ entity, entityId: number })).map((a) => a.action)
}

const in3Days = () => istDateValue(addDays(new Date(), 3))

/** Packs and ships an order (as the assistant), returning the shipment. */
async function packAndShip(number: string, awb: string, arrives = in3Days()) {
  const neha = await actor('assistant')
  expect(await markPacked(neha, { number })).toMatchObject({ ok: true })
  const shipped = await shipOrder(neha, { number, carrier: 'Delhivery', awb, arrives })
  expect(shipped).toMatchObject({ ok: true })
  const [shipment] = await db.select().from(shipments).where(eq(shipments.orderId, (await orderOf(number)).id))
  return shipment!
}

/** Delivers an order now, so a return can be asked for. */
async function deliver(number: string) {
  const neha = await actor('assistant')
  expect(await markDelivered(neha, { number, at: istDateTimeValue(new Date()) })).toMatchObject({ ok: true })
}

let awbs = 0
const nextAwb = () => `7731${String(2_000_000 + ++awbs).padStart(7, '0')}`

/* ───────────────────────── Permissions ───────────────────────── */

describe('who may do what', () => {
  const MANAGERS_ONLY = 'Only managers and owners can do this.'
  const unknownOrder = { number: 'SF-9999' }
  const unknownReturn = { number: 'RT-9999' }

  it('lets every role pack, send, track, deliver, note and process returns, and only managers and owners cancel or refund', async () => {
    const steps: [string, (a: Actor) => Promise<{ ok: boolean; message?: string }>, StaffRole[]][] = [
      ['pack', (a) => markPacked(a, unknownOrder), ['owner', 'manager', 'assistant']],
      ['ship', (a) => shipOrder(a, { ...unknownOrder, carrier: 'Delhivery', awb: '77312045881', arrives: in3Days() }), ['owner', 'manager', 'assistant']],
      ['track', (a) => addTrackingEvent(a, { ...unknownOrder, kind: 'in_transit', place: 'Bhiwandi' }), ['owner', 'manager', 'assistant']],
      ['deliver', (a) => markDelivered(a, unknownOrder), ['owner', 'manager', 'assistant']],
      ['note', (a) => addOrderNote(a, { ...unknownOrder, body: 'Called the customer.' }), ['owner', 'manager', 'assistant']],
      ['pick up', (a) => markPickedUp(a, unknownReturn), ['owner', 'manager', 'assistant']],
      ['receive', (a) => markReceived(a, { ...unknownReturn, lines: [{ id: 1, restock: true }] }), ['owner', 'manager', 'assistant']],
      ['exchange', (a) => markExchanged(a, unknownReturn), ['owner', 'manager', 'assistant']],
      ['cancel', (a) => cancelOrder(a, { ...unknownOrder, reason: 'customer' }), ['owner', 'manager']],
      ['refund', (a) => issueRefund(a, { ...unknownOrder, amount: '100', reason: 'goodwill', method: 'original' }), ['owner', 'manager']],
      ['pay refund', (a) => payRefund(a, { refundId: '00000000-0000-4000-8000-000000000000' }), ['owner', 'manager']],
      ['refund return', (a) => refundReturn(a, { ...unknownReturn, amount: '100', method: 'original' }), ['owner', 'manager']],
      ['cancel return', (a) => cancelReturn(a, { ...unknownReturn, reason: 'customer' }), ['owner', 'manager']],
    ]
    for (const [name, step, allowed] of steps) {
      for (const role of ['owner', 'manager', 'assistant'] as const) {
        const result = await step(await actor(role))
        expect(result.ok, `${name} as ${role}`).toBe(false)
        if (allowed.includes(role)) expect(result.message, `${name} as ${role}`).not.toBe(MANAGERS_ONLY)
        else expect(result.message, `${name} as ${role}`).toBe(MANAGERS_ONLY)
      }
    }
  })

  it('checks the session in every action: signed out, a customer, or an assistant refunding', async () => {
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'L')).id }])
    // Signed out (and a customer's session is not a staff session).
    expect(await markPackedAction(null, form({ number: order.number }))).toEqual({ ok: false, message: 'You have been signed out. Please sign in again.' })
    const customer = await asBrowser(order.browser, () => markPackedAction(null, form({ number: order.number })))
    expect(customer.ok).toBe(false)
    expect((await orderOf(order.number)).status).toBe('confirmed')

    const neha = await office('assistant')
    const refund = await asBrowser(neha, () => issueRefundAction(null, form({ number: order.number, amount: '100', reason: 'goodwill', method: 'original' })))
    expect(refund).toEqual({ ok: false, message: 'Only managers and owners can do this.' })
    const cancel = await asBrowser(neha, () => cancelOrderAction(null, form({ number: order.number, reason: 'customer' })))
    expect(cancel).toEqual({ ok: false, message: 'Only managers and owners can do this.' })
    expect(await db.select().from(refunds).where(eq(refunds.orderId, order.id))).toHaveLength(0)

    // Every action asks who is signed in first, and refuses a role without the permission before reading the form.
    const actions = [
      [markPackedAction, false],
      [shipOrderAction, false],
      [addTrackingAction, false],
      [markDeliveredAction, false],
      [addNoteAction, false],
      [cancelOrderAction, true],
      [issueRefundAction, true],
      [payRefundAction, true],
      [markPickedUpAction, false],
      [markReceivedAction, false],
      [markExchangedAction, false],
      [refundReturnAction, true],
      [cancelReturnAction, true],
    ] as const
    for (const [action, managersOnly] of actions) {
      expect(await action(null, form({})), action.name).toEqual({ ok: false, message: 'You have been signed out. Please sign in again.' })
      const asAssistant = await asBrowser(neha, () => action(null, form({})))
      expect(asAssistant.ok, action.name).toBe(false)
      if (managersOnly) expect(asAssistant.message, action.name).toBe('Only managers and owners can do this.')
      else expect(asAssistant.message, action.name).not.toBe('Only managers and owners can do this.')
    }

    // The assistant packs through the action, and the audit names her.
    expect(await asBrowser(neha, () => markPackedAction(null, form({ number: order.number })))).toEqual({ ok: true, message: `Order ${order.number} marked as packed.` })
    const [entry] = await listActions({ entity: 'order', entityId: order.number })
    expect(entry).toMatchObject({ action: 'order.packed', label: 'Marked as packed', staff: { name: 'Neha Kulkarni' } })
  })
})

/* ───────────────────────── Fulfilment ───────────────────────── */

describe('packing, sending and delivering an order', () => {
  it('takes an order from confirmed to delivered, telling the customer at each step, and Track an order follows', async () => {
    const poplin = await variant('the-poplin-shirt', 'White', 'XL')
    await setStock(poplin.id, 4)
    const order = await place([{ id: poplin.id }], { method: 'card' }, { whatsappUpdates: true })
    const neha = await actor('assistant')

    // Not before it is packed; packed once.
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: '77312045999', arrives: in3Days() })).toEqual({
      ok: false,
      message: `Order ${order.number} has not been packed yet. Mark it as packed first.`,
    })
    expect(await markPacked(neha, { number: order.number })).toEqual({ ok: true, message: `Order ${order.number} marked as packed.` })
    expect(await markPacked(neha, { number: order.number })).toEqual({ ok: false, message: `Order ${order.number} is already packed.` })
    expect(await markDelivered(neha, { number: order.number })).toMatchObject({ ok: false })
    // The customer sees it packed, done, on Track an order (not as a step still to come).
    const packed = await asBrowser(newBrowser(), () => trackOrder(order.number, order.mobile))
    // Packed, with no place: Stitchford has no atelier to name (STITCHFORD.md §8).
    expect(packed.ok && packed.order.events.map((e) => e.label)).toEqual(['Order placed', 'Packed'])
    expect(packed.ok && packed.order.events.every((e) => !e.location)).toBe(true)
    expect(packed.ok && packed.order.upcoming).toEqual(['Dispatched', 'Out for delivery', 'Delivered'])

    // The AWB and the date are checked, beside their fields.
    const badAwb = await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: '12 34', arrives: in3Days() })
    expect(badAwb).toMatchObject({ ok: false, fieldErrors: { awb: 'Enter the AWB as printed on the label: 6 to 30 letters and digits.' } })
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: '7'.repeat(70), arrives: in3Days() })).toEqual(badAwb)
    const past = await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: '77312045999', arrives: istDateValue(addDays(new Date(), -1)) })
    expect(past).toMatchObject({ ok: false, fieldErrors: { arrives: 'The delivery date cannot be in the past.' } })
    expect(await shipOrder(neha, { number: order.number, carrier: 'Pigeon post', awb: '77312045999', arrives: in3Days() })).toMatchObject({
      ok: false,
      fieldErrors: { carrier: 'Choose the courier.' },
    })

    // Shipped: the shipment, a 4-digit delivery code and the first scans.
    const shipped = await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: '7731 2045 999', arrives: in3Days() })
    expect(shipped).toMatchObject({ ok: true })
    const [shipment] = await db.select().from(shipments).where(eq(shipments.orderId, order.id))
    expect(shipment).toMatchObject({ carrier: 'Delhivery', awb: '77312045999' })
    expect(shipment!.deliveryCode).toMatch(/^\d{4}$/)
    expect(shipment!.events).toEqual([expect.objectContaining({ label: 'Packed' }), expect.objectContaining({ label: 'Dispatched with Delhivery' })])
    expect(shipment!.events.every((e) => !e.location)).toBe(true)
    expect((await orderOf(order.number)).status).toBe('shipped')

    // The customer is sent the AWB, the tracking link and the GST invoice by email, and the code to the mobile only (on WhatsApp, as chosen).
    const [email] = await sent(order.email, 'order-dispatched')
    expect(email!.subject).toBe(`Your order ${order.number} is on its way`)
    expect(email!.body).toContain('Your tracking number (AWB) is 77312045999.')
    expect(email!.body).toContain('http://localhost:3000/track')
    expect(email!.body).toMatch(/GST tax invoice SF\/\d{4}-\d{2}\/\d{4}, dated/)
    expect(email!.body).toContain('HSN')
    expect(email!.body).toContain('IGST 5%') // Bengaluru is in another state than the seller.
    expect(email!.body).not.toContain(shipment!.deliveryCode!)
    // A guest has no account to open the invoice in: it is in the email itself, with no link to sign in for.
    expect(email!.body).not.toContain('/invoice/')
    const [mobile] = await sent(order.mobile, 'order-dispatched')
    expect(mobile!.channel).toBe('whatsapp')
    expect(mobile!.body).toContain(`Your delivery code is ${shipment!.deliveryCode}`)
    expect(mobile!.body).toContain('AWB 77312045999')

    // Track an order (the guest's own lookup) shows the carrier, the AWB and the scans.
    const tracked = await asBrowser(newBrowser(), () => trackOrder(order.number, order.mobile))
    expect(tracked.ok && tracked.order).toMatchObject({ status: 'shipped', statusName: 'On its way', parcel: { carrier: 'Delhivery', awb: '77312045999' } })

    // The same AWB cannot go on another order.
    const other = await place([{ id: poplin.id }])
    await markPacked(neha, { number: other.number })
    expect(await shipOrder(neha, { number: other.number, carrier: 'Delhivery', awb: '77312045999', arrives: in3Days() })).toMatchObject({
      ok: false,
      fieldErrors: { awb: `This AWB is already used for order ${order.number}. Please check the label.` },
    })

    // In transit at a place; then out for delivery, which sends the code again.
    const inTransit = await addTrackingEvent(neha, { number: order.number, kind: 'in_transit', place: 'Bhiwandi sorting centre' })
    expect(inTransit).toEqual({ ok: true, message: `Tracking update “In transit” added to order ${order.number}.` })
    expect(await addTrackingEvent(neha, { number: order.number, kind: 'in_transit', place: '' })).toMatchObject({
      ok: false,
      fieldErrors: { place: 'Enter the parcel’s location, for example Bhiwandi sorting centre.' },
    })
    const future = istDateTimeValue(new Date(Date.now() + 2 * 3_600_000))
    expect(await addTrackingEvent(neha, { number: order.number, kind: 'out_for_delivery', at: future })).toMatchObject({
      ok: false,
      fieldErrors: { at: 'The time cannot be in the future.' },
    })
    expect(await addTrackingEvent(neha, { number: order.number, kind: 'out_for_delivery' })).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).status).toBe('out_for_delivery')
    const [today] = await sent(order.mobile, 'out-for-delivery')
    expect(today!.body).toContain(`Your delivery code is ${shipment!.deliveryCode}`)
    expect((await sent(order.email, 'out-for-delivery'))[0]!.body).not.toContain(shipment!.deliveryCode!)
    const outTracked = await asBrowser(newBrowser(), () => trackOrder(order.number, order.mobile))
    expect(outTracked.ok && outTracked.order.headline).toBe('Arrives today')

    // Delivered, with the day and time; the return window is in the message.
    await deliver(order.number)
    expect((await orderOf(order.number)).status).toBe('delivered')
    const [delivered] = await sent(order.email, 'order-delivered')
    expect(delivered!.body).toMatch(/was delivered on \w+day \d+ \w+\. If an item does not fit, you can exchange it for another size or return it until \w+day \d+ \w+\. Both are free, with doorstep pickup\./)
    expect(delivered!.body).toContain('To request a return or exchange, please call or WhatsApp customer care')
    const done = await asBrowser(newBrowser(), () => trackOrder(order.number, order.mobile))
    expect(done.ok && done.order.headline).toMatch(/^Delivered on /)
    expect(done.ok && done.order.events.map((e) => e.label)).toEqual([
      'Order placed',
      'Packed',
      'Dispatched with Delhivery',
      'In transit',
      'Out for delivery',
      'Delivered',
    ])
    expect(await markDelivered(neha, { number: order.number })).toEqual({ ok: false, message: `Order ${order.number} is already marked as delivered.` })

    expect(await auditOf(order.number)).toEqual(['order.delivered', 'order.out_for_delivery', 'order.tracking_added', 'order.shipped', 'order.packed'])
  })

  it('tells the customer when the delivery date moves', async () => {
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'XXL')).id }])
    const estimate = (await orderOf(order.number)).estimatedDelivery
    const later = istDateValue(addDays(new Date(`${estimate}T12:00:00+05:30`), 2))
    const neha = await actor('assistant')
    await markPacked(neha, { number: order.number })
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: later })).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).estimatedDelivery).toBe(later)
    const [email] = await sent(order.email, 'order-dispatched')
    expect(email!.body).toMatch(/It will now arrive on \w+day \d+ \w+ instead of \w+day \d+ \w+\. We are sorry for the delay\./)

    const sooner = istDateValue(addDays(new Date(`${later}T12:00:00+05:30`), -1))
    expect(await addTrackingEvent(neha, { number: order.number, kind: 'in_transit', place: 'Pune hub', arrives: sooner })).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).estimatedDelivery).toBe(sooner)
    const [moved] = await sent(order.mobile, 'delivery-date-changed')
    expect(moved!.body).toMatch(/will arrive earlier than expected, on \w+day \d+ \w+ instead of \w+day \d+ \w+\./)
  })

  const typed = (time: string, daysAgo = 0) => `${istDateValue(addDays(new Date(), -daysAgo))}T${time}`
  const at = (time: string, daysAgo = 0) => new Date(`${typed(time, daysAgo)}:00+05:30`)
  /** Placed two days ago, and collected by the courier yesterday morning. */
  async function onItsWay() {
    const neha = await actor('assistant')
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'XXL')).id }])
    await db.update(orders).set({ placedAt: at('18:00', 2) }).where(eq(orders.id, order.id))
    await markPacked(neha, { number: order.number })
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: in3Days() }, at('06:00', 1))).toMatchObject({ ok: true })
    return order
  }

  it('adds a scan recorded late to the tracking in its place, and leaves the order where the latest one says it is', async () => {
    const neha = await actor('assistant')
    const order = await onItsWay()
    const track = (input: Record<string, string>, now: string) => addTrackingEvent(neha, { number: order.number, ...input }, at(now))
    const stands = async () => (await orderOf(order.number)).status
    const told = async () => (await sent(order.email, 'out-for-delivery')).length

    expect(await track({ kind: 'out_for_delivery' }, '09:30')).toMatchObject({ ok: true, message: expect.stringContaining('A message is queued for the customer') })
    expect(await track({ kind: 'in_transit', place: 'Bhiwandi', at: typed('07:00') }, '10:00')).toEqual({
      ok: true,
      message: `Tracking update “In transit” added to order ${order.number}. A later update is already recorded, so the order is still out for delivery.`,
    })
    expect(await stands()).toBe('out_for_delivery')
    const tracked = await asBrowser(newBrowser(), () => trackOrder(order.number, order.mobile))
    expect(tracked.ok && tracked.order).toMatchObject({ statusName: 'Out for delivery', headline: 'Arrives today' })
    const scans = trackingSteps(tracked.ok ? tracked.order.events : []).filter((s) => s.location)
    expect(scans.map((s) => [s.label, s.location, s.state])).toEqual([
      ['In transit', 'Bhiwandi', 'done'],
      ['Out for delivery', 'Bengaluru', 'current'],
    ])
    // Recorded by mistake, it is the one that is taken back.
    const [shipment] = await db.select().from(shipments).where(eq(shipments.orderId, order.id))
    const last = shipment!.events.at(-1)!
    expect(last).toMatchObject({ label: 'In transit' })
    expect(await removeTrackingUpdate(neha, { number: order.number, at: last.at, label: last.label, reason: 'Wrong order' })).toMatchObject({ ok: true })
    expect(await stands()).toBe('out_for_delivery')

    // Back at the hub at noon: that it went out at 11 am is history, and no longer news to the customer.
    expect(await track({ kind: 'in_transit', place: 'Bhiwandi' }, '12:00')).toEqual({ ok: true, message: `Tracking update “In transit” added to order ${order.number}.` })
    expect(await stands()).toBe('shipped')
    expect(await track({ kind: 'out_for_delivery', at: typed('11:00') }, '12:10')).toEqual({
      ok: true,
      message: `Tracking update “Out for delivery” added to order ${order.number}. A later update is already recorded, so the order is still on its way.`,
    })
    expect(await stands()).toBe('shipped')
    expect(await told()).toBe(1)

    // One of yesterday, with nothing since, is where the parcel is; the message would say it is out for delivery today.
    const other = await onItsWay()
    expect(await addTrackingEvent(neha, { number: other.number, kind: 'out_for_delivery', at: typed('09:00', 1) }, at('08:00'))).toEqual({ ok: true, message: `Tracking update “Out for delivery” added to order ${other.number}.` })
    expect((await orderOf(other.number)).status).toBe('out_for_delivery')
    expect(await sent(other.email, 'out-for-delivery')).toEqual([])
  })

  it('adds a failed attempt recorded late in the same way, with no message of it, unless its parcel is being returned to us', async () => {
    const neha = await actor('assistant')
    const order = await onItsWay()
    const { number } = order
    const parcel = async () => (await db.select().from(shipments).where(eq(shipments.orderId, order.id)))[0]!
    const stands = async () => ({ status: (await orderOf(number)).status, arrives: (await orderOf(number)).estimatedDelivery, parcel: (await parcel()).state })
    const told = async () => (await sent(order.email, 'delivery-attempted')).map((m) => m.body)
    const tracked = async () => {
      const found = await asBrowser(newBrowser(), () => trackOrder(number, order.mobile))
      return found.ok ? { headline: found.order.headline, latest: trackingSteps(found.order.events, { upcoming: found.order.upcoming ?? undefined }).slice(-4).map((s) => [s.label, s.state]) } : found
    }
    expect(await addTrackingEvent(neha, { number, kind: 'out_for_delivery' }, at('09:30'))).toMatchObject({ ok: true })
    const before = await stands()
    expect(before).toEqual({ status: 'out_for_delivery', arrives: in3Days(), parcel: 'with_courier' })

    // Yesterday's, recorded today with the day the courier gave for the next one: it went out again this morning.
    const yesterdays = { number, reason: 'no_one', at: typed('16:45', 1) }
    const nextDay = istDateValue(addDays(new Date(), 5))
    expect(await recordAttempt(neha, { ...yesterdays, next: 'again', arrives: nextDay }, at('10:00'))).toEqual({
      ok: true,
      message: `Delivery attempt recorded for order ${number}. A later update is already recorded, so the order is still out for delivery, and its delivery date has not changed. No message is sent to the customer.`,
    })
    expect(await stands()).toEqual(before)
    expect(await told()).toEqual([])
    expect(await tracked()).toEqual({
      headline: 'Arrives today',
      latest: [['Dispatched with Delhivery', 'done'], ['Delivery attempted: no one was available to receive the parcel', 'done'], ['Out for delivery', 'current'], ['Delivered', 'upcoming']],
    })
    const last = (await parcel()).events.at(-1)!
    expect(await removeTrackingUpdate(neha, { number, at: last.at, label: last.label, reason: 'Wrong order' })).toEqual({ ok: true, message: `Tracking update “${last.label}” removed from order ${number}.` })
    expect(await stands()).toEqual(before)

    // On its way back to the shop: that is what happens next, whenever the attempt was.
    expect(await recordAttempt(neha, { ...yesterdays, next: 'back' }, at('10:05'))).toEqual({ ok: true, message: `Delivery attempt recorded for order ${number}. Its parcel is being returned to us. A message is queued for the customer.` })
    expect(await stands()).toEqual({ ...before, status: 'shipped', parcel: 'coming_back' })
    expect(await told()).toEqual([expect.stringContaining('The parcel is being returned to us')])
    expect(await tracked()).toEqual({
      headline: 'Delivery not completed',
      latest: [['Dispatched with Delhivery', 'done'], ['Delivery attempted: no one was available to receive the parcel', 'done'], ['Out for delivery', 'done'], ['Returning to us', 'current']],
    })
  })

  it('collects cash on delivery when a cash order is delivered', async () => {
    const order = await place([{ id: (await variant('the-linen-shirt', 'White', 'M')).id }], { method: 'cod' })
    expect((await orderOf(order.number)).paymentStatus).toBe('cash_on_delivery')
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    const after = await orderOf(order.number)
    expect(after.paymentStatus).toBe('paid')
    const [cash] = await db.select().from(payments).where(eq(payments.orderId, order.id))
    expect(cash!.status).toBe('captured')
    expect(cash!.events.at(-1)).toMatchObject({ type: 'captured', detail: 'Cash collected on delivery' })
  })

  it('lets only one of two people pressing at once pack the same order', async () => {
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'M')).id }])
    const [one, two] = await Promise.all([markPacked(await actor('assistant'), { number: order.number }), markPacked(await actor('manager'), { number: order.number })])
    expect([one.ok, two.ok].sort()).toEqual([false, true])
    expect((await auditOf(order.number)).filter((a) => a === 'order.packed')).toHaveLength(1)
  })
})

/* ───────────────────────── Cancelling ───────────────────────── */

describe('cancelling an order', () => {
  it('refunds everything taken, the delivery fee included, when an order is cancelled before it is sent', async () => {
    const cuban = await variant('the-cuban-collar-shirt', 'Rust', 'M')
    await setStock(cuban.id, 3)
    const order = await place([{ id: cuban.id }])
    // ₹699 and ₹79 for delivery, taken by card.
    expect(order.total).toBe(778_00)
    const result = await cancelOrder(await actor('manager'), { number: order.number, reason: 'customer' })
    expect(result).toMatchObject({ ok: true, refund: 778_00 })
    const [pending] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    expect(pending).toMatchObject({ amount: 778_00, status: 'pending', reason: 'cancelled' })
  })

  it('takes nothing back from a cash on delivery order cancelled before it is sent, nothing having been paid', async () => {
    const cuban = await variant('the-cuban-collar-shirt', 'Rust', 'L')
    await setStock(cuban.id, 3)
    const order = await place([{ id: cuban.id }], { method: 'cod' })
    // ₹699, ₹79 for delivery and the ₹49 cash on delivery fee, all to be paid at the door.
    expect(await orderOf(order.number)).toMatchObject({ deliveryFee: 79_00, codFee: 49_00, total: 827_00, paymentMethod: 'cod' })
    expect(await cancelOrder(await actor('manager'), { number: order.number, reason: 'customer' })).toMatchObject({ ok: true, refund: 0 })
    expect(await db.select().from(refunds).where(eq(refunds.orderId, order.id))).toHaveLength(0)
  })

  it('puts the items back, leaves a refund to pay for a paid order, and tells the customer', async () => {
    const pinstripe = await variant('the-pinstripe-shirt', 'Navy pinstripe', 'M')
    await setStock(pinstripe.id, 3)
    const order = await place([{ id: pinstripe.id, quantity: 2 }])
    expect(await stockOf(pinstripe.id)).toBe(1)
    const arjun = await actor('manager')

    const { lines } = (await getOrderDetail(order.number))!
    // Staff tick the items that are on the shelf: here both, the customer having been told one is not.
    const result = await cancelOrder(arjun, { number: order.number, reason: 'unavailable', note: 'A pulled thread found while packing', restock: lines.map((l) => l.id).join(',') })
    expect(result).toMatchObject({ ok: true, restocked: 2, refund: order.total })
    expect(await stockOf(pinstripe.id)).toBe(3)
    const movements = await db.select().from(stockMovements).where(eq(stockMovements.orderId, order.id)).orderBy(asc(stockMovements.id))
    expect(movements.map((m) => [m.reason, m.delta, m.staffId])).toEqual([
      ['order', -2, null],
      ['order_cancelled', 2, arjun.id],
    ])
    const after = await orderOf(order.number)
    expect(after.status).toBe('cancelled')
    // The money is not back yet: the refund waits to be paid.
    expect(after.paymentStatus).toBe('paid')
    const [pending] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    expect(pending).toMatchObject({ amount: order.total, status: 'pending', method: 'original', reason: 'cancelled', paymentId: order.paymentId })
    expect((await listRefundsOwed()).some((r) => r.orderNumber === order.number && r.kind === 'pending')).toBe(true)

    const [message] = await sent(order.email, 'order-cancelled')
    expect(message!.body).toContain('because an item in it is no longer available')
    expect(message!.body).toContain('to your card ending 1111')
    expect(message!.body).toMatch(/We will refund ₹[\d,]+ to your card ending 1111 within 5 to 7 working days, and notify you when the refund has been issued\./)

    // Cancelled once; and nothing more can be refunded than is waiting.
    expect(await cancelOrder(arjun, { number: order.number, reason: 'customer' })).toEqual({ ok: false, message: `Order ${order.number} is already cancelled.` })
    expect(await issueRefund(arjun, { number: order.number, amount: '100', reason: 'goodwill', method: 'original' })).toMatchObject({
      ok: false,
      message: expect.stringMatching(/^No refundable amount remains on order/),
    })

    // Paying it: back to the card, the order refunded, the customer told how much and by when.
    const paid = await payRefund(arjun, { refundId: pending!.id })
    expect(paid).toMatchObject({ ok: true })
    const [processed] = await db.select().from(refunds).where(eq(refunds.id, pending!.id))
    expect(processed!.status).toBe('processed')
    expect(processed!.providerRef).toMatch(/^rfnd_test_/)
    expect((await orderOf(order.number)).paymentStatus).toBe('refunded')
    const [refunded] = await sent(order.email, 'refund-issued')
    expect(refunded!.subject).toBe(`Your refund for order ${order.number} has been issued`)
    expect(refunded!.body).toMatch(/We have refunded ₹[\d,]+ for your Stitchford order SF-\d+ to your card ending 1111\. It should reach you by \w+day \d+ \w+, depending on your bank\./)
    expect(await payRefund(arjun, { refundId: pending!.id })).toEqual({ ok: false, message: 'This refund has already been paid.' })
    expect((await listRefundsOwed()).some((r) => r.orderNumber === order.number)).toBe(false)
    // Newest first; the cancellation and its refund were written in one transaction.
    expect(await auditOf(order.number)).toEqual(['refund.processed', 'order.cancelled', 'refund.issued'])
  })

  it('keeps an item that is unavailable out of stock, and tells nobody that it is back', async () => {
    const pinstripe = await variant('the-pinstripe-shirt', 'Navy pinstripe', 'L')
    const oxford = await variant('the-oxford-shirt', 'Sky', 'L')
    await setStock(pinstripe.id, 1)
    await setStock(oxford.id, 3)
    const order = await place([{ id: pinstripe.id }, { id: oxford.id }])
    await db.insert(notifyRequests).values({ variantId: pinstripe.id, contact: 'waiting.for.l@example.in' })
    const { lines } = (await getOrderDetail(order.number))!
    const line = (name: string) => lines.find((l) => l.name === name)!.id
    // As the dialog sends it: both lines, with only the Oxford Shirt ticked.
    const arjun = await office('manager')
    const result = await asBrowser(arjun, () =>
      cancelOrderAction(null, form({ number: order.number, reason: 'unavailable', lines: lines.map((l) => l.id).join(','), [`restock-${line('The Oxford Shirt')}`]: 'on' })),
    )
    expect(result).toMatchObject({ ok: true, restocked: 1, notified: 0, message: expect.stringContaining(`Order ${order.number} cancelled and 1 item returned to stock.`) })
    expect(await stockOf(pinstripe.id)).toBe(0)
    expect(await stockOf(oxford.id)).toBe(3)
    expect(await sent('waiting.for.l@example.in', 'back-in-stock')).toHaveLength(0)

    // Without the dialog's ticks, the reason decides.
    const other = await place([{ id: oxford.id }])
    expect(await cancelOrder(await actor('manager'), { number: other.number, reason: 'unavailable' })).toMatchObject({ ok: true, restocked: 0, message: expect.stringContaining('cancelled, with nothing returned to stock.') })
    expect(await stockOf(oxford.id)).toBe(2)
  })

  it('cancels an unpaid cash order without a refund, and refuses once the courier has it', async () => {
    const order = await place([{ id: (await variant('the-linen-shirt', 'White', 'L')).id }], { method: 'cod' })
    const priya = await actor('owner')
    expect(await cancelOrder(priya, { number: order.number, reason: 'customer' })).toMatchObject({ ok: true, refund: 0 })
    expect(await db.select().from(refunds).where(eq(refunds.orderId, order.id))).toHaveLength(0)
    const [message] = await sent(order.email, 'order-cancelled')
    expect(message!.body).toContain('has been cancelled at your request. You have not been charged.')

    const sent2 = await place([{ id: (await variant('the-linen-shirt', 'White', 'S')).id }])
    await packAndShip(sent2.number, nextAwb())
    expect(await cancelOrder(priya, { number: sent2.number, reason: 'customer' })).toEqual({
      ok: false,
      message: `Order ${sent2.number} has been dispatched, so it can no longer be cancelled. Once it is delivered, the customer can return it.`,
    })
  })

  it('sends Notify me messages for a size that comes back into stock', async () => {
    const pinstripe = await variant('the-pinstripe-shirt', 'Navy pinstripe', 'XL')
    await setStock(pinstripe.id, 1)
    const order = await place([{ id: pinstripe.id }])
    expect(await stockOf(pinstripe.id)).toBe(0)
    await db.insert(notifyRequests).values({ variantId: pinstripe.id, contact: 'waiting.for.xl@example.in' })
    expect(await cancelOrder(await actor('manager'), { number: order.number, reason: 'customer' })).toMatchObject({ ok: true, notified: 1 })
    const [back] = await sent('waiting.for.xl@example.in', 'back-in-stock')
    expect(back!.body).toContain('is back in stock')
  })
})

/* ───────────────────────── Refunds ───────────────────────── */

describe('refunds', () => {
  it('reads the sample return’s refund: SF-0371 has ₹949 refunded and ₹899 left, never the whole order again', async () => {
    // The seed once marked RT-0119 refunded with no refund behind it, so the office offered ₹1,848.
    const detail = await getOrderDetail('SF-0371')
    expect(detail!.money).toMatchObject({ paid: 1_848_00, refunded: 949_00, processed: 949_00, refundable: 899_00, paymentStatus: 'partially_refunded' })
    expect(await orderOf('SF-0371')).toMatchObject({ paymentStatus: 'partially_refunded' })
    const [ret] = await db.select().from(returns).where(eq(returns.number, 'RT-0119'))
    const [refund] = await db.select().from(refunds).where(eq(refunds.returnId, ret!.id))
    expect(refund).toMatchObject({ amount: 949_00, method: 'original', reason: 'returned', status: 'processed', providerRef: 'rfnd_seed_RT-0119' })
    expect((await getReturnDetail('RT-0119'))!.refunds.map((r) => r.amount)).toEqual([949_00])
    const arjun = await actor('manager')
    expect(await issueRefund(arjun, { number: 'SF-0371', amount: '900', reason: 'goodwill', method: 'original' })).toMatchObject({
      ok: false,
      fieldErrors: { amount: expect.stringContaining('₹949 has already been refunded') },
    })
  })

  it('never refund more than was paid less what has been refunded', async () => {
    const order = await place([{ id: (await variant('the-linen-shirt', 'White', 'XL')).id }])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    const arjun = await actor('manager')
    const rupees = order.total / 100

    expect(await issueRefund(arjun, { number: order.number, amount: String(rupees + 1), reason: 'goodwill', method: 'original' })).toMatchObject({
      ok: false,
      fieldErrors: { amount: expect.stringMatching(/^The maximum refund is ₹[\d,]+: ₹[\d,]+ was paid\.$/) },
    })
    expect(await issueRefund(arjun, { number: order.number, amount: 'a lot', reason: 'goodwill', method: 'original' })).toMatchObject({
      ok: false,
      fieldErrors: { amount: 'Enter the amount in rupees, for example 1149 or 1,149.' },
    })
    expect(await issueRefund(arjun, { number: order.number, amount: '1,000', reason: 'goodwill', method: 'original' })).toMatchObject({ ok: true, message: `₹1,000 refunded on order ${order.number}. Payments are in test mode, so no money was sent.` })
    expect((await orderOf(order.number)).paymentStatus).toBe('partially_refunded')
    const second = await issueRefund(arjun, { number: order.number, amount: String(rupees), reason: 'faulty', method: 'original' })
    expect(second).toMatchObject({ ok: false, fieldErrors: { amount: expect.stringContaining('₹1,000 has already been refunded') } })
    expect(await issueRefund(arjun, { number: order.number, amount: String(rupees - 1000), reason: 'faulty', method: 'original' })).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).paymentStatus).toBe('refunded')
    const rows = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    expect(rows.reduce((t, r) => t + r.amount, 0)).toBe(order.total)
    expect((await getOrderDetail(order.number))!.money).toMatchObject({ paid: order.total, refunded: order.total, refundable: 0 })
  })

  it('refunds cash on delivery to a UPI ID or a bank account, with the transfer’s reference, and keeps no full account number in the audit', async () => {
    const order = await place([{ id: (await variant('the-linen-shirt', 'White', 'M')).id }], { method: 'cod' })
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    const priya = await actor('owner')
    expect(await issueRefund(priya, { number: order.number, amount: '700', reason: 'goodwill', method: 'original' })).toMatchObject({
      ok: false,
      fieldErrors: { method: 'Cash payments cannot be refunded to the original payment method. Choose a UPI ID or bank account in the customer’s name.' },
    })
    expect(await issueRefund(priya, { number: order.number, amount: '700', reason: 'goodwill', method: 'upi', upiId: 'not a upi' })).toMatchObject({
      ok: false,
      fieldErrors: { upiId: 'Enter the customer’s UPI ID, for example name@okicici.', reference: expect.any(String) },
    })
    expect(await issueRefund(priya, { number: order.number, amount: '700', reason: 'goodwill', method: 'upi', upiId: 'meera@okaxis', reference: 'UTR123456789' })).toMatchObject({ ok: true })
    const bank = await issueRefund(priya, {
      number: order.number,
      amount: '400',
      reason: 'late_express',
      method: 'bank',
      accountName: 'Meera Iyer',
      accountNumber: '1234 5678 9012',
      ifsc: 'hdfc0000123',
      reference: 'NEFT-2026-1029',
    })
    expect(bank).toMatchObject({ ok: true })
    const rows = await db.select().from(refunds).where(eq(refunds.orderId, order.id)).orderBy(asc(refunds.createdAt))
    expect(rows.map((r) => [r.method, r.amount, r.status, r.providerRef])).toEqual([
      ['upi', 700_00, 'processed', 'UTR123456789'],
      ['bank', 400_00, 'processed', 'NEFT-2026-1029'],
    ])
    expect(rows[1]!.payee).toEqual({ kind: 'bank', accountName: 'Meera Iyer', accountNumber: '123456789012', ifsc: 'HDFC0000123' })
    const audit = await db.select().from(staffActions).where(and(eq(staffActions.entityId, order.number), eq(staffActions.action, 'refund.issued')))
    expect(JSON.stringify(audit.map((a) => a.detail))).not.toContain('123456789012')
    expect(JSON.stringify(audit.map((a) => a.detail))).toContain('•••• 9012')
    const [upiMessage] = await sent(order.email, 'refund-issued')
    expect(upiMessage!.body).toContain('to your bank account ending 9012')
  })

  it('lists a payment taken after its order closed until a refund covers it', async () => {
    const poplin = await variant('the-poplin-shirt', 'White', 'S')
    await setStock(poplin.id, 2)
    const browser = newBrowser()
    const placed = await asBrowser(browser, async () => {
      await addToBag(poplin.id, 1)
      return placeOrder({ mobile: '99001 77777', email: 'late.payer@example.in', whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment: { method: 'card' } })
    })
    if (!placed.ok) throw new Error(placed.message)
    await db.update(orders).set({ paymentDueBy: sql`now() - interval '1 minute'` }).where(eq(orders.number, placed.orderNumber))
    await expireStaleOrders()
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured', cardLast4: '4242' })
    const [payment] = await db.select().from(payments).where(eq(payments.id, placed.paymentId!))
    expect(payment!.events.some((e) => e.type === REFUND_DUE)).toBe(true)

    const owed = (await listRefundsOwed()).find((r) => r.paymentId === payment!.id)
    expect(owed).toMatchObject({ kind: 'refund_due', amount: payment!.amount, orderNumber: placed.orderNumber })
    expect((await listOrders({ q: placed.orderNumber, payment: 'refund_due', status: 'cancelled' })).rows.map((r) => r.number)).toEqual([placed.orderNumber])
    // The Refund due list shows it too (as its count does), though the checkout was never an order.
    expect((await listOrders({ payment: 'refund_due', pageSize: 500 })).rows.map((r) => r.number)).toContain(placed.orderNumber)
    expect((await listOrders({ q: placed.orderNumber })).total).toBe(0)

    const refunded = await issueRefund(await actor('manager'), {
      number: placed.orderNumber,
      paymentId: payment!.id,
      amount: String(payment!.amount / 100),
      reason: 'duplicate_payment',
      method: 'original',
    })
    expect(refunded).toMatchObject({ ok: true })
    expect((await listRefundsOwed()).some((r) => r.paymentId === payment!.id)).toBe(false)
    const [message] = await sent('late.payer@example.in', 'refund-issued')
    expect(message!.body).toContain('to the card you paid with')
  })

  it('keeps a refund the payment provider did not answer as to pay, asks it outside the order’s lock, and never records it twice', async () => {
    const order = await place([{ id: (await variant('the-pinstripe-shirt', 'Navy pinstripe', 'M')).id }])
    const arjun = await actor('manager')
    const provider = paymentProvider()
    const asked: string[] = []
    const real = provider.refund!.bind(provider)
    const spy = vi.spyOn(provider, 'refund').mockImplementation(async (input) => {
      asked.push(input.refundId)
      // The order is not locked while the provider answers: a step that locks it goes through.
      expect(await markPacked(arjun, { number: order.number })).toMatchObject({ ok: true })
      throw new Error('gateway timeout')
    })
    try {
      const first = await issueRefund(arjun, { number: order.number, amount: '500', reason: 'goodwill', method: 'original' })
      expect(first).toMatchObject({ ok: true, pending: true, message: expect.stringContaining('The payment provider did not confirm it. Please pay it from the order') })
      const [pending] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
      expect(pending).toMatchObject({ amount: 500_00, status: 'pending' })
      expect(asked).toEqual([pending!.id])
      expect(await sent(order.email, 'refund-issued')).toHaveLength(0)
      expect((await listRefundsOwed()).some((r) => r.refundId === pending!.id)).toBe(true)

      // Paying it again asks the provider with the same refund, so it can never pay twice.
      expect(await payRefund(arjun, { refundId: pending!.id })).toMatchObject({ ok: false, message: expect.stringContaining('is still due. Please try again') })
      expect(asked).toEqual([pending!.id, pending!.id])
    } finally {
      spy.mockRestore()
    }
    // Made by hand in the provider's dashboard: its reference is kept and the provider is not asked.
    const byHand = vi.spyOn(provider, 'refund').mockImplementation(real)
    try {
      const [pending] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
      expect(await payRefund(arjun, { refundId: pending!.id, reference: 'rfnd_dash_001' })).toMatchObject({ ok: true })
      expect(byHand).not.toHaveBeenCalled()
      expect((await db.select().from(refunds).where(eq(refunds.id, pending!.id)))[0]).toMatchObject({ status: 'processed', providerRef: 'rfnd_dash_001' })
      expect(await sent(order.email, 'refund-issued')).toHaveLength(1)
    } finally {
      byHand.mockRestore()
    }
  })

  it('announces no message the owner has switched off, and writes none', async () => {
    const off = Object.fromEntries(['out-for-delivery', 'order-delivered', 'return-picked-up'].map((kind) => [kind, { off: true }]))
    const wording = (kinds: object) => db.update(siteDocuments).set({ published: { kinds } }).where(eq(siteDocuments.key, 'messages'))
    const { order, returnNumber } = await returned([{ id: (await variant('the-pinstripe-shirt', 'Navy pinstripe', 'L')).id }], () => ({ resolution: 'refund' }))
    const other = await place([{ id: (await variant('the-pinstripe-shirt', 'Navy pinstripe', 'L')).id }])
    await packAndShip(other.number, nextAwb())
    const neha = await actor('assistant')
    try {
      await wording(off)
      expect(await addTrackingEvent(neha, { number: other.number, kind: 'out_for_delivery' })).toEqual({ ok: true, message: `Tracking update “Out for delivery” added to order ${other.number}.` })
      expect(await markDelivered(neha, { number: other.number })).toEqual({ ok: true, message: `Order ${other.number} marked as delivered.` })
      expect(await markPickedUp(neha, { number: returnNumber })).toEqual({ ok: true, message: `Return ${returnNumber} marked as picked up.` })
      expect((await sent(order.email, 'return-picked-up')).filter((m) => m.body.includes(returnNumber))).toEqual([])
      for (const template of ['out-for-delivery', 'order-delivered']) expect((await sent(other.email, template)).filter((m) => m.body.includes(other.number)), template).toEqual([])
    } finally {
      await wording({})
    }
  })

  it('pays a return’s refund the provider did not answer from the return, never recording a second one', async () => {
    const { order, returnNumber } = await returned([{ id: (await variant('the-pinstripe-shirt', 'Navy pinstripe', 'L')).id }], () => ({ resolution: 'refund' }))
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    expect(await markPickedUp(neha, { number: returnNumber })).toMatchObject({ ok: true })
    const [ret] = await db.select().from(returns).where(eq(returns.number, returnNumber))
    const lines = await db.select().from(returnLines).where(eq(returnLines.returnId, ret!.id))
    expect(await markReceived(neha, { number: returnNumber, lines: lines.map((l) => ({ id: l.id, restock: true })) })).toMatchObject({ ok: true })

    const amount = String(ret!.refundAmount / 100)
    const spy = vi.spyOn(paymentProvider(), 'refund').mockRejectedValueOnce(new Error('gateway timeout'))
    try {
      expect(await refundReturn(arjun, { number: returnNumber, amount, method: 'original' })).toMatchObject({ ok: true, pending: true })
    } finally {
      spy.mockRestore()
    }
    expect((await db.select().from(returns).where(eq(returns.id, ret!.id)))[0]!.status).toBe('received')
    // Pressing Refund again does not record the same money twice.
    expect(await refundReturn(arjun, { number: returnNumber, amount, method: 'original' })).toMatchObject({
      ok: false,
      message: expect.stringContaining('is already due for return'),
    })
    const recorded = await db.select().from(refunds).where(eq(refunds.returnId, ret!.id))
    expect(recorded).toHaveLength(1)
    expect((await getReturnDetail(returnNumber))!.refunds.map((r) => r.status)).toEqual(['pending'])

    expect(await payRefund(arjun, { refundId: recorded[0]!.id })).toMatchObject({ ok: true })
    expect((await db.select().from(returns).where(eq(returns.id, ret!.id)))[0]).toMatchObject({ status: 'refunded', refundAmount: ret!.refundAmount })
    expect(await sent(order.email, 'return-refunded')).toHaveLength(1)
  })

  it('pays a refund once when two people press at once', async () => {
    const order = await place([{ id: (await variant('the-pinstripe-shirt', 'Navy pinstripe', 'L')).id }])
    await cancelOrder(await actor('owner'), { number: order.number, reason: 'customer' })
    const [pending] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    const results = await Promise.all([payRefund(await actor('owner'), { refundId: pending!.id }), payRefund(await actor('manager'), { refundId: pending!.id })])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(await sent(order.email, 'refund-issued')).toHaveLength(1)
  })
})

/* ───────────────────────── Returns ───────────────────────── */

/** A delivered order with a return the customer has asked for. */
async function returned(
  lines: { id: number }[],
  resolution: (orderLineId: number) => { resolution: 'refund' } | { resolution: 'exchange'; exchangeSize: string },
  payment: Record<string, unknown> = { method: 'card' },
  reason = 'Too big',
) {
  const order = await place(lines, payment)
  await packAndShip(order.number, nextAwb())
  await deliver(order.number)
  const requested = await asBrowser(order.browser, async () => {
    const info = await getReturnable(order.number)
    if (!info?.open) throw new Error('return window closed')
    return requestReturn({
      orderNumber: order.number,
      lines: info.lines.map((l) => ({ orderLineId: l.orderLineId, quantity: l.quantity, reason, ...resolution(l.orderLineId) })),
      pickupDate: info.pickupDates[0],
      refundTo: 'original',
    })
  })
  if (!requested.ok) throw new Error(requested.message)
  return { order, returnNumber: requested.returnNumber }
}

describe('returns', () => {
  it('collects, receives (restocking with the condition) and refunds a return', async () => {
    const linen = await variant('the-linen-shirt', 'White', 'S')
    await setStock(linen.id, 1)
    const { order, returnNumber } = await returned([{ id: linen.id }], () => ({ resolution: 'refund' }))
    expect(await stockOf(linen.id)).toBe(0)
    await db.insert(notifyRequests).values({ variantId: linen.id, contact: '+919900155555' })
    const neha = await actor('assistant')
    const arjun = await actor('manager')

    // Not received before it is collected, and not refunded before it is received.
    const [line] = await db.select().from(returnLines).innerJoin(returns, eq(returns.id, returnLines.returnId)).where(eq(returns.number, returnNumber))
    expect(await markReceived(neha, { number: returnNumber, lines: [{ id: line!.return_lines.id, restock: true }] })).toEqual({
      ok: false,
      message: `Return ${returnNumber} has not been picked up yet. Mark it as picked up first.`,
    })
    expect(await refundReturn(arjun, { number: returnNumber, amount: '100', method: 'original' })).toEqual({
      ok: false,
      message: `Return ${returnNumber} has not been received and checked yet. Mark it as received first.`,
    })

    expect(await markPickedUp(neha, { number: returnNumber })).toMatchObject({ ok: true })
    const [picked] = await sent(order.email, 'return-picked-up')
    expect(picked!.body).toMatch(/We have collected your Stitchford return RT-\d+\. We will check the items within 2 working days of receiving them, and then refund ₹[\d,]+ to your card ending 1111\./)

    // Received through the action, as the form sends it: restocked, with its condition.
    const officeNeha = await office('assistant')
    const id = line!.return_lines.id
    const received = await asBrowser(officeNeha, () =>
      markReceivedAction(null, form({ number: returnNumber, lines: String(id), [`received-${id}`]: '1', [`restock-${id}`]: '1', [`note-${id}`]: 'As new, tags attached' })),
    )
    expect(received).toMatchObject({ ok: true, message: `Return ${returnNumber} marked as received, 1 item returned to stock. Next, refund ₹1,199.` })
    expect(await stockOf(linen.id)).toBe(1)
    const [movement] = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, linen.id), eq(stockMovements.reason, 'returned'))).orderBy(desc(stockMovements.id))
    expect(movement).toMatchObject({ delta: 1, note: 'As new, tags attached', staffId: neha.id })
    const [back] = await sent('+919900155555', 'back-in-stock')
    expect(back!.body).toContain('The Linen Shirt')
    expect((await sent(order.email, 'return-received'))[0]!.body).toContain('We have received your Stitchford return')
    const detail = await getReturnDetail(returnNumber)
    expect(detail!.lines[0]!.received).toEqual({ quantity: 1, restocked: 1, refusal: null, note: 'As new, tags attached' })

    // Never more than the items returned are worth.
    expect(await refundReturn(arjun, { number: returnNumber, amount: '20000', method: 'original' })).toMatchObject({
      ok: false,
      fieldErrors: { amount: 'The maximum refund for this return is ₹1,199, the value of the items returned for a refund.' },
    })
    expect(await refundReturn(arjun, { number: returnNumber, amount: '1199', method: 'original' })).toMatchObject({ ok: true })
    const [ret] = await db.select().from(returns).where(eq(returns.number, returnNumber))
    expect(ret).toMatchObject({ status: 'refunded', refundAmount: 1_199_00 })
    expect(ret!.refundedAt).toBeInstanceOf(Date)
    expect(ret!.refundExpectedBy).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const [refund] = await db.select().from(refunds).where(eq(refunds.returnId, ret!.id))
    expect(refund).toMatchObject({ amount: 1_199_00, status: 'processed', reason: 'returned' })
    const [message] = await sent(order.email, 'return-refunded')
    expect(message!.body).toMatch(/We have refunded ₹1,199 for your Stitchford return RT-\d+ \(order SF-\d+\) to your card ending 1111\. It should reach you by/)
    expect(await refundReturn(arjun, { number: returnNumber, amount: '100', method: 'original' })).toEqual({ ok: false, message: `Return ${returnNumber} has already been refunded.` })
    expect(await auditOf(returnNumber, 'return')).toEqual(['return.refunded', 'return.received', 'return.picked_up'])
  })

  it('refunds the shirts returned and not the delivery fee, which staff can still refund by hand', async () => {
    // The Cuban Collar Shirt at ₹699: ₹79 for delivery (below ₹999), ₹778 paid by card (STITCHFORD.md §5).
    const cuban = await variant('the-cuban-collar-shirt', 'Black', 'M')
    await setStock(cuban.id, 2)
    const { order, returnNumber } = await returned([{ id: cuban.id }], () => ({ resolution: 'refund' }))
    expect(order.total).toBe(778_00)
    expect(await orderOf(order.number)).toMatchObject({ deliveryFee: 79_00, codFee: 0, total: 778_00 })
    // The invoice in the dispatch email gives the fee its own row, taxed at the shirt's 5% (as IGST to Karnataka).
    const [dispatched] = await sent(order.email, 'order-dispatched')
    expect(dispatched!.body).toContain('Delivery. SAC 996812, quantity 1. Taxable value ₹75.24; IGST 5% ₹3.76; total ₹79.00.')
    expect(dispatched!.body).toContain('Total ₹778.00 (rupees seven hundred and seventy-eight only), GST included.')
    const [ret] = await db.select().from(returns).where(eq(returns.number, returnNumber))
    expect(ret!.refundAmount).toBe(699_00)
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    expect(await markPickedUp(neha, { number: returnNumber })).toMatchObject({ ok: true })
    const [line] = await db.select().from(returnLines).innerJoin(returns, eq(returns.id, returnLines.returnId)).where(eq(returns.number, returnNumber))
    expect(await markReceived(neha, { number: returnNumber, lines: [{ id: line!.return_lines.id, restock: true }] })).toMatchObject({ ok: true })
    // The fee is not part of the return's refund.
    expect(await refundReturn(arjun, { number: returnNumber, amount: '778', method: 'original' })).toMatchObject({
      ok: false,
      fieldErrors: { amount: 'The maximum refund for this return is ₹699, the value of the items returned for a refund.' },
    })
    expect(await refundReturn(arjun, { number: returnNumber, amount: '699', method: 'original' })).toMatchObject({ ok: true })
    // What is left on the order is the delivery fee, refunded only if a manager chooses to.
    expect(await issueRefund(arjun, { number: order.number, amount: '80', reason: 'goodwill', method: 'original' })).toMatchObject({ ok: false })
    // Returned as too big: the fault is not ours, so the refund dialog does not start with the fee ticked.
    const detail = await getReturnDetail(returnNumber)
    expect(detail!.order.fees).toEqual({ delivery: 79_00, cod: 0 })
    expect(detail!.lines.map((l) => l.ourFault)).toEqual([false])
    expect(await issueRefund(arjun, { number: order.number, amount: '79', reason: 'goodwill', method: 'original' })).toMatchObject({ ok: true })
  })

  it('refunds a damaged shirt’s return with the order’s fees, in one refund and one message, as the help page promises', async () => {
    const cuban = await variant('the-cuban-collar-shirt', 'Black', 'L')
    await setStock(cuban.id, 2)
    const { order, returnNumber } = await returned([{ id: cuban.id }], () => ({ resolution: 'refund' }), { method: 'cod' }, 'Arrived damaged')
    expect(await orderOf(order.number)).toMatchObject({ deliveryFee: 79_00, codFee: 49_00, total: 827_00 })
    const [ret] = await db.select().from(returns).where(eq(returns.number, returnNumber))
    expect(ret!.refundAmount).toBe(699_00)
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    expect(await markPickedUp(neha, { number: returnNumber })).toMatchObject({ ok: true })
    const [line] = await db.select().from(returnLines).innerJoin(returns, eq(returns.id, returnLines.returnId)).where(eq(returns.number, returnNumber))
    expect(line!.return_lines).toMatchObject({ reason: 'Arrived damaged', ourFault: true })
    expect(await markReceived(neha, { number: returnNumber, lines: [{ id: line!.return_lines.id, restock: false, note: 'Seam open at the yoke' }] })).toMatchObject({ ok: true })

    const before = await getReturnDetail(returnNumber)
    expect(before!.order.fees).toEqual({ delivery: 79_00, cod: 49_00 })
    // What the customer's return form says can still be refunded, for another item of the order.
    const offered = async () => (await asBrowser(order.browser, () => getReturnable(order.number)))!.fees
    expect(await offered()).toEqual(before!.order.fees)
    expect(before!.money.refundable).toBe(827_00)

    // The items' amount is the shirt's; the fees have their own tick, and never swell it.
    const payee = { method: 'upi', upiId: 'meera@okaxis', reference: 'UTR551001' }
    expect(await refundReturn(arjun, { number: returnNumber, amount: '827', ...payee })).toMatchObject({
      ok: false,
      fieldErrors: { amount: 'The maximum refund for this return is ₹699, the value of the items returned for a refund.' },
    })
    expect(await refundReturn(arjun, { number: returnNumber, amount: '699', fees: 'on', ...payee })).toMatchObject({ ok: true })
    expect(await db.select().from(refunds).where(eq(refunds.returnId, ret!.id))).toEqual([expect.objectContaining({ amount: 827_00, deliveryFee: 79_00, codFee: 49_00 })])
    const messages = await sent(order.email, 'return-refunded')
    expect(messages).toHaveLength(1)
    expect(messages[0]!.body).toContain('₹827')
    // Everything taken is back, and the return keeps what its items were worth.
    const after = await getReturnDetail(returnNumber)
    expect(after!.money).toMatchObject({ paid: 827_00, refunded: 827_00, refundable: 0 })
    expect(after!.ret.refundAmount).toBe(699_00)
    expect(after!.order.fees).toEqual({ delivery: 0, cod: 0 })
    expect(await offered()).toEqual(after!.order.fees)
  })

  it('hands over an exchange size at pickup, receives the old one without restocking, and closes the exchange', async () => {
    const bought = await variant('the-pinstripe-shirt', 'Navy pinstripe', 'S')
    const wanted = await variant('the-pinstripe-shirt', 'Navy pinstripe', 'M')
    await setStock(bought.id, 2)
    await setStock(wanted.id, 2)
    const { order, returnNumber } = await returned([{ id: bought.id }], () => ({ resolution: 'exchange', exchangeSize: 'M' }))
    const neha = await actor('assistant')

    // The size sold out before the courier came: nothing changes.
    await setStock(wanted.id, 0)
    const refused = await markPickedUp(neha, { number: returnNumber })
    expect(refused).toMatchObject({ ok: false, message: expect.stringMatching(/^The Pinstripe Shirt in Navy pinstripe, size M is out of stock, so the exchange cannot be completed\./) })
    expect((await db.select().from(returns).where(eq(returns.number, returnNumber)))[0]!.status).toBe('pickup_scheduled')

    await setStock(wanted.id, 2)
    expect(await markPickedUp(neha, { number: returnNumber })).toMatchObject({ ok: true })
    expect(await stockOf(wanted.id)).toBe(1)
    const [exchange] = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, wanted.id), eq(stockMovements.reason, 'exchange')))
    expect(exchange).toMatchObject({ delta: -1, staffId: neha.id })
    expect((await sent(order.email, 'return-picked-up'))[0]!.body).toMatch(/^Your Stitchford exchange RT-\d+ is complete\. We have collected your parcel and delivered size M\./)

    const [line] = await db.select({ id: returnLines.id }).from(returnLines).innerJoin(returns, eq(returns.id, returnLines.returnId)).where(eq(returns.number, returnNumber))
    const stockBefore = await stockOf(bought.id)
    expect(await markReceived(neha, { number: returnNumber, lines: [{ id: line!.id, restock: false, note: 'Pulled thread at the cuff' }] })).toMatchObject({ ok: true })
    expect(await stockOf(bought.id)).toBe(stockBefore)
    expect(await refundReturn(await actor('owner'), { number: returnNumber, amount: '100', method: 'original' })).toMatchObject({ ok: false })
    expect(await markExchanged(neha, { number: returnNumber })).toEqual({ ok: true, message: `Return ${returnNumber} marked as exchanged.` })
    expect((await getReturnDetail(returnNumber))!.lines[0]!.received).toEqual({ quantity: 1, restocked: 0, refusal: null, note: 'Pulled thread at the cuff' })
  })

  it('cancels a return before pickup only, and tells the customer the courier will not call', async () => {
    const { order, returnNumber } = await returned([{ id: (await variant('the-poplin-shirt', 'White', 'L')).id }], () => ({ resolution: 'refund' }))
    expect(await cancelReturn(await actor('assistant'), { number: returnNumber, reason: 'customer' })).toEqual({ ok: false, message: 'Only managers and owners can do this.' })
    expect(await cancelReturn(await actor('manager'), { number: returnNumber, reason: 'customer' })).toMatchObject({ ok: true })
    const [message] = await sent(order.email, 'return-cancelled')
    expect(message!.body).toMatch(/and its pickup have been cancelled at your request\. You can still request a return or exchange until \w+day \d+ \w+\./)

    const second = await returned([{ id: (await variant('the-poplin-shirt', 'White', 'L')).id }], () => ({ resolution: 'refund' }))
    await markPickedUp(await actor('assistant'), { number: second.returnNumber })
    expect(await cancelReturn(await actor('owner'), { number: second.returnNumber, reason: 'customer' })).toEqual({
      ok: false,
      message: `Return ${second.returnNumber} has been picked up, so it can no longer be cancelled.`,
    })
  })

  it('refunds a cash order’s return to the UPI ID the customer gives', async () => {
    const { order, returnNumber } = await returned([{ id: (await variant('the-linen-shirt', 'White', 'M')).id }], () => ({ resolution: 'refund' }), { method: 'cod' })
    const neha = await actor('assistant')
    await markPickedUp(neha, { number: returnNumber })
    const [line] = await db.select({ id: returnLines.id }).from(returnLines).innerJoin(returns, eq(returns.id, returnLines.returnId)).where(eq(returns.number, returnNumber))
    await markReceived(neha, { number: returnNumber, lines: [{ id: line!.id, restock: true }] })
    const priya = await actor('owner')
    expect(await refundReturn(priya, { number: returnNumber, amount: '1199', method: 'original' })).toMatchObject({ ok: false, fieldErrors: { method: expect.any(String) } })
    expect(await refundReturn(priya, { number: returnNumber, amount: '1199', method: 'upi', upiId: 'meera@okaxis', reference: 'UTR998877' })).toMatchObject({ ok: true })
    expect((await sent(order.email, 'return-refunded'))[0]!.body).toContain('to UPI ID me••••@okaxis')
  })
})

/* ───────────────────────── Notes, lists and messages ───────────────────────── */

describe('notes, lists and the outbox', () => {
  it('keeps internal notes on the order, with who wrote them', async () => {
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'XL')).id }])
    const neha = await office('assistant')
    expect(await asBrowser(neha, () => addNoteAction(null, form({ number: order.number, body: '   ' })))).toMatchObject({ ok: false, fieldErrors: { body: 'Enter a note.' } })
    expect(await asBrowser(neha, () => addNoteAction(null, form({ number: order.number, body: 'Gift: the customer asked for no prices in the box.' })))).toEqual({ ok: true, message: 'Note added.' })
    const detail = await getOrderDetail(order.number)
    expect(detail!.notes).toEqual([expect.objectContaining({ body: 'Gift: the customer asked for no prices in the box.', staffName: 'Neha Kulkarni' })])
    expect(detail!.history[0]).toMatchObject({ action: 'order.note_added', label: 'Note added' })
  })

  it('finds orders by number, mobile, name and status, and leaves out checkouts never paid for', async () => {
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'XXL')).id }])
    const digits = order.number.slice(3)
    expect((await listOrders({ q: order.number })).rows.map((r) => r.number)).toEqual([order.number])
    expect((await listOrders({ q: String(Number(digits)) })).rows.map((r) => r.number)).toContain(order.number)
    expect((await listOrders({ q: `${order.mobile.slice(3, 8)} ${order.mobile.slice(8)}` })).rows.map((r) => r.number)).toEqual([order.number])
    expect((await listOrders({ q: 'meera iyer', status: 'confirmed' })).rows.every((r) => r.customer === 'Meera Iyer' && r.status === 'confirmed')).toBe(true)
    // A wildcard is taken literally.
    expect((await listOrders({ q: '%' })).total).toBe(0)

    const browser = newBrowser()
    const nine = await variant('the-poplin-shirt', 'White', 'XXL')
    await setStock(nine.id, nine.stock + 1)
    const abandoned = await asBrowser(browser, async () => {
      await addToBag(nine.id, 1)
      return placeOrder({ mobile: '99001 66666', email: 'abandoned@example.in', whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment: { method: 'card' } })
    })
    if (!abandoned.ok) throw new Error(abandoned.message)
    await db.update(orders).set({ paymentDueBy: sql`now() - interval '1 minute'` }).where(eq(orders.number, abandoned.orderNumber))
    await expireStaleOrders()
    expect((await listOrders({ q: abandoned.orderNumber })).total).toBe(0)
    expect((await listOrders({ q: abandoned.orderNumber, status: 'cancelled' })).total).toBe(1)

    const counts = await orderQueueCounts()
    expect(counts.confirmed).toBeGreaterThan(0)
  })

  it('finds returns by return or order number', async () => {
    const { order, returnNumber } = await returned([{ id: (await variant('the-poplin-shirt', 'White', 'M')).id }], () => ({ resolution: 'refund' }))
    expect((await listReturns({ q: returnNumber })).rows.map((r) => r.number)).toEqual([returnNumber])
    expect((await listReturns({ q: order.number })).rows.map((r) => r.orderNumber)).toEqual([order.number])
    expect((await listReturns({ status: 'pickup_scheduled' })).rows.some((r) => r.number === returnNumber)).toBe(true)
  })

  it('shows staff what customers were sent, never a sign-in code, and a code cannot be found by searching for it', async () => {
    await db.insert(outbox).values({ channel: 'sms', recipient: '+919900188888', template: 'sign-in-code', body: '482913 is your Stitchford sign-in code. It expires in 10 minutes. Do not share it with anyone.' })
    const listed = await listMessages({ q: '99001 88888' })
    expect(listed.rows).toHaveLength(1)
    expect(listed.rows[0]!.body).toBe('•••••• is your Stitchford sign-in code. It expires in 10 minutes. Do not share it with anyone.')
    expect((await listMessages({ q: '482913' })).total).toBe(0)

    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'L')).id }])
    expect((await listMessages({ q: order.number, template: 'order-confirmed' })).rows.map((r) => r.recipient).sort()).toEqual([order.email, order.mobile].sort())
    expect((await messagesAbout(order.number, [order.email, order.mobile])).map((m) => m.template)).toEqual(['order-confirmed', 'order-confirmed'])
  })

  it('shows a customer signed in to their account the new state of their order', async () => {
    // Ananya's order on its way (seeded SF-0396) is delivered from the office.
    const [ananya] = await db.select({ id: orders.userId }).from(orders).where(eq(orders.number, 'SF-0396'))
    await addTrackingEvent(await actor('assistant'), { number: 'SF-0396', kind: 'out_for_delivery' })
    await deliver('SF-0396')
    const { listOrdersForUser } = await import('@/server/orders')
    const mine = await listOrdersForUser(ananya!.id!)
    const sf0396 = mine.find((o) => o.number === 'SF-0396')!
    expect(sf0396.status).toBe('delivered')
    expect(sf0396.shipment!.events.at(-1)).toMatchObject({ label: 'Delivered' })
    // Ananya chose WhatsApp updates at checkout.
    expect((await sent('+919820041873', 'order-delivered'))[0]!.channel).toBe('whatsapp')
    expect((await sent('ananya.rao@gmail.com', 'order-delivered'))[0]!.body).toContain('/account/orders/SF-0396')
  })
})

describe('messages written with the change', () => {
  it('writes a customer message in the transaction of its change, so a change rolled back sends nothing', async () => {
    const recipient = { email: 'rolled.back@example.in', mobile: '+919811100001', whatsapp: false, orderNumber: 'SF-9998' }
    await db
      .transaction(async (tx) => {
        await sendOrderCancelled({ ...recipient, reason: 'customer', refund: null, refunded: 0 }, tx)
        await sendRefundIssued({ ...recipient, amount: 100_00, destination: 'your card ending 1111', expectedBy: 'Monday 2 November', dependsOnBank: true }, tx)
        throw new Error('roll back')
      })
      .catch(() => undefined)
    expect(await db.select().from(outbox).where(eq(outbox.recipient, recipient.email))).toHaveLength(0)
    expect(await db.select().from(outbox).where(eq(outbox.recipient, recipient.mobile))).toHaveLength(0)
  })

  it('sends nothing for a step that is refused, and exactly one message per channel for one that is saved', async () => {
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'L')).id }])
    const neha = await actor('assistant')
    // Not packed yet: shipping is refused and the customer hears nothing.
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: in3Days() })).toMatchObject({ ok: false })
    expect(await sent(order.email, 'order-dispatched')).toHaveLength(0)
    await packAndShip(order.number, nextAwb())
    expect(await sent(order.email, 'order-dispatched')).toHaveLength(1)
    expect(await sent(order.mobile, 'order-dispatched')).toHaveLength(1)
    // Pressed again: refused, and no second message.
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: in3Days() })).toMatchObject({ ok: false })
    expect(await sent(order.email, 'order-dispatched')).toHaveLength(1)
  })
})

describe('actions that change stock', () => {
  it('cancels through the action as a manager', async () => {
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'M')).id }])
    const arjun = await office('manager')
    const result = await asBrowser(arjun, () => cancelOrderAction(null, form({ number: order.number, reason: 'customer' })))
    expect(result).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).status).toBe('cancelled')
  })

  it('ships through the action, reading the form’s fields', async () => {
    const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'XL')).id }])
    const neha = await office('assistant')
    await asBrowser(neha, () => markPackedAction(null, form({ number: order.number })))
    const shipped = await asBrowser(neha, () => shipOrderAction(null, form({ number: order.number, carrier: 'DTDC', awb: nextAwb(), arrives: in3Days() })))
    expect(shipped).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).status).toBe('shipped')
  })
})
