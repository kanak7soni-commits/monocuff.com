import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { deleteAddress, getAccountDetails, listAddresses, saveAddress, setDefaultAddress, updateDetails } from '@/server/account'
import { db } from '@/server/db/client'
import { addresses, newsletterSubscribers, orders, outbox, payments, products, rateLimitHits, refunds, users, variants } from '@/server/db/schema'
import { placeOrderAction, retryPaymentAction } from '@/app/actions/checkout'
import { paymentStatusAction } from '@/app/actions/payments'
import { addToBag, getCart } from '@/server/cart'
import { getCheckoutDefaults, getDeliveryTotals } from '@/server/checkout-defaults'
import { setOrderWhatsappUpdates } from '@/server/order-updates'
import { applyPaymentOutcome, expireStaleOrders, getOrderForViewer, listOrdersForUser, placeOrder, REFUND_DUE } from '@/server/orders'
import { getPaymentPage } from '@/server/payment-page'
import { testGateway } from '@/server/payments/test-gateway'
import type { PaymentChoice } from '@/server/payments/types'
import { REPLACED_BY_NEW_ORDER } from '@/lib/order-summary'
import { signInAs } from '@/server/session'
import { STARTING_RULES } from '@/lib/shop-rules'

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})

beforeEach(async () => {
  jar.clear()
  // Every test places its orders with one mobile number, far more in an hour than a customer may.
  await db.delete(rateLimitHits)
})

/** A size of a product, in its first colour. */
async function variantId(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
    .orderBy(asc(variants.id))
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
      billing: null,
      gstin: '',
      instructions: '',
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
    const shirt = await variantId('the-oxford-shirt', 'L')
    await addToBag(shirt.id)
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
  it('prices the bag for each delivery method and way to pay as the order will be priced', async () => {
    // The Linen Shirt, ₹1,199: free standard delivery (₹999 or more).
    const linen = await variantId('the-linen-shirt', 'M')
    await addToBag(linen.id)
    const cart = await getCart()
    const { standard, express } = await getDeliveryTotals(cart, STARTING_RULES)
    expect(standard.online.total).toBe(cart.totals.total)
    expect(standard.online).toMatchObject({ deliveryFee: 0, codFee: 0, total: 1_199_00 })
    // Cash on delivery adds its ₹49 fee, with 5% GST inside it (the shirt's rate).
    expect(standard.cod).toMatchObject({ deliveryFee: 0, codFee: 49_00, codFeeTax: 2_33, total: 1_248_00 })
    expect(standard.cod.tax - standard.online.tax).toBe(2_33)
    // Express is switched off to start with (STITCHFORD.md §5): nothing priced for it.
    expect(express).toBeNull()
    const on = await getDeliveryTotals(cart, { ...STARTING_RULES, expressOn: true })
    expect(on.express!.online).toMatchObject({ delivery: 'express', deliveryFee: 149_00, deliveryFeeTax: 7_10, total: 1_348_00 })
    expect(on.express!.cod.total).toBe(1_397_00)
    // A shirt is well within the cash-on-delivery and UPI limits.
    expect(standard.online.codAvailable).toBe(true)
    expect(standard.online.upiAvailable).toBe(true)
    // Over the limit for cash, the totals say so.
    const strict = await getDeliveryTotals(cart, { ...STARTING_RULES, codMaxOrder: 1_000_00 })
    expect(strict.standard.online.codAvailable).toBe(false)
    // EMI is not offered (STITCHFORD.md §5): no figure for it, whatever the total.
    expect(standard.online).not.toHaveProperty('emiFrom')
  })

  it('charges ₹79 for delivery below ₹999 of goods, and says how much more makes it free', async () => {
    jar.clear()
    const cuban = await variantId('the-cuban-collar-shirt', 'L')
    await addToBag(cuban.id)
    const cart = await getCart()
    expect(cart.totals).toMatchObject({ subtotal: 699_00, deliveryFee: 79_00, deliveryFeeTax: 3_76, freeDeliveryShortfall: 300_00, total: 778_00 })
    const { standard } = await getDeliveryTotals(cart, STARTING_RULES)
    expect(standard.online.total).toBe(778_00)
    expect(standard.cod.total).toBe(827_00)
  })

  it('is zero for an empty bag', async () => {
    const { standard } = await getDeliveryTotals({ lines: [] }, STARTING_RULES)
    expect(standard.online.total).toBe(0)
    expect(standard.cod.total).toBe(0)
  })
})

