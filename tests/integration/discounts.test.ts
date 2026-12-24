import { execSync } from 'node:child_process'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { addDiscountAction, removeDiscountAction, setDiscountActiveAction, updateDiscountAction } from '@/app/actions/admin/discounts'
import { enterCodeAction, removeCodeAction } from '@/app/actions/bag'
import { discountToForm, NEW_DISCOUNT, type DiscountFormValue } from '@/lib/admin-discounts'
import { addDays, formatDate, istDay } from '@/lib/dates'
import { rupees } from '@/lib/money'
import { invoiceRows, orderFees } from '@/lib/tax-invoice'
import { signInStaff } from '@/server/admin/auth'
import { addDiscount, discountOptions, getDiscountDetail, listDiscounts } from '@/server/admin/discounts'
import type { StaffRole } from '@/server/admin/permissions'
import { getReturnDetail } from '@/server/admin/returns'
import { removeCategory } from '@/server/admin/site/categories'
import { addToBag, getCart, setLineQuantity } from '@/server/cart'
import { getDeliveryTotals } from '@/server/checkout-defaults'
import { db } from '@/server/db/client'
import { categories, discounts, orderLines, orders, outbox, payments, products, rateLimitHits, returnLines, returns, shipments, staff, staffActions, users, variants } from '@/server/db/schema'
import { getProductOffers } from '@/server/discounts'
import { applyPaymentOutcome, placeOrder } from '@/server/orders'
import { getPaymentPage } from '@/server/payment-page'
import { getReturnable, requestReturn } from '@/server/returns'
import { signInAs } from '@/server/session'
import { getShopRules } from '@/server/site'

/*
 * Discount codes and offers (STITCHFORD.md §6) against a real database: the bag, the order placed
 * and what it keeps, who may use a code and how often, two customers at once, refunds to the paisa,
 * the invoice, and the office's Discounts section.
 */

const cache = vi.hoisted(() => ({ tags: [] as unknown[][] }))
vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag: () => {},
  revalidateTag: (...args: unknown[]) => void cache.tags.push(args),
  refresh: () => {},
  io: async () => {},
}))

const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const office = {} as Record<StaffRole, Browser>
const as = <T,>(role: StaffRole, fn: () => Promise<T>) => asBrowser(office[role], fn)

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    office[role] = newBrowser()
    const signed = await as(role, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
  }
  // Enough of every size for the orders below.
  await db.update(variants).set({ stock: 50 })
}, 120_000)

beforeEach(async () => {
  jar.clear()
  cache.tags = []
  await db.delete(rateLimitHits)
})

/** A size of a product in its first colour, with its price. */
async function item(slug: string, size = 'L') {
  const [row] = await db
    .select({ id: variants.id, price: products.price, productId: products.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
    .orderBy(asc(variants.id))
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row
}

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }

let nextMobile = 10_001
/** A mobile number no order has. */
const newMobile = () => `99002 ${nextMobile++}`

function checkout(mobile: string, overrides: Record<string, unknown> = {}) {
  return {
    mobile,
    email: 'meera.iyer@example.in',
    whatsappUpdates: true,
    newsletter: false,
    address,
    billingSame: true,
    deliveryMethod: 'standard',
    payment: { method: 'cod' },
    ...overrides,
  }
}

async function orderOf(result: Awaited<ReturnType<typeof placeOrder>>) {
  if (!result.ok) throw new Error(result.message)
  const [order] = await db.select().from(orders).where(eq(orders.number, result.orderNumber))
  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, order!.id)).orderBy(asc(orderLines.id))
  return { order: order!, lines }
}

/** One order from a browser of its own: its items, and a code entered in the bag. */
async function buy(mobile: string, slugs: readonly string[], code: string | null = null) {
  return asBrowser(newBrowser(), async () => {
    for (const slug of slugs) await addToBag((await item(slug)).id)
    if (code) {
      const entered = await enterCodeAction(code)
      if (!entered.ok) return { ok: false as const, message: entered.message, entered: true }
    }
    return placeOrder(checkout(mobile))
  })
}

