import { execFileSync } from 'node:child_process'
import { and, eq, isNull } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { notifyMeAction, setSideAction } from '@/app/actions/subscriptions'
import type { SidesSettings } from '@/lib/site/settings'
import { notifyBackInStock } from '@/server/back-in-stock'
import { addToBag, getBagCount, getCart, removeLine, setLineQuantity } from '@/server/cart'
import { db } from '@/server/db/client'
import { cartLines, notifyRequests, orders, outbox, products, rateLimitHits, siteDocuments, variants, wishlistItems } from '@/server/db/schema'
import { messagesReadyToSend } from '@/server/messages'
import { applyPaymentOutcome, placeOrder, retryPayment } from '@/server/orders'
import { pickupDates, requestReturn, getReturnable } from '@/server/returns'
import { getWishlistView } from '@/server/shopper'
import { addToWishlist, getWishlist, toggleWishlistChange } from '@/server/wishlist'

/*
 * Customers holding the other side's pieces (spec/SIDES.md §13 to §16, §23.2), against a real
 * database: the bag split into the lines on sale and those no longer available (totals, GST and the
 * UPI, cash-on-delivery and EMI limits from the first only), every step refused for a hidden piece,
 * checkout comparing what it showed (§13.3) and paying for what is on sale (the rest kept in the
 * bag), an order placed before the change paid after it, a men's order exchanged, Notify me and the
 * back-in-stock messages waiting for the side, and the side cookie left alone.
 */

async function setSides(sides: SidesSettings) {
  await db.update(siteDocuments).set({ published: sides }).where(eq(siteDocuments.key, 'settings.sides'))
}
const womenOnly = () => setSides({ women: true, men: false })
const bothOpen = () => setSides({ women: true, men: true })

async function variant(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, productId: products.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row
}

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }
function checkout(payment: unknown, overrides: Record<string, unknown> = {}) {
  return { mobile: '99000 12345', email: 'meera.iyer@example.in', whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment, ...overrides }
}

/** What the checkout page showed: its lines and total, as the form posts them (§13.3). */
async function shown() {
  const cart = await getCart()
  return { lines: cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), total: cart.totals.total }
}

beforeAll(() => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
}, 180_000)
beforeEach(async () => {
  jar.clear()
  await bothOpen()
  await db.delete(rateLimitHits)
})
afterAll(bothOpen)

describe('the bag (§13.1)', () => {
  it('keeps a closed side’s line apart, uncounted and unpriced, and back as it was when the side returns', async () => {
    const reading = await variant('the-reading-coat', '40')
    const ink = await variant('the-ink-coat', 'M')
    expect((await addToBag(reading.id)).ok).toBe(true)
    expect((await addToBag(ink.id)).ok).toBe(true)
    const both = await getCart()
    expect(both.lines).toHaveLength(2)
    expect(both.unavailable).toEqual([])

    await womenOnly()
    const off = await getCart()
    expect(off.lines.map((l) => l.name)).toEqual(['The Ink Coat'])
    expect(off.unavailable.map((l) => l.name)).toEqual(['The Reading Coat'])
    expect(off.totals.itemCount).toBe(1)
    expect(await getBagCount()).toBe(1)
    const inkLine = off.lines[0]!
    expect(off.totals.subtotal).toBe(inkLine.unitPrice)
    expect(off.totals.total).toBeLessThan(both.totals.total)
    // GST and the payment limits follow the sellable total only.
    expect(off.totals.tax).toBeLessThan(both.totals.tax)
    expect(off.totals.upiAvailable).toBe(off.totals.total <= 100_000_00)

    await bothOpen()
    const back = await getCart()
    expect(back.lines.map((l) => l.name).sort()).toEqual(['The Ink Coat', 'The Reading Coat'])
    expect(back.totals).toEqual(both.totals)
  })

  it('refuses to add, or change the quantity of, a piece no longer available, but lets it be removed', async () => {
    const reading = await variant('the-reading-coat', '42')
    expect((await addToBag(reading.id)).ok).toBe(true)
    await womenOnly()
    expect(await addToBag((await variant('the-moss-crew', 'M')).id)).toEqual({ ok: false, message: 'This item is no longer available.' })
    expect(await addToBag(reading.id)).toEqual({ ok: false, message: 'This item is no longer available.' })
    const line = (await getCart()).unavailable[0]!
    expect(await setLineQuantity(line.id, 2)).toEqual({ ok: false, message: 'This item is no longer available.' })
    // The gloves are for both sides, so they stay on sale.
    expect((await addToBag((await variant('the-driving-gloves', '8')).id)).ok).toBe(true)
    const removed = await removeLine(line.id)
    expect(removed.ok).toBe(true)
    expect((await getCart()).unavailable).toEqual([])
  })
})

