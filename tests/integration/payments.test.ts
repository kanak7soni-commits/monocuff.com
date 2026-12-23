import { execSync } from 'node:child_process'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { retryPaymentAction } from '@/app/actions/checkout'
import { paymentStatusAction } from '@/app/actions/payments'
import { MAX_ADDRESSES } from '@/lib/order-limits'
import { addToBag, getCart, setLineQuantity } from '@/server/cart'
import { codBlocked, setCodBlocked } from '@/server/cod-blocks'
import { db } from '@/server/db/client'
import { addresses, codBlocks, orderLines, orders, payments, products, rateLimitHits, users, variants } from '@/server/db/schema'
import { applyPaymentOutcome, expireStaleOrders, getOrderForViewer, orderJustPlaced, ORDERS_AN_HOUR, placeOrder, retryPayment, REFUND_DUE } from '@/server/orders'
import { getPaymentPage } from '@/server/payment-page'
import { signInAs } from '@/server/session'

/*
 * What happens to an order between "Pay" and the money: a second tab, an answer lost on its way, a UPI
 * request approved late or after another way was chosen, and an order's time to pay.
 */

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
  await db.delete(codBlocks)
})

async function variant(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
    .orderBy(asc(variants.id))
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row
}
const stockOf = async (id: number) => (await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, id)))[0]!.stock

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }

const checkout = (payment: unknown, overrides: Record<string, unknown> = {}) => ({
  mobile: '99000 12345',
  email: 'meera.iyer@example.in',
  whatsappUpdates: false,
  newsletter: false,
  address,
  billingSame: true,
  deliveryMethod: 'standard',
  payment,
  ...overrides,
})

const UPI = { method: 'upi', flow: 'collect', upiId: 'meera@okhdfcbank' }

/** An order for one shirt (or `quantity`), sent as the checkout page sends it. */
async function order(payment: unknown, { slug = 'the-oxford-shirt', size = 'L', quantity = 1, overrides = {} as Record<string, unknown> } = {}) {
  const shirt = await variant(slug, size)
  await addToBag(shirt.id, quantity)
  const placed = await placeOrder(checkout(payment, overrides))
  if (!placed.ok) throw new Error(placed.message)
  return { shirt, number: placed.orderNumber, paymentId: placed.paymentId!, next: placed.next }
}
const orderRow = async (number: string) => (await db.select().from(orders).where(eq(orders.number, number)))[0]!
const paymentRow = async (id: string) => (await db.select().from(payments).where(eq(payments.id, id)))[0]!
const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000)
const minutesLeft = (at: Date | null) => (at!.getTime() - Date.now()) / 60_000

