import { execSync } from 'node:child_process'
import { and, asc, desc, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { db } from '@/server/db/client'
import { orders, outbox, productColours, products, siteDocuments, variants, carts, users } from '@/server/db/schema'
import { addToBag, getCart, setLineQuantity } from '@/server/cart'
import { applyPaymentOutcome, expireStaleOrders, getOrderForViewer, placeOrder, retryPayment } from '@/server/orders'
import { sendCode, verifyCode } from '@/server/auth'
import { getReturnable, requestReturn } from '@/server/returns'
import { toggleWishlist, getWishlist } from '@/server/wishlist'
import { getSignedInUser, signInAs } from '@/server/session'

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})

beforeEach(() => jar.clear())

/** A size of a product, in `colour` or else its first colour. */
async function variantId(slug: string, size: string, colour?: string) {
  const rows = await db
    .select({ id: variants.id, colourId: variants.colourId, stock: variants.stock, colour: productColours.name })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
    .orderBy(asc(variants.id))
  const row = colour ? rows.find((r) => r.colour === colour) : rows[0]
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row
}

const address = {
  fullName: 'Ananya Rao',
  pin: '400050',
  line1: 'Flat 12B, Sea Breeze Apartments',
  line2: 'Carter Road, Bandra West',
  landmark: 'Opposite Otters Club',
  city: 'Mumbai',
  stateCode: '27',
}

function checkout(payment: unknown, overrides: Record<string, unknown> = {}) {
  return {
    mobile: '98200 41873',
    email: 'guest.shopper@gmail.com',
    whatsappUpdates: true,
    newsletter: false,
    address,
    billingSame: true,
    deliveryMethod: 'standard',
    payment,
    ...overrides,
  }
}

describe('bag', () => {
  it('adds items, prices them with GST included and caps at stock', async () => {
    const oxford = await variantId('the-oxford-shirt', 'S')
    const cuban = await variantId('the-cuban-collar-shirt', 'S')
    expect((await addToBag(oxford.id)).ok).toBe(true)
    const res = await addToBag(cuban.id)
    expect(res.ok).toBe(true)
    const cart = await getCart()
    expect(cart.totals.total).toBe(1_698_00)
    // 5% GST on a shirt of ₹2,500 or less, inside the price: ₹47.57 and ₹33.29.
    expect(Math.round(cart.totals.tax / 100)).toBe(81)
    expect(cart.lines[0]!.sizeLabel).toBe('Size S (38)')

    const m = await variantId('the-oxford-shirt', 'L', 'Sky') // 2 in stock
    expect(m.stock).toBe(2)
    expect((await addToBag(m.id, 2)).ok).toBe(true)
    const tooMany = await addToBag(m.id, 1)
    expect(tooMany.ok).toBe(false)
    const line = (await getCart()).lines.find((l) => l.variantId === m.id)!
    expect((await setLineQuantity(line.id, 3)).ok).toBe(false)
    expect((await setLineQuantity(line.id, 0)).ok).toBe(true)
  })

  it('refuses sold-out sizes', async () => {
    const sold = await variantId('the-oxford-shirt', '3XL', 'White')
    const res = await addToBag(sold.id)
    expect(res).toEqual({ ok: false, message: 'Size 3XL is sold out.' })
  })
})

