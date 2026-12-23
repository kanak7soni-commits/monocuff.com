import { STARTING_RULES } from '@/lib/shop-rules'
import { execFileSync } from 'node:child_process'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addOlderWomenRows } from './older-rows'
import { jar } from './setup'
import { notifyMeAction, setSideAction } from '@/app/actions/subscriptions'
import { notifyBackInStock } from '@/server/back-in-stock'
import { addToBag, getBagCount, getCart, removeLine, setLineQuantity } from '@/server/cart'
import { db } from '@/server/db/client'
import { cartLines, carts, notifyRequests, orders, outbox, productColours, products, rateLimitHits, siteDocuments, variants, wishlistItems } from '@/server/db/schema'
import { applyPaymentOutcome, placeOrder, retryPayment } from '@/server/orders'
import { getReturnable, pickupDates, requestReturn } from '@/server/returns'
import { sendDueMessages } from '@/server/send-messages'
import { requireViewer } from '@/server/session'
import { getWishlistView } from '@/server/shopper'
import { addToWishlist, getWishlist } from '@/server/wishlist'
import { setWishlistAction } from '@/app/actions/wishlist'

/*
 * Customers holding a women's piece from before the shop sold men only (design/STITCHFORD.md §3),
 * against a real database with the rows an older database may hold (tests/integration/older-rows.ts):
 * the bag keeps it apart, uncounted and unpriced (totals, GST and the payment limits from the shirts
 * only); every step that would sell it is refused; checkout compares what a page showed and orders
 * what is on sale, the rest kept in the bag; an order placed while it was sold is paid, exchanged
 * and kept; Notify me and back-in-stock messages for it wait; the side cookie is never written.
 */

let dress: Awaited<ReturnType<typeof addOlderWomenRows>>

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  dress = await addOlderWomenRows()
}, 180_000)
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

async function variant(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, productId: products.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
    .orderBy(variants.id)
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row
}

async function stockOf(variantId: number) {
  const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variantId))
  return row!.stock
}

/** A bag line saved while the piece was on sale, in this browser's bag. */
async function olderBagLine(variantId: number) {
  const viewer = await requireViewer()
  let [cart] = await db.select({ id: carts.id }).from(carts).where(eq(carts.sessionId, viewer.sessionId))
  if (!cart) [cart] = await db.insert(carts).values({ sessionId: viewer.sessionId }).returning({ id: carts.id })
  await db.insert(cartLines).values({ cartId: cart!.id, variantId, quantity: 1, addedAt: new Date('2026-11-01T10:00:00+05:30') })
}

/** As the database was while it sold women too: for orders placed before the change. */
async function whileWomenWasSold<T>(run: () => Promise<T>): Promise<T> {
  await db.update(siteDocuments).set({ published: { women: true, men: true } }).where(eq(siteDocuments.key, 'settings.sides'))
  try {
    return await run()
  } finally {
    await db.update(siteDocuments).set({ published: { women: false, men: true } }).where(eq(siteDocuments.key, 'settings.sides'))
  }
}

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }
function checkout(payment: unknown, overrides: Record<string, unknown> = {}) {
  return { mobile: '99000 12345', email: 'meera.iyer@example.in', whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment, ...overrides }
}

/** What the checkout page showed: its lines and total, as the form posts them. */
async function shown() {
  const cart = await getCart()
  return { lines: cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), total: cart.totals.total }
}

describe('the bag', () => {
  it('keeps a women’s line saved before apart, uncounted and unpriced', async () => {
    const oxford = await variant('the-oxford-shirt', 'L')
    expect((await addToBag(oxford.id)).ok).toBe(true)
    await olderBagLine(dress.variantId('M'))
    const cart = await getCart()
    expect(cart.lines.map((l) => l.name)).toEqual(['The Oxford Shirt'])
    expect(cart.unavailable.map((l) => l.name)).toEqual(['The Wrap Dress'])
    expect(cart.totals.itemCount).toBe(1)
    expect(await getBagCount()).toBe(1)
    // The total, its GST and the payment limits follow the shirt only.
    expect(cart.totals.subtotal).toBe(999_00)
    expect(cart.totals.total).toBe(999_00)
    expect(cart.totals.tax).toBe(47_57)
    expect(cart.totals.upiAvailable).toBe(true)
  })

  it('refuses to add the women’s piece or change its quantity, but lets it be removed', async () => {
    await olderBagLine(dress.variantId('S'))
    expect(await addToBag(dress.variantId('S'))).toEqual({ ok: false, message: 'This item is no longer available.' })
    expect(await addToBag(dress.variantId('L'))).toEqual({ ok: false, message: 'This item is no longer available.' })
    const cart = await getCart()
    const line = cart.unavailable[0]!
    expect(await setLineQuantity(line.id, 2)).toEqual({ ok: false, message: 'This item is no longer available.', cart })
    expect((await removeLine(line.id)).ok).toBe(true)
    expect((await getCart()).unavailable).toEqual([])
  })
})