describe('a payment page left open in another tab', () => {
  it('opens the confirmation once the order has been paid for there, and never says it has expired', async () => {
    const { number, paymentId } = await order({ method: 'card' })
    await applyPaymentOutcome(paymentId, { kind: 'failed', reason: 'Declined by the bank' })
    const second = await retryPayment(number, { method: 'card' })
    if (!second.ok) throw new Error(second.message)
    await applyPaymentOutcome(second.paymentId!, { kind: 'captured' })

    // The first tab still shows the failed payment: "Try again", or cash on delivery, finds the order placed.
    for (const choice of [{ method: 'card' }, UPI, { method: 'cod' }]) {
      expect(await retryPaymentAction(number, choice)).toEqual({ ok: true, orderNumber: number, paymentId: null, next: { kind: 'complete' } })
    }
    expect(await paymentStatusAction(paymentId)).toMatchObject({ status: 'failed', placed: true, payable: false })
    expect((await getPaymentPage(paymentId))!.order.placed).toBe(true)
    // Nothing was begun or changed by asking.
    expect(await db.$count(payments, eq(payments.orderId, (await orderRow(number)).id))).toBe(2)
  })

  it('opens it for an order changed to cash on delivery whose answer was lost', async () => {
    const { number, paymentId } = await order(UPI)
    await applyPaymentOutcome(paymentId, { kind: 'failed', reason: 'Declined in your UPI app' })
    const total = (await getPaymentPage(paymentId))!.codTotals.total
    const first = await retryPaymentAction(number, { method: 'cod' }, total)
    expect(first).toMatchObject({ ok: true, next: { kind: 'complete' } })
    // The answer never arrived, so the customer presses Place order again.
    expect(await retryPaymentAction(number, { method: 'cod' }, total)).toEqual({ ok: true, orderNumber: number, paymentId: null, next: { kind: 'complete' } })
    expect(await db.$count(payments, and(eq(payments.orderId, (await orderRow(number)).id), eq(payments.method, 'cod')))).toBe(1)
  })

  it('stays open for an order placed and cancelled since, whose own page tells of it', async () => {
    const { number, paymentId } = await order(UPI)
    await applyPaymentOutcome(paymentId, { kind: 'captured' })
    await db.update(orders).set({ status: 'cancelled' }).where(eq(orders.number, number))
    expect((await getPaymentPage(paymentId))!.order.placed).toBe(true)
    expect(await retryPayment(number, { method: 'card' })).toMatchObject({ ok: true, next: { kind: 'complete' } })
  })

  it('names the order placed since, when a new one replaced this one after its payment had failed', async () => {
    const first = await order({ method: 'card' })
    await applyPaymentOutcome(first.paymentId, { kind: 'failed', reason: 'Declined by the bank' })
    expect(await getPaymentPage(first.paymentId)).toMatchObject({ replacedBy: null, order: { payable: true } })
    // Back at checkout the customer pays another way: a new order, which waits for its payment and then is placed.
    const again = await placeOrder(checkout(UPI))
    if (!again.ok) throw new Error(again.message)
    expect(await paymentStatusAction(first.paymentId)).toMatchObject({ payable: false, placed: false, replacedBy: again.orderNumber })
    await applyPaymentOutcome(again.paymentId!, { kind: 'captured' })
    expect(await getPaymentPage(first.paymentId)).toMatchObject({ replacedBy: again.orderNumber, order: { payable: false, placed: false } })
    expect(await retryPayment(first.number, { method: 'card' })).toEqual({ ok: false, message: 'This order can no longer be paid for. Please review your bag and place a new order.' })
    // An order of another day has nothing to do with it.
    await db.update(orders).set({ createdAt: sql`${orders.createdAt} + interval '3 days'` }).where(eq(orders.number, again.orderNumber))
    expect(await getPaymentPage(first.paymentId)).toMatchObject({ replacedBy: null, order: { payable: false } })
    await db.update(orders).set({ createdAt: sql`${orders.createdAt} - interval '3 days'` }).where(eq(orders.number, again.orderNumber))
    // A later order of another customer is not theirs, nor is one that was given up too.
    const [row] = await db.update(orders).set({ status: 'cancelled', placedAt: null }).where(eq(orders.number, again.orderNumber)).returning()
    expect(row!.sessionId).toBe((await orderRow(first.number)).sessionId)
    const mine = new Map(jar)
    jar.clear()
    await order(UPI)
    jar.clear()
    for (const [key, value] of mine) jar.set(key, value)
    expect(await getPaymentPage(first.paymentId)).toMatchObject({ replacedBy: null, order: { payable: false } })
  })
})