describe('the wishlist (§14)', () => {
  it('keeps a closed side’s piece saved but apart, and refuses a new one', async () => {
    const reading = await variant('the-reading-coat', '40')
    const ink = await variant('the-ink-coat', 'M')
    expect(await addToWishlist(reading.productId)).toBe(true)
    expect(await addToWishlist(ink.productId)).toBe(true)
    await womenOnly()
    expect(await addToWishlist((await variant('the-moss-crew', 'M')).productId)).toBe(false)
    expect((await getWishlist()).map((w) => w.productId)).toEqual([ink.productId])
    const view = await getWishlistView()
    expect(view.pieces.map((p) => p.name)).toEqual(['The Ink Coat'])
    expect(view.unavailable.map((p) => p.name)).toEqual(['The Reading Coat'])
    expect(view.unavailable[0]!.image.src).toMatch(/reading-coat/)
    // Nothing is removed by us.
    expect(await db.select().from(wishlistItems).where(eq(wishlistItems.productId, reading.productId))).toHaveLength(1)
    await bothOpen()
    expect((await getWishlist()).map((w) => w.productId).sort()).toEqual([ink.productId, reading.productId].sort())
  })

  it('changes nothing for a closed side’s piece from a page drawn before, and starts no session for it (§18.4)', async () => {
    const reading = await variant('the-reading-coat', '40')
    await womenOnly()
    // A first visit: no session yet, and none is started for a save that is refused.
    expect(await toggleWishlistChange(reading.productId)).toEqual({ saved: false, changed: false })
    expect(jar.has('monocuff_session')).toBe(false)
    // An open side's piece is saved as ever, starting the session.
    const ink = await variant('the-ink-coat', 'M')
    expect(await toggleWishlistChange(ink.productId)).toEqual({ saved: true, changed: true })
    expect(jar.has('monocuff_session')).toBe(true)
    expect(await toggleWishlistChange(reading.productId)).toEqual({ saved: false, changed: false })
    expect(await toggleWishlistChange(ink.productId)).toEqual({ saved: false, changed: true })
  })
})