describe('EMI, which the shop does not offer (STITCHFORD.md §5)', () => {
  const emi = { method: 'emi', bank: 'HDFC Bank', months: 6 }

  it('is refused when an order is placed, before anything is held or charged', async () => {
    const shirt = await variantId('the-oxford-shirt', 'M')
    await addToBag(shirt.id)
    const ordersBefore = await db.select({ id: orders.id }).from(orders)
    const paymentsBefore = await db.select({ id: payments.id }).from(payments)
    const refused = await placeOrderAction(checkout(emi))
    expect(refused).toMatchObject({ ok: false, fieldErrors: { 'payment.method': 'Choose a payment method.' } })
    expect(await db.select({ id: orders.id }).from(orders)).toHaveLength(ordersBefore.length)
    expect(await db.select({ id: payments.id }).from(payments)).toHaveLength(paymentsBefore.length)
    // The stock is untouched and the bag still holds the shirt.
    expect((await variantId('the-oxford-shirt', 'M')).stock).toBe(shirt.stock)
    expect((await getCart()).lines).toHaveLength(1)
  })

  it('is refused as another way to pay for a placed order', async () => {
    const shirt = await variantId('the-oxford-shirt', 'M')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    await applyPaymentOutcome(placed.paymentId!, { kind: 'failed', reason: 'Declined by the bank' })
    const attempts = await db.select({ id: payments.id }).from(payments).where(eq(payments.orderId, (await getOrderForViewer(placed.orderNumber))!.id))
    expect(await retryPaymentAction(placed.orderNumber, emi)).toEqual({ ok: false, message: 'Choose a payment method.' })
    expect(await db.select({ id: payments.id }).from(payments).where(eq(payments.orderId, (await getOrderForViewer(placed.orderNumber))!.id))).toHaveLength(attempts.length)
    // Another way the shop takes still works.
    expect((await retryPaymentAction(placed.orderNumber, { method: 'netbanking', bank: 'HDFC Bank' })).ok).toBe(true)
  })

  it('is refused by the payment gateway too, should a choice ever reach it', async () => {
    const start = (choice: unknown) =>
      testGateway.start({
        paymentId: '00000000-0000-4000-8000-000000000000',
        orderNumber: 'TEST-1',
        amount: 999_00,
        choice: choice as PaymentChoice,
        customer: { name: 'Meera Iyer', email: 'meera.iyer@example.in', mobile: '+919900012345' },
        payee: { upiId: 'shop@icici', name: 'A shop' },
      })
    await expect(start(emi)).rejects.toThrow(/does not take emi payments/)
    await expect(start({ method: 'card' })).resolves.toMatchObject({ next: { kind: 'redirect' } })
  })
})

describe('gift wrap and gift notes, which the shop does not offer (STITCHFORD.md §5)', () => {
  it('places an order sent with a gift note as any other, keeping nothing of it', async () => {
    const shirt = await variantId('the-oxford-shirt', 'M')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'card' }, { giftNote: 'Happy birthday, with love' }))
    if (!placed.ok) throw new Error(placed.message)
    // Neither the order nor the bag has anywhere to keep gift wrap or a note.
    const [order] = (await db.execute(sql`select * from orders where number = ${placed.orderNumber}`)) as unknown as Record<string, unknown>[]
    expect(Object.keys(order!).filter((column) => /gift/.test(column))).toEqual([])
    const [cart] = (await db.execute(sql`select * from carts limit 1`)) as unknown as Record<string, unknown>[]
    expect(Object.keys(cart!).filter((column) => /gift/.test(column))).toEqual([])
    expect(JSON.stringify(await getOrderForViewer(placed.orderNumber))).not.toContain('Happy birthday')
  })
})

describe('getPaymentPage', () => {
  it('describes a UPI request for the shopper who placed it, and no one else', async () => {
    const shirt = await variantId('the-oxford-shirt', 'S')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'meera@okhdfcbank' }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const view = await getPaymentPage(placed.paymentId!)
    expect(view).toMatchObject({
      method: 'upi',
      flow: 'collect',
      status: 'pending',
      upiId: 'meera@okhdfcbank',
      amount: 999_00,
      qr: null,
      hostedPageUrl: null,
      methodDetail: 'UPI, meera@okhdfcbank',
      payee: 'Stitchford Clothing Private Limited',
      order: { number: placed.orderNumber, payable: true, city: 'Bengaluru', pin: '560001', itemCount: 1 },
    })
    expect(new Date(view!.expiresAt!).getTime()).toBeGreaterThan(Date.now())
    expect(view!.order.lines[0]).toMatchObject({ name: 'The Oxford Shirt', quantity: 1 })
    expect(view!.order.lines[0]).not.toHaveProperty('href')
    expect(view!.order.totals.total).toBe(999_00)

    expect(await asStranger(() => getPaymentPage(placed.paymentId!))).toBeNull()
    expect(await getPaymentPage('not-a-payment')).toBeNull()

    // Once the time to approve has passed, the page shows it as expired.
    await db.update(payments).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(payments.id, placed.paymentId!))
    expect((await getPaymentPage(placed.paymentId!))!.status).toBe('expired')
  })

  it('draws the QR code for a UPI QR payment, which holds no payment link while payments are tests', async () => {
    const shirt = await variantId('the-oxford-shirt', 'L')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'upi', flow: 'qr' }))
    expect(placed.ok).toBe(true)
    if (!placed.ok || placed.next.kind !== 'scan_qr') throw new Error('expected a QR code payment')
    const view = await getPaymentPage(placed.paymentId!)
    expect(view!.flow).toBe('qr')
    expect(view!.qr!.payload).toBe(placed.next.qrPayload)
    expect(view!.qr!.payload).toMatch(new RegExp(`^Test payment for order ${placed.orderNumber} .*No money is taken\\.$`))
    expect(view!.qr!.payload).not.toContain('upi:')
    expect(view!.qr!.path).toMatch(/^M4 4h7v1h-7z/)
    expect(view!.qr!.viewBox).toBeGreaterThan(21)
  })

  it('points card payments at the provider’s secure page and reports the outcome', async () => {
    const shirt = await variantId('the-oxford-shirt', 'L')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    expect((await getPaymentPage(placed.paymentId!))!.hostedPageUrl).toBe(`/pay/test/${placed.paymentId}`)
    await applyPaymentOutcome(placed.paymentId!, { kind: 'failed', reason: 'Declined by the bank' })
    const failed = await getPaymentPage(placed.paymentId!)
    expect(failed).toMatchObject({ status: 'failed', failureReason: 'Declined by the bank', order: { payable: true } })
  })

  it('shows an order whose time to pay has run out as expired and no longer payable', async () => {
    const shirt = await variantId('the-oxford-shirt', 'L')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    await db.update(orders).set({ paymentDueBy: new Date(Date.now() - 1000) }).where(eq(orders.number, placed.orderNumber))
    const view = await getPaymentPage(placed.paymentId!)
    expect(view).toMatchObject({ status: 'expired', order: { payable: false } })
  })
})