describe('the time to pay', () => {
  it('lasts as long as a payment begun near its end', async () => {
    const { number, paymentId, shirt } = await order({ method: 'card' })
    await applyPaymentOutcome(paymentId, { kind: 'failed', reason: 'Declined by the bank' })
    // Forty seconds of the order's time are left when the customer chooses UPI, which gives five minutes.
    await db.update(orders).set({ paymentDueBy: minutesFromNow(40 / 60) }).where(eq(orders.number, number))
    const upi = await retryPayment(number, UPI)
    if (!upi.ok || upi.next.kind !== 'approve_in_upi_app') throw new Error('expected a UPI request')
    const held = await orderRow(number)
    expect(held.paymentDueBy!.getTime()).toBeGreaterThan(new Date(upi.next.expiresAt).getTime())
    // Five minutes on, in the last second shown, another customer checks out: the order still waits, and is paid for.
    await db.execute(sql`update orders set payment_due_by = payment_due_by - interval '4 minutes 59 seconds' where number = ${number}`)
    expect(await expireStaleOrders()).toBe(0)
    await applyPaymentOutcome(upi.paymentId!, { kind: 'captured' })
    expect(await orderRow(number)).toMatchObject({ status: 'confirmed', paymentStatus: 'paid', paymentDueBy: null })
    expect(await stockOf(shirt.id)).toBe(shirt.stock - 1)
  })

  it('gives a card payment begun late ten minutes, and never shortens a longer time', async () => {
    const { number, paymentId } = await order(UPI)
    await applyPaymentOutcome(paymentId, { kind: 'failed', reason: 'Declined in your UPI app' })
    const before = (await orderRow(number)).paymentDueBy!
    expect(minutesLeft(before)).toBeGreaterThan(14)
    const early = await retryPayment(number, { method: 'card' })
    if (!early.ok) throw new Error(early.message)
    expect((await orderRow(number)).paymentDueBy).toEqual(before)
    expect((await paymentRow(early.paymentId!)).expiresAt).toEqual(before)

    await db.update(orders).set({ paymentDueBy: minutesFromNow(1) }).where(eq(orders.number, number))
    const late = await retryPayment(number, { method: 'card' })
    if (!late.ok) throw new Error(late.message)
    const held = await orderRow(number)
    expect(minutesLeft(held.paymentDueBy)).toBeGreaterThan(9.5)
    expect(minutesLeft(held.paymentDueBy)).toBeLessThanOrEqual(10)
    expect((await paymentRow(late.paymentId!)).expiresAt).toEqual(held.paymentDueBy)
    expect((await getPaymentPage(late.paymentId!))!.order.payable).toBe(true)
  })

  it('ends for good once it has run out', async () => {
    const { number, paymentId } = await order({ method: 'card' })
    await applyPaymentOutcome(paymentId, { kind: 'failed', reason: 'Declined by the bank' })
    await db.update(orders).set({ paymentDueBy: minutesFromNow(-1) }).where(eq(orders.number, number))
    expect(await retryPayment(number, UPI)).toEqual({ ok: false, message: 'Your payment session has expired, so your items are no longer reserved. Please check out again.' })
    expect(await orderRow(number)).toMatchObject({ status: 'cancelled', paymentDueBy: null })
    expect(await paymentStatusAction(paymentId)).toMatchObject({ payable: false, placed: false, replacedBy: null })
  })
})

describe('money that arrives by another payment than the one the page waits for', () => {
  it('pays for the order while it waits, and withdraws the payment begun since', async () => {
    const { number, paymentId } = await order(UPI)
    const card = await retryPayment(number, { method: 'card' })
    if (!card.ok) throw new Error(card.message)
    expect((await paymentRow(paymentId)).status).toBe('cancelled')
    // The request was still in the customer's UPI app, and they approve it.
    await applyPaymentOutcome(paymentId, { kind: 'captured', detail: 'Test UPI' })
    expect(await orderRow(number)).toMatchObject({ status: 'confirmed', paymentStatus: 'paid', paymentMethod: 'upi' })
    expect(await paymentRow(paymentId)).toMatchObject({ status: 'captured', failureReason: null })
    expect((await paymentRow(paymentId)).events.map((e) => e.type)).not.toContain(REFUND_DUE)
    expect((await paymentRow(card.paymentId!)).status).toBe('cancelled')
    expect(await paymentStatusAction(card.paymentId!)).toMatchObject({ placed: true })
    expect((await getCart()).lines).toHaveLength(0)

    // Paid by card as well: the order needs it no more, so it is refunded, and says why.
    await applyPaymentOutcome(card.paymentId!, { kind: 'captured' })
    const second = await paymentRow(card.paymentId!)
    expect(second.status).toBe('cancelled')
    expect(second.events.at(-1)).toMatchObject({ type: REFUND_DUE, detail: 'Payment received for an order already placed' })
  })

  it('is refunded once the order has been given up', async () => {
    const { number, paymentId, shirt } = await order(UPI)
    await db.update(orders).set({ paymentDueBy: minutesFromNow(-1) }).where(eq(orders.number, number))
    await expireStaleOrders()
    await applyPaymentOutcome(paymentId, { kind: 'captured' })
    expect((await orderRow(number)).status).toBe('cancelled')
    expect((await paymentRow(paymentId)).events.at(-1)).toMatchObject({ type: REFUND_DUE, detail: 'Payment received after the order was cancelled' })
    expect(await stockOf(shirt.id)).toBe(shirt.stock)
  })

  it('is marked for its refund once, however often the provider reports it', async () => {
    const { number, paymentId } = await order(UPI)
    await db.update(orders).set({ paymentDueBy: minutesFromNow(-1) }).where(eq(orders.number, number))
    await expireStaleOrders()
    for (let i = 0; i < 3; i++) await applyPaymentOutcome(paymentId, { kind: 'captured' })
    expect((await paymentRow(paymentId)).events.filter((e) => e.type === REFUND_DUE)).toHaveLength(1)
    // One that paid for its order is told again without effect too.
    const paid = await order(UPI)
    for (let i = 0; i < 2; i++) await applyPaymentOutcome(paid.paymentId, { kind: 'captured' })
    expect((await paymentRow(paid.paymentId)).events.filter((e) => e.type === 'captured')).toHaveLength(1)
  })

  it('is not taken back by a refusal that comes later', async () => {
    const { number, paymentId } = await order(UPI)
    const card = await retryPayment(number, { method: 'card' })
    if (!card.ok) throw new Error(card.message)
    // The request withdrawn is declined: the card payment goes on.
    await applyPaymentOutcome(paymentId, { kind: 'failed', reason: 'Declined in your UPI app' })
    expect(await orderRow(number)).toMatchObject({ status: 'pending_payment', paymentStatus: 'pending' })
    expect((await paymentRow(card.paymentId!)).status).toBe('pending')
  })
})

