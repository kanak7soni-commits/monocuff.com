import { execSync } from 'node:child_process'
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { db } from '@/server/db/client'
import { carts, orders, outbox, payments, products, returns, users, variants } from '@/server/db/schema'
import { addToBag, getCart } from '@/server/cart'
import { applyPaymentOutcome, expireStaleOrders, getOrderForViewer, placeOrder, REFUND_DUE, type PlaceOrderResult } from '@/server/orders'
import { getReturnable, requestReturn } from '@/server/returns'
import { getViewer, signInAs } from '@/server/session'

/*
 * What happens when things happen at the same moment: shoppers buying the last piece, a double
 * click on Place order or Add to bag, a payment approved twice or as its time runs out. Each
 * shopper is a browser of its own (asBrowser), and their requests really do run at once.
 */

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})
beforeEach(() => jar.clear())

async function variantOf(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
    .orderBy(asc(variants.id))
    .limit(1)
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row
}

async function stockOf(id: number) {
  const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, id))
  return row!.stock
}

function checkout(name: string, mobile: string, payment: unknown = { method: 'card' }, email = 'shopper@example.in') {
  return {
    mobile,
    email,
    whatsappUpdates: false,
    newsletter: false,
    address: { fullName: name, pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', city: 'Bengaluru', stateCode: '29' },
    billingSame: true,
    deliveryMethod: 'standard',
    payment,
  }
}

/** A shopper in a browser of their own with this piece in the bag. */
async function shopperWith(variantId: number, quantity = 1): Promise<Browser> {
  const browser = newBrowser()
  await asBrowser(browser, async () => {
    const added = await addToBag(variantId, quantity)
    if (!added.ok) throw new Error(added.message)
  })
  return browser
}

describe('the last piece', () => {
  it('goes to one of two shoppers who place their orders at the same moment, and stock never goes below zero', async () => {
    const oxford = await variantOf('the-oxford-shirt', 'M')
    await db.update(variants).set({ stock: 1 }).where(eq(variants.id, oxford.id))
    const [first, second] = [await shopperWith(oxford.id), await shopperWith(oxford.id)]

    const results = await Promise.all([
      asBrowser(first, () => placeOrder(checkout('Meera Iyer', '99000 12345'))),
      asBrowser(second, () => placeOrder(checkout('Rhea Kapoor', '99000 54321'))),
    ])
    const placed = results.filter((r): r is Extract<PlaceOrderResult, { ok: true }> => r.ok)
    const refused = results.filter((r) => !r.ok)
    expect(placed).toHaveLength(1)
    expect(refused).toEqual([{ ok: false, message: 'The Oxford Shirt in White, size M (40), is now sold out. Please remove it from your bag.' }])
    expect(await stockOf(oxford.id)).toBe(0)
    // The shopper who missed out keeps the piece in the bag to see it is sold out; no order was made for them.
    const [made] = await db.select({ n: count() }).from(orders).where(sql`${orders.shippingAddress}->>'fullName' in ('Meera Iyer', 'Rhea Kapoor')`)
    expect(made!.n).toBe(1)
  })

  it('goes to exactly as many shoppers as there are pieces when many check out at once', async () => {
    const linen = await variantOf('the-band-collar-linen', 'S')
    await db.update(variants).set({ stock: 3 }).where(eq(variants.id, linen.id))
    const browsers = await Promise.all(Array.from({ length: 8 }, () => shopperWith(linen.id)))
    const results = await Promise.all(
      browsers.map((browser, i) => asBrowser(browser, () => placeOrder(checkout(`Shopper ${i}`, `9900077${String(i).padStart(3, '0')}`)))),
    )
    expect(results.filter((r) => r.ok)).toHaveLength(3)
    expect(results.filter((r) => !r.ok)).toHaveLength(5)
    expect(await stockOf(linen.id)).toBe(0)
  })
})

describe('a piece held by an order whose time to pay has run out', () => {
  it('is released when another shopper checks out with it, even before the scheduled job runs', async () => {
    const cuban = await variantOf('the-striped-cuban', 'M')
    await db.update(variants).set({ stock: 1 }).where(eq(variants.id, cuban.id))
    // The second shopper put the last one in the bag while it was still free.
    const [first, second] = [await shopperWith(cuban.id), await shopperWith(cuban.id)]
    const held = await asBrowser(first, () => placeOrder(checkout('Meera Iyer', '99000 12345', { method: 'upi', flow: 'qr' })))
    if (!held.ok) throw new Error(held.message)
    expect(await stockOf(cuban.id)).toBe(0)
    await db.update(orders).set({ paymentDueBy: new Date(Date.now() - 60_000) }).where(eq(orders.number, held.orderNumber))

    const result = await asBrowser(second, () => placeOrder(checkout('Rhea Kapoor', '99000 54321')))
    expect(result.ok).toBe(true)
    expect(await stockOf(cuban.id)).toBe(0)
    const [expired] = await db.select({ status: orders.status }).from(orders).where(eq(orders.number, held.orderNumber))
    expect(expired!.status).toBe('cancelled')
  })
})

describe('a double click on Place order', () => {
  it('leaves one order waiting for payment and holds the pieces once', async () => {
    const poplin = await variantOf('the-poplin-shirt', 'L')
    const browser = await shopperWith(poplin.id)
    const results = await Promise.all([
      asBrowser(browser, () => placeOrder(checkout('Meera Iyer', '99000 12345', { method: 'upi', flow: 'qr' }))),
      asBrowser(browser, () => placeOrder(checkout('Meera Iyer', '99000 12345', { method: 'upi', flow: 'qr' }))),
    ])
    expect(results.every((r) => r.ok)).toBe(true)
    const numbers = results.flatMap((r) => (r.ok ? [r.orderNumber] : []))
    const states = await db.select({ status: orders.status }).from(orders).where(inArray(orders.number, numbers))
    expect(states.filter((s) => s.status === 'pending_payment')).toHaveLength(1)
    expect(await stockOf(poplin.id)).toBe(poplin.stock - 1)
  })
})

describe('payment outcomes', () => {
  async function unpaid(slug: string, size: string) {
    const piece = await variantOf(slug, size)
    const browser = await shopperWith(piece.id)
    const result = await asBrowser(browser, () => placeOrder(checkout('Meera Iyer', '99000 12345', { method: 'upi', flow: 'qr' }, 'meera.iyer@example.in')))
    if (!result.ok || !result.paymentId) throw new Error('not placed')
    return { piece, browser, orderNumber: result.orderNumber, paymentId: result.paymentId }
  }

  async function confirmations(orderNumber: string) {
    const [row] = await db
      .select({ n: count() })
      .from(outbox)
      .where(and(eq(outbox.template, 'order-confirmed'), eq(outbox.channel, 'email'), sql`${outbox.body} like ${`%${orderNumber}%`}`))
    return row!.n
  }

  it('confirms the order once when the gateway reports the same payment twice at once', async () => {
    const { browser, orderNumber, paymentId } = await unpaid('the-striped-cuban', 'S')
    await Promise.all([applyPaymentOutcome(paymentId, { kind: 'captured' }), applyPaymentOutcome(paymentId, { kind: 'captured' })])
    const order = await asBrowser(browser, () => getOrderForViewer(orderNumber))
    expect(order).toMatchObject({ status: 'confirmed', paymentStatus: 'paid' })
    expect(await confirmations(orderNumber)).toBe(1)
    const [payment] = await db.select().from(payments).where(eq(payments.id, paymentId))
    expect(payment!.events.filter((e) => e.type === 'captured')).toHaveLength(1)
  })

  it('either confirms the order or releases it when the money arrives as its time runs out, never both', async () => {
    const { piece, browser, orderNumber, paymentId } = await unpaid('the-linen-shirt', 'L')
    await db.update(orders).set({ paymentDueBy: new Date(Date.now() - 1000) }).where(eq(orders.number, orderNumber))
    await Promise.all([expireStaleOrders(), applyPaymentOutcome(paymentId, { kind: 'captured' })])

    const order = (await asBrowser(browser, () => getOrderForViewer(orderNumber)))!
    const [payment] = await db.select().from(payments).where(eq(payments.id, paymentId))
    if (order.status === 'confirmed') {
      expect(await stockOf(piece.id)).toBe(piece.stock - 1)
      expect(payment!.status).toBe('captured')
      expect(await confirmations(orderNumber)).toBe(1)
    } else {
      // Released first: the piece is back on sale and the money is marked to be refunded.
      expect(order.status).toBe('cancelled')
      expect(await stockOf(piece.id)).toBe(piece.stock)
      expect(payment!.events.map((e) => e.type)).toContain(REFUND_DUE)
      expect(await confirmations(orderNumber)).toBe(0)
    }
  })
})

describe('a double click on Add to bag', () => {
  it('never fails, even on a new visitor’s first click, which also makes the session and the bag', async () => {
    const poplin = await variantOf('the-poplin-shirt', 'XL')
    const browser = newBrowser()
    const results = await asBrowser(browser, () => Promise.all([addToBag(poplin.id), addToBag(poplin.id)]))
    expect(results.every((r) => r.ok)).toBe(true)
    const viewer = await asBrowser(browser, getViewer)
    const [bags] = await db.select({ n: count() }).from(carts).where(eq(carts.sessionId, viewer!.sessionId))
    expect(bags!.n).toBe(1)
    expect((await asBrowser(browser, getCart)).lines).toHaveLength(1)
  })

  it('adds both clicks to the line, and never takes it past the limit', async () => {
    const poplin = await variantOf('the-poplin-shirt', 'M')
    const browser = await shopperWith((await variantOf('the-band-collar-linen', 'M')).id)
    const results = await asBrowser(browser, () => Promise.all([addToBag(poplin.id), addToBag(poplin.id)]))
    expect(results.every((r) => r.ok)).toBe(true)
    const line = () => asBrowser(browser, getCart).then((cart) => cart.lines.find((l) => l.variantId === poplin.id))
    expect((await line())!.quantity).toBe(2)

    // Five at most: two more twice at once, and only one of them fits.
    const more = await asBrowser(browser, () => Promise.all([addToBag(poplin.id, 2), addToBag(poplin.id, 2)]))
    expect(more.filter((r) => r.ok)).toHaveLength(1)
    expect(more.find((r) => !r.ok)).toMatchObject({ ok: false, message: expect.stringMatching(/^(You can add up to 5 of each item|Only \d+ left)/) })
    expect((await line())!.quantity).toBe(4)
  })
})

describe('checking out with another account’s details', () => {
  it('places the order with a family member’s email address, which the account never signs in with', async () => {
    const [kabir] = await db.select().from(users).where(eq(users.mobile, '+919811027364'))
    const order = (email: string) =>
      asBrowser(newBrowser(), async () => {
        await signInAs(kabir!.id)
        const added = await addToBag((await variantOf('the-poplin-shirt', 'L')).id)
        if (!added.ok) throw new Error(added.message)
        const result = await placeOrder(checkout('Kabir Mehta', '98110 27364', { method: 'card' }, email))
        if (!result.ok) throw new Error(result.message)
        return (await db.select({ email: orders.email }).from(orders).where(eq(orders.number, result.orderNumber)))[0]!.email
      })
    const kept = async () => (await db.select({ email: users.email, confirmed: users.emailVerifiedAt }).from(users).where(eq(users.id, kabir!.id)))[0]

    // An account that signs in by mobile and has no address keeps this one to write to, and only for that.
    await db.update(users).set({ email: null }).where(eq(users.id, kabir!.id))
    expect(await order('ananya.rao@gmail.com')).toBe('ananya.rao@gmail.com')
    expect(await kept()).toEqual({ email: 'ananya.rao@gmail.com', confirmed: null })

    // Its own address stays as it is, whatever an order was given.
    await db.update(users).set({ email: 'kabir.mehta@gmail.com' }).where(eq(users.id, kabir!.id))
    expect(await order('ananya.rao@gmail.com')).toBe('ananya.rao@gmail.com')
    expect(await kept()).toEqual({ email: 'kabir.mehta@gmail.com', confirmed: null })
  })
})

describe('a double click on Request return', () => {
  it('books one collection and refuses the second request for the same item', async () => {
    const [ananya] = await db.select({ id: users.id }).from(users).where(eq(users.mobile, '+919820041873'))
    const browser = newBrowser()
    // SF-0371 was delivered recently enough to be returned on 16 October (within its 15 days).
    const now = new Date('2026-10-16T06:00:00Z')
    const results = await asBrowser(browser, async () => {
      await signInAs(ananya!.id)
      const info = await getReturnable('SF-0371', now)
      const piece = info!.lines.find((l) => l.quantity > 0)!
      const request = {
        orderNumber: 'SF-0371',
        lines: [{ orderLineId: piece.orderLineId, quantity: piece.quantity, reason: 'Too big', resolution: 'refund' }],
        pickupDate: info!.pickupDates[0],
        refundTo: 'original',
      }
      return Promise.all([requestReturn(request, now), requestReturn(request, now)])
    })
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, message: 'One of the items can no longer be returned. Please reload the page and try again.' })
    const booked = results.flatMap((r) => (r.ok ? [r.returnNumber] : []))
    const [made] = await db.select({ n: count() }).from(returns).where(inArray(returns.number, booked))
    expect(made!.n).toBe(1)
  })
})

describe('a shop with a large catalogue and years of orders', () => {
  it('has an index for every reference between its tables, so that no page or deletion reads a whole table to follow one', async () => {
    const rows = await db.execute<{ reference: string }>(sql`
      select c.conrelid::regclass || '.' || a.attname as reference
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace and c.confrelid <> 'staff'::regclass
        and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
      order by 1`)
    // Tables of a few rows, and references followed from the other side alone. People of the office are never deleted.
    expect(rows.map((row) => row.reference)).toEqual(['discounts.collection_id', 'order_notes.return_id', 'products.fabric_id', 'return_lines.refund_id', 'wishlist_items.colour_id'])
  })
})
