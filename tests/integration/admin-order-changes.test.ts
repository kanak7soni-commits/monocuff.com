import { randomUUID } from 'node:crypto'
import { execSync } from 'node:child_process'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser } from './setup'
import { wordsOf } from './page-words'
import { ItemsSection } from '@/app/(admin)/admin/(office)/orders/[number]/parts'
import { ItemSteps, reachOf } from '@/app/(admin)/admin/(office)/orders/[number]/steps'
import { ChangeItem } from '@/app/(admin)/admin/(office)/returns/[number]/parts'
import { createOrderAction, findCustomerAction, recordCourierPaymentAction, searchItemsAction } from '@/app/actions/admin/orders'
import { auditDetail, istDateTimeValue, istDateValue } from '@/lib/admin-orders'
import { addDays, formatWeekdayDate, istDay } from '@/lib/dates'
import { deliveryOptions } from '@/lib/delivery'
import { formatINR } from '@/lib/money'
import { STAFF_DISCOUNT_LABEL } from '@/lib/office-orders'
import { shopRules } from '@/lib/shop-rules'
import { listActions } from '@/server/admin/audit'
import { signInStaff } from '@/server/admin/auth'
import { cashWithCouriers, listCourierPayments, recordCourierPayment, removeCourierPayment } from '@/server/admin/courier-money'
import { createOrder, findCustomer, replacementStart } from '@/server/admin/new-order'
import { cancelItem, changeItemSize, correctOrder, holdOrder, markPaidAnotherWay, releaseHold, removeOrderNote } from '@/server/admin/order-changes'
import { otherSizes, searchItems } from '@/server/admin/order-items'
import { changeParcel, markReturnedToUs, recordAttempt, removeTrackingUpdate, reportLost, undoDelivered, undoPacked } from '@/server/admin/order-parcels'
import { addOrderNote, addTrackingEvent, cancelOrder, getOrderDetail, listOrders, markDelivered, markPacked, orderQueueCounts, shipOrder } from '@/server/admin/orders'
import type { StaffRole } from '@/server/admin/permissions'
import { issueRefund, payRefund, withdrawRefund, type Actor } from '@/server/admin/refunds'
import { bookReturn, changeReturnItem, changesOffered, closeReturn, getBookable, itemSeen } from '@/server/admin/return-changes'
import { getReturnDetail, markPickedUp, markReceived } from '@/server/admin/returns'
import { addToBag } from '@/server/cart'
import { getCheckoutDefaults } from '@/server/checkout-defaults'
import { db } from '@/server/db/client'
import { orderLines, orders, outbox, payments, productColours, products, rateLimitHits, refunds, shipments, staff, stockMovements, users, variants } from '@/server/db/schema'
import { applyPaymentOutcome, placeOrder } from '@/server/orders'
import { returnsCloseOn } from '@/server/returns'
import { signInAs } from '@/server/session'
import { getSettings } from '@/server/site'
import { moveStock } from '@/server/stock-movements'
import { trackOrder } from '@/server/track'

/*
 * What staff do with orders beyond pack, dispatch and deliver, against a real database: taking an
 * order and sending a replacement, correcting one, taking an item out, a parcel that comes back or is
 * lost, putting a step right, holding, unpaid orders and the couriers' cash. Each is followed through
 * the money, the stock, the history and what the customer is told.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
})

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const MANAGERS_ONLY = 'Only managers and owners can do this.'

async function actor(role: StaffRole = 'manager'): Promise<Actor> {
  const [row] = await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

async function size(slug: string, colour: string, name: string) {
  const [row] = await db
    .select({ id: variants.id, productId: products.id, colourId: productColours.id, price: products.price })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(eq(products.slug, slug), eq(productColours.name, colour), eq(variants.size, name)))
  if (!row) throw new Error(`no ${slug} ${colour} ${name}`)
  return row
}

async function stockOf(id: number): Promise<number> {
  const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, id))
  return row!.stock
}

async function setStock(id: number, stock: number) {
  const now = await stockOf(id)
  if (now !== stock) await db.transaction((tx) => moveStock(tx, { variantId: id, delta: stock - now, reason: stock > now ? 'received' : 'correction', note: 'Test stock' }))
}

/** Every size's stock is what its ledger adds up to. */
async function ledgerAgrees(id: number) {
  const [last] = await db.select().from(stockMovements).where(eq(stockMovements.variantId, id)).orderBy(desc(stockMovements.id)).limit(1)
  expect(last!.stockAfter).toBe(await stockOf(id))
}

let customers = 0
const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }

function contact() {
  const tail = String(20_000 + ++customers)
  return { email: `changes.${tail}@example.in`, mobile: `+9198001${tail}`, typed: `98001 ${tail}` }
}

/** An order placed in the shop by a guest: paid by card, in cash on delivery, or left unpaid. */
async function place(lines: { id: number; quantity?: number }[], how: 'card' | 'cod' | 'unpaid' = 'card') {
  const who = contact()
  for (const line of lines) if ((await stockOf(line.id)) < 6) await setStock(line.id, 6)
  const placed = await asBrowser(newBrowser(), async () => {
    for (const line of lines) {
      const added = await addToBag(line.id, line.quantity ?? 1)
      if (!added.ok) throw new Error(added.message)
    }
    return placeOrder({ mobile: who.typed, email: who.email, whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment: how === 'cod' ? { method: 'cod' } : { method: 'card' } })
  })
  if (!placed.ok) throw new Error(placed.message)
  if (how === 'card') await applyPaymentOutcome(placed.paymentId!, { kind: 'captured', cardLast4: '1111', detail: 'Test card' })
  const order = await orderOf(placed.orderNumber)
  const kept = await linesOf(order.id)
  return { number: order.number, id: order.id, total: order.total, ...who, lines: kept, paymentId: placed.paymentId! }
}

async function orderOf(number: string) {
  const [row] = await db.select().from(orders).where(eq(orders.number, number))
  return row!
}
const linesOf = (orderId: string) => db.select().from(orderLines).where(eq(orderLines.orderId, orderId)).orderBy(orderLines.id)
async function parcelOf(orderId: string) {
  const [row] = await db.select().from(shipments).where(eq(shipments.orderId, orderId))
  return row!
}
const paymentsOf = (orderId: string) => db.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(payments.createdAt)
const refundsOf = (orderId: string) => db.select().from(refunds).where(eq(refunds.orderId, orderId)).orderBy(refunds.createdAt)
const said = async (recipient: string, template: string) => (await db.select().from(outbox).where(and(eq(outbox.recipient, recipient), eq(outbox.template, template))).orderBy(desc(outbox.createdAt))).map((m) => m.body)
const history = async (number: string) => (await listActions({ entity: 'order', entityId: number })).map((a) => a.action)

const inDays = (n: number) => istDateValue(addDays(new Date(), n))
let awbs = 0
const nextAwb = () => `8842${String(3_000_000 + ++awbs)}`

async function dispatch(number: string, awb = nextAwb()) {
  const neha = await actor('assistant')
  if ((await orderOf(number)).status === 'confirmed') expect(await markPacked(neha, { number })).toMatchObject({ ok: true })
  expect(await shipOrder(neha, { number, carrier: 'Delhivery', awb, arrives: inDays(3) })).toMatchObject({ ok: true })
  return awb
}
const deliver = async (number: string, extra: Record<string, string> = {}) => expect(await markDelivered(await actor('assistant'), { number, at: istDateTimeValue(new Date()), ...extra })).toMatchObject({ ok: true })

/** The GST of an order adds up: its lines' and fees', and the split. */
async function addsUp(number: string) {
  const order = await orderOf(number)
  const lines = await linesOf(order.id)
  expect(order.subtotal).toBe(lines.reduce((t, l) => t + l.unitPrice * l.quantity, 0))
  expect(order.discount).toBe(lines.reduce((t, l) => t + l.discount, 0))
  expect(order.total).toBe(order.subtotal - order.discount + order.deliveryFee + order.codFee)
  expect(order.taxTotal).toBe(lines.reduce((t, l) => t + l.tax, 0) + order.deliveryFeeTax + order.codFeeTax)
  expect(order.cgst + order.sgst + order.igst).toBe(order.taxTotal)
  for (const l of lines) expect(l.taxable + l.tax).toBe(l.unitPrice * l.quantity - l.discount)
}

/* ───────────────────────── 1. New order ───────────────────────── */