describe('an order whose answer was lost', () => {
  const shown = (lines: { variantId: number; quantity: number }[], total: number, at: Date) => ({ expected: { lines, total, shownAt: at.toISOString() } })

  it('opens when the same page asks again, in place of "Your bag is empty"', async () => {
    const shirt = await variant('the-linen-shirt', 'M')
    await addToBag(shirt.id)
    const lines = [{ variantId: shirt.id, quantity: 1 }]
    const page = shown(lines, 1_248_00, new Date(Date.now() - 60_000))
    const first = await placeOrder(checkout({ method: 'cod' }, page))
    if (!first.ok) throw new Error(first.message)
    const again = await placeOrder(checkout({ method: 'cod' }, page))
    expect(again).toEqual({ ok: true, orderNumber: first.orderNumber, paymentId: null, next: { kind: 'complete' } })
    expect(await db.$count(orders, eq(orders.sessionId, (await orderRow(first.orderNumber)).sessionId!))).toBe(1)
    expect(await stockOf(shirt.id)).toBe(shirt.stock - 1)

    // Asked for again after something else was put in the bag: still the answer to that page, and the bag stays.
    const cuban = await variant('the-cuban-collar-shirt', 'M')
    await addToBag(cuban.id)
    expect(await placeOrder(checkout({ method: 'cod' }, page))).toMatchObject({ ok: true, orderNumber: first.orderNumber })
    expect((await getCart()).lines.map((l) => l.variantId)).toEqual([cuban.id])
  })

  it('is one order when the button is pressed twice at once', async () => {
    const shirt = await variant('the-linen-shirt', 'L')
    await addToBag(shirt.id)
    const page = shown([{ variantId: shirt.id, quantity: 1 }], 1_248_00, new Date(Date.now() - 1000))
    const answers = await Promise.all([placeOrder(checkout({ method: 'cod' }, page)), placeOrder(checkout({ method: 'cod' }, page))])
    const numbers = answers.map((a) => (a.ok ? a.orderNumber : a.message))
    expect(new Set(numbers).size).toBe(1)
    expect(numbers[0]).toMatch(/^SF-\d+$/)
    expect(await stockOf(shirt.id)).toBe(shirt.stock - 1)
  })

  it('is not mistaken for an earlier order of the same items', async () => {
    const shirt = await variant('the-linen-shirt', 'S')
    await addToBag(shirt.id)
    const lines = [{ variantId: shirt.id, quantity: 1 }]
    const first = await placeOrder(checkout({ method: 'cod' }, shown(lines, 1_248_00, new Date(Date.now() - 60_000))))
    if (!first.ok) throw new Error(first.message)
    // The same shirt again, on a page drawn after that order; another tab then empties the bag.
    const later = shown(lines, 1_248_00, new Date(Date.now() + 1000))
    expect(await placeOrder(checkout({ method: 'cod' }, later))).toEqual({ ok: false, message: 'Your bag is empty.' })
    // Nor is somebody else's order, or one of other items.
    const theirs = new Map(jar)
    jar.clear()
    expect(await placeOrder(checkout({ method: 'cod' }, shown(lines, 1_248_00, new Date(Date.now() - 60_000))))).toEqual({ ok: false, message: 'Your bag is empty.' })
    for (const [key, value] of theirs) jar.set(key, value)
    expect(await placeOrder(checkout({ method: 'cod' }, shown([{ variantId: shirt.id, quantity: 2 }], 1_848_00, new Date(Date.now() - 60_000))))).toEqual({ ok: false, message: 'Your bag is empty.' })
  })

  it('is named by the empty bag for an hour, once it has been placed', async () => {
    expect(await orderJustPlaced()).toBeNull()
    // Waiting for its payment, it keeps the bag; paid for, it has emptied it.
    const online = await order(UPI)
    expect(await orderJustPlaced()).toBeNull()
    await applyPaymentOutcome(online.paymentId, { kind: 'captured' })
    expect(await orderJustPlaced()).toBe(online.number)
    const cash = await order({ method: 'cod' }, { slug: 'the-linen-shirt', size: 'M' })
    expect(await orderJustPlaced()).toBe(cash.number)
    // Not one cancelled since, one of another customer or one of earlier in the day.
    await db.update(orders).set({ status: 'cancelled' }).where(eq(orders.number, cash.number))
    expect(await orderJustPlaced()).toBe(online.number)
    const mine = new Map(jar)
    jar.clear()
    expect(await orderJustPlaced()).toBeNull()
    for (const [key, value] of mine) jar.set(key, value)
    await db.update(orders).set({ placedAt: minutesFromNow(-61) }).where(eq(orders.number, online.number))
    expect(await orderJustPlaced()).toBeNull()
  })
})

