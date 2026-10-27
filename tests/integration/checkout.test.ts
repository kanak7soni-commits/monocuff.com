import { execSync } from 'node:child_process'
import { and, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { db } from '@/server/db/client'
import { orders, payments, products, users, variants } from '@/server/db/schema'
import { addToBag, getCart } from '@/server/cart'
import { getCheckoutDefaults, getDeliveryTotals } from '@/server/checkout-defaults'
import { setOrderWhatsappUpdates } from '@/server/order-updates'
import { applyPaymentOutcome, placeOrder } from '@/server/orders'
import { getPaymentPage } from '@/server/payment-page'
import { signInAs } from '@/server/session'

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})

beforeEach(() => jar.clear())

async function variantId(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row
}

const address = {
  fullName: 'Meera Iyer',
  pin: '560001',
  line1: '22 Lavelle Road',
  line2: 'Ashok Nagar',
  landmark: '',
  city: 'Bengaluru',
  stateCode: '29',
}

function checkout(payment: unknown, overrides: Record<string, unknown> = {}) {
  return {
    mobile: '99000 12345',
    email: 'meera.iyer@example.in',
    whatsappUpdates: true,
    newsletter: false,
    address,
    billingSame: true,
    deliveryMethod: 'standard',
    payment,
    ...overrides,
  }
}

/** Runs `fn` as another browser (its own cookie jar), then restores this one. */
async function asStranger<T>(fn: () => Promise<T>): Promise<T> {
  const saved = new Map(jar)
  jar.clear()
  try {
    return await fn()
  } finally {
    jar.clear()
    for (const [k, v] of saved) jar.set(k, v)
  }
}

describe('getCheckoutDefaults', () => {
  it('is empty for a first-time visitor', async () => {
    expect(await getCheckoutDefaults()).toEqual({
      userId: null,
      firstName: null,
      mobile: '',
      email: '',
      whatsappUpdates: false,
      address: null,
      source: null,
    })
  })

  it('fills in a signed-in customer’s details and default address', async () => {
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    await signInAs(ananya!.id)
    const defaults = await getCheckoutDefaults()
    expect(defaults).toMatchObject({
      userId: ananya!.id,
      firstName: 'Ananya',
      mobile: '98200 41873',
      email: 'ananya.rao@gmail.com',
      source: 'account',
      address: {
        fullName: 'Ananya Rao',
        pin: '400050',
        city: 'Mumbai',
        stateCode: '27',
      },
    })
    expect(defaults.address!.line1.length).toBeGreaterThan(2)
    // Consent is never assumed: only a choice the customer made is carried over.
    expect(defaults.whatsappUpdates).toBe(Boolean(ananya!.marketingWhatsappConsentAt))
  })

  it('remembers a guest’s details from the last order placed in the same browser', async () => {
    const gloves = await variantId('the-driving-gloves', '8')
    await addToBag(gloves.id)
    const placed = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'meera@okhdfcbank' }))
    expect(placed.ok).toBe(true)
    const defaults = await getCheckoutDefaults()
    expect(defaults).toMatchObject({
      userId: null,
      mobile: '99000 12345',
      email: 'meera.iyer@example.in',
      whatsappUpdates: true,
      source: 'previous-order',
      address: { fullName: 'Meera Iyer', pin: '560001', city: 'Bengaluru', stateCode: '29', landmark: '' },
    })
    // Another browser sees none of it.
    expect((await asStranger(getCheckoutDefaults)).source).toBeNull()
  })
})

describe('getDeliveryTotals', () => {
  it('prices the bag for standard and express delivery as the order will be priced', async () => {
    const coat = await variantId('the-ink-coat', 'S')
    await addToBag(coat.id)
    const cart = await getCart()
    const { standard, express } = await getDeliveryTotals(cart)
    expect(standard.total).toBe(cart.totals.total)
    expect(standard.deliveryFee).toBe(0)
    expect(express.deliveryFee).toBe(750_00)
    expect(express.total).toBe(cart.totals.total + 750_00)
    // The express fee carries 18% GST inside it.
    expect(express.tax - standard.tax).toBe(750_00 - Math.round((750_00 * 100) / 118))
    expect(standard.codAvailable).toBe(false)
    expect(standard.upiAvailable).toBe(true)
    expect(standard.emiFrom).not.toBeNull()
  })

  it('is zero for an empty bag', async () => {
    const { standard } = await getDeliveryTotals({ lines: [] })
    expect(standard.total).toBe(0)
  })
})