describe('New order', () => {
  const input = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    source: 'phone',
    lines: [] as { variantId: number; quantity: number }[],
    mobile: '',
    email: '',
    fullName: address.fullName,
    address,
    deliveryMethod: 'standard',
    payment: 'cod',
    expectedTotal: 0,
    ...over,
  })

  it('takes a cash on delivery order by phone: checkout’s total, stock, history and message, and once only', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 6)
    const online = await place([{ id: m.id }], 'cod')
    const who = contact()
    const id = randomUUID()
    const order = input({ id, lines: [{ variantId: m.id, quantity: 1 }], mobile: who.typed, email: who.email, expectedTotal: online.total })
    const arjun = await actor()
    const made = await createOrder(arjun, order)
    if (!made.ok) throw new Error(made.message)
    expect(await createOrder(arjun, order)).toMatchObject({ ok: true, number: made.number })
    const row = await orderOf(made.number!)
    expect(row).toMatchObject({ id, source: 'phone', status: 'confirmed', paymentStatus: 'cash_on_delivery', paymentMethod: 'cod', total: online.total, mobile: who.mobile, igst: row.taxTotal })
    await addsUp(row.number)
    expect(await stockOf(m.id)).toBe(4)
    await ledgerAgrees(m.id)
    expect(await paymentsOf(row.id)).toMatchObject([{ method: 'cod', status: 'created', amount: online.total }])
    expect(await history(row.number)).toEqual(['order.created'])
    expect((await said(who.mobile, 'order-confirmed'))[0]).toContain('ready in cash for the courier')
    expect(await said(who.email, 'order-confirmed')).toHaveLength(1)
    // Found under how it came, and by the online orders not.
    expect((await listOrders({ q: row.number, source: 'phone' })).total).toBe(1)
    expect((await listOrders({ q: row.number, source: 'shop' })).total).toBe(0)
  })

  it('takes an amount off with its reason, waives the fees and records a payment already made', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 5)
    const who = contact()
    const arjun = await actor()
    const order = input({ source: 'whatsapp', lines: [{ variantId: m.id, quantity: 1 }], mobile: who.typed, waiveFees: true, amountOff: '100', payment: 'upi', reference: '4289 bad', expectedTotal: m.price - 10_000 })
    expect(await createOrder(arjun, order)).toMatchObject({ ok: false, fieldErrors: { reference: expect.any(String), discountReason: 'Enter the reason for the discount.' } })
    const made = await createOrder(arjun, { ...order, reference: '428911223344', discountReason: 'Late delivery last time' })
    if (!made.ok) throw new Error(made.message)
    const row = await orderOf(made.number!)
    expect(row).toMatchObject({ source: 'whatsapp', discount: 10_000, discountLabel: STAFF_DISCOUNT_LABEL, discountReason: 'Late delivery last time', deliveryFee: 0, codFee: 0, paymentStatus: 'paid', paymentMethod: 'upi' })
    await addsUp(row.number)
    expect(await paymentsOf(row.id)).toMatchObject([{ provider: 'office', method: 'upi', status: 'captured', providerRef: '428911223344', amount: row.total }])
    const [message] = await said(who.mobile, 'order-confirmed')
    expect(message).toContain('A discount of ₹100 has been applied.')
    expect(message).not.toContain('Late delivery')
    // With nothing left to pay, a cash on delivery order asks for no cash.
    const free = contact()
    const given = await createOrder(arjun, input({ lines: [{ variantId: m.id, quantity: 1 }], mobile: free.typed, email: free.email, waiveFees: true, amountOff: String(m.price / 100), discountReason: 'Goodwill', payment: 'cod', expectedTotal: 0 }))
    if (!given.ok) throw new Error(given.message)
    expect((await orderOf(given.number!)).total).toBe(0)
    for (const recipient of [free.mobile, free.email]) {
      const [confirmed] = await said(recipient, 'order-confirmed')
      expect(confirmed).toContain('The total is ₹0, with free delivery.')
      expect(confirmed).not.toContain('in cash')
    }
    // More off than the items come to is refused beside its field.
    expect(await createOrder(arjun, { ...order, id: randomUUID(), reference: '1', discountReason: 'Goodwill', amountOff: '99999' })).toMatchObject({ ok: false, fieldErrors: { amountOff: expect.stringContaining('Enter that amount or less') } })
  })

  it('without an email address is told of by SMS, and nobody says that its invoice was sent', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 3)
    const who = contact()
    const made = await createOrder(await actor(), input({ lines: [{ variantId: m.id, quantity: 1 }], mobile: who.typed, payment: 'cash', waiveFees: true, expectedTotal: m.price }))
    const number = made.ok ? made.number! : ''
    expect(made).toMatchObject({ ok: true, message: `Order ${number} placed. A message is queued for the customer.` })
    const [neha, awb] = [await actor('assistant'), nextAwb()]
    expect(await markPacked(neha, { number })).toMatchObject({ ok: true })
    expect(await shipOrder(neha, { number, carrier: 'Delhivery', awb, arrives: (await orderOf(number)).estimatedDelivery })).toEqual({
      ok: true,
      message: `Order ${number} marked as dispatched with Delhivery, AWB ${awb}. A message is queued for the customer, with the tracking number and the delivery code.`,
    })
    expect((await said(who.mobile, 'order-dispatched'))[0]).not.toMatch(/invoice/i)
  })

  it('goes past the shop’s limits, never past stock, and shows a price that changed before placing anything', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 7)
    const who = contact()
    const arjun = await actor()
    const lines = [{ variantId: m.id, quantity: 7 }]
    const changed = await createOrder(arjun, input({ lines, mobile: who.typed, payment: 'cash', waiveFees: true, amountOff: '1', discountReason: 'Rounding', expectedTotal: 1 }))
    expect(changed).toMatchObject({ ok: false, message: expect.stringContaining('The total is now ₹'), items: [{ variantId: m.id, stock: 7 }] })
    const expectedTotal = m.price * 7 - 100
    const order = input({ lines, mobile: who.typed, payment: 'cash', waiveFees: true, amountOff: '1', discountReason: 'Rounding', expectedTotal })
    expect(await createOrder(arjun, order)).toMatchObject({ ok: true })
    expect(await stockOf(m.id)).toBe(0)
    await setStock(m.id, 6)
    expect(await createOrder(arjun, { ...order, id: randomUUID() })).toMatchObject({ ok: false, fieldErrors: { lines: expect.stringContaining('Only 6 left') }, items: [{ stock: 6 }] })
    expect(await stockOf(m.id)).toBe(6)
  })

  it('shows a delivery date later than the one staff read out before placing anything', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 4)
    const arjun = await actor()
    const now = new Date()
    const { arrives } = deliveryOptions(address.pin, address.stateCode, now, shopRules(await getSettings())).find((o) => o.method === 'standard')!
    const order = input({ lines: [{ variantId: m.id, quantity: 1 }], mobile: contact().typed, payment: 'cash', waiveFees: true, expectedTotal: m.price })
    // The form was opened before the cut-off or midnight, and the order is placed after it.
    const before = { ...order, expectedArrives: istDay(addDays(arrives, -1)) }
    expect(await createOrder(arjun, before, now)).toMatchObject({ ok: false, message: `The order will now arrive on ${formatWeekdayDate(arrives)}. Check the order, then place it again.` })
    expect(await createOrder(arjun, { ...before, expectedTotal: 1 }, now)).toMatchObject({
      ok: false,
      message: `A price or offer has changed. The total is now ${formatINR(m.price)}. The order will now arrive on ${formatWeekdayDate(arrives)}. Check the order, then place it again.`,
    })
    expect(await stockOf(m.id)).toBe(4)
    // Pressed again, with the date as the form then shows it.
    const made = await createOrder(arjun, { ...order, expectedArrives: istDay(arrives) }, now)
    expect(made).toMatchObject({ ok: true })
    expect((await orderOf(made.ok ? made.number! : '')).estimatedDelivery).toBe(istDay(arrives))
    // A date that has come nearer stops nobody.
    expect(await createOrder(arjun, { ...order, id: randomUUID(), mobile: contact().typed, expectedArrives: istDay(addDays(arrives, 3)) }, now)).toMatchObject({ ok: true })
  })

  it('checks the PIN code and its state, and says every missing detail at once', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 5)
    const arjun = await actor()
    const order = input({ lines: [{ variantId: m.id, quantity: 1 }], mobile: '123', address: { ...address, line1: '', pin: '56' } })
    expect(await createOrder(arjun, order)).toMatchObject({ ok: false, fieldErrors: { mobile: expect.any(String), pin: expect.any(String), line1: expect.any(String) } })
    const who = contact()
    expect(await createOrder(arjun, { ...order, mobile: who.typed, address: { ...address, stateCode: '27' } })).toMatchObject({ ok: false, fieldErrors: { stateCode: 'PIN code 560001 is in Karnataka.' } })
    expect(await stockOf(m.id)).toBe(5)
  })

  it('sells at a stall: handed over at once, paid, with no address, and a receipt', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 5)
    const who = contact()
    const made = await createOrder(await actor(), input({ source: 'stall', handedOver: true, address: {}, fullName: 'Rohan Kapoor', lines: [{ variantId: m.id, quantity: 1 }], mobile: who.typed, email: who.email, payment: 'cash', expectedTotal: m.price }))
    if (!made.ok) throw new Error(made.message)
    const row = await orderOf(made.number!)
    expect(row).toMatchObject({ source: 'stall', status: 'delivered', paymentStatus: 'paid', paymentMethod: 'cash', deliveryFee: 0, total: m.price, igst: 0, shippingAddress: { line1: '', pin: '' } })
    await addsUp(row.number)
    expect((await said(who.mobile, 'stall-receipt'))[0]).toContain('in cash')
    const [receipt] = await said(who.email, 'stall-receipt')
    expect(receipt).toContain('GST tax invoice')
    expect(receipt).toContain('Billed to Rohan Kapoor, Maharashtra. Place of supply: Maharashtra')
    // It is not waiting to be packed, and Track an order says it was handed over.
    expect((await listOrders({ status: 'confirmed', q: row.number })).total).toBe(0)
    expect(await asBrowser(newBrowser(), () => trackOrder(row.number, row.mobile))).toMatchObject({ ok: true, order: { status: 'delivered', deliverTo: null } })
  })

  it('leaves the customer’s next checkout the address and email address of an order before a sale at a stall, which has none', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 5)
    const [who, browser, arjun] = [contact(), newBrowser(), await actor()]
    const [user] = await db.insert(users).values({ mobile: who.mobile }).returning()
    await asBrowser(browser, () => signInAs(user!.id))
    const order = { lines: [{ variantId: m.id, quantity: 1 }], mobile: who.typed, payment: 'cash', waiveFees: true, expectedTotal: m.price }
    expect(await createOrder(arjun, input({ ...order, email: who.email }))).toMatchObject({ ok: true })
    expect(await createOrder(arjun, input({ ...order, source: 'stall', handedOver: true, address: {}, fullName: 'Meera Iyer', email: '' }))).toMatchObject({ ok: true })
    expect(await asBrowser(browser, getCheckoutDefaults)).toMatchObject({ mobile: who.typed, email: who.email, address: { fullName: 'Meera Iyer', line1: '22 Lavelle Road', pin: '560001', stateCode: '29' } })
  })

  it('sends a replacement free of charge: ₹0, from stock, linked to the first order, with no payment or invoice', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const first = await place([{ id: m.id }], 'card')
    const arjun = await actor()
    expect(await createOrder(arjun, input({ source: 'replacement', replaces: 'SF-9999', lines: [{ variantId: m.id, quantity: 1 }], mobile: first.typed, payment: 'cash' }))).toMatchObject({ ok: false, fieldErrors: { replaces: expect.any(String) } })
    const start = await replacementStart(first.number)
    expect(start).toMatchObject({ number: first.number, customer: { fullName: 'Meera Iyer' }, lines: [{ quantity: 1, item: { variantId: m.id } }] })
    const before = await stockOf(m.id)
    const made = await createOrder(arjun, input({ source: 'replacement', replaces: first.number, lines: [{ variantId: m.id, quantity: 1 }], mobile: first.typed, email: first.email, payment: 'cash' }))
    if (!made.ok) throw new Error(made.message)
    const row = await orderOf(made.number!)
    expect(row).toMatchObject({ source: 'replacement', replacesOrderId: first.id, total: 0, taxTotal: 0, subtotal: 0, paymentMethod: null, paymentStatus: 'paid', status: 'confirmed' })
    expect(await stockOf(m.id)).toBe(before - 1)
    expect(await paymentsOf(row.id)).toEqual([])
    expect(await history(first.number)).toContain('order.replacement_sent')
    const [message] = await said(first.mobile, 'replacement-confirmed')
    expect(message).toContain(first.number)
    expect(message).toContain('free of charge')
    const detail = await getOrderDetail(row.number)
    expect(detail?.replaces?.number).toBe(first.number)
    expect((await getOrderDetail(first.number))?.replacements).toMatchObject([{ number: row.number }])
    // Dispatched and delivered as any order, with no invoice in its message.
    await dispatch(row.number)
    expect((await said(first.email, 'order-dispatched'))[0]).not.toContain('Tax invoice')
    await deliver(row.number)
    expect(await cancelOrder(arjun, { number: row.number, reason: 'customer' })).toMatchObject({ ok: false })
  })

  it('begins a replacement with what the customer has of the order now: nothing sent back or on its way, and the new size they were given', async () => {
    const [m, l, linen] = [await size('the-poplin-shirt', 'White', 'M'), await size('the-poplin-shirt', 'White', 'L'), await size('the-linen-shirt', 'White', 'M')]
    for (const { id } of [m, l, linen]) await setStock(id, 6)
    const first = await place([{ id: m.id, quantity: 3 }, { id: linen.id }], 'card')
    await dispatch(first.number)
    await deliver(first.number)
    const starts = async () => (await replacementStart(first.number))!.lines.map((line) => [line.item.variantId, line.quantity])
    expect(await starts()).toEqual([[m.id, 3], [linen.id, 1]])

    const neha = await actor('assistant')
    const [shirts] = await linesOf(first.id)
    const { pickupDates } = (await getBookable(first.number))!
    const booked = await bookReturn(neha, { number: first.number, lines: [{ orderLineId: shirts!.id, quantity: 1, reason: 'Too small', outcome: 'L' }], sentBy: 'pickup', pickupDate: pickupDates[0] })
    if (!booked.ok) throw new Error(booked.message)
    expect(await starts()).toEqual([[m.id, 2], [linen.id, 1]])
    await markPickedUp(neha, { number: booked.returnNumber! })
    expect(await starts()).toEqual([[m.id, 2], [linen.id, 1], [l.id, 1]])
  })

  it('calls the customer who sent a present by their own name in what replaces it, and keeps their address with it', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 5)
    const first = await place([{ id: m.id }], 'card')
    const own = (await orderOf(first.number)).shippingAddress
    const friend = { ...own, fullName: 'Rohan Shah', line1: '4 Hill Road' }
    await db.update(orders).set({ shippingAddress: friend, billingAddress: own }).where(eq(orders.id, first.id))
    const made = await createOrder(await actor(), input({ source: 'replacement', replaces: first.number, fullName: friend.fullName, lines: [{ variantId: m.id, quantity: 1 }], mobile: first.typed, email: first.email, payment: 'cash' }))
    if (!made.ok) throw new Error(made.message)
    const row = await orderOf(made.number!)
    expect(row).toMatchObject({ shippingAddress: { fullName: 'Rohan Shah' }, billingAddress: { fullName: own.fullName, line1: own.line1 } })
    expect((await said(first.email, 'replacement-confirmed'))[0]).toContain(own.fullName.split(' ')[0])
    expect((await said(first.email, 'replacement-confirmed'))[0]).not.toMatch(/^(Hello|Dear|Hi) Rohan/m)
  })

  it('takes back what was sold at a stall: with no address, the customer sends it, or gives one for a pickup or a new size', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    await setStock(m.id, 5)
    await setStock((await size('the-poplin-shirt', 'White', 'L')).id, 5)
    const who = contact()
    const neha = await actor('assistant')
    const made = await createOrder(await actor(), input({ source: 'stall', handedOver: true, address: {}, fullName: 'Rohan Kapoor', lines: [{ variantId: m.id, quantity: 2 }], mobile: who.typed, email: '', payment: 'cash', expectedTotal: 2 * m.price }))
    if (!made.ok) throw new Error(made.message)
    const [line] = await linesOf((await orderOf(made.number!)).id)
    const page = (await getBookable(made.number!))!
    expect(page.order).toMatchObject({ customer: 'Rohan Kapoor', city: '', hasAddress: false, replaces: null })
    const one = { orderLineId: line!.id, quantity: 1, reason: 'Too small' }
    const sent = await bookReturn(neha, { number: made.number, lines: [{ ...one, outcome: 'refund' }], sentBy: 'customer' })
    if (!sent.ok) throw new Error(sent.message)
    expect((await getReturnDetail(sent.returnNumber!))!.ret).toMatchObject({ sentBy: 'customer', pickupAddress: { fullName: 'Rohan Kapoor', line1: '' } })
    // A new size needs somewhere to go, checked as a delivery address is.
    const exchange = { number: made.number, lines: [{ ...one, outcome: 'L' }], sentBy: 'customer' }
    expect(await bookReturn(neha, exchange)).toMatchObject({ ok: false, fieldErrors: { line1: expect.any(String), pin: expect.any(String), city: expect.any(String), stateCode: 'Choose a state.' } })
    expect(await bookReturn(neha, { ...exchange, ...address, stateCode: '27' })).toMatchObject({ ok: false, fieldErrors: { stateCode: 'PIN code 560001 is in Karnataka.' } })
    const booked = await bookReturn(neha, { ...exchange, ...address, fullName: 'Rohan Kapoor' })
    if (!booked.ok) throw new Error(booked.message)
    expect((await getReturnDetail(booked.returnNumber!))!.ret).toMatchObject({ exchangeAt: 'after', pickupAddress: { fullName: 'Rohan Kapoor', line1: '22 Lavelle Road', stateName: 'Karnataka', mobile: who.mobile } })
    // With no email address on the order, the message goes by SMS alone.
    expect(await said(who.mobile, 'return-scheduled')).toHaveLength(2)
    expect(await said('', 'return-scheduled')).toEqual([])
  })

  it('asks for the address, too, when the item of such a return is changed to an exchange: no new size is promised without one', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    for (const name of ['M', 'L']) await setStock((await size('the-poplin-shirt', 'White', name)).id, 5)
    const who = contact()
    const neha = await actor('assistant')
    const made = await createOrder(await actor(), input({ source: 'stall', handedOver: true, address: {}, fullName: 'Rohan Kapoor', lines: [{ variantId: m.id, quantity: 1 }], mobile: who.typed, email: who.email, payment: 'cash', expectedTotal: m.price }))
    if (!made.ok) throw new Error(made.message)
    const [line] = await linesOf((await orderOf(made.number!)).id)
    const booked = await bookReturn(neha, { number: made.number, lines: [{ orderLineId: line!.id, quantity: 1, reason: 'Too small', outcome: 'refund' }], sentBy: 'customer' })
    if (!booked.ok) throw new Error(booked.message)
    const number = booked.returnNumber!
    const detail = async () => (await getReturnDetail(number))!
    const change = { number, lineId: (await detail()).lines[0]!.id, outcome: 'L' }
    /** Change outcome as staff read it now: its words, and the labels of its fields. */
    const dialog = async () => {
      const [found, settings] = [await detail(), await getSettings()]
      const [item] = found.lines
      return wordsOf(ChangeItem({ line: item!, options: (await changesOffered(found, 'assistant', settings.policies)).get(item!.id)!, detail: found, settings })).split('\n')
    }
    const place = ['Name', 'Mobile number', 'Flat or house number and building', 'Street, area or locality', 'Landmark', 'City', 'PIN code', 'This order was handed over at a stall, so it has no address. Enter the delivery address for the new size.']
    expect(await dialog()).toEqual(expect.arrayContaining(place))
    const opened = itemSeen((await detail()).ret, { exchangeSize: null })
    const to = { fullName: 'Rohan Kapoor', mobile: who.typed, line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', pin: '560001' }

    // Every field left blank is named at once.
    expect(await changeReturnItem(neha, { ...change, fullName: '', mobile: '', line1: '', line2: '', landmark: '', city: '', pin: '' })).toEqual({
      ok: false,
      message: 'Please check the details.',
      fieldErrors: {
        fullName: 'Enter the full name.',
        mobile: 'Enter a 10-digit mobile number, for example 98200 41873.',
        line1: 'Enter the flat or house number and building.',
        line2: 'Enter the street, area or locality.',
        city: 'Enter the city.',
        pin: 'Enter a 6-digit PIN code, for example 400050.',
      },
    })
    expect(await changeReturnItem(neha, { ...change, ...to, line1: '' })).toEqual({ ok: false, message: 'Please check the details.', fieldErrors: { line1: 'Enter the flat or house number and building.' } })
    expect(await changeReturnItem(neha, { ...change, ...to, pin: '999999' })).toMatchObject({ ok: false, fieldErrors: { pin: 'This PIN code could not be found. Check it and try again.' } })
    expect(await detail()).toMatchObject({ ret: { pickupAddress: { line1: '' } }, lines: [{ exchangeSize: null }] })
    expect(await said(who.email, 'return-changed')).toEqual([])

    expect(await changeReturnItem(neha, { ...change, ...to })).toMatchObject({ ok: true, message: expect.stringMatching(/^Item changed to an exchange for size L\./) })
    expect(await detail()).toMatchObject({ ret: { exchangeAt: 'after', pickupAddress: { ...to, mobile: who.mobile, landmark: null, stateCode: '29', stateName: 'Karnataka' } }, lines: [{ exchangeSize: 'L' }] })
    expect((await said(who.email, 'return-changed'))[0]).toContain('The Poplin Shirt in White, size M, will be exchanged for size L.')
    // With an address on it, the return is changed again without one, and a dialog opened before that does not replace it.
    for (const words of place) expect(await dialog()).not.toContain(words)
    expect(await changeReturnItem(neha, { ...change, outcome: 'refund' })).toMatchObject({ ok: true })
    expect(await changeReturnItem(neha, { ...change, ...to, line1: '9 Hill Road', seen: opened })).toMatchObject({ ok: false, conflict: true })
    expect((await detail()).ret.pickupAddress).toMatchObject({ line1: '22 Lavelle Road' })
  })

  it('takes back a replacement with nothing to refund on it: the refund is issued on the first order', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const first = await place([{ id: m.id }], 'card')
    const arjun = await actor()
    const made = await createOrder(arjun, input({ source: 'replacement', replaces: first.number, lines: [{ variantId: m.id, quantity: 1 }], mobile: first.typed, email: first.email, payment: 'cash' }))
    if (!made.ok) throw new Error(made.message)
    await dispatch(made.number!)
    await deliver(made.number!)
    const [line] = await linesOf((await orderOf(made.number!)).id)
    expect((await getBookable(made.number!))!.order).toMatchObject({ hasAddress: true, replaces: first.number })
    const booked = await bookReturn(arjun, { number: made.number, lines: [{ orderLineId: line!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'customer' })
    if (!booked.ok) throw new Error(booked.message)
    const number = booked.returnNumber!
    const detail = (await getReturnDetail(number))!
    expect(detail).toMatchObject({ ret: { refundAmount: 0 }, order: { replaces: first.number } })
    expect(await markReceived(arjun, { number, lines: detail.lines.map((l) => ({ id: l.id, restock: true })) })).toMatchObject({ ok: true })
    expect(await issueRefund(arjun, { number: first.number, amount: String(first.total / 100), reason: 'other', note: `Return ${number}`, method: 'original' })).toMatchObject({ ok: true })
    expect(await closeReturn(arjun, { number, reason: 'refunded' })).toMatchObject({ ok: true })
    expect((await getReturnDetail(number))!.ret.status).toBe('closed')
  })

  it('finds a customer by mobile and items by name, colour or SKU, for managers and owners only', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const before = await place([{ id: m.id }], 'cod')
    const arjun = await actor()
    expect(await findCustomer(arjun, before.typed)).toMatchObject({ ok: true, customer: { hasAccount: false, orders: 1, name: 'Meera Iyer', email: before.email, address: { pin: '560001' } } })
    expect(await findCustomer(arjun, '90000 00001')).toEqual({ ok: true, customer: null })
    // Placed with the email address of somebody who has an account: that account gets the order, and nobody their name or address.
    const [ananya] = await db.select().from(users).where(eq(users.email, 'ananya.rao@gmail.com'))
    await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, ananya!.id))
    await db.update(orders).set({ email: ananya!.email! }).where(eq(orders.id, before.id))
    expect(await findCustomer(arjun, before.typed)).toMatchObject({ ok: true, customer: { hasAccount: true, orders: 1, name: 'Meera Iyer', email: ananya!.email, address: { pin: '560001', line1: address.line1 } } })
    expect(await findCustomer(arjun, ananya!.mobile)).toMatchObject({ ok: true, customer: { hasAccount: true, name: ananya!.name } })
    // Once their personal data is erased, the order is nobody's.
    await db.update(orders).set({ customerErasedAt: new Date() }).where(eq(orders.id, before.id))
    expect(await findCustomer(arjun, before.typed)).toEqual({ ok: true, customer: null })
    await db.update(orders).set({ customerErasedAt: null, email: before.email }).where(eq(orders.id, before.id))
    await db.update(users).set({ emailVerifiedAt: ananya!.emailVerifiedAt }).where(eq(users.id, ananya!.id))
    const { items: found, more } = await searchItems('poplin white')
    expect(found.some((i) => i.variantId === m.id)).toBe(true)
    expect(found.every((i) => i.sellable)).toBe(true)
    expect(more).toBe(false)
    // It says so when it leaves some out: every colour of the shop has the word "shirt".
    const colours = (items: { productId: number; colourId: number }[]) => new Set(items.map((i) => `${i.productId}:${i.colourId}`)).size
    const many = await searchItems('shirt')
    expect([colours(many.items), many.more]).toEqual([8, true])
    const all = await searchItems('shirt', 500)
    expect(all.more).toBe(false)
    expect((await searchItems('shirt', colours(all.items))).more).toBe(false)
    expect(await createOrder(await actor('assistant'), {})).toEqual({ ok: false, message: MANAGERS_ONLY })
    // The actions ask who is signed in.
    expect(await searchItemsAction('poplin')).toMatchObject({ ok: false })
    expect(await findCustomerAction(before.typed)).toMatchObject({ ok: false })
    expect(await createOrderAction(null, new FormData())).toMatchObject({ ok: false })
    const browser = newBrowser()
    await asBrowser(browser, () => signInStaff(EMAIL.manager, 'stitchford-office-2026'))
    const answer = await asBrowser(browser, () => findCustomerAction(before.typed))
    expect(answer).toMatchObject({ ok: true, place: { stateCode: '29' } })
  })
})

