import { execSync } from 'node:child_process'
import { and, desc, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { db } from '@/server/db/client'
import { orders, outbox, products, variants, carts, users } from '@/server/db/schema'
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

async function variantId(slug: string, size: string, colour?: string) {
  const rows = await db
    .select({ id: variants.id, colourId: variants.colourId, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
  const row = colour ? rows.find(() => true) : rows[0]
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
    const coat = await variantId('the-ink-coat', 'S')
    const slip = await variantId('the-bias-slip', 'S')
    expect((await addToBag(coat.id)).ok).toBe(true)
    const res = await addToBag(slip.id)
    expect(res.ok).toBe(true)
    const cart = await getCart()
    expect(cart.totals.total).toBe(88_300_00)
    expect(Math.round(cart.totals.tax / 100)).toBe(13_469)
    expect(cart.lines[0]!.sizeLabel).toBe('Size S (UK 8)')

    const m = await variantId('the-ink-coat', 'M') // 2 in stock
    expect((await addToBag(m.id, 2)).ok).toBe(true)
    const tooMany = await addToBag(m.id, 1)
    expect(tooMany.ok).toBe(false)
    const line = (await getCart()).lines.find((l) => l.variantId === m.id)!
    expect((await setLineQuantity(line.id, 3)).ok).toBe(false)
    expect((await setLineQuantity(line.id, 0)).ok).toBe(true)
  })

  it('refuses sold-out sizes', async () => {
    const l = await variantId('the-ink-coat', 'L')
    const res = await addToBag(l.id)
    expect(res).toEqual({ ok: false, message: 'Size L is sold out.' })
  })
})

describe('checkout and payment', () => {
  it('places a UPI order, holds stock, and confirms on approval', async () => {
    const gloves = await variantId('the-driving-gloves', '8')
    await addToBag(gloves.id)
    const result = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'ananyarao@okicici' }))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.next.kind).toBe('approve_in_upi_app')
    const [after] = await db.select().from(variants).where(eq(variants.id, gloves.id))
    expect(after!.stock).toBe(gloves.stock - 1)

    await applyPaymentOutcome(result.paymentId!, { kind: 'captured' })
    const order = await getOrderForViewer(result.orderNumber)
    expect(order!.status).toBe('confirmed')
    expect(order!.paymentStatus).toBe('paid')
    expect(order!.total).toBe(8_900_00)
    expect(order!.cgst + order!.sgst).toBe(order!.taxTotal)
    expect((await getCart()).lines).toHaveLength(0)
    const [msg] = await db.select().from(outbox).where(eq(outbox.template, 'order-confirmed')).orderBy(desc(outbox.createdAt)).limit(1)
    expect(msg!.body).toContain(result.orderNumber)
    // Applying the same verdict twice changes nothing.
    await applyPaymentOutcome(result.paymentId!, { kind: 'failed', reason: 'late' })
    expect((await getOrderForViewer(result.orderNumber))!.status).toBe('confirmed')
  })

  it('lets the shopper retry after a failed payment, and releases stock when time runs out', async () => {
    const crew = await variantId('the-moss-crew', 'M')
    await addToBag(crew.id)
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
    const [restored] = await db.select().from(variants).where(eq(variants.id, crew.id))
    expect(restored!.stock).toBe(crew.stock)
    expect((await getOrderForViewer(first.orderNumber))!.status).toBe('cancelled')
  })

  it('applies the UPI and cash-on-delivery limits and validates the address', async () => {
    const coat = await variantId('the-ink-coat', 'XS')
    await addToBag(coat.id, 2) // ₹1,37,000
    const upi = await placeOrder(checkout({ method: 'upi', flow: 'qr' }))
    expect(upi.ok).toBe(false)
    const cod = await placeOrder(checkout({ method: 'cod' }))
    expect(cod.ok).toBe(false)
    const badPin = await placeOrder(checkout({ method: 'card' }, { address: { ...address, pin: '400050', stateCode: '07' } }))
    expect(badPin.ok).toBe(false)
    if (!badPin.ok) expect(badPin.fieldErrors?.['address.stateCode']).toContain('Maharashtra')
  })

  it('confirms cash on delivery at once for orders up to ₹50,000', async () => {
    const gloves = await variantId('the-driving-gloves', '7')
    await addToBag(gloves.id)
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
    const crew = await variantId('the-merino-crew', 'L')
    await addToBag(crew.id)
    await toggleWishlist((await db.select().from(products).where(eq(products.slug, 'the-roll-neck')))[0]!.id)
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
    expect((await getCart()).lines.some((l) => l.variantId === crew.id)).toBe(true)
    expect((await getWishlist()).length).toBe(1)
    const [cart] = await db.select().from(carts).where(eq(carts.userId, user!.id))
    expect(cart).toBeTruthy()
  })
})

describe('returns', () => {
  it('opens a return for the Pinafore within 30 days and keeps the window closed for older orders', async () => {
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    await signInAs(ananya!.id)

    const now = new Date('2026-10-26T06:00:00Z')
    const info = await getReturnable('MC-0371', now)
    expect(info!.open).toBe(true)
    const pinafore = info!.lines.find((l) => l.name === 'The Pinafore')!
    const shirt = info!.lines.find((l) => l.name === 'The Atelier Shirt')!
    expect(pinafore.quantity).toBe(1)
    expect(shirt.quantity).toBe(0)
    expect(shirt.inReturn?.number).toBe('RT-0119')

    const done = await requestReturn(
      { orderNumber: 'MC-0371', lines: [{ orderLineId: pinafore.orderLineId, quantity: 1, reason: 'Too big', resolution: 'refund' }], pickupDate: info!.pickupDates[0], refundTo: 'original' },
      now,
    )
    expect(done.ok).toBe(true)
    if (done.ok) expect(done.returnNumber).toBe('RT-0120')

    const old = await getReturnable('MC-0322', now)
    expect(old!.open).toBe(false)
  })
})