describe('setOrderWhatsappUpdates', () => {
  it('lets the shopper switch delivery updates to WhatsApp, and no one else', async () => {
    const shirt = await variantId('the-oxford-shirt', 'S')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'cod' }, { whatsappUpdates: false }))
    if (!placed.ok) throw new Error(placed.message)
    // Cash on delivery: the confirmation asks for the amount in cash, rather than confirming a payment.
    const [sms] = await db
      .select({ body: outbox.body })
      .from(outbox)
      .where(and(eq(outbox.template, 'order-confirmed'), eq(outbox.channel, 'sms')))
      .orderBy(desc(outbox.createdAt))
      .limit(1)
    expect(sms!.body).toContain(`Your Stitchford order ${placed.orderNumber} is confirmed and will arrive on `)
    // The Oxford Shirt at ₹999 travels free; paying in cash adds the ₹49 fee (STITCHFORD.md §5).
    expect(sms!.body).toContain('The total is ₹1,048, including ₹49 for cash on delivery, with free delivery. Please keep this amount ready in cash for the courier.')

    expect(await asStranger(() => setOrderWhatsappUpdates(placed.orderNumber, true))).toEqual({
      ok: false,
      message: 'We could not find this order. Please reload the page and try again.',
    })
    expect(await setOrderWhatsappUpdates(placed.orderNumber, true)).toEqual({ ok: true, whatsappUpdates: true })
    const [row] = await db.select({ whatsapp: orders.whatsappUpdates }).from(orders).where(eq(orders.number, placed.orderNumber))
    expect(row!.whatsapp).toBe(true)

    await db.update(orders).set({ status: 'delivered' }).where(eq(orders.number, placed.orderNumber))
    expect((await setOrderWhatsappUpdates(placed.orderNumber, false)).ok).toBe(false)
  })
})