const form = (over: Partial<DiscountFormValue>): DiscountFormValue => ({ ...NEW_DISCOUNT, kind: 'code', percent: '10', ...over })
const sent = (fields: Record<string, unknown>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, typeof value === 'string' ? value : JSON.stringify(value))
  return data
}

/** A code for these tests, added as the manager adds one. */
async function newCode(over: Partial<DiscountFormValue>): Promise<number> {
  const result = await as('manager', () => addDiscountAction(null, sent({ value: form(over) })))
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result.id!
}

describe('the bag', () => {
  it('starts with an offer on two shirts and a code for a first order', async () => {
    const all = await listDiscounts()
    expect(all.map((d) => [d.kind, d.code, d.label, d.state, d.uses])).toEqual([
      ['code', 'WELCOME10', '10% off your first order, up to ₹200', 'active', 0],
      ['offer', null, 'Any 2 shirts for ₹1,799', 'active', 0],
    ])
  })

  it('applies the offer by itself, tells how close it is, and never to Sale items', async () => {
    const [oxford, linen, chambray] = [await item('the-oxford-shirt'), await item('the-linen-shirt'), await item('the-chambray-shirt')]
    await addToBag(oxford.id)
    const one = await getCart()
    expect(one.discount).toBeNull()
    expect(one.nextOffer).toBe('Add 1 more to get any 2 shirts for ₹1,799.')
    // The Chambray Shirt is on Sale: the offer still wants one more shirt.
    await addToBag(chambray.id)
    expect((await getCart()).discount).toBeNull()
    await addToBag(linen.id)
    const cart = await getCart()
    const saves = oxford.price + linen.price - rupees(1_799)
    expect(cart.discount).toEqual({ code: null, label: 'Any 2 shirts for ₹1,799', amount: saves, ends: null })
    expect(cart.totals).toMatchObject({ subtotal: oxford.price + linen.price + chambray.price, discount: saves, total: rupees(1_799) + chambray.price })
    expect(cart.lines.reduce((t, l) => t + l.discount, 0)).toBe(saves)
    expect(cart.lines.find((l) => l.variantId === chambray.id)!.discount).toBe(0)
    expect(cart.nextOffer).toBeNull()
  })

  it('takes a code however it is typed, keeps it, and gives it up when asked', async () => {
    await addToBag((await item('the-oxford-shirt')).id)
    const entered = await enterCodeAction(' welcome 10 ')
    expect(entered.ok && entered.cart.code).toEqual({ code: 'WELCOME10', applied: true, refused: false, message: '10% off your first order, up to ₹200. One use per customer.' })
    const cart = await getCart()
    expect(cart.discount).toMatchObject({ code: 'WELCOME10', amount: Math.ceil((await item('the-oxford-shirt')).price / 1000) * 100 })
    // Two shirts: the offer saves more, and the bag says so; the code stays for the next order.
    await setLineQuantity(cart.lines[0]!.id, 2)
    const two = await getCart()
    expect(two.discount?.code ?? null).toBe(two.discount!.label.startsWith('Any 2') ? null : 'WELCOME10')
    if (!two.discount!.code) expect(two.code!.message).toBe('Any 2 shirts for ₹1,799 saves you more, so WELCOME10 was not used.')
    const removed = await removeCodeAction()
    expect(removed.ok && removed.cart.code).toBeNull()
  })

  it('refuses a code that is not one, and limits how many are tried', async () => {
    await addToBag((await item('the-oxford-shirt')).id)
    expect(await enterCodeAction('NOSUCHCODE')).toEqual({ ok: false, message: 'This code is not recognised. Please check it and try again.' })
    expect(await enterCodeAction('')).toMatchObject({ ok: false })
    expect(await enterCodeAction(null)).toMatchObject({ ok: false })
    expect((await getCart()).code).toBeNull()
    for (let i = 0; i < 20; i++) await enterCodeAction(`GUESS${i}`)
    const limited = await enterCodeAction('WELCOME10')
    expect(limited.ok).toBe(false)
    expect(!limited.ok && limited.message).toMatch(/^Too many attempts\. Please try again in /)
  })

  it('carries a guest’s code into their account when they sign in', async () => {
    const [meera] = await db.insert(users).values({ mobile: '+919900399001', name: 'Meera Iyer' }).returning()
    await addToBag((await item('the-oxford-shirt')).id)
    await enterCodeAction('WELCOME10')
    await signInAs(meera!.id)
    expect((await getCart()).code).toMatchObject({ code: 'WELCOME10', applied: true })
  })

  it('tells an offer on the product pages it covers', async () => {
    const told = async (slug: string) => (await getProductOffers((await item(slug)).productId)).offers
    expect(await told('the-oxford-shirt')).toEqual([{ label: 'Any 2 shirts for ₹1,799', conditions: null }])
    expect(await told('the-chambray-shirt')).toEqual([])
    expect(await told('the-crew-neck-t-shirt')).toEqual([])
  })

  it('tells an offer with its last day: on the product page, as the bag comes near it, and once it applies', async () => {
    const [offer] = (await listDiscounts()).filter((d) => d.kind === 'offer')
    const lastDay = addDays(new Date(), 3)
    // As the office keeps a last day: the midnight after it.
    await db.update(discounts).set({ endsAt: new Date(new Date(`${istDay(lastDay)}T00:00:00+05:30`).getTime() + 86_400_000) }).where(eq(discounts.id, offer!.id))
    try {
      const oxford = await item('the-oxford-shirt')
      expect((await getProductOffers(oxford.productId)).offers).toEqual([{ label: 'Any 2 shirts for ₹1,799', conditions: `Valid until ${formatDate(lastDay)}.` }])
      await addToBag(oxford.id)
      expect(await getCart()).toMatchObject({ discount: null, nextOffer: `Add 1 more to get any 2 shirts for ₹1,799. Offer valid until ${formatDate(lastDay)}.` })
      await addToBag(oxford.id)
      expect(await getCart()).toMatchObject({ discount: { label: 'Any 2 shirts for ₹1,799', ends: `Offer valid until ${formatDate(lastDay)}.` }, nextOffer: null })
    } finally {
      await db.update(discounts).set({ endsAt: null }).where(eq(discounts.id, offer!.id))
    }
  })

  it('tells how near free delivery by an offer is with its last day, in the bag and at checkout', async () => {
    const lastDay = addDays(new Date(), 3)
    const endsAt = new Date(new Date(`${istDay(lastDay)}T00:00:00+05:30`).getTime() + 86_400_000)
    const poplin = await item('the-poplin-shirt')
    const [free] = await db.insert(discounts).values({ kind: 'offer', rule: { type: 'delivery' }, goods: 'items', minimumGoods: poplin.price + rupees(40), endsAt }).returning()
    try {
      await addToBag(poplin.id)
      const ends = `Offer valid until ${formatDate(lastDay)}.`
      const cart = await getCart()
      expect(cart).toMatchObject({ totals: { deliveryFee: rupees(79), freeDeliveryShortfall: rupees(40) }, freeDeliveryEnds: ends })
      const { standard } = await getDeliveryTotals(cart, await getShopRules())
      expect(standard).toMatchObject({ online: { freeDeliveryShortfall: rupees(40) }, words: { online: { freeDeliveryEnds: ends }, cod: { freeDeliveryEnds: ends } } })
    } finally {
      await db.delete(discounts).where(eq(discounts.id, free!.id))
    }
  })
})