describe('the bag once an order is paid for', () => {
  it('keeps what was added while the payment was waited for', async () => {
    const { shirt, paymentId } = await order(UPI)
    const cuban = await variant('the-cuban-collar-shirt', 'L')
    await addToBag(cuban.id)
    const line = (await getCart()).lines.find((l) => l.variantId === shirt.id)!
    await setLineQuantity(line.id, 3)
    await applyPaymentOutcome(paymentId, { kind: 'captured' })
    expect((await getCart()).lines.map((l) => [l.variantId, l.quantity]).sort()).toEqual([[shirt.id, 2], [cuban.id, 1]].sort())
  })

  it('loses a line ordered in a larger quantity than it now holds', async () => {
    const { shirt, paymentId } = await order(UPI, { quantity: 2 })
    const line = (await getCart()).lines.find((l) => l.variantId === shirt.id)!
    await setLineQuantity(line.id, 1)
    await applyPaymentOutcome(paymentId, { kind: 'captured' })
    expect((await getCart()).lines).toHaveLength(0)
  })
})

describe('cash on delivery at the payment page', () => {
  it('is not offered to an account it was stopped for, whatever contacts the order carries', async () => {
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    await signInAs(ananya!.id)
    const { number, paymentId } = await order(UPI, { overrides: { mobile: '99000 55555', email: 'office@example.in' } })
    expect((await getPaymentPage(paymentId))!.rules.payMethods).toContain('cod')
    await db.transaction((tx) => setCodBlocked(tx, [ananya!.mobile], true))
    expect(await codBlocked(['+919900055555', 'office@example.in'])).toBe(false)
    // The page and the answer agree.
    expect((await getPaymentPage(paymentId))!.rules.payMethods).not.toContain('cod')
    expect(await retryPayment(number, { method: 'cod' })).toMatchObject({ ok: false, message: 'Cash on delivery is currently unavailable. Please choose another payment method.' })
  })
})