describe('an order that goes to somebody else', () => {
  const nikhil = { ...address, fullName: 'Nikhil Menon', pin: '682001', line1: '7 Princess Street', line2: 'Fort Kochi', city: 'Kochi', stateCode: '32' }
  const farida = { ...address, fullName: 'Farida Khan', pin: '500034', line1: '12 Road No. 10', line2: 'Banjara Hills', city: 'Hyderabad', stateCode: '36' }
  const present = (number: string, email: string) => checkout({ method: 'cod' }, { mobile: number, email, address: nikhil, billingSame: false, billingAddress: farida })
  const saved = (userId: string) => db.select().from(addresses).where(eq(addresses.userId, userId)).orderBy(desc(addresses.isDefault))
  const both = [
    { fullName: 'Farida Khan', line1: '12 Road No. 10', city: 'Hyderabad', isDefault: true },
    { fullName: 'Nikhil Menon', line1: '7 Princess Street', city: 'Kochi', isDefault: false },
  ]

  it('is its customer’s: the account, its message and the next checkout go by the name and address given for billing', async () => {
    const [account] = await db.insert(users).values({ email: 'farida.khan@example.in', emailVerifiedAt: new Date() }).returning()
    await signInAs(account!.id)
    await addToBag((await variantId('the-oxford-shirt', 'M')).id)
    const placed = await placeOrder(present('98450 98450', 'farida.khan@example.in'))
    if (!placed.ok) throw new Error(placed.message)

    expect(await getOrderForViewer(placed.orderNumber)).toMatchObject({ customerName: 'Farida Khan', shippingAddress: { fullName: 'Nikhil Menon' }, billingAddress: { fullName: 'Farida Khan' } })
    const [email] = await db.select({ body: outbox.body }).from(outbox).where(and(eq(outbox.template, 'order-confirmed'), eq(outbox.recipient, 'farida.khan@example.in')))
    expect(email!.body).toContain('Farida')
    expect(email!.body).toContain('Delivery address: Nikhil Menon, 7 Princess Street')
    expect((await db.select().from(users).where(eq(users.id, account!.id)))[0]).toMatchObject({ name: 'Farida Khan' })
    expect(await saved(account!.id)).toMatchObject(both)
    expect(await getCheckoutDefaults()).toMatchObject({ firstName: 'Farida', address: { fullName: 'Farida Khan', pin: '500034' } })
  })

  it('is gone on with as it was typed when its payment did not go through, by a guest and with an account, for a day', async () => {
    const [account] = await db.insert(users).values({ email: 'farida.again@example.in', emailVerifiedAt: new Date(), name: 'Farida Khan' }).returning()
    await db.insert(addresses).values({ userId: account!.id, ...farida, mobile: '+919845098450', isDefault: true })
    for (const who of [null, account!]) {
      if (who) await signInAs(who.id)
      await addToBag((await variantId('the-oxford-shirt', 'M')).id)
      const begun = await placeOrder({ ...present('98450 98450', 'farida.again@example.in'), payment: { method: 'upi', flow: 'collect', upiId: 'farida@okaxis' } })
      if (!begun.ok) throw new Error(begun.message)
      const goneOnWith = { mobile: '98450 98450', address: { fullName: 'Nikhil Menon', pin: '682001' }, billing: { fullName: 'Farida Khan', pin: '500034' }, gstin: '36AABCF1234M1Z7', instructions: 'Please ring twice' }
      const its = eq(orders.number, begun.orderNumber)
      await db.update(orders).set({ gstin: goneOnWith.gstin, deliveryInstructions: goneOnWith.instructions }).where(its)
      expect(await getCheckoutDefaults()).toMatchObject(goneOnWith)
      await db.update(orders).set({ paymentDueBy: sql`now() - interval '1 minute'` }).where(its)
      await expireStaleOrders()
      expect((await db.select({ status: orders.status }).from(orders).where(its))[0]).toEqual({ status: 'cancelled' })
      expect(await getCheckoutDefaults()).toMatchObject(goneOnWith)
      // On another day, or once an order has been placed, the next one is the customer's own again.
      const theirs = { address: { fullName: 'Farida Khan', pin: '500034' }, billing: null, gstin: '', instructions: '' }
      await db.update(orders).set({ gstin: null, createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(its)
      expect(await getCheckoutDefaults()).toMatchObject(theirs)
      await db.update(orders).set({ createdAt: new Date() }).where(its)
      expect(await placeOrder(present('98450 98450', 'farida.again@example.in'))).toMatchObject({ ok: true })
      expect(await getCheckoutDefaults()).toMatchObject(theirs)
    }
  })

  it('gives way at the next checkout to what the customer has changed in the account since', async () => {
    const mine = { mobile: '98450 98452', email: 'farida.moves@example.in' }
    const [account] = await db.insert(users).values({ mobile: '+919845098452', email: mine.email, name: 'Farida Khan' }).returning()
    await db.insert(addresses).values({ userId: account!.id, ...farida, mobile: '+919845098452', isDefault: true })
    await signInAs(account!.id)
    await addToBag((await variantId('the-denim-shirt', 'L')).id)
    const begun = await placeOrder({ ...present(mine.mobile, mine.email), payment: { method: 'upi', flow: 'collect', upiId: 'farida@okaxis' } })
    if (!begun.ok) throw new Error(begun.message)
    await db.update(orders).set({ deliveryInstructions: 'Please ring twice' }).where(eq(orders.number, begun.orderNumber))
    const typedThen = { ...mine, address: { fullName: 'Nikhil Menon', pin: '682001' }, billing: { fullName: 'Farida Khan' }, instructions: 'Please ring twice', whatsappUpdates: true }
    // The addresses of the order itself are kept in the account as it is placed: they are not newer than what was typed for it.
    expect(await getCheckoutDefaults()).toMatchObject(typedThen)

    expect(await updateDetails({ email: 'farida.new@example.in', whatsappUpdates: false })).toMatchObject({ ok: true })
    expect(await getCheckoutDefaults()).toMatchObject({ ...typedThen, email: 'farida.new@example.in', whatsappUpdates: false })
    // Another address, not the one orders go to.
    const moved = { ...address, fullName: 'Farida Khan', mobile: mine.mobile, line1: '22 Lavelle Road' }
    expect(await saveAddress(moved)).toMatchObject({ ok: true })
    expect(await getCheckoutDefaults()).toMatchObject({ address: typedThen.address, instructions: 'Please ring twice' })
    // Chosen for orders: with the customer's own number, and without what the courier was told about the other door.
    expect(await setDefaultAddress((await listAddresses()).find((a) => a.line1 === moved.line1)!.id)).toMatchObject({ ok: true })
    expect(await getCheckoutDefaults()).toMatchObject({ mobile: mine.mobile, address: { fullName: 'Farida Khan', pin: '560001', line1: '22 Lavelle Road' }, instructions: '' })
    // Its number corrected by customer care.
    await db.update(users).set({ mobile: '+919845098453', formerContacts: [{ contact: '+919845098452', until: new Date().toISOString(), signedIn: true }] }).where(eq(users.id, account!.id))
    expect(await getCheckoutDefaults()).toMatchObject({ mobile: '98450 98453' })
  })

  it('is gone on with once its guest signs in, though it was typed with somebody else’s number, until the next one takes its place', async () => {
    const [account] = await db.insert(users).values({ mobile: '+919845098460', email: 'farida.signs@example.in', name: 'Farida Khan' }).returning()
    await db.insert(addresses).values({ userId: account!.id, ...farida, mobile: '+919845098460', isDefault: true })
    await addToBag((await variantId('the-denim-shirt', 'L')).id)
    const online = { method: 'upi', flow: 'collect', upiId: 'farida@okaxis' } as const
    const forNikhil = checkout(online, { mobile: '98450 98461', email: 'nikhil.menon@example.in', address: nikhil })
    const begun = await placeOrder(forNikhil)
    if (!begun.ok) throw new Error(begun.message)
    const its = eq(orders.number, begun.orderNumber)

    await signInAs(account!.id)
    expect(await getCheckoutDefaults()).toMatchObject({ userId: account!.id, mobile: '98450 98461', email: 'nikhil.menon@example.in', address: { fullName: 'Nikhil Menon', pin: '682001' }, source: 'account' })
    // It does not become an order of the account, and nobody else sees it.
    expect((await db.select({ userId: orders.userId }).from(orders).where(its))[0]).toEqual({ userId: null })
    expect((await listOrdersForUser(account!.id)).map((o) => o.number)).not.toContain(begun.orderNumber)
    expect(await asStranger(() => getCheckoutDefaults())).toMatchObject({ source: null })

    const next = await placeOrder(forNikhil)
    if (!next.ok) throw new Error(next.message)
    const [replaced] = await db.select({ status: orders.status, reason: payments.failureReason }).from(orders).innerJoin(payments, eq(payments.orderId, orders.id)).where(its)
    expect(replaced).toEqual({ status: 'cancelled', reason: REPLACED_BY_NEW_ORDER })
  })

  it('keeps the tick for updates on WhatsApp its guest made, once they sign in', async () => {
    const [account] = await db.insert(users).values({ mobile: '+919845098464', email: 'tick.signs@example.in', name: 'Farida Khan' }).returning()
    await addToBag((await variantId('the-denim-shirt', 'L')).id)
    const online = { method: 'upi', flow: 'collect', upiId: 'farida@okaxis' } as const
    expect(await placeOrder(checkout(online, { mobile: '98450 98464', email: 'tick.signs@example.in', whatsappUpdates: true }))).toMatchObject({ ok: true })
    expect(await getCheckoutDefaults()).toMatchObject({ source: 'previous-order', whatsappUpdates: true })
    await signInAs(account!.id)
    expect(await getCheckoutDefaults()).toMatchObject({ source: 'account', whatsappUpdates: true })
    // Withdrawn in the account, also once the time to pay has run out.
    await db.update(orders).set({ paymentDueBy: sql`now() - interval '1 minute'` }).where(and(eq(orders.userId, account!.id), isNull(orders.placedAt)))
    await expireStaleOrders()
    expect(await getCheckoutDefaults()).toMatchObject({ email: 'tick.signs@example.in', whatsappUpdates: true })
    expect(await updateDetails({ whatsappUpdates: false })).toMatchObject({ ok: true })
    expect(await getCheckoutDefaults()).toMatchObject({ email: 'tick.signs@example.in', whatsappUpdates: false })
  })

  it('is gone on with without updates on WhatsApp once they are switched off in the account, though it was begun as a guest for somebody else', async () => {
    const [account] = await db.insert(users).values({ mobile: '+919845098471', email: 'switched.off@example.in', name: 'Farida Khan', marketingWhatsappConsentAt: new Date() }).returning()
    await addToBag((await variantId('the-denim-shirt', 'L')).id)
    const begun = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'farida@okaxis' }, { mobile: '98450 98472', email: 'nikhil.waits@example.in', address: nikhil, whatsappUpdates: true }))
    if (!begun.ok) throw new Error(begun.message)
    await signInAs(account!.id)
    expect(await getCheckoutDefaults()).toMatchObject({ source: 'account', mobile: '98450 98472', whatsappUpdates: true })
    expect(await updateDetails({ whatsappUpdates: false })).toMatchObject({ ok: true })
    expect(await getCheckoutDefaults()).toMatchObject({ mobile: '98450 98472', whatsappUpdates: false })
    // Once placed it is his order, and the updates go to him as they were asked for.
    const his = eq(orders.number, begun.orderNumber)
    await db.update(orders).set({ placedAt: new Date(), status: 'confirmed', whatsappUpdates: true }).where(his)
    expect(await updateDetails({ whatsappUpdates: true })).toMatchObject({ ok: true })
    expect(await updateDetails({ whatsappUpdates: false })).toMatchObject({ ok: true })
    expect((await db.select().from(orders).where(his))[0]).toMatchObject({ userId: null, whatsappUpdates: true })
  })

  it('paid for once its guest has signed in, takes its items out of the bag, which has gone into the account', async () => {
    const [account] = await db.insert(users).values({ mobile: '+919845098465', email: 'pays.later@example.in', name: 'Farida Khan' }).returning()
    await addToBag((await variantId('the-denim-shirt', 'L')).id)
    const begun = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'farida@okaxis' }, { mobile: '98450 98466', email: 'nikhil.gets@example.in', address: nikhil }))
    if (!begun.ok) throw new Error(begun.message)
    await signInAs(account!.id)
    expect((await getCart()).lines).toHaveLength(1)
    // Put into the bag since: it stays there.
    await addToBag((await variantId('the-linen-shirt', 'M')).id)
    const [payment] = await db.select({ id: payments.id }).from(payments).innerJoin(orders, eq(orders.id, payments.orderId)).where(eq(orders.number, begun.orderNumber))
    await applyPaymentOutcome(payment!.id, { kind: 'captured' })
    expect((await getOrderForViewer(begun.orderNumber))?.status).toBe('confirmed')
    expect((await getCart()).lines.map((line) => line.productSlug)).toEqual(['the-linen-shirt'])
  })

  it('is not gone on with at an address nobody chose, which became the default as another was deleted', async () => {
    const [account] = await db.insert(users).values({ mobile: '+919845098467', email: 'moved.flat@example.in', name: 'Farida Khan' }).returning()
    const longAgo = new Date(Date.now() - 30 * 86_400_000)
    const [old] = await db
      .insert(addresses)
      .values([
        { userId: account!.id, ...farida, mobile: '+919845098467', isDefault: true, createdAt: longAgo, updatedAt: longAgo },
        { userId: account!.id, ...nikhil, mobile: '+919845098468', createdAt: new Date(longAgo.getTime() + 1000), updatedAt: longAgo },
      ])
      .returning()
    await signInAs(account!.id)
    await addToBag((await variantId('the-denim-shirt', 'L')).id)
    const newFlat = { ...farida, line1: '7 New Flats' }
    expect(await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'farida@okaxis' }, { mobile: '98450 98467', email: 'moved.flat@example.in', address: newFlat }))).toMatchObject({ ok: true })
    expect(await deleteAddress(old!.id)).toMatchObject({ ok: true })
    expect((await getCheckoutDefaults()).address).toMatchObject({ line1: '7 New Flats' })
  })

  it('gives an account made after it the same name and addresses', async () => {
    await addToBag((await variantId('the-oxford-shirt', 'M')).id)
    expect(await placeOrder(present('91234 56795', 'farida.after@example.in'))).toMatchObject({ ok: true })
    // As a guest, the next order in this browser is for them as well.
    expect(await getCheckoutDefaults()).toMatchObject({ source: 'previous-order', address: { fullName: 'Farida Khan', city: 'Hyderabad' } })
    const [account] = await db.insert(users).values({ mobile: '+919123456795' }).returning()
    await signInAs(account!.id)
    expect((await db.select().from(users).where(eq(users.id, account!.id)))[0]).toMatchObject({ name: 'Farida Khan', email: 'farida.after@example.in' })
    expect(await saved(account!.id)).toMatchObject(both)
  })

  it('leaves out of the account an address of theirs that no order can be sent to', async () => {
    const [account] = await db.insert(users).values({ mobile: '+919123456796' }).returning()
    await signInAs(account!.id)
    await addToBag((await variantId('the-oxford-shirt', 'M')).id)
    const wrongState = { ...farida, stateCode: '29' }
    expect(await placeOrder({ ...present('91234 56796', 'farida.elsewhere@example.in'), billingAddress: wrongState })).toMatchObject({ ok: true })
    expect((await db.select().from(users).where(eq(users.id, account!.id)))[0]).toMatchObject({ name: 'Farida Khan' })
    expect(await saved(account!.id)).toMatchObject([{ ...both[1], isDefault: true }])
  })
})