describe('an order', () => {
  it('keeps the discount, line by line, with GST on what was paid', async () => {
    const { order, lines } = await orderOf(await buy(newMobile(), ['the-oxford-shirt', 'the-linen-shirt']))
    const [offer] = await db.select().from(discounts).where(eq(discounts.kind, 'offer'))
    expect(order).toMatchObject({ discountId: offer!.id, discountCode: null, discountLabel: 'Any 2 shirts for ₹1,799', deliveryFee: 0 })
    expect(order.subtotal - order.discount).toBe(rupees(1_799))
    expect(order.total).toBe(rupees(1_799) + order.codFee)
    expect(lines.reduce((t, l) => t + l.discount, 0)).toBe(order.discount)
    for (const line of lines) {
      const paid = line.unitPrice * line.quantity - line.discount
      expect(line.taxable + line.tax).toBe(paid)
      expect(line.tax).toBe(paid - Math.round((paid * 100) / (100 + line.gstRate)))
    }
    expect(order.taxTotal).toBe(lines.reduce((t, l) => t + l.tax, 0) + order.deliveryFeeTax + order.codFeeTax)

    // The confirmation says what was saved.
    const [message] = await db.select({ body: outbox.body }).from(outbox).where(and(eq(outbox.template, 'order-confirmed'), sql`${outbox.body} like ${`%${order.number}%`}`)).limit(1)
    expect(message!.body).toContain('\nDiscount (any 2 shirts for ₹1,799): −₹399\n')

    // The invoice: the unit's value, its discount and its taxable value read across, and it adds up.
    const { rows, totals } = invoiceRows({ lines: lines.map((l) => ({ description: l.name, ...l })), fees: orderFees(order), interState: order.igst > 0, cgst: order.cgst })
    for (const row of rows) expect(row.unitTaxable * row.quantity - row.discount).toBe(row.taxable)
    expect(rows.filter((r) => r.discount > 0)).toHaveLength(2)
    expect(totals.total).toBe(order.total)
  })

  it('shows the code on the payment page, and keeps it in the bag until the order is paid', async () => {
    const mobile = newMobile()
    await addToBag((await item('the-oxford-shirt')).id)
    await enterCodeAction('WELCOME10')
    const placed = await placeOrder(checkout(mobile, { payment: { method: 'netbanking', bank: 'HDFC Bank' } }))
    const { order } = await orderOf(placed)
    expect(order).toMatchObject({ discountCode: 'WELCOME10', discountLabel: '10% off your first order, up to ₹200' })
    if (!placed.ok) return
    const page = await getPaymentPage(placed.paymentId!)
    expect(page!.order).toMatchObject({ discountLabel: 'Code WELCOME10', totals: { discount: order.discount } })
    // Paying is still to come: the customer may go back to the bag and choose another way to pay.
    expect((await getCart()).code).toMatchObject({ code: 'WELCOME10', applied: true })
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    expect(await getCart()).toMatchObject({ lines: [], code: null })
  })

  it('leaves the bag with the items it was ordered with; one entered meanwhile stays with the items added', async () => {
    await newCode({ code: 'FORLATER', percent: '20' })
    const [oxford, linen] = [await item('the-oxford-shirt'), await item('the-linen-shirt')]
    /** Ordered by net banking with WELCOME10; then `meanwhile`, and the payment arrives. */
    const afterPayment = (meanwhile: () => Promise<unknown>) =>
      asBrowser(newBrowser(), async () => {
        await addToBag(oxford.id)
        await enterCodeAction('WELCOME10')
        const placed = await placeOrder(checkout(newMobile(), { payment: { method: 'netbanking', bank: 'HDFC Bank' } }))
        if (!placed.ok) throw new Error(placed.message)
        await meanwhile()
        await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
        const { lines, code } = await getCart()
        return { items: lines.map((l) => l.productSlug), code: code && { code: code.code, applied: code.applied } }
      })
    expect(
      await afterPayment(async () => {
        await addToBag(linen.id)
        expect(await enterCodeAction('FORLATER')).toMatchObject({ ok: true })
      }),
    ).toEqual({ items: ['the-linen-shirt'], code: { code: 'FORLATER', applied: true } })
    expect(await afterPayment(() => addToBag(linen.id))).toEqual({ items: ['the-linen-shirt'], code: null })
    expect(await afterPayment(() => enterCodeAction('FORLATER'))).toEqual({ items: [], code: null })
  })

  it('is not for a customer who has ordered before, known by their mobile number at checkout', async () => {
    const mobile = newMobile()
    await orderOf(await buy(mobile, ['the-oxford-shirt']))
    const result = await asBrowser(newBrowser(), async () => {
      const shirt = await item('the-oxford-shirt')
      await addToBag(shirt.id)
      await enterCodeAction('WELCOME10')
      const shown = await getCart()
      expect(shown.code?.applied).toBe(true)
      const refused = await placeOrder(checkout(mobile, { expected: { total: shown.totals.total, lines: [{ variantId: shirt.id, quantity: 1, unitPrice: shirt.price }] } }))
      return { refused, after: await getCart() }
    })
    expect(result.refused.ok).toBe(false)
    if (result.refused.ok) return
    expect(result.refused.changed).toMatchObject({ reason: 'This code is valid on your first order only.' })
    expect(result.refused.message).toMatch(/^This code is valid on your first order only\. Your total is now ₹/)
    // The bag no longer holds it, so the total shown next is the one charged.
    expect(result.after.code).toBeNull()
    // Refused just the same when the page did not say what total it showed.
    expect(await buy(mobile, ['the-oxford-shirt'], 'WELCOME10')).toMatchObject({ ok: false, changed: { reason: 'This code is valid on your first order only.' } })
  })

  it('counts uses for each customer and in all, and a cancelled order gives its use back', async () => {
    const id = await newCode({ code: 'TWICE', customerLimit: '1', totalLimit: '2' })
    const [first, second, third] = [newMobile(), newMobile(), newMobile()]
    const { order } = await orderOf(await buy(first, ['the-oxford-shirt'], 'TWICE'))
    // The same customer again: refused when the mobile number is given.
    expect(await buy(first, ['the-oxford-shirt'], 'TWICE')).toMatchObject({ ok: false, message: expect.stringContaining('You have already used this code.') })
    await orderOf(await buy(second, ['the-oxford-shirt'], 'TWICE'))
    expect((await getDiscountDetail(id))!.discount).toMatchObject({ uses: 2, state: 'redeemed' })
    expect(await buy(third, ['the-oxford-shirt'], 'TWICE')).toMatchObject({ ok: false, entered: true, message: 'This code has been fully redeemed and is no longer available.' })
    await db.update(orders).set({ status: 'cancelled' }).where(eq(orders.id, order.id))
    await orderOf(await buy(third, ['the-oxford-shirt'], 'TWICE'))
  })

  it('gives a code’s last use to one of two customers ordering at the same moment', async () => {
    await newCode({ code: 'LASTONE', totalLimit: '1' })
    const browsers = [newBrowser(), newBrowser()]
    for (const browser of browsers) await asBrowser(browser, async () => {
      await addToBag((await item('the-oxford-shirt')).id)
      const entered = await enterCodeAction('LASTONE')
      expect(entered.ok).toBe(true)
    })
    const results = await Promise.all(browsers.map((browser) => asBrowser(browser, () => placeOrder(checkout(newMobile())))))
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const lost = results.find((r) => !r.ok)!
    expect(!lost.ok && lost.changed?.reason).toBe('This code has been fully redeemed and is no longer available.')
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(orders).where(eq(orders.discountCode, 'LASTONE'))
    expect(n).toBe(1)
  })

  it('does not count an unpaid order the customer’s next one replaces', async () => {
    await newCode({ code: 'ONCEEACH', customerLimit: '1' })
    const mobile = newMobile()
    await addToBag((await item('the-oxford-shirt')).id)
    await enterCodeAction('ONCEEACH')
    const pay = { payment: { method: 'netbanking', bank: 'HDFC Bank' } }
    await orderOf(await placeOrder(checkout(mobile, pay)))
    // Back to the shop without paying: the same code again.
    if (!(await getCart()).lines.length) await addToBag((await item('the-oxford-shirt')).id)
    expect(await enterCodeAction('ONCEEACH')).toMatchObject({ ok: true })
    const { order } = await orderOf(await placeOrder(checkout(mobile, pay)))
    expect(order.discountCode).toBe('ONCEEACH')
  })
})