describe('checkout while a side goes off (§13.3)', () => {
  it('refuses Pay with the new total when a piece shown has become unavailable, and reserves nothing', async () => {
    const reading = await variant('the-reading-coat', '40')
    const ink = await variant('the-ink-coat', 'M')
    await addToBag(reading.id)
    await addToBag(ink.id)
    const expected = await shown()
    await womenOnly()
    const stockBefore = (await variant('the-ink-coat', 'M')).stock
    const ordersBefore = (await db.select({ id: orders.id }).from(orders)).length
    const refused = await placeOrder(checkout({ method: 'card' }, { expected }))
    expect(refused.ok).toBe(false)
    if (refused.ok) return
    const now = (await getCart()).totals.total
    expect(refused.unavailable).toEqual({ names: ['The Reading Coat'], total: expect.any(Number) })
    expect(refused.message).toMatch(/^The Reading Coat is no longer available, so it is not part of this order\. Your total is now ₹[\d,]+\. No money has been taken\.$/)
    // The new total is the bag's on sale, with standard delivery.
    expect(refused.unavailable!.total).toBeGreaterThanOrEqual(now)
    expect((await variant('the-ink-coat', 'M')).stock).toBe(stockBefore)
    expect((await db.select({ id: orders.id }).from(orders)).length).toBe(ordersBefore)

    // A second press, with what the page now shows, places the order for the pieces on sale.
    const placed = await placeOrder(checkout({ method: 'card' }, { expected: await shown() }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    const after = await getCart()
    expect(after.lines).toEqual([])
    // The line no longer available stays in the bag until the customer removes it (§13.4).
    expect(after.unavailable.map((l) => l.name)).toEqual(['The Reading Coat'])
    await db.delete(cartLines)
  })

  it('says there is nothing to order when every piece shown is unavailable', async () => {
    const reading = await variant('the-reading-coat', '38')
    await addToBag(reading.id)
    const expected = await shown()
    await womenOnly()
    const refused = await placeOrder(checkout({ method: 'cod' }, { expected }))
    expect(refused).toMatchObject({ ok: false, unavailable: { names: [], total: null } })
    expect(refused.ok ? '' : refused.message).toBe('The items in your bag are no longer available, so there is nothing to order. No money has been taken.')
    await db.delete(cartLines)
  })

  it('pays an order placed before the change after it', async () => {
    await addToBag((await variant('the-moss-crew', 'L')).id)
    const placed = await placeOrder(checkout({ method: 'card' }, { expected: await shown() }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    await womenOnly()
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    const [order] = await db.select({ status: orders.status }).from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order!.status).toBe('confirmed')
  })

  it('honours a men’s order on its payment page after Men goes off: Try again, then paid, the bag keeping what was not ordered (§13.4)', async () => {
    const reading = await variant('the-reading-coat', '42')
    const gloves = await variant('the-driving-gloves', '8')
    await addToBag(reading.id)
    await addToBag(gloves.id)
    const placed = await placeOrder(checkout({ method: 'card' }, { expected: await shown() }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    // While the order waits for payment, another men's piece goes in the bag; then Men goes off.
    const crew = await variant('the-moss-crew', 'M')
    await addToBag(crew.id)
    await womenOnly()
    // The bag still holds what was ordered until it is paid for: the gloves on sale, both coats apart.
    const waiting = await getCart()
    expect(waiting.lines.map((l) => l.name)).toEqual(['The Driving Gloves'])
    expect(waiting.unavailable.map((l) => l.name).sort()).toEqual(['The Moss Crew', 'The Reading Coat'])

    // The first attempt is declined; "Try again" starts another for the same order and amount.
    await applyPaymentOutcome(placed.paymentId!, { kind: 'failed', reason: 'Declined by your bank' })
    const retry = await retryPayment(placed.orderNumber, { method: 'upi', flow: 'qr' })
    expect(retry.ok).toBe(true)
    if (!retry.ok) return
    await applyPaymentOutcome(retry.paymentId!, { kind: 'captured' })
    const [order] = await db.select({ id: orders.id, status: orders.status }).from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order!.status).toBe('confirmed')
    // The Reading Coat stays sold to this order: its stock is not put back.
    expect((await variant('the-reading-coat', '42')).stock).toBe(reading.stock - 1)
    // Only the lines ordered leave the bag; the Moss Crew, added later, stays apart until removed.
    const after = await getCart()
    expect(after.lines).toEqual([])
    expect(after.unavailable.map((l) => l.name)).toEqual(['The Moss Crew'])
    // The confirmation reached the outbox like any other.
    const sent = await db.select({ body: outbox.body }).from(outbox).where(eq(outbox.template, 'order-confirmed'))
    expect(sent.some((m) => m.body.includes(placed.orderNumber))).toBe(true)
    await db.delete(cartLines)
  })
})

describe('placed orders carry on (§15)', () => {
  it('offers exchange sizes for a men’s piece while Men is off', async () => {
    await addToBag((await variant('the-reading-coat', '40')).id)
    const placed = await placeOrder(checkout({ method: 'card' }, { expected: await shown() }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    const today = new Date().toISOString().slice(0, 10)
    await db.update(orders).set({ status: 'delivered', estimatedDelivery: today }).where(eq(orders.number, placed.orderNumber))
    await womenOnly()
    const info = await getReturnable(placed.orderNumber)
    expect(info?.open).toBe(true)
    const line = info!.lines[0]!
    const result = await requestReturn({
      orderNumber: placed.orderNumber,
      lines: [{ orderLineId: line.orderLineId, quantity: 1, reason: 'Too small', resolution: 'exchange', exchangeSize: '42' }],
      pickupDate: pickupDates()[0]!,
      refundTo: 'original',
    })
    expect(result).toMatchObject({ ok: true })
  })
})

describe('Notify me and the back-in-stock messages (§16)', () => {
  it('refuses a request for a closed side’s size', async () => {
    const reading = await variant('the-reading-coat', '44')
    await womenOnly()
    expect(await notifyMeAction(reading.id, 'meera.iyer@example.in')).toEqual({ ok: false, message: 'This item is no longer available.' })
    await bothOpen()
    expect((await notifyMeAction(reading.id, 'meera.iyer@example.in')).ok).toBe(true)
  })

  it('keeps the closed side’s requests waiting when stock arrives, and holds a queued message', async () => {
    const reading = await variant('the-reading-coat', '44')
    await db.insert(notifyRequests).values({ variantId: reading.id, contact: 'rohan@example.in' }).onConflictDoNothing()
    await db.update(variants).set({ stock: 2 }).where(eq(variants.id, reading.id))
    await womenOnly()
    const sent = await db.transaction((tx) => notifyBackInStock(tx, [reading.id]))
    expect(sent).toBe(0)
    const waiting = await db.select().from(notifyRequests).where(and(eq(notifyRequests.variantId, reading.id), isNull(notifyRequests.notifiedAt)))
    expect(waiting.length).toBeGreaterThan(0)

    const [queued] = await db
      .insert(outbox)
      .values({ channel: 'email', recipient: 'rohan@example.in', template: 'back-in-stock', subject: 'The Reading Coat is back in stock', body: 'Size 44 is back. Order it at http://localhost:3000/products/the-reading-coat.' })
      .returning()
    expect((await messagesReadyToSend(500)).map((m) => m.id)).not.toContain(queued!.id)
    await bothOpen()
    expect((await messagesReadyToSend(500)).map((m) => m.id)).toContain(queued!.id)
    await db.update(variants).set({ stock: reading.stock }).where(eq(variants.id, reading.id))
  })
})

describe('the side cookie (§17.3)', () => {
  it('is not written while one side is off', async () => {
    await womenOnly()
    await setSideAction('men')
    expect(jar.has('monocuff_side')).toBe(false)
    await bothOpen()
    await setSideAction('men')
    expect(jar.get('monocuff_side')).toBe('men')
  })
})