/* ───────────────────────── 2. Edit details ───────────────────────── */

describe('correcting an order before it is dispatched', () => {
  const details = (order: { number: string; typed: string; email: string }, over: Record<string, string> = {}) => ({ number: order.number, ...address, mobile: order.typed, email: order.email, billingName: '', gstin: '', arrives: inDays(6), ...over })

  it('changes the address to another state: the GST splits again, the total stays, and History keeps the old value', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'cod')
    const was = await orderOf(order.number)
    expect(was.igst).toBe(was.taxTotal)
    const mumbai = { pin: '400050', line1: 'Flat 402, Sea Breeze Apartments', line2: 'Turner Road, Bandra West', city: 'Mumbai', stateCode: '27' }
    expect(await correctOrder(await actor(), details(order, { ...mumbai, stateCode: '29' }))).toMatchObject({ ok: false, fieldErrors: { stateCode: expect.any(String) } })
    const saved = await correctOrder(await actor(), details(order, { ...mumbai, billingName: 'Iyer Textiles', gstin: '27ABCDE1234F1Z5', tell: 'on' }))
    expect(saved).toMatchObject({ ok: true })
    const row = await orderOf(order.number)
    expect(row).toMatchObject({ igst: 0, total: was.total, taxTotal: was.taxTotal, placeOfSupply: '27', gstin: '27ABCDE1234F1Z5', billingAddress: { fullName: 'Iyer Textiles' }, shippingAddress: { city: 'Mumbai' } })
    expect(row.cgst + row.sgst).toBe(row.taxTotal)
    const [entry] = await listActions({ entity: 'order', entityId: order.number })
    expect(JSON.stringify(entry)).toContain('22 Lavelle Road')
    expect((await said(order.mobile, 'order-updated'))[0]).toContain('Turner Road')
  })

  it('tells the customer only when asked, refuses an assistant, and stops at dispatch', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'card')
    expect(await correctOrder(await actor('assistant'), details(order))).toEqual({ ok: false, message: MANAGERS_ONLY })
    expect(await correctOrder(await actor(), details(order, { fullName: 'Meera R. Iyer' }))).toMatchObject({ ok: true })
    expect(await said(order.mobile, 'order-updated')).toEqual([])
    await dispatch(order.number)
    expect(await correctOrder(await actor(), details(order, { fullName: 'Meera Iyer' }))).toMatchObject({ ok: false, message: expect.stringContaining('can no longer be changed') })
  })
})