describe('a return', () => {
  /** An order of three shirts with an offer, delivered two days ago to a customer signed in. */
  async function delivered(quantity: number) {
    const [customer] = await db.insert(users).values({ mobile: `+91${newMobile().replace(' ', '')}`, name: 'Meera Iyer' }).returning()
    const browser = newBrowser()
    return asBrowser(browser, async () => {
      await signInAs(customer!.id)
      await addToBag((await item('the-linen-shirt')).id, quantity)
      const { order, lines } = await orderOf(await placeOrder(checkout(customer!.mobile!.slice(3))))
      const at = new Date(Date.now() - 2 * 86_400_000)
      await db.update(orders).set({ status: 'delivered', paymentStatus: 'paid' }).where(eq(orders.id, order.id))
      await db.update(payments).set({ status: 'captured' }).where(eq(payments.orderId, order.id))
      await db
        .insert(shipments)
        .values({ orderId: order.id, carrier: 'Delhivery', awb: `DL${order.number.slice(3)}00000`, events: [{ at: at.toISOString(), label: 'Delivered', location: 'Bengaluru' }] })
        .onConflictDoNothing()
      return { browser, order, line: lines[0]! }
    })
  }

  it('refunds what was paid, however the items come back, and nothing for an exchange', async () => {
    const { browser, order, line } = await delivered(3)
    const paid = line.unitPrice * 3 - line.discount
    expect(line.discount).toBeGreaterThan(0)
    await asBrowser(browser, async () => {
      const before = await getReturnable(order.number)
      const own = before!.lines.find((l) => l.orderLineId === line.id)!
      expect(own).toMatchObject({ paid, quantity: 3 })
      expect(own.refunds).toHaveLength(3)
      expect(own.refunds[2]).toBe(paid)
      const ask = (quantity: number, resolution: 'refund' | 'exchange', extra: object = {}) =>
        requestReturn({ orderNumber: order.number, lines: [{ orderLineId: line.id, quantity, reason: 'Too big', resolution, ...extra }], pickupDate: before!.pickupDates[0], refundTo: 'original' })
      const first = await ask(1, 'refund')
      if (!first.ok) throw new Error(first.message)
      const [one] = await db.select().from(returns).where(eq(returns.number, first.returnNumber))
      expect(one!.refundAmount).toBe(own.refunds[0])

      // One exchanged: nothing is refunded for it, and what was paid stays with it.
      const swap = await ask(1, 'exchange', { exchangeSize: 'M' })
      if (!swap.ok) throw new Error(swap.message)
      const [two] = await db.select().from(returns).where(eq(returns.number, swap.returnNumber))
      expect(two!.refundAmount).toBe(0)

      const left = (await getReturnable(order.number))!.lines.find((l) => l.orderLineId === line.id)!
      expect(left.quantity).toBe(1)
      const last = await ask(1, 'refund')
      if (!last.ok) throw new Error(last.message)
      const all = await db.select({ paid: returnLines.paid }).from(returnLines).where(eq(returnLines.orderLineId, line.id))
      expect(all.reduce((t, l) => t + l.paid, 0)).toBe(paid)
      // The office reads the same amount.
      expect((await getReturnDetail(first.returnNumber))!.lines[0]!.paid).toBe(own.refunds[0])
    })
  })
})

