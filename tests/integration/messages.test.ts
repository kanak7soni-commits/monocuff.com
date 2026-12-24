import { execSync } from 'node:child_process'
import { and, desc, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { notifyMeAction } from '@/app/actions/subscriptions'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { outbox, productColours, products, siteDocuments, variants } from '@/server/db/schema'
import { sendOrderConfirmation, sendReturnScheduled, sendSignInCode } from '@/server/messages'
import { placeOrder } from '@/server/orders'

/*
 * The words customers receive by SMS, WhatsApp and email (src/server/messages.ts), checked as they
 * land in the outbox: each names the shop, uses the glossary ("Delivery", never "shipping") and
 * the house formats for money, dates and times.
 */

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})
beforeEach(() => jar.clear())

async function latest(recipient: string, template: string) {
  const [row] = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.recipient, recipient), eq(outbox.template, template)))
    .orderBy(desc(outbox.createdAt))
    .limit(1)
  return row!
}

async function variantOf(slug: string, colour: string, size: string) {
  const [row] = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(eq(products.slug, slug), eq(productColours.name, colour), eq(variants.size, size)))
  return row!.id
}

/**
 * A shirt in one colour only (every starting shirt comes in several): the Poplin Shirt under another
 * address, in white, with size M sold out. Returns the size's variant id.
 */
async function oneColourShirt(): Promise<number> {
  const [source] = await db.select().from(products).where(eq(products.slug, 'the-poplin-shirt'))
  const [product] = await db
    .insert(products)
    .values({ ...source!, id: undefined, slug: 'the-white-poplin-shirt', name: 'The White Poplin Shirt' })
    .returning({ id: products.id })
  const [colour] = await db.insert(productColours).values({ productId: product!.id, name: 'White', hex: '#FAFAF8' }).returning({ id: productColours.id })
  const [variant] = await db.insert(variants).values({ productId: product!.id, colourId: colour!.id, size: 'M', sku: 'FM-499-01-M', stock: 0 }).returning({ id: variants.id })
  return variant!.id
}

/** Sets the store's payment limits (Settings, Policies) for `run`, then puts them back. */
async function withLimits(limits: { upiMaxPerTransaction: number; codMaxOrder: number }, run: () => Promise<void>) {
  const [policies] = await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.policies'))
  await db
    .update(siteDocuments)
    .set({ published: { ...(policies!.published as Record<string, unknown>), ...limits } })
    .where(eq(siteDocuments.key, 'settings.policies'))
  try {
    await run()
  } finally {
    await db.update(siteDocuments).set({ published: policies!.published }).where(eq(siteDocuments.key, 'settings.policies'))
  }
}

/** How every email ends (src/server/messages.ts signOff): customer care's telephone, hours and address, then who wrote it. */
const SIGN_OFF = 'If you have any questions, please call or WhatsApp us on +91 22 6900 0418 (Monday to Saturday, 10 am to 7 pm IST) or email care@stitchford.com.\n\nStitchford customer care'

/** Rules every message follows (design/DESIGN.md §12–13). */
function expectHouseStyle(text: string) {
  expect(text).not.toMatch(/!|·|\b(ship|ships|shipping|shipped|cart|basket)\b/i)
  expect(text).not.toMatch(/\bRs\.?|\bINR\b|\b\d{1,2}(am|pm)\b/)
  expect(text).not.toMatch(/\b(of|about|to) The [A-Z]/)
}

const DENIM = { name: 'The Denim Shirt', colourName: 'Indigo', sizeLabel: 'Size L (42)', quantity: 1, unitPrice: 1_149_00 }
const address = (fullName: string) => ({ fullName, line1: 'Flat 402, Sea Breeze Apartments', line2: 'Turner Road, Bandra West', city: 'Mumbai', stateName: 'Maharashtra', pin: '400050' })