describe('creating an account after a guest order', () => {
  it('keeps the order with an account made with the mobile number it was placed with', async () => {
    const shirt = await variantId('the-oxford-shirt', 'M')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'cod' }, { mobile: '91234 56780' }))
    if (!placed.ok) throw new Error(placed.message)

    // As on the confirmation page's "Create an account": a new account with the same number.
    const [meera] = await db.insert(users).values({ mobile: '+919123456780' }).returning()
    await signInAs(meera!.id)

    const order = await getOrderForViewer(placed.orderNumber)
    expect(order?.userId).toBe(meera!.id)
    expect((await listOrdersForUser(meera!.id)).map((o) => o.number)).toContain(placed.orderNumber)
    // The next checkout starts from the order's details.
    expect(await getCheckoutDefaults()).toMatchObject({
      userId: meera!.id,
      firstName: 'Meera',
      mobile: '91234 56780',
      email: 'meera.iyer@example.in',
      source: 'account',
      address: { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', city: 'Bengaluru', stateCode: '29' },
    })
  })

  it('takes the name, email address and first saved address from the latest of them, and never over what the account has', async () => {
    const shirt = await variantId('the-oxford-shirt', 'M')
    const number = '+919123456782'
    await addToBag(shirt.id)
    expect(await placeOrder(checkout({ method: 'cod' }, { mobile: '91234 56782', email: 'earlier@example.in' }))).toMatchObject({ ok: true })
    await addToBag(shirt.id)
    expect(await placeOrder(checkout({ method: 'cod' }, { mobile: '91234 56782', email: 'Kabir.Rao@example.in', address: { ...address, fullName: 'Kabir Rao', line1: '7 Cubbon Road' } }))).toMatchObject({ ok: true })
    const [kabir] = await db.insert(users).values({ mobile: number }).returning()
    await signInAs(kabir!.id)
    const [after] = await db.select().from(users).where(eq(users.id, kabir!.id))
    // To write to only: no code has confirmed the address.
    expect(after).toMatchObject({ name: 'Kabir Rao', email: 'kabir.rao@example.in', emailVerifiedAt: null, marketingEmailConsentAt: null })
    expect(await db.select().from(addresses).where(eq(addresses.userId, kabir!.id))).toMatchObject([{ fullName: 'Kabir Rao', mobile: number, line1: '7 Cubbon Road', pin: '560001', isDefault: true }])

    // Another account has the address already, and this one has a name and an address of its own.
    jar.clear()
    await addToBag(shirt.id)
    expect(await placeOrder(checkout({ method: 'cod' }, { mobile: '91234 56783', email: 'kabir.rao@example.in' }))).toMatchObject({ ok: true })
    const [tara] = await db.insert(users).values({ mobile: '+919123456783', name: 'Tara Rao' }).returning()
    await db.insert(addresses).values({ userId: tara!.id, fullName: 'Tara Rao', mobile: '+919123456783', pin: '400050', line1: '4 Hill Road', line2: 'Bandra West', city: 'Mumbai', stateCode: '27', isDefault: true })
    await signInAs(tara!.id)
    expect((await db.select().from(users).where(eq(users.id, tara!.id)))[0]).toMatchObject({ name: 'Tara Rao', email: null })
    expect(await db.select().from(addresses).where(eq(addresses.userId, tara!.id))).toMatchObject([{ line1: '4 Hill Road' }])
  })

  it('leaves the newsletter joined with one of them as it was given, whatever is chosen or changed in the account', async () => {
    const shirt = await variantId('the-oxford-shirt', 'M')
    const email = 'noor.rao@example.in'
    await addToBag(shirt.id)
    expect(await placeOrder(checkout({ method: 'cod' }, { mobile: '91234 56784', email, newsletter: true }))).toMatchObject({ ok: true })
    const onList = async () => (await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email)))[0]
    const given = await onList()
    expect(given).toMatchObject({ source: 'checkout', unsubscribedAt: null })
    const [noor] = await db.insert(users).values({ mobile: '+919123456784' }).returning()
    await signInAs(noor!.id)
    // No code has confirmed the address, so the account does not show whether it receives the newsletter.
    expect(await getAccountDetails()).toMatchObject({ email, newsletter: false })
    for (const newsletter of [true, false, true]) expect(await updateDetails({ newsletter })).toMatchObject({ ok: true, details: { newsletter } })
    expect(await updateDetails({ email: 'noor@example.in' })).toMatchObject({ ok: true, details: { newsletter: true } })
    expect(await onList()).toEqual(given)
  })

  it('does not hand a guest order to someone else who signs in on the same browser', async () => {
    const shirt = await variantId('the-oxford-shirt', 'M')
    await addToBag(shirt.id)
    const placed = await placeOrder(checkout({ method: 'cod' }, { mobile: '91234 56781' }))
    if (!placed.ok) throw new Error(placed.message)

    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    await signInAs(ananya!.id)

    expect(await getOrderForViewer(placed.orderNumber)).toBeNull()
    const [row] = await db.select({ userId: orders.userId }).from(orders).where(eq(orders.number, placed.orderNumber))
    expect(row!.userId).toBeNull()
  })
})