/* ───────────────────────── 3. Items before dispatch ───────────────────────── */

describe('changing the items of an order before it is dispatched', () => {
  it('cancels one of two under an offer: what stays keeps its share, and what was paid for the item is refunded', async () => {
    const m = await size('the-linen-shirt', 'White', 'M')
    const l = await size('the-linen-shirt', 'White', 'L')
    const order = await place([{ id: m.id }, { id: l.id }], 'card')
    const was = await orderOf(order.number)
    expect(was.discount).toBeGreaterThan(0)
    const line = order.lines.find((x) => x.variantId === m.id)!
    const other = order.lines.find((x) => x.variantId === l.id)!
    const stock = await stockOf(m.id)
    expect(await cancelItem(await actor('assistant'), { number: order.number, line: line.id, quantity: '1', reason: 'customer' })).toEqual({ ok: false, message: MANAGERS_ONLY })
    const done = await cancelItem(await actor(), { number: order.number, line: line.id, quantity: '1', reason: 'customer', restock: 'on' })
    expect(done).toMatchObject({ ok: true })
    const row = await orderOf(order.number)
    const paid = line.unitPrice - line.discount
    expect(row).toMatchObject({ discount: other.discount, total: was.total - paid })
    await addsUp(order.number)
    expect(await stockOf(m.id)).toBe(stock + 1)
    await ledgerAgrees(m.id)
    expect(await refundsOf(order.id)).toMatchObject([{ status: 'pending', amount: paid, reason: 'items_cancelled' }])
    expect((await said(order.mobile, 'order-items-changed'))[0]).toContain('at your request')
    // The last item is the order itself.
    expect(await cancelItem(await actor(), { number: order.number, line: other.id, quantity: '1', reason: 'customer' })).toMatchObject({ ok: false, message: expect.stringContaining('Cancel the order instead') })
    // Cancelling the rest refunds the rest, never more than was paid.
    expect(await cancelOrder(await actor(), { number: order.number, reason: 'customer' })).toMatchObject({ ok: true })
    expect((await refundsOf(order.id)).reduce((t, r) => t + r.amount, 0)).toBe(was.total)
  })

  it('lowers the cash to collect, and puts a packed order back in To pack', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const order = await place([{ id: m.id, quantity: 3 }], 'cod')
    await markPacked(await actor('assistant'), { number: order.number })
    const stock = await stockOf(m.id)
    expect(await cancelItem(await actor(), { number: order.number, line: order.lines[0]!.id, quantity: '1', reason: 'unavailable' })).toMatchObject({ ok: true })
    const row = await orderOf(order.number)
    expect(row.status).toBe('confirmed')
    expect(row.total).toBeLessThan(order.total)
    await addsUp(order.number)
    expect(await paymentsOf(order.id)).toMatchObject([{ amount: row.total, status: 'created' }])
    expect(await refundsOf(order.id)).toEqual([])
    expect(await stockOf(m.id)).toBe(stock)
    // One of three: the customer is told how many.
    expect((await said(order.mobile, 'order-items-changed'))[0]).toContain('We are sorry, but we have had to cancel the Poplin Shirt in White, size M (quantity 1 of 3), as it is no longer available.')
    // On the day of delivery the customer keeps the new total ready.
    await dispatch(order.number)
    expect(await addTrackingEvent(await actor('assistant'), { number: order.number, kind: 'out_for_delivery', at: istDateTimeValue(new Date()) })).toMatchObject({ ok: true })
    const [message] = await said(order.mobile, 'out-for-delivery')
    expect(message).toContain(`Please keep ${formatINR(row.total)} ready in cash for the courier.`)
    expect(message).not.toContain(formatINR(order.total))
  })

  it('changes a size at the price charged, taking one from stock and returning the other', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const xl = await size('the-poplin-shirt', 'White', 'XL')
    await setStock(xl.id, 1)
    const order = await place([{ id: m.id, quantity: 2 }], 'card')
    expect((await otherSizes(m)).some((s) => s.variantId === xl.id)).toBe(true)
    const stock = await stockOf(m.id)
    const change = { number: order.number, line: order.lines[0]!.id, variant: String(xl.id), restock: 'on' }
    expect(await changeItemSize(await actor(), { ...change, quantity: '2' })).toMatchObject({ ok: false, fieldErrors: { variant: 'Only 1 left in size XL.' } })
    expect(await stockOf(m.id)).toBe(stock)
    expect(await changeItemSize(await actor(), { ...change, quantity: '1' })).toMatchObject({ ok: true, message: expect.stringMatching(/^Size M changed to size XL for 1 of 2\. /) })
    const row = await orderOf(order.number)
    expect(row.total).toBe(order.total)
    await addsUp(order.number)
    expect((await linesOf(order.id)).map((l) => [l.size, l.quantity])).toEqual([['M', 1], ['XL', 1]])
    expect(await stockOf(m.id)).toBe(stock + 1)
    expect(await stockOf(xl.id)).toBe(0)
    expect(await refundsOf(order.id)).toEqual([])
    expect((await said(order.mobile, 'order-items-changed'))[0]).toContain('You will now receive the Poplin Shirt in White in size XL instead of size M (quantity 1 of 2).')
    // The rest of them, and a line of one, need no such words.
    await setStock(xl.id, 1)
    expect(await changeItemSize(await actor(), { ...change, quantity: '1' })).toMatchObject({ ok: true, message: expect.stringMatching(/^Size M changed to size XL\. /) })
    expect((await said(order.mobile, 'order-items-changed'))[0]).toContain('in size XL instead of size M.')
    // Another product's size is not a change of size.
    const foreign = await size('the-oxford-shirt', 'White', 'M').catch(() => null)
    if (foreign) expect(await changeItemSize(await actor(), { ...change, variant: String(foreign.id), quantity: '1' })).toMatchObject({ ok: false })
  })

  it('is no longer offered once a credit note stands against its invoice, and the page says why', async () => {
    const [m, l, linen] = [await size('the-poplin-shirt', 'White', 'M'), await size('the-poplin-shirt', 'White', 'L'), await size('the-linen-shirt', 'White', 'M')]
    await setStock(l.id, 3)
    const arjun = await actor()
    /** The items on the order's page: the words of the steps in each row, and what is said below them. */
    const items = async (number: string, role: StaffRole = 'manager') => {
      const detail = (await getOrderDetail(number))!
      const [reach, sizes] = [await reachOf(detail.order), await otherSizes(m)]
      return {
        steps: detail.lines.filter((line) => line.variantId === m.id).map((line) => wordsOf(ItemSteps({ detail, line, sizes, role, reach }))),
        why: /A credit note.*/.exec(wordsOf(await ItemsSection({ detail, role })))?.[0] ?? null,
      }
    }
    const goodwill = (number: string) => issueRefund(arjun, { number, amount: '100', reason: 'goodwill', method: 'original' })
    const OFFERED = { steps: [expect.stringMatching(/^Change size\n[^]*What was paid for the item, after its share of the discount, is then due as a refund\./)], why: null }
    const SETTLED = { steps: [''], why: 'A credit note has been issued for this order, so its items can no longer be changed. To change them, cancel the order and place a new one.' }

    const order = await place([{ id: m.id }, { id: linen.id }], 'card')
    expect(await items(order.number)).toEqual(OFFERED)
    // Refunded before it has an invoice there is nothing to credit; packed, it has both.
    expect(await goodwill(order.number)).toMatchObject({ ok: true })
    expect(await items(order.number)).toEqual(OFFERED)
    expect(await markPacked(arjun, { number: order.number })).toMatchObject({ ok: true })
    expect(await items(order.number)).toEqual(SETTLED)
    // An assistant is offered no such step, so is told of none.
    expect(await items(order.number, 'assistant')).toEqual({ steps: [''], why: null })

    // Refunded once it is packed; the invoice stays with it in To pack.
    const later = await place([{ id: m.id }, { id: linen.id }], 'card')
    expect(await markPacked(arjun, { number: later.number })).toMatchObject({ ok: true })
    expect(await items(later.number)).toEqual(OFFERED)
    expect(await goodwill(later.number)).toMatchObject({ ok: true })
    expect(await items(later.number)).toEqual(SETTLED)
    expect(await undoPacked(arjun, { number: later.number, reason: 'Packed too early' })).toMatchObject({ ok: true })
    expect(await items(later.number)).toEqual(SETTLED)

    // From a page opened before the refund, both steps are refused with the same reason, and nothing has moved.
    const [stock, lines, total] = [[await stockOf(m.id), await stockOf(l.id)], await linesOf(later.id), (await orderOf(later.number)).total]
    const step = { number: later.number, line: lines.find((x) => x.variantId === m.id)!.id, quantity: '1', restock: 'on' }
    const refused = { ok: false, message: `A credit note has been issued for order ${later.number}, so its items can no longer be changed. Cancel the order and place a new one.` }
    expect(await cancelItem(arjun, { ...step, reason: 'customer' })).toEqual(refused)
    expect(await changeItemSize(arjun, { ...step, variant: String(l.id) })).toEqual(refused)
    expect([[await stockOf(m.id), await stockOf(l.id)], await linesOf(later.id), (await orderOf(later.number)).total]).toEqual([stock, lines, total])
    // Cancelled, as it says, it refunds the rest.
    expect(await cancelOrder(arjun, { number: later.number, reason: 'customer' })).toMatchObject({ ok: true, refund: total - 100_00 })

    // Dispatched, no item of an order can be changed: nothing is said of the credit note.
    await dispatch(order.number)
    expect(await items(order.number)).toEqual({ steps: [''], why: null })
  })
})