describe('getPaymentPage', () => {
  it('describes a UPI request for the shopper who placed it, and no one else', async () => {
    const gloves = await variantId('the-driving-gloves', '7')
    await addToBag(gloves.id)
    const placed = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'meera@okhdfcbank' }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const view = await getPaymentPage(placed.paymentId!)
    expect(view).toMatchObject({
      method: 'upi',
      flow: 'collect',
      status: 'pending',
      upiId: 'meera@okhdfcbank',
      amount: 8_900_00,
      qr: null,
      hostedPageUrl: null,
      methodDetail: 'UPI, meera@okhdfcbank',
      payee: 'Tenter Atelier Private Limited',
      order: { number: placed.orderNumber, payable: true, city: 'Bengaluru', pin: '560001', itemCount: 1 },
    })
    expect(new Date(view!.expiresAt!).getTime()).toBeGreaterThan(Date.now())
    expect(view!.order.lines[0]).toMatchObject({ name: 'The Driving Gloves', quantity: 1 })
    expect(view!.order.lines[0]).not.toHaveProperty('href')
    expect(view!.order.totals.total).toBe(8_900_00)

    expect(await asStranger(() => getPaymentPage(placed.paymentId!))).toBeNull()
    expect(await getPaymentPage('not-a-payment')).toBeNull()

    // Once the time to approve has passed, the page shows it as expired.
    await db.update(payments).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(payments.id, placed.paymentId!))
    expect((await getPaymentPage(placed.paymentId!))!.status).toBe('expired')
  })

  it('draws the QR code for a UPI QR payment, with the amount in the link', async () => {
    const gloves = await variantId('the-driving-gloves', '8')
    await addToBag(gloves.id)
    const placed = await placeOrder(checkout({ method: 'upi', flow: 'qr' }))
    expect(placed.ok).toBe(true)
    if (!placed.ok || placed.next.kind !== 'scan_qr') throw new Error('expected a QR code payment')
    const view = await getPaymentPage(placed.paymentId!)
    expect(view!.flow).toBe('qr')
    expect(view!.qr!.payload).toBe(placed.next.qrPayload)
    expect(view!.qr!.payload).toContain('am=8900.00')
    expect(view!.qr!.path).toMatch(/^M4 4h7v1h-7z/)
    expect(view!.qr!.viewBox).toBeGreaterThan(21)
  })

  it('points card payments at the provider’s secure page and reports the outcome', async () => {
    const gloves = await variantId('the-driving-gloves', '8')
    await addToBag(gloves.id)
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    expect((await getPaymentPage(placed.paymentId!))!.hostedPageUrl).toBe(`/pay/test/${placed.paymentId}`)
    await applyPaymentOutcome(placed.paymentId!, { kind: 'failed', reason: 'Declined by the bank' })
    const failed = await getPaymentPage(placed.paymentId!)
    expect(failed).toMatchObject({ status: 'failed', failureReason: 'Declined by the bank', order: { payable: true } })
  })

  it('shows an order whose time to pay has run out as expired and no longer payable', async () => {
    const gloves = await variantId('the-driving-gloves', '8')
    await addToBag(gloves.id)
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    await db.update(orders).set({ paymentDueBy: new Date(Date.now() - 1000) }).where(eq(orders.number, placed.orderNumber))
    const view = await getPaymentPage(placed.paymentId!)
    expect(view).toMatchObject({ status: 'expired', order: { payable: false } })
  })
})

describe('setOrderWhatsappUpdates', () => {
  it('lets the shopper switch delivery updates to WhatsApp, and no one else', async () => {
    const gloves = await variantId('the-driving-gloves', '7')
    await addToBag(gloves.id)
    const placed = await placeOrder(checkout({ method: 'cod' }, { whatsappUpdates: false }))
    if (!placed.ok) throw new Error(placed.message)

    expect(await asStranger(() => setOrderWhatsappUpdates(placed.orderNumber, true))).toEqual({
      ok: false,
      message: 'We could not find that order.',
    })
    expect(await setOrderWhatsappUpdates(placed.orderNumber, true)).toEqual({ ok: true, whatsappUpdates: true })
    const [row] = await db.select({ whatsapp: orders.whatsappUpdates }).from(orders).where(eq(orders.number, placed.orderNumber))
    expect(row!.whatsapp).toBe(true)

    await db.update(orders).set({ status: 'delivered' }).where(eq(orders.number, placed.orderNumber))
    expect((await setOrderWhatsappUpdates(placed.orderNumber, false)).ok).toBe(false)
  })
})