describe('the office', () => {
  it('adds a discount, with an entry in the history, and the shop follows at once', async () => {
    const result = await as('manager', () => addDiscountAction(null, sent({ value: form({ code: 'monsoon15', percent: '15', cap: '300' }) })))
    expect(result).toMatchObject({ ok: true, version: 1, message: 'MONSOON15 added. Customers can use it now.' })
    expect(cache.tags).toContainEqual(['discounts', { expire: 0 }])
    if (!result.ok) return
    const detail = (await getDiscountDetail(result.id!))!
    expect(detail.discount).toMatchObject({ code: 'MONSOON15', label: '15% off your order, up to ₹300', state: 'active', version: 1 })
    expect(detail.history.map((h) => [h.label, h.staff.name.split(' ')[0]])).toEqual([['Discount added', 'Arjun']])
  })

  it('refuses a code in use, an end in the past, and a category that is gone', async () => {
    const add = (over: Partial<DiscountFormValue>) => as('owner', () => addDiscountAction(null, sent({ value: form(over) })))
    expect(await add({ code: 'WELCOME10' })).toMatchObject({ ok: false, fieldErrors: { code: 'WELCOME10 is already in use. Enter another code, or edit the existing one.' } })
    expect(await add({ code: 'LASTYEAR', endDate: '2025-12-31' })).toMatchObject({ ok: false, fieldErrors: { endDate: 'Enter an end date in the future.' } })
    expect(await add({ code: 'NOWHERE', covers: 'categories', categoryIds: [99_999] })).toMatchObject({ ok: false, fieldErrors: { categoryIds: expect.any(String) } })
    expect(await as('owner', () => addDiscountAction(null, new FormData()))).toMatchObject({ ok: false })
  })

  it('lets an assistant look and not change', async () => {
    const [offer] = await db.select().from(discounts).where(eq(discounts.kind, 'offer'))
    const refusal = { ok: false, message: expect.stringMatching(/managers and owners/i) }
    expect(await as('assistant', () => addDiscountAction(null, sent({ value: form({ code: 'MINE' }) })))).toMatchObject(refusal)
    expect(await as('assistant', () => setDiscountActiveAction(null, sent({ id: String(offer!.id), active: 'false' })))).toMatchObject(refusal)
    const [neha] = await db.select().from(staff).where(eq(staff.email, EMAIL.assistant))
    expect(await addDiscount({ id: neha!.id, role: 'assistant' }, form({ code: 'MINE' }))).toMatchObject({ ok: false })
    expect((await listDiscounts()).some((d) => d.code === 'MINE')).toBe(false)
  })

  it('saves new terms once, and refuses a save over someone else’s', async () => {
    const id = await newCode({ code: 'AUTUMN5', percent: '5' })
    const { discount } = (await getDiscountDetail(id))!
    const stored = discountToForm(discount, (await discountOptions()).words)
    const value = { ...stored, percent: '20' }
    const save = (version: number, next: DiscountFormValue) => as('owner', () => updateDiscountAction(null, sent({ id: String(id), version: String(version), value: next })))
    expect(await save(1, stored)).toMatchObject({ ok: true, version: 1, message: 'No changes to save.' })
    expect(await save(1, value)).toMatchObject({ ok: true, version: 2, message: 'AUTUMN5 saved.' })
    expect(await save(1, { ...value, percent: '30' })).toMatchObject({ ok: false, conflict: true, message: expect.stringMatching(/^You saved this .+ Open the latest version to see your changes\.$/) })
    // The same page, open on a colleague's screen since before: who it was.
    expect(await as('manager', () => updateDiscountAction(null, sent({ id: String(id), version: '1', value: { ...value, percent: '30' } })))).toMatchObject({ ok: false, conflict: true, message: expect.stringMatching(/^Priya Nair saved this .+ Open the latest version to see their changes\.$/) })
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.entity, 'discount'), eq(staffActions.entityId, String(id)))).orderBy(desc(staffActions.id)).limit(1)
    expect(entry).toMatchObject({ action: 'discount.updated', detail: { name: 'AUTUMN5', changed: ['rule.percent'], from: '5% off your order', to: '20% off your order' } })
    // A code stays a code.
    expect(await save(2, { ...value, kind: 'offer' })).toMatchObject({ ok: true })
    expect((await getDiscountDetail(id))!.discount.kind).toBe('code')
  })

  it('pauses a code, which checkout then explains, and resumes it', async () => {
    const id = await newCode({ code: 'PAUSEME' })
    const active = (value: boolean) => as('manager', () => setDiscountActiveAction(null, sent({ id: String(id), active: String(value) })))
    expect(await active(false)).toMatchObject({ ok: true, message: 'PAUSEME paused. Orders already placed keep their discount.' })
    await addToBag((await item('the-oxford-shirt')).id)
    expect(await enterCodeAction('PAUSEME')).toEqual({ ok: false, message: 'This code is currently unavailable.' })
    await active(true)
    expect(await enterCodeAction('PAUSEME')).toMatchObject({ ok: true })
  })

  it('takes the terms typed while it was paused or resumed, which changes none of them, and names who saved them last', async () => {
    const id = await newCode({ code: 'TYPED10', percent: '10' })
    const { discount } = (await getDiscountDetail(id))!
    const value = { ...discountToForm(discount, (await discountOptions()).words), percent: '12' }
    const active = (value: boolean) => as('manager', () => setDiscountActiveAction(null, sent({ id: String(id), active: String(value) })))
    const save = (role: 'owner' | 'manager', next: DiscountFormValue) => as(role, () => updateDiscountAction(null, sent({ id: String(id), version: '1', value: next })))
    expect(await active(false)).toMatchObject({ ok: true, version: 1 })
    expect(await save('owner', value)).toMatchObject({ ok: true, version: 2, message: 'TYPED10 saved.' })
    expect((await getDiscountDetail(id))!.discount).toMatchObject({ state: 'paused', label: '12% off your order', version: 2 })
    // Resumed since by another person, who did not save the terms this page would overwrite.
    expect(await active(true)).toMatchObject({ ok: true, version: 2 })
    expect(await save('manager', { ...value, percent: '30' })).toMatchObject({ ok: false, conflict: true, message: expect.stringMatching(/^Priya Nair saved this .+ Open the latest version to see their changes\.$/) })
  })

  it('removes a discount no order used, and keeps one that was used', async () => {
    const id = await newCode({ code: 'REMOVEME' })
    const remove = (version: number) => as('manager', () => removeDiscountAction(null, sent({ id: String(id), version: String(version) })))
    const { order } = await orderOf(await buy(newMobile(), ['the-oxford-shirt'], 'REMOVEME'))
    expect(await remove(1)).toMatchObject({ ok: false, message: `REMOVEME was used in order ${order.number}, so it cannot be removed. Pause it instead.` })
    const other = await newCode({ code: 'NEVERUSED' })
    expect(await as('manager', () => removeDiscountAction(null, sent({ id: String(other), version: '1' })))).toMatchObject({ ok: true, message: 'NEVERUSED removed.' })
    expect(await getDiscountDetail(other)).toBeNull()
  })

  it('keeps a category while a discount names it', async () => {
    const [category] = await db.insert(categories).values({ side: 'men', slug: 'kurta-shirts', name: 'Kurta shirts', sort: 90 }).returning()
    const id = await newCode({ code: 'KURTA10', covers: 'categories', categoryIds: [category!.id] })
    const [priya] = await db.select().from(staff).where(eq(staff.email, EMAIL.owner))
    const remove = () => as('owner', () => removeCategory({ id: priya!.id, role: 'owner' }, category!.id, category!.version))
    expect(await remove()).toMatchObject({ ok: false, message: 'Kurta shirts cannot be removed while the discount KURTA10 applies to it. Change the discount’s categories in Discounts first.' })
    await as('owner', () => removeDiscountAction(null, sent({ id: String(id), version: '1' })))
    expect(await remove()).toMatchObject({ ok: true })
  })
})