/* ───────────────────────── 4. After dispatch ───────────────────────── */

describe('a parcel that does not arrive', () => {
  it('records the attempt, comes back and is sent again with a new AWB', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const order = await place([{ id: m.id }], 'card')
    const first = await dispatch(order.number)
    const neha = await actor('assistant')
    expect(await recordAttempt(neha, { number: order.number, reason: 'no_one', next: 'again', arrives: inDays(4) })).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).estimatedDelivery).toBe(inDays(4))
    const track = await asBrowser(newBrowser(), () => trackOrder(order.number, order.mobile))
    expect(track.ok && track.order.events.map((e) => e.label)).toContain('Delivery attempted: no one was available to receive the parcel')
    expect(await recordAttempt(neha, { number: order.number, reason: 'refused', next: 'back' })).toMatchObject({ ok: true })
    expect((await listOrders({ view: 'coming_back', q: order.number })).total).toBe(1)
    const stock = await stockOf(m.id)
    expect(await markReturnedToUs(neha, { number: order.number })).toMatchObject({ ok: true })
    expect(await orderOf(order.number)).toMatchObject({ status: 'packed' })
    expect(await stockOf(m.id)).toBe(stock)
    expect((await listOrders({ status: 'packed', q: order.number })).total).toBe(0)
    const second = await dispatch(order.number)
    const parcel = await parcelOf(order.id)
    expect(parcel).toMatchObject({ awb: second, state: 'with_courier' })
    expect(parcel.earlier).toMatchObject([{ awb: first }])
    await deliver(order.number)
    expect(await history(order.number)).toEqual(expect.arrayContaining(['order.delivery_attempted', 'order.returned_to_us', 'order.delivered']))
  })

  it('closes a returned prepaid order with a refund and the chosen items in stock, and a cash on delivery one unpaid', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const prepaid = await place([{ id: m.id }], 'card')
    const cod = await place([{ id: m.id }], 'cod')
    for (const order of [prepaid, cod]) {
      await dispatch(order.number)
      await recordAttempt(await actor('assistant'), { number: order.number, reason: 'refused', next: 'back' })
      await markReturnedToUs(await actor('assistant'), { number: order.number })
    }
    const stock = await stockOf(m.id)
    expect(await cancelOrder(await actor(), { number: prepaid.number, reason: 'undelivered', [`restock-${prepaid.lines[0]!.id}`]: 'on', restock: String(prepaid.lines[0]!.id) })).toMatchObject({ ok: true, refund: prepaid.total })
    expect(await cancelOrder(await actor(), { number: cod.number, reason: 'undelivered', restock: '' })).toMatchObject({ ok: true, refund: 0 })
    expect(await stockOf(m.id)).toBe(stock + 1)
    expect((await orderOf(cod.number)).status).toBe('cancelled')
    expect(await refundsOf(cod.id)).toEqual([])
    expect((await paymentsOf(cod.id))[0]).toMatchObject({ status: 'cancelled' })
  })

  it('sends a lost parcel’s items again from stock, or refunds it with nothing in stock', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const again = await place([{ id: m.id }], 'card')
    const refunded = await place([{ id: m.id }], 'card')
    await dispatch(again.number)
    await dispatch(refunded.number)
    expect(await reportLost(await actor('assistant'), { number: again.number, next: 'refund' })).toEqual({ ok: false, message: MANAGERS_ONLY })
    const stock = await stockOf(m.id)
    expect(await reportLost(await actor(), { number: again.number, next: 'again', arrives: inDays(5) })).toMatchObject({ ok: true })
    expect(await orderOf(again.number)).toMatchObject({ status: 'confirmed', total: again.total, paymentStatus: 'paid' })
    expect(await stockOf(m.id)).toBe(stock - 1)
    await dispatch(again.number)
    expect(await reportLost(await actor(), { number: refunded.number, next: 'refund' })).toMatchObject({ ok: true, refund: refunded.total })
    expect(await orderOf(refunded.number)).toMatchObject({ status: 'cancelled' })
    expect(await stockOf(m.id)).toBe(stock - 1)
    await ledgerAgrees(m.id)
  })
})