describe('the wishlist', () => {
  it('keeps a women’s piece saved before apart, in the colour saved, and refuses a new one', async () => {
    const oxford = await variant('the-oxford-shirt', 'M')
    expect(await addToWishlist(oxford.productId)).toBe(true)
    const viewer = await requireViewer()
    const [ink] = await db.select({ id: productColours.id }).from(productColours).where(eq(productColours.productId, dress.productId))
    await db.insert(wishlistItems).values({ sessionId: viewer.sessionId, productId: dress.productId, colourId: ink!.id, size: 'M' })

    expect(await addToWishlist(dress.productId)).toBe(false)
    expect((await getWishlist()).map((w) => w.productId)).toEqual([oxford.productId])
    const view = await getWishlistView()
    expect(view.pieces.map((p) => p.name)).toEqual(['The Oxford Shirt'])
    expect(view.unavailable.map((p) => [p.name, p.colourName, p.image.src])).toEqual([['The Wrap Dress', 'Ink', '/images/products/the-wrap-dress/ink-front.jpg']])
    // Nothing is removed by us.
    expect(await db.select().from(wishlistItems).where(eq(wishlistItems.productId, dress.productId))).toHaveLength(1)
  })

  it('refuses the women’s piece from a page drawn before, saying why, and starts no session for it', async () => {
    const refused = { ok: false, message: 'This item is no longer available.' }
    // A first visit: no session yet, and none is started for a save that is refused, nor to take out what was never saved.
    expect(await setWishlistAction(dress.productId, {}, true)).toEqual(refused)
    expect(await setWishlistAction(dress.productId, {}, false)).toMatchObject({ ok: true, saved: false })
    expect(jar.has('stitchford_session')).toBe(false)
    // A shirt is saved as ever, starting the session.
    const oxford = await variant('the-oxford-shirt', 'M')
    expect(await setWishlistAction(oxford.productId, {}, true)).toEqual({ ok: true, saved: true })
    expect(jar.has('stitchford_session')).toBe(true)
    expect(await setWishlistAction(dress.productId, {}, true)).toEqual(refused)
  })
})

describe('checkout', () => {
  it('refuses Pay with the new total when the page showed the women’s piece, reserves nothing, and orders the shirts on a second press', async () => {
    const oxford = await variant('the-oxford-shirt', 'M')
    await addToBag(oxford.id)
    await olderBagLine(dress.variantId('M'))
    // A page drawn while the dress was on sale showed both lines.
    const expected = { lines: [{ variantId: oxford.id, quantity: 1 }, { variantId: dress.variantId('M'), quantity: 1 }], total: 999_00 + dress.price }
    const stockBefore = await stockOf(oxford.id)
    const ordersBefore = (await db.select({ id: orders.id }).from(orders)).length
    const refused = await placeOrder(checkout({ method: 'card' }, { expected }))
    expect(refused.ok).toBe(false)
    if (refused.ok) return
    expect(refused.unavailable).toEqual({ names: ['The Wrap Dress'], total: 999_00 })
    expect(refused.message).toBe('The Wrap Dress is no longer available, so it is not included in this order. Your total is now ₹999. You have not been charged. Please review your order and place it again.')
    expect(await stockOf(oxford.id)).toBe(stockBefore)
    expect((await db.select({ id: orders.id }).from(orders)).length).toBe(ordersBefore)

    // A second press, with what the page now shows, places the order for the shirt.
    const placed = await placeOrder(checkout({ method: 'card' }, { expected: await shown() }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    const after = await getCart()
    expect(after.lines).toEqual([])
    // The line no longer available stays in the bag until the customer removes it.
    expect(after.unavailable.map((l) => l.name)).toEqual(['The Wrap Dress'])
  })

  it('refuses the order when every piece shown is unavailable', async () => {
    await olderBagLine(dress.variantId('L'))
    const expected = { lines: [{ variantId: dress.variantId('L'), quantity: 1 }], total: dress.price }
    const refused = await placeOrder(checkout({ method: 'cod' }, { expected }))
    expect(refused).toMatchObject({ ok: false, unavailable: { names: [], total: null } })
    expect(refused.ok ? '' : refused.message).toBe('The items in your bag are no longer available, so your order could not be placed. You have not been charged. Please add other items to your bag to continue.')
  })

  it('pays an order placed before the change after it', async () => {
    const placed = await whileWomenWasSold(async () => {
      await addToBag(dress.variantId('L'))
      return placeOrder(checkout({ method: 'card' }, { expected: await shown() }))
    })
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    const [order] = await db.select({ status: orders.status }).from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order!.status).toBe('confirmed')
  })

  it('honours an order with the women’s piece on its payment page: Try again, then paid, the bag keeping what was not ordered', async () => {
    const oxford = await variant('the-oxford-shirt', 'S')
    const stockBefore = await stockOf(dress.variantId('S'))
    const placed = await whileWomenWasSold(async () => {
      await addToBag(dress.variantId('S'))
      await addToBag(oxford.id)
      const order = await placeOrder(checkout({ method: 'card' }, { expected: await shown() }))
      // While it waits for payment, another size goes in the bag; then the shop sells men only.
      await addToBag(dress.variantId('M'))
      return order
    })
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    // The bag still holds what was ordered until it is paid for: the shirt on sale, both dresses apart.
    const waiting = await getCart()
    expect(waiting.lines.map((l) => l.name)).toEqual(['The Oxford Shirt'])
    expect(waiting.unavailable.map((l) => [l.name, l.size])).toEqual([
      ['The Wrap Dress', 'S'],
      ['The Wrap Dress', 'M'],
    ])

    // The first attempt is declined; "Try again" starts another for the same order and amount.
    await applyPaymentOutcome(placed.paymentId!, { kind: 'failed', reason: 'Declined by your bank' })
    const retry = await retryPayment(placed.orderNumber, { method: 'upi', flow: 'qr' })
    expect(retry.ok).toBe(true)
    if (!retry.ok) return
    await applyPaymentOutcome(retry.paymentId!, { kind: 'captured' })
    const [order] = await db.select({ status: orders.status }).from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order!.status).toBe('confirmed')
    // The dress stays sold to this order: its stock is not put back.
    expect(await stockOf(dress.variantId('S'))).toBe(stockBefore - 1)
    // Only the lines ordered leave the bag; the size added later stays apart until removed.
    const after = await getCart()
    expect(after.lines).toEqual([])
    expect(after.unavailable.map((l) => [l.name, l.size])).toEqual([['The Wrap Dress', 'M']])
    const sent = await db.select({ body: outbox.body }).from(outbox).where(eq(outbox.template, 'order-confirmed'))
    expect(sent.some((m) => m.body.includes(placed.orderNumber))).toBe(true)
  })
})