describe('checking out the same bag again', () => {
  it('withdraws the earlier unpaid order, so the items are held and paid for once', async () => {
    const shirt = await variantId('the-oxford-shirt', 'XL')
    await addToBag(shirt.id)
    const first = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'meera@okhdfcbank' }))
    if (!first.ok) throw new Error(first.message)
    // The shopper goes back from the UPI request and pays by card instead.
    const second = await placeOrder(checkout({ method: 'card' }))
    if (!second.ok) throw new Error(second.message)

    const [after] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, shirt.id))
    expect(after!.stock).toBe(shirt.stock - 1)
    expect(await getOrderForViewer(first.orderNumber)).toMatchObject({ status: 'cancelled', paymentDueBy: null })
    expect(await getPaymentPage(first.paymentId!)).toMatchObject({
      status: 'cancelled',
      failureReason: REPLACED_BY_NEW_ORDER,
      order: { payable: false },
    })
    // Approving the withdrawn UPI request later confirms nothing, and marks the money for a refund.
    await applyPaymentOutcome(first.paymentId!, { kind: 'captured' })
    expect((await getOrderForViewer(first.orderNumber))!.status).toBe('cancelled')
    expect((await getOrderForViewer(second.orderNumber))!.status).toBe('pending_payment')
    const [late] = await db.select().from(payments).where(eq(payments.id, first.paymentId!))
    expect(late!.status).toBe('cancelled')
    expect(late!.events.map((e) => e.type)).toEqual(expect.arrayContaining(['captured', REFUND_DUE]))
    // Its page says the payment will be refunded, and no longer that nothing was charged.
    expect(await getPaymentPage(first.paymentId!)).toMatchObject({ status: 'cancelled', refundDue: true, refunded: false, order: { payable: false } })
    expect(await paymentStatusAction(first.paymentId!)).toMatchObject({ status: 'cancelled', refundDue: true })
    expect(await getPaymentPage(second.paymentId!)).toMatchObject({ refundDue: false, refunded: false })
    // Once the refund is paid, the page says that.
    await db.insert(refunds).values({ orderId: late!.orderId, paymentId: late!.id, amount: late!.amount, method: 'original', reason: REFUND_DUE, status: 'processed', processedAt: new Date() })
    expect(await getPaymentPage(first.paymentId!)).toMatchObject({ refundDue: true, refunded: true })
  })

  it('keeps the earlier order open when the new one is refused', async () => {
    const shirt = await variantId('the-oxford-shirt', 'XL')
    await addToBag(shirt.id)
    const first = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'meera@okhdfcbank' }))
    if (!first.ok) throw new Error(first.message)
    const refused = await placeOrder(checkout({ method: 'card' }, { address: { ...address, stateCode: '27' } }))
    expect(refused.ok).toBe(false)
    expect((await getOrderForViewer(first.orderNumber))!.status).toBe('pending_payment')
  })
})