describe('checkout and payment', () => {
  it('places a UPI order, holds stock, and confirms on approval', async () => {
    const shirt = await variantId('the-oxford-shirt', 'L')
    await addToBag(shirt.id)
    const result = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'ananyarao@okicici' }))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.next.kind).toBe('approve_in_upi_app')
    const [after] = await db.select().from(variants).where(eq(variants.id, shirt.id))
    expect(after!.stock).toBe(shirt.stock - 1)

    await applyPaymentOutcome(result.paymentId!, { kind: 'captured' })
    const order = await getOrderForViewer(result.orderNumber)
    expect(order!.status).toBe('confirmed')
    expect(order!.paymentStatus).toBe('paid')
    expect(order!.total).toBe(999_00)
    expect(order!.cgst + order!.sgst).toBe(order!.taxTotal)
    expect((await getCart()).lines).toHaveLength(0)
    const [msg] = await db.select().from(outbox).where(eq(outbox.template, 'order-confirmed')).orderBy(desc(outbox.createdAt)).limit(1)
    expect(msg!.body).toContain(result.orderNumber)
    // Applying the same verdict twice changes nothing.
    await applyPaymentOutcome(result.paymentId!, { kind: 'failed', reason: 'late' })
    expect((await getOrderForViewer(result.orderNumber))!.status).toBe('confirmed')
  })

  it('lets the shopper retry after a failed payment, and releases stock when time runs out', async () => {
    const linen = await variantId('the-linen-shirt', 'M')
    await addToBag(linen.id)
    const first = await placeOrder(checkout({ method: 'card' }, { address: { ...address, pin: '110017', city: 'New Delhi', stateCode: '07' } }))
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.next).toEqual({ kind: 'redirect', url: `/pay/test/${first.paymentId}` })
    const placed = await getOrderForViewer(first.orderNumber)
    expect(placed!.igst).toBe(placed!.taxTotal) // Delhi: inter-state
    await applyPaymentOutcome(first.paymentId!, { kind: 'failed', reason: 'Declined by the bank' })
    const retry = await retryPayment(first.orderNumber, { method: 'upi', flow: 'qr' })
    expect(retry.ok).toBe(true)
    if (retry.ok) expect(retry.next.kind).toBe('scan_qr')

    await db.update(orders).set({ paymentDueBy: new Date(Date.now() - 1000) }).where(eq(orders.number, first.orderNumber))
    expect(await expireStaleOrders()).toBeGreaterThanOrEqual(1)
    const [restored] = await db.select().from(variants).where(eq(variants.id, linen.id))
    expect(restored!.stock).toBe(linen.stock)
    expect((await getOrderForViewer(first.orderNumber))!.status).toBe('cancelled')
  })

  it('applies the UPI and cash-on-delivery limits and validates the address', async () => {
    // The limits are the store's settings (Settings, Policies): set low here, so two shirts go over
    // both. They are checked against what is paid: ₹1,799 for any 2 shirts (STITCHFORD.md §6).
    const [policies] = await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.policies'))
    const lowered = { ...(policies!.published as Record<string, unknown>), upiMaxPerTransaction: 1_500_00, codMaxOrder: 1_500_00 }
    await db.update(siteDocuments).set({ published: lowered }).where(eq(siteDocuments.key, 'settings.policies'))
    try {
      const linen = await variantId('the-linen-shirt', 'S')
      await addToBag(linen.id, 2) // ₹2,398, ₹1,799 with the offer
      const upi = await placeOrder(checkout({ method: 'upi', flow: 'qr' }))
      expect(upi).toMatchObject({ ok: false, message: 'UPI is available on orders up to ₹1,500. Please choose another payment method.' })
      const cod = await placeOrder(checkout({ method: 'cod' }))
      expect(cod).toMatchObject({ ok: false, message: 'Cash on delivery is not available on orders above ₹1,500. Please choose another payment method.' })
    } finally {
      await db.update(siteDocuments).set({ published: policies!.published }).where(eq(siteDocuments.key, 'settings.policies'))
    }
    const badPin = await placeOrder(checkout({ method: 'card' }, { address: { ...address, pin: '400050', stateCode: '07' } }))
    expect(badPin.ok).toBe(false)
    if (!badPin.ok) expect(badPin.fieldErrors?.['address.stateCode']).toContain('Maharashtra')
  })

  it('confirms cash on delivery at once for an order within the cash limit', async () => {
    const shirt = await variantId('the-cuban-collar-shirt', 'M')
    await addToBag(shirt.id)
    const r = await placeOrder(checkout({ method: 'cod' }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const o = await getOrderForViewer(r.orderNumber)
    expect(o!.status).toBe('confirmed')
    expect(o!.paymentStatus).toBe('cash_on_delivery')
  })
})

describe('sign in with a one-time code', () => {
  it('sends a code, rejects a wrong one, signs in and keeps the anonymous bag', async () => {
    const linen = await variantId('the-band-collar-linen', 'L')
    await addToBag(linen.id)
    await toggleWishlist((await db.select().from(products).where(eq(products.slug, 'the-pinstripe-shirt')))[0]!.id)
    const sent = await sendCode('98200 41873')
    expect(sent.ok).toBe(true)
    const [msg] = await db.select().from(outbox).where(eq(outbox.recipient, '+919820041873')).orderBy(desc(outbox.createdAt)).limit(1)
    const code = msg!.body.slice(0, 6)
    expect(code).toMatch(/^\d{6}$/)
    const wrong = await verifyCode('9820041873', code === '000000' ? '111111' : '000000')
    expect(wrong.ok).toBe(false)
    const right = await verifyCode('+91 98200 41873', code)
    expect(right).toEqual({ ok: true, isNewCustomer: false })
    const user = await getSignedInUser()
    expect(user!.name).toBe('Ananya Rao')
    expect((await getCart()).lines.some((l) => l.variantId === linen.id)).toBe(true)
    expect((await getWishlist()).length).toBe(1)
    const [cart] = await db.select().from(carts).where(eq(carts.userId, user!.id))
    expect(cart).toBeTruthy()
  })
})

describe('returns', () => {
  it('opens a return for the Seersucker Shirt within 15 days and keeps the window closed for older orders', async () => {
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    await signInAs(ananya!.id)

    // Ten days after SF-0371 was delivered on 6 October: inside the 15-day window (STITCHFORD.md §5).
    const now = new Date('2026-10-16T06:00:00Z')
    const info = await getReturnable('SF-0371', now)
    expect(info!.open).toBe(true)
    const kept = info!.lines.find((l) => l.name === 'The Seersucker Shirt')!
    const returned = info!.lines.find((l) => l.name === 'The Madras Check Shirt')!
    expect(kept.quantity).toBe(1)
    expect(returned.quantity).toBe(0)
    expect(returned.inReturn?.number).toBe('RT-0119')

    const done = await requestReturn(
      { orderNumber: 'SF-0371', lines: [{ orderLineId: kept.orderLineId, quantity: 1, reason: 'Too big', resolution: 'refund' }], pickupDate: info!.pickupDates[0], refundTo: 'original' },
      now,
    )
    expect(done.ok).toBe(true)
    if (done.ok) expect(done.returnNumber).toBe('RT-0120')

    const old = await getReturnable('SF-0322', now)
    expect(old!.open).toBe(false)
  })
})