describe('customer messages', () => {
  it('sends the sign-in code first, so a phone can offer to fill it in', async () => {
    await sendSignInCode('+919820041873', '123456')
    const sms = await latest('+919820041873', 'sign-in-code')
    expect(sms.channel).toBe('sms')
    expect(sms.body).toBe('123456 is your Stitchford sign-in code. It expires in 10 minutes. Do not share it with anyone.')
    expectHouseStyle(sms.body)
  })

  it('confirms an order by email and WhatsApp, with the carrier who brings the tracking number', async () => {
    await sendOrderConfirmation({
      email: 'ananya.rao@gmail.com',
      mobile: '+919820041873',
      whatsapp: true,
      name: 'Ananya Rao',
      orderNumber: 'SF-0418',
      items: [{ name: 'The Cuban Collar Shirt', colourName: 'Black', sizeLabel: 'Size M', quantity: 1, unitPrice: 699_00 }],
      address: address('Ananya Rao'),
      total: 778_00,
      deliveryFee: 79_00,
      codFee: 0,
      arrives: 'Thursday 29 October',
      returns: { days: 15, fee: 0 },
    })
    const email = await latest('ananya.rao@gmail.com', 'order-confirmed')
    const whatsapp = await latest('+919820041873', 'order-confirmed')
    expect(email.subject).toBe('Your order SF-0418 is confirmed')
    // The total and the fees in it (STITCHFORD.md §5), and the order in full; then help with size, with
    // the return window from the settings (15 days), and the sign-off.
    const confirmed =
      'Thank you, Ananya. Your Stitchford order SF-0418 is confirmed and will arrive on Thursday 29 October. The total is ₹778, including ₹79 for delivery. We will send your tracking number as soon as Delhivery collects your parcel.'
    expect(email.body).toBe(
      [
        confirmed,
        [
          'Order summary',
          'The Cuban Collar Shirt in Black, size M: ₹699',
          'Delivery: ₹79',
          'Total, including GST: ₹778',
          'Delivery address: Ananya Rao, Flat 402, Sea Breeze Apartments, Turner Road, Bandra West, Mumbai, Maharashtra 400050',
        ].join('\n'),
        'If an item does not fit, you can exchange it for another size or return it within 15 days of delivery. Both are free, with doorstep pickup.',
        SIGN_OFF,
      ].join('\n\n'),
    )
    // WhatsApp and SMS keep to the order itself.
    expect(whatsapp.channel).toBe('whatsapp')
    expect(whatsapp.body).toBe(confirmed)
    expectHouseStyle(email.body)
  })

  it('counts the return window in the confirmation as the order was placed with it, whatever the policies say by then', async () => {
    const [policies] = await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.policies'))
    await db
      .update(siteDocuments)
      .set({ published: { ...(policies!.published as Record<string, unknown>), returnDays: 30 } })
      .where(eq(siteDocuments.key, 'settings.policies'))
    try {
      await sendOrderConfirmation({
        email: 'kabir.mehta@example.in',
        mobile: '+919811022334',
        whatsapp: false,
        name: 'Kabir Mehta',
        orderNumber: 'SF-0420',
        items: [DENIM],
        address: address('Kabir Mehta'),
        total: 1_149_00,
        deliveryFee: 0,
        codFee: 0,
        arrives: 'Monday 2 November',
        returns: { days: 15, fee: 0 },
      })
    } finally {
      await db.update(siteDocuments).set({ published: policies!.published }).where(eq(siteDocuments.key, 'settings.policies'))
    }
    const email = await latest('kabir.mehta@example.in', 'order-confirmed')
    expect(email.body).toContain('return it within 15 days of delivery.')
    expect(email.body.endsWith(SIGN_OFF)).toBe(true)
  })

  it('books a return pickup in the shop’s name, for every item in the parcel', async () => {
    const items = [{ name: 'The Oxford Shirt', colourName: 'White', size: 'L' }]
    await sendReturnScheduled({ mobile: '+919820041873', email: 'ananya.rao@gmail.com', returnNumber: 'RT-0120', items, pickup: 'Friday 30 October', refundAmount: 799_00 })
    const sms = await latest('+919820041873', 'return-scheduled')
    expect(sms.body).toBe(
      'Your Stitchford return RT-0120 is booked. The courier will collect the Oxford Shirt in White, size L, on Friday 30 October, between 10 am and 6 pm. Please pack each item in its original bag, with all tags attached. The courier will bring the return label. We will check the items within 2 working days of receiving them, and then issue your refund.',
    )
    expectHouseStyle(sms.body)
  })

  it('asks for the cash when the order is paid on delivery', async () => {
    await sendOrderConfirmation({
      email: 'meera.iyer@example.in',
      mobile: '+919900012345',
      whatsapp: false,
      name: 'Meera Iyer',
      orderNumber: 'SF-0419',
      items: [DENIM],
      address: address('Meera Iyer'),
      total: 1_198_00,
      deliveryFee: 0,
      codFee: 49_00,
      arrives: 'Friday 30 October',
      returns: { days: 15, fee: 0 },
      cashOnDelivery: true,
    })
    const sms = await latest('+919900012345', 'order-confirmed')
    expect(sms.channel).toBe('sms')
    expect(sms.body).toBe(
      'Thank you, Meera. Your Stitchford order SF-0419 is confirmed and will arrive on Friday 30 October. The total is ₹1,198, including ₹49 for cash on delivery, with free delivery. Please keep this amount ready in cash for the courier. We will send your tracking number as soon as Delhivery collects your parcel.',
    )
    expectHouseStyle(sms.body)
  })

  it('calls an exchange an exchange, and says what the courier brings', async () => {
    await sendReturnScheduled({
      mobile: '+919820041873',
      email: 'ananya.rao@gmail.com',
      returnNumber: 'RT-0121',
      items: [{ name: 'The Oxford Shirt', colourName: 'White', size: 'L' }],
      pickup: 'Friday 30 October',
      newSizes: [{ size: 'M' }],
      exchangeOnly: true,
      refundAmount: 0,
    })
    const email = await latest('ananya.rao@gmail.com', 'return-scheduled')
    expect(email.subject).toBe('Your exchange RT-0121 is booked')
    expect(email.body).toBe(
      `Your Stitchford exchange RT-0121 is booked. The courier will collect the Oxford Shirt in White, size L, on Friday 30 October, between 10 am and 6 pm, and deliver size M at the same time. Please pack each item in its original bag, with all tags attached. The courier will bring the return label.\n\n${SIGN_OFF}`,
    )
    expectHouseStyle(email.body)

    // A return that refunds one shirt and exchanges two: still a return, with the new sizes.
    await sendReturnScheduled({
      mobile: '+919820041873',
      email: 'ananya.rao@gmail.com',
      returnNumber: 'RT-0122',
      items: ['The Oxford Shirt', 'The Linen Shirt', 'The Poplin Shirt'].map((name) => ({ name, colourName: 'White', size: 'L' })),
      pickup: 'Saturday 31 October',
      newSizes: [{ size: 'M' }, { size: '40' }],
      exchangeOnly: false,
      refundAmount: 799_00,
    })
    const sms = await latest('+919820041873', 'return-scheduled')
    expect(sms.body).toBe(
      'Your Stitchford return RT-0122 is booked. The courier will collect 3 items on Saturday 31 October, between 10 am and 6 pm, and deliver your new sizes at the same time. Please pack each item in its original bag, with all tags attached. The courier will bring the return label. We will check the items within 2 working days of receiving them, and then issue your refund.',
    )
  })

  it('confirms Notify me with the shirt, its colour when it comes in several, and the size', async () => {
    const sky = await variantOf('the-oxford-shirt', 'Sky', 'L')
    expect(await notifyMeAction(sky, 'ananya.rao@gmail.com')).toMatchObject({ ok: true })
    const email = await latest('ananya.rao@gmail.com', 'notify-me')
    expect(email.channel).toBe('email')
    expect(email.subject).toBe('Your back-in-stock request for the Oxford Shirt in Sky, size L')
    expect(email.body).toBe(`Thank you for your request. We will notify you when the Oxford Shirt in Sky, size L, is back in stock at Stitchford.\n\n${SIGN_OFF}`)
    expectHouseStyle(email.body)

    // One colour only: the colour would add nothing. A mobile number gets an SMS.
    const white = await oneColourShirt()
    expect(await notifyMeAction(white, '98200 41873')).toMatchObject({ ok: true })
    const sms = await latest('+919820041873', 'notify-me')
    expect(sms.channel).toBe('sms')
    expect(sms.subject).toBeNull()
    expect(sms.body).toBe('Thank you for your request. We will notify you when the White Poplin Shirt, size M, is back in stock at Stitchford.')
  })

  it('asks for a contact it can use', async () => {
    const shirt = await variantOf('the-oxford-shirt', 'Sky', 'M')
    expect(await notifyMeAction(shirt, 'ananya.rao')).toEqual({ ok: false, message: 'Enter an email address or a 10-digit mobile number.' })
  })
})