describe('placed orders carry on', () => {
  it('offers exchange sizes for the women’s piece of an order delivered before the change', async () => {
    const placed = await whileWomenWasSold(async () => {
      await addToBag(dress.variantId('S'))
      return placeOrder(checkout({ method: 'card' }, { expected: await shown() }))
    })
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    const today = new Date().toISOString().slice(0, 10)
    await db.update(orders).set({ status: 'delivered', estimatedDelivery: today }).where(eq(orders.number, placed.orderNumber))
    const info = await getReturnable(placed.orderNumber)
    expect(info?.open).toBe(true)
    const line = info!.lines[0]!
    const result = await requestReturn({
      orderNumber: placed.orderNumber,
      lines: [{ orderLineId: line.orderLineId, quantity: 1, reason: 'Too small', resolution: 'exchange', exchangeSize: 'M' }],
      pickupDate: pickupDates(STARTING_RULES)[0]!,
      refundTo: 'original',
    })
    expect(result).toMatchObject({ ok: true })
  })
})

describe('Notify me and the back-in-stock messages', () => {
  it('refuses a request for a size of the women’s piece', async () => {
    expect(await notifyMeAction(dress.variantId('M'), 'meera.iyer@example.in')).toEqual({ ok: false, message: 'This item is no longer available.' })
    expect(await db.select().from(notifyRequests).where(eq(notifyRequests.contact, 'meera.iyer@example.in'))).toHaveLength(0)
  })

  it('keeps an older request for it waiting when stock arrives, and does not send a message written about it', async () => {
    const size = dress.variantId('L')
    await db.insert(notifyRequests).values({ variantId: size, contact: 'rohan@example.in' })
    await db.update(variants).set({ stock: 2 }).where(eq(variants.id, size))
    expect(await db.transaction((tx) => notifyBackInStock(tx, [size]))).toBe(0)
    expect(await db.select().from(notifyRequests).where(and(eq(notifyRequests.variantId, size), isNull(notifyRequests.notifiedAt)))).toHaveLength(1)

    const message = { channel: 'email', recipient: 'rohan@example.in', template: 'back-in-stock', nextAttemptAt: sql`now()` } as const
    await db.insert(outbox).values([
      { ...message, productSlug: 'the-wrap-dress', subject: 'The Wrap Dress, size L, is back in stock', body: 'The Wrap Dress, size L, is back in stock. You can order it at http://localhost:3000/products/the-wrap-dress.' },
      { ...message, productSlug: 'the-oxford-shirt', subject: 'The Oxford Shirt in White, size 3XL, is back in stock', body: 'The Oxford Shirt in White, size 3XL, is back in stock. You can order it at http://localhost:3000/products/the-oxford-shirt.' },
    ])
    const sent: (string | null)[] = []
    await sendDueMessages({
      senders: {
        email: {
          service: 'Stand-in',
          channel: 'email',
          send: async (m) => {
            sent.push(m.subject)
            return { ok: true, reference: null }
          },
        },
      },
    })
    // The shirt's message goes; the dress's stays.
    expect(sent).toEqual(['The Oxford Shirt in White, size 3XL, is back in stock'])
  })
})

describe('the side cookie', () => {
  it('is never written: the shop sells men only', async () => {
    await setSideAction('men')
    await setSideAction('women')
    expect(jar.has('stitchford_side')).toBe(false)
  })
})