describe('the fees on a placed order (STITCHFORD.md §5)', () => {
  it('keeps the delivery fee and its GST with the order, and asks for the order’s total', async () => {
    // The Cuban Collar Shirt, ₹699: ₹79 for delivery below ₹999, with 5% GST inside it.
    const cuban = await variantId('the-cuban-collar-shirt', 'M')
    await addToBag(cuban.id)
    const placed = await placeOrder(checkout({ method: 'upi', flow: 'collect', upiId: 'meera@okhdfcbank' }))
    if (!placed.ok) throw new Error(placed.message)
    const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order).toMatchObject({ subtotal: 699_00, deliveryMethod: 'standard', deliveryFee: 79_00, deliveryFeeTax: 3_76, codFee: 0, codFeeTax: 0, feeGstRate: 5, total: 778_00 })
    // The shirt's ₹33.29 and the fee's ₹3.76, as IGST (Bengaluru is not the seller's state).
    expect(order).toMatchObject({ taxTotal: 33_29 + 3_76, igst: 33_29 + 3_76, cgst: 0, sgst: 0 })
    // The payment asks for the order's total, and so do the payment page and the gateway.
    const [payment] = await db.select().from(payments).where(eq(payments.id, placed.paymentId!))
    expect(payment!.amount).toBe(778_00)
    const page = await getPaymentPage(placed.paymentId!)
    expect(page).toMatchObject({ amount: 778_00, order: { total: 778_00, totals: { deliveryFee: 79_00, codFee: 0, total: 778_00 } } })
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured', detail: 'Test UPI' })
    expect((await getOrderForViewer(placed.orderNumber))).toMatchObject({ status: 'confirmed', paymentStatus: 'paid', total: 778_00 })
    // The confirmation says what the total holds.
    const [email] = await db.select({ body: outbox.body }).from(outbox).where(and(eq(outbox.template, 'order-confirmed'), eq(outbox.channel, 'email'))).orderBy(desc(outbox.createdAt)).limit(1)
    expect(email!.body).toMatch(new RegExp(`order ${placed.orderNumber} is confirmed and will arrive on \\w+day \\d+ \\w+\\. The total is ₹778, including ₹79 for delivery\\.`))
  })

  it('adds the cash on delivery fee when the shopper goes back and pays in cash, replacing the unpaid order', async () => {
    const cuban = await variantId('the-cuban-collar-shirt', 'XL')
    await addToBag(cuban.id)
    const first = await placeOrder(checkout({ method: 'upi', flow: 'qr' }))
    if (!first.ok) throw new Error(first.message)
    expect((await getOrderForViewer(first.orderNumber))).toMatchObject({ codFee: 0, total: 778_00 })
    // Back at checkout, cash on delivery: the page shows ₹827 and the order is placed at it.
    const shown = await getDeliveryTotals(await getCart(), STARTING_RULES)
    expect(shown.standard.cod.total).toBe(827_00)
    // What the page showed for paying online is not what cash costs: nothing is placed at the wrong total.
    const stale = await placeOrder(checkout({ method: 'cod' }, { expected: { lines: [{ variantId: cuban.id, quantity: 1 }], total: 778_00 } }))
    expect(stale).toMatchObject({ ok: false, changed: { total: 827_00 } })
    const second = await placeOrder(checkout({ method: 'cod' }, { expected: { lines: [{ variantId: cuban.id, quantity: 1 }], total: 827_00 } }))
    if (!second.ok) throw new Error(second.message)
    expect(await getOrderForViewer(first.orderNumber)).toMatchObject({ status: 'cancelled' })
    const cod = await getOrderForViewer(second.orderNumber)
    expect(cod).toMatchObject({ status: 'confirmed', paymentMethod: 'cod', deliveryFee: 79_00, codFee: 49_00, codFeeTax: 2_33, total: 827_00, taxTotal: 33_29 + 3_76 + 2_33 })
    expect(cod!.payments[0]).toMatchObject({ method: 'cod', amount: 827_00 })
  })

  it('drops the cash on delivery fee when the shopper pays online instead', async () => {
    const cuban = await variantId('the-cuban-collar-shirt', 'S')
    await addToBag(cuban.id)
    const lines = [{ variantId: cuban.id, quantity: 1 }]
    // Pay was pressed with cash on delivery's total, but the payment chosen is a card: refused, nothing held.
    expect(await placeOrder(checkout({ method: 'card' }, { expected: { lines, total: 827_00 } }))).toMatchObject({ ok: false, changed: { total: 778_00 } })
    const placed = await placeOrder(checkout({ method: 'card' }, { expected: { lines, total: 778_00 } }))
    if (!placed.ok) throw new Error(placed.message)
    expect(await getOrderForViewer(placed.orderNumber)).toMatchObject({ codFee: 0, total: 778_00 })
  })

  it('gives an order placed before the fees were kept the GST its express charge carried, at 18% (migration 0011)', async () => {
    const migration = readFileSync('drizzle/0011_order_fees.sql', 'utf8')
    const backfill = migration.split('--> statement-breakpoint').find((chunk) => chunk.includes('UPDATE "orders"'))
    expect(backfill).toBeTruthy()
    // As an older database holds it once the columns are added: a ₹750 express charge, its GST not yet kept.
    // Run in a transaction that is rolled back, since the statement is for such databases only.
    await expect(
      db.transaction(async (tx) => {
        await tx.update(orders).set({ deliveryMethod: 'express', deliveryFee: 750_00, deliveryFeeTax: 0, feeGstRate: 18 }).where(eq(orders.number, 'SF-0396'))
        await tx.execute(sql.raw(backfill!))
        const [row] = await tx.select({ tax: orders.deliveryFeeTax, rate: orders.feeGstRate }).from(orders).where(eq(orders.number, 'SF-0396'))
        // ₹750 at 18% inside it: ₹635.59 and ₹114.41, as the order was charged.
        expect(row).toEqual({ tax: 114_41, rate: 18 })
        tx.rollback()
      }),
    ).rejects.toThrow()
    // Rolled back: the seeded order is as it was.
    const [kept] = await db.select({ fee: orders.deliveryFee, tax: orders.deliveryFeeTax }).from(orders).where(eq(orders.number, 'SF-0396'))
    expect(kept).toEqual({ fee: 0, tax: 0 })
  })

  it('does not change an order to cash on delivery before its total with the fee has been shown, and keeps the total of another online payment', async () => {
    const cuban = await variantId('the-cuban-collar-shirt', 'XXL')
    await addToBag(cuban.id)
    const placed = await placeOrder(checkout({ method: 'upi', flow: 'qr' }))
    if (!placed.ok) throw new Error(placed.message)
    expect(await retryPaymentAction(placed.orderNumber, { method: 'cod' })).toMatchObject({ ok: false, changed: { total: 827_00 } })
    const retried = await retryPaymentAction(placed.orderNumber, { method: 'card' })
    if (!retried.ok) throw new Error(retried.message)
    const [payment] = await db.select().from(payments).where(eq(payments.id, retried.paymentId!))
    expect(payment!.amount).toBe(778_00)
  })
})