describe('checkout messages', () => {
  const order = (payment: unknown) => ({
    mobile: '98200 41873',
    email: 'guest.shopper@gmail.com',
    whatsappUpdates: false,
    newsletter: false,
    address: {
      fullName: 'Ananya Rao',
      pin: '400050',
      line1: 'Flat 12B, Sea Breeze Apartments',
      line2: 'Carter Road, Bandra West',
      landmark: '',
      city: 'Mumbai',
      stateCode: '27',
    },
    billingSame: true,
    deliveryMethod: 'standard',
    payment,
  })

  it('states the payment limits from the store’s policies, in rupees', async () => {
    const shirt = await variantOf('the-linen-shirt', 'Sand', 'M')
    expect((await addToBag(shirt)).ok).toBe(true)
    // EMI is not a way to pay here (STITCHFORD.md §5): asked for anyway, the refusal reads plainly.
    const emi = await placeOrder(order({ method: 'emi', bank: 'HDFC Bank', months: 3 }))
    expect(emi).toMatchObject({ ok: false, fieldErrors: { 'payment.method': 'Choose a payment method.' } })
    expectHouseStyle(emi.ok ? '' : emi.message)
    expectHouseStyle(emi.ok ? '' : emi.fieldErrors!['payment.method']!)

    // Three shirts, ₹3,597: above the cash on delivery and UPI limits the store has set.
    expect((await addToBag(shirt, 2)).ok).toBe(true)
    await withLimits({ upiMaxPerTransaction: 2_500_00, codMaxOrder: 2_000_00 }, async () => {
      const cod = await placeOrder(order({ method: 'cod' }))
      expect(cod).toMatchObject({ ok: false, message: 'Cash on delivery is not available on orders above ₹2,000. Please choose another payment method.' })
      const upi = await placeOrder(order({ method: 'upi', flow: 'qr' }))
      expect(upi).toMatchObject({ ok: false, message: 'UPI is available on orders up to ₹2,500. Please choose another payment method.' })
    })
  })

  it('names the shirt in the sentence when stock runs out at checkout', async () => {
    const shirt = await variantOf('the-poplin-shirt', 'Grey', 'L')
    expect((await addToBag(shirt, 2)).ok).toBe(true)
    await db.update(variants).set({ stock: 1 }).where(eq(variants.id, shirt))
    const result = await placeOrder(order({ method: 'card' }))
    expect(result).toEqual({ ok: false, message: 'Only 1 left of the Poplin Shirt in Grey, size L (42). Please reduce the quantity in your bag.' })
  })
})