/* ───────────────────────── 5. Undo and correct ───────────────────────── */

describe('putting a step right', () => {
  it('unpacks, changes the AWB, removes the latest update and undoes Delivered, each with its reason in History', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'cod')
    const neha = await actor('assistant')
    await markPacked(neha, { number: order.number })
    expect(await undoPacked(neha, { number: order.number, reason: '' })).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(String) } })
    expect(await undoPacked(neha, { number: order.number, reason: 'Wrong size packed' })).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).status).toBe('confirmed')
    await dispatch(order.number)
    const awb = nextAwb()
    expect(await changeParcel(neha, { number: order.number, carrier: 'Delhivery', awb, reason: 'Label misread', tell: 'on' })).toMatchObject({ ok: true })
    expect((await said(order.mobile, 'parcel-changed'))[0]).toContain(awb)
    await addTrackingEvent(neha, { number: order.number, kind: 'out_for_delivery', place: 'Bengaluru' })
    const last = (await parcelOf(order.id)).events.at(-1)!
    expect(await removeTrackingUpdate(neha, { number: order.number, at: last.at, label: 'In transit', reason: 'Wrong order' })).toMatchObject({ ok: false })
    expect(await removeTrackingUpdate(neha, { number: order.number, at: last.at, label: last.label, reason: 'Wrong order' })).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).status).toBe('shipped')

    await deliver(order.number, { collectedAs: 'cash', collected: String(order.total / 100) })
    expect(await orderOf(order.number)).toMatchObject({ status: 'delivered', paymentStatus: 'paid' })
    expect(await undoDelivered(neha, { number: order.number, reason: 'Wrong order' })).toEqual({ ok: false, message: MANAGERS_ONLY })
    expect(await undoDelivered(await actor(), { number: order.number, reason: 'Wrong order' }, addDays(new Date(), 2))).toMatchObject({ ok: false, message: expect.stringContaining('more than a day ago') })
    expect(await undoDelivered(await actor(), { number: order.number, reason: 'Wrong order' })).toMatchObject({ ok: true })
    expect(await orderOf(order.number)).toMatchObject({ status: 'shipped', paymentStatus: 'cash_on_delivery' })
    expect((await paymentsOf(order.id))[0]).toMatchObject({ status: 'created', collectedAs: null })
    expect(await history(order.number)).toEqual(expect.arrayContaining(['order.unpacked', 'order.parcel_changed', 'order.tracking_removed', 'order.delivery_undone']))
  })

  it('says once that the GST invoice was issued, however often the order is packed', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'card')
    const neha = await actor('assistant')
    const packed = async () => (await listActions({ entity: 'order', entityId: order.number })).filter((a) => a.action === 'order.packed').map((a) => auditDetail(a.action, a.detail)).reverse()
    await markPacked(neha, { number: order.number })
    const { invoiceNumber } = await orderOf(order.number)
    const issued = `GST invoice ${invoiceNumber} issued.`
    expect(await packed()).toEqual([issued])
    // Packed again after it was moved back, and once more after its parcel was lost: the invoice is the one it has.
    expect(await undoPacked(neha, { number: order.number, reason: 'Wrong size packed' })).toMatchObject({ ok: true })
    await dispatch(order.number)
    expect(await reportLost(await actor(), { number: order.number, next: 'again', arrives: inDays(5) })).toMatchObject({ ok: true })
    await dispatch(order.number)
    expect(await packed()).toEqual([issued, null, null])
    expect(await orderOf(order.number)).toMatchObject({ invoiceNumber })
  })

  it('keeps when the courier collected the parcel', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'card')
    const neha = await actor('assistant')
    const packed = new Date()
    // Placed two days ago; packing and dispatch are marked together, after the courier has left.
    await db.update(orders).set({ placedAt: addDays(packed, -2), createdAt: addDays(packed, -2) }).where(eq(orders.id, order.id))
    await markPacked(neha, { number: order.number })
    const at = istDateTimeValue(new Date(packed.getTime() - 2 * 3_600_000))
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: inDays(3), collectedAt: istDateTimeValue(addDays(packed, 1)) })).toMatchObject({ ok: false, fieldErrors: { collectedAt: expect.any(String) } })
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: inDays(3), collectedAt: at })).toMatchObject({ ok: true })
    const scan = (await parcelOf(order.id)).events.find((e) => e.label.startsWith('Dispatched'))!
    expect(istDateTimeValue(new Date(scan.at))).toBe(at)
  })

  it('names the new courier in the tracking, also of a parcel sent when it still read “Shipped with”', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'card')
    await dispatch(order.number)
    const before = (await parcelOf(order.id)).events.map((e) => (e.label === 'Dispatched with Delhivery' ? { ...e, label: 'Shipped with Delhivery' } : e))
    await db.update(shipments).set({ events: before }).where(eq(shipments.orderId, order.id))
    expect(await changeParcel(await actor('assistant'), { number: order.number, carrier: 'Blue Dart', awb: nextAwb(), reason: 'Label misread' })).toMatchObject({ ok: true })
    expect((await parcelOf(order.id)).events.map((e) => e.label)).toEqual(['Packed', 'Dispatched with Blue Dart'])
  })

  it('withdraws a refund that waits, or pays it to a UPI ID instead', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const order = await place([{ id: m.id, quantity: 3 }], 'card')
    const arjun = await actor()
    await cancelItem(arjun, { number: order.number, line: order.lines[0]!.id, quantity: '1', reason: 'other' })
    const [one] = await refundsOf(order.id)
    expect(await withdrawRefund(arjun, { refundId: one!.id, reason: 'Paid in cash at the shop' })).toMatchObject({ ok: true })
    expect(await refundsOf(order.id)).toHaveLength(0)
    await cancelItem(arjun, { number: order.number, line: order.lines[0]!.id, quantity: '1', reason: 'other' })
    const [two] = await refundsOf(order.id)
    expect(await payRefund(arjun, { refundId: two!.id, method: 'upi', upiId: 'meera@okicici', reference: '' })).toMatchObject({ ok: false })
    expect(await payRefund(arjun, { refundId: two!.id, method: 'upi', upiId: 'meera@okicici', reference: '612233445566' })).toMatchObject({ ok: true })
    expect((await refundsOf(order.id))[0]).toMatchObject({ status: 'processed', method: 'upi' })
    expect(await history(order.number)).toContain('refund.withdrawn')
  })

  it('removes a note: one’s own, or anyone’s for a manager', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'card')
    await addOrderNote(await actor('manager'), { number: order.number, body: 'Call before delivery.' })
    const note = (await getOrderDetail(order.number))!.notes[0]!
    expect(await removeOrderNote(await actor('assistant'), { number: order.number, note: note.id, reason: 'Wrong order' })).toMatchObject({ ok: false })
    expect(await removeOrderNote(await actor('owner'), { number: order.number, note: note.id, reason: 'Wrong order' })).toMatchObject({ ok: true })
    expect((await getOrderDetail(order.number))!.notes).toEqual([])
  })
})