describe('how many orders are taken in an hour', () => {
  const press = async (overrides: Record<string, unknown> = {}) => {
    const shirt = await variant('the-oxford-shirt', 'M')
    await db.update(variants).set({ stock: 50 }).where(eq(variants.id, shirt.id))
    if (!(await getCart()).lines.length) await addToBag(shirt.id)
    return placeOrder(checkout({ method: 'cod' }, overrides))
  }

  it('is limited for one customer, and for one mobile number', async () => {
    for (let i = 0; i < ORDERS_AN_HOUR.customer; i++) expect((await press({ mobile: `98111 0000${i}` })).ok).toBe(true)
    const refused = await press({ mobile: '98111 00099' })
    expect(refused).toEqual({ ok: false, message: 'Too many orders have been placed in a short time. Please try again in 60 minutes.' })
    // The bag is as it was, and nothing was taken.
    expect((await getCart()).lines).toHaveLength(1)

    await db.delete(rateLimitHits)
    for (let i = 0; i < ORDERS_AN_HOUR.mobile; i++) {
      jar.clear()
      expect((await press({ mobile: '98222 00000' })).ok).toBe(true)
    }
    jar.clear()
    expect(await press({ mobile: '98222 00000' })).toMatchObject({ ok: false })
    expect((await press({ mobile: '98222 00001' })).ok).toBe(true)
    // The customer whose own number it is, signed in with it, is not kept waiting by what others typed.
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    for (let i = 0; i < ORDERS_AN_HOUR.mobile; i++) {
      jar.clear()
      expect((await press({ mobile: '98200 41873' })).ok).toBe(true)
    }
    jar.clear()
    expect(await press({ mobile: '98200 41873' })).toMatchObject({ ok: false })
    await signInAs(ananya!.id)
    expect((await press({ mobile: '98200 41873' })).ok).toBe(true)
  })

  it('counts only orders that would have been placed', async () => {
    for (let i = 0; i < ORDERS_AN_HOUR.customer + 2; i++) expect(await press({ address: { ...address, pin: '999999' } })).toMatchObject({ ok: false })
    expect((await press()).ok).toBe(true)
    expect(await db.$count(rateLimitHits, eq(rateLimitHits.bucket, 'order:customer'))).toBe(1)
    // Two presses at once take one order, and one of its hour's orders.
    const shirt = await variant('the-oxford-shirt', 'M')
    await addToBag(shirt.id)
    const answers = await Promise.all([placeOrder(checkout({ method: 'cod' })), placeOrder(checkout({ method: 'cod' }, { note: 'again' }))])
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1)
    expect(await db.$count(rateLimitHits, eq(rateLimitHits.bucket, 'order:customer'))).toBe(2)
  })
})

describe('the address book after checkout', () => {
  it('saves a new door once, however it is typed, and never more than an account keeps', async () => {
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    await signInAs(ananya!.id)
    const saved = () => db.select().from(addresses).where(eq(addresses.userId, ananya!.id)).orderBy(desc(addresses.createdAt))
    const before = (await saved()).length
    const go = async (line1: string, line2: string) => {
      const shirt = await variant('the-oxford-shirt', 'M')
      await addToBag(shirt.id)
      const placed = await placeOrder(checkout({ method: 'cod' }, { address: { ...address, line1, line2 } }))
      if (!placed.ok) throw new Error(placed.message)
      return placed.orderNumber
    }
    await go('Flat 12', 'Rose Apartments, Hill Road')
    // The same flat number in the building next door is another address; the same door typed otherwise is not.
    await go('Flat 12', 'Lotus Apartments, Hill Road')
    await go('flat 12,', 'ROSE APARTMENTS  Hill Road.')
    expect((await saved()).length).toBe(before + 2)
    for (let i = before + 2; i < MAX_ADDRESSES; i++) await go(`Flat ${100 + i}`, 'Rose Apartments, Hill Road')
    expect((await saved()).length).toBe(MAX_ADDRESSES)
    await db.delete(rateLimitHits)
    const number = await go('Flat 900', 'Rose Apartments, Hill Road')
    expect((await saved()).length).toBe(MAX_ADDRESSES)
    expect((await getOrderForViewer(number))!.shippingAddress.line1).toBe('Flat 900')
    expect(await db.$count(orderLines, eq(orderLines.orderId, (await orderRow(number)).id))).toBe(1)
  })
})