/* ───────────────────────── 6 and 7. Hold, unpaid orders ───────────────────────── */

describe('holding an order, and one that waits for its payment', () => {
  it('takes a held order out of To pack until it is released, without telling the customer', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'card')
    const neha = await actor('assistant')
    const queued = (await db.select().from(outbox).where(eq(outbox.recipient, order.mobile))).length
    const counts = await orderQueueCounts()
    expect(await holdOrder(neha, { number: order.number, reason: 'Customer is confirming the address' })).toMatchObject({ ok: true })
    const held = await orderQueueCounts()
    expect([held.confirmed, held.onHold]).toEqual([counts.confirmed - 1, counts.onHold + 1])
    expect(await markPacked(neha, { number: order.number })).toMatchObject({ ok: false, message: expect.stringContaining('on hold') })
    expect((await listOrders({ view: 'on_hold', q: order.number })).total).toBe(1)
    expect(await releaseHold(neha, { number: order.number })).toMatchObject({ ok: true })
    expect(await markPacked(neha, { number: order.number })).toMatchObject({ ok: true })
    expect((await db.select().from(outbox).where(eq(outbox.recipient, order.mobile))).length).toBe(queued)
  })

  it('confirms an unpaid order paid another way, and never takes its first payment again', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'unpaid')
    expect(await markPaidAnotherWay(await actor(), { number: order.number, paidBy: 'bank', reference: '' })).toMatchObject({ ok: false, fieldErrors: { reference: expect.any(String) } })
    expect(await markPaidAnotherWay(await actor(), { number: order.number, paidBy: 'bank', reference: 'HDFC0099887766' })).toMatchObject({ ok: true })
    expect(await orderOf(order.number)).toMatchObject({ status: 'confirmed', paymentStatus: 'paid', paymentMethod: 'bank', paymentDueBy: null })
    expect((await paymentsOf(order.id)).filter((p) => p.status === 'captured')).toMatchObject([{ provider: 'office', providerRef: 'HDFC0099887766', amount: order.total }])
    expect(await said(order.mobile, 'order-confirmed')).toHaveLength(1)
    // A payment that arrives after all is a refund due, not a second sale.
    await applyPaymentOutcome(order.paymentId, { kind: 'captured', cardLast4: '1111', detail: 'Late' })
    expect((await getOrderDetail(order.number))!.money.due).toBe(order.total)
    expect(await markPaidAnotherWay(await actor(), { number: order.number, paidBy: 'cash' })).toMatchObject({ ok: false })
  })
})

/* ───────────────────────── 8. Cash with the courier ───────────────────────── */

describe('cash on delivery money', () => {
  it('waits with the courier until their payment is recorded, once, and can be put right', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const placed = [await place([{ id: m.id }], 'cod'), await place([{ id: m.id }], 'cod'), await place([{ id: m.id }], 'cod')]
    for (const order of placed) await dispatch(order.number)
    const [cash, upi, own] = placed as [(typeof placed)[0], (typeof placed)[0], (typeof placed)[0]]
    expect(await markDelivered(await actor('assistant'), { number: cash.number, collectedAs: 'cash', collected: '99999' })).toMatchObject({ ok: false, fieldErrors: { collected: expect.any(String) } })
    await deliver(cash.number, { collectedAs: 'cash', collected: String(cash.total / 100) })
    await deliver(upi.number, { collectedAs: 'upi', collected: String(upi.total / 100) })
    await deliver(own.number, { collectedAs: 'upi_shop', collected: String(own.total / 100) })
    const waiting = async () => (await cashWithCouriers()).find((g) => g.carrier === 'Delhivery')?.orders.map((o) => o.number) ?? []
    expect(await waiting()).toEqual(expect.arrayContaining([cash.number, upi.number]))
    expect(await waiting()).not.toContain(own.number)
    expect((await listOrders({ payment: 'with_courier', q: cash.number })).total).toBe(1)

    const numbers = `${cash.number},${upi.number}`
    const arjun = await actor()
    expect(await recordCourierPayment(await actor('assistant'), {})).toEqual({ ok: false, message: MANAGERS_ONLY })
    expect(await recordCourierPayment(arjun, { carrier: 'Delhivery', paidOn: inDays(2), reference: 'DLV-2211', orders: numbers })).toMatchObject({ ok: false, fieldErrors: { paidOn: expect.any(String) } })
    expect(await recordCourierPayment(arjun, { carrier: 'Delhivery', paidOn: inDays(0), reference: 'DLV-2211', orders: numbers })).toMatchObject({ ok: true })
    expect(await recordCourierPayment(arjun, { carrier: 'Delhivery', paidOn: inDays(0), reference: 'DLV-2212', orders: cash.number })).toMatchObject({ ok: false })
    expect(await waiting()).not.toContain(cash.number)
    const [payment] = (await listCourierPayments()).rows
    expect(payment).toMatchObject({ carrier: 'Delhivery', reference: 'DLV-2211', amount: cash.total + upi.total, orders: 2 })
    // The delivery can no longer be undone until the payment is removed.
    expect(await undoDelivered(arjun, { number: cash.number, reason: 'Wrong order' })).toMatchObject({ ok: false, message: expect.stringContaining('until that payment is removed') })
    expect(await removeCourierPayment(arjun, { id: payment!.id, reason: 'Wrong amount' })).toMatchObject({ ok: true })
    expect(await waiting()).toEqual(expect.arrayContaining([cash.number, upi.number]))
    expect(await history(cash.number)).toEqual(expect.arrayContaining(['order.courier_paid', 'order.courier_payment_removed']))
    expect(await recordCourierPaymentAction(null, new FormData())).toMatchObject({ ok: false })
  })

  it('is recorded in one step for the hundreds of orders a courier pays for together', async () => {
    const m = await size('the-linen-shirt', 'White', 'M')
    const first = await place([{ id: m.id }], 'cod')
    await dispatch(first.number)
    await deliver(first.number, { collectedAs: 'cash', collected: String(first.total / 100) })
    // 520 more like it, all of one courier: the order, its parcel and its payment copied.
    const carrier = 'Trackon'
    await db.update(shipments).set({ carrier }).where(eq(shipments.orderId, first.id))
    const [order, [parcel], [payment]] = [await orderOf(first.number), await db.select().from(shipments).where(eq(shipments.orderId, first.id)), await db.select().from(payments).where(eq(payments.orderId, first.id))]
    const copies = Array.from({ length: 520 }, (_, i) => ({ ...order, id: randomUUID(), number: `SF-${91_000 + i}`, invoiceNumber: null }))
    await db.insert(orders).values(copies)
    await db.insert(shipments).values(copies.map(({ id }, i) => ({ ...parcel!, id: undefined, orderId: id, awb: `TRK${91_000 + i}` })))
    await db.insert(payments).values(copies.map(({ id }) => ({ ...payment!, id: undefined, orderId: id })))
    try {
      const [group] = (await cashWithCouriers()).filter((g) => g.carrier === carrier)
      const numbers = group!.orders.map((o) => o.number)
      expect([numbers.length, group!.amount]).toEqual([521, 521 * first.total])
      const paid = { carrier, paidOn: inDays(0), reference: 'TRK-SETTLEMENT-1' }
      const arjun = await actor()
      expect(await recordCourierPayment(arjun, { ...paid, orders: Array.from({ length: 5_001 }, (_, i) => `SF-${20_000 + i}`).join(',') })).toMatchObject({
        ok: false,
        fieldErrors: { orders: 'Tick up to 5,000 orders at a time. A payment for more is recorded in parts, each with the same reference.' },
      })
      expect(await recordCourierPayment(arjun, { ...paid, orders: numbers.join(',') })).toMatchObject({ ok: true, message: expect.stringContaining('from Trackon recorded for 521 orders.') })
      expect((await cashWithCouriers()).some((g) => g.carrier === carrier)).toBe(false)
      expect(await history(copies[519]!.number)).toEqual(['order.courier_paid'])
      const [recorded] = (await listCourierPayments()).rows
      expect(await removeCourierPayment(arjun, { id: recorded!.id, reason: 'Wrong amount' })).toMatchObject({ ok: true })
      expect(await history(copies[519]!.number)).toEqual(['order.courier_payment_removed', 'order.courier_paid'])
      // More money than one record holds is recorded in parts too.
      await db.update(payments).set({ amount: 50_000_00 }).where(inArray(payments.orderId, copies.map(({ id }) => id)))
      expect(await recordCourierPayment(arjun, { ...paid, orders: numbers.join(',') })).toMatchObject({
        ok: false,
        message: 'One record holds a payment of up to ₹2,14,00,000. Tick fewer orders, and record the payment in parts, each with the same reference.',
      })
      expect(await recordCourierPayment(arjun, { ...paid, orders: numbers.slice(0, 400).join(',') })).toMatchObject({ ok: true })
    } finally {
      await db.delete(orders).where(inArray(orders.id, copies.map(({ id }) => id)))
    }
  })
})

describe('returns of orders taken in the office', () => {
  it('still counts the days for one sent by courier', async () => {
    const order = await place([{ id: (await size('the-poplin-shirt', 'White', 'M')).id }], 'card')
    await dispatch(order.number)
    await deliver(order.number)
    const row = await orderOf(order.number)
    expect(await returnsCloseOn({ ...row, shipment: await parcelOf(order.id) })).toBeInstanceOf(Date)
  })
})
