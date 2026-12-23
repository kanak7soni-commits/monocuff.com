import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { actor, contact, orderOf, sent } from './office-orders'
import { enterCodeAction, removeCodeAction } from '@/app/actions/bag'
import { discountToForm, NEW_DISCOUNT, type DiscountFormValue } from '@/lib/admin-discounts'
import { addDays, formatDate, istDay } from '@/lib/dates'
import { rupees } from '@/lib/money'
import { orderDiscountLabel, orderTotals } from '@/lib/order-summary'
import { shopRules } from '@/lib/shop-rules'
import { invoiceRows, orderFees } from '@/lib/tax-invoice'
import { addDiscount, discountOptions, getDiscountDetail, removeDiscount, setDiscountActive, updateDiscount } from '@/server/admin/discounts'
import { createOrder } from '@/server/admin/new-order'
import { setCollectionHidden } from '@/server/admin/site/collections'
import { addPickedCollection, removePickedCollection, setPickedProducts } from '@/server/admin/site/picked-collections'
import { pickedProductsById } from '@/server/admin/site/products'
import { addToBag, getCart } from '@/server/cart'
import { getDeliveryTotals } from '@/server/checkout-defaults'
import { db } from '@/server/db/client'
import { categories, collections, discounts, orderLines, orders, payments, products, rateLimitHits, returnLines, shipments, users, variants } from '@/server/db/schema'
import { getProductCodes, getProductOffers } from '@/server/discounts'
import { applyPaymentOutcome, getOrderForViewer, placeOrder, retryPayment } from '@/server/orders'
import { getPaymentPage } from '@/server/payment-page'
import { getReturnable, requestReturn } from '@/server/returns'
import { getViewer, signInAs } from '@/server/session'
import { getSettings, getShopRules } from '@/server/site'

/*
 * What a discount may ask for and cover (STITCHFORD.md §6) against a real database: a code shown in the
 * shop, the items covered and what they are called, buy some get some free, free delivery, and online
 * payment only; in the bag and at checkout, through the order placed and its papers, and in the office.
 */

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  // Enough of every size for the orders below.
  await db.update(variants).set({ stock: 50 })
}, 120_000)

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
  // Each test has the shop to itself: the starting offer and codes, and those of the test before, are paused.
  await db.update(discounts).set({ active: false })
})

async function item(slug: string, size = 'L') {
  const [row] = await db
    .select({ id: variants.id, price: products.price, productId: products.id, categoryId: products.categoryId })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
    .orderBy(asc(variants.id))
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row
}

const form = (over: Partial<DiscountFormValue>): DiscountFormValue => ({ ...NEW_DISCOUNT, kind: 'code', percent: '10', ...over })

/** A discount added as the manager adds one; answers with its number. */
async function add(over: Partial<DiscountFormValue>): Promise<number> {
  const result = await addDiscount(await actor('manager'), form(over))
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result.id!
}

/** Changes some of a discount's terms, as its editor saves them. */
async function change(id: number, over: Partial<DiscountFormValue>) {
  const { discount } = (await getDiscountDetail(id))!
  return updateDiscount(await actor('manager'), id, { ...discountToForm(discount, (await discountOptions()).words), ...over }, discount.version)
}

const labelOf = async (id: number) => (await getDiscountDetail(id))!.discount.label

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }
const UPI = { method: 'upi', flow: 'qr' }
const COD = { method: 'cod' }

function checkout(who: ReturnType<typeof contact>, payment: object) {
  return { mobile: who.typed, email: who.email, whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment }
}

/** An order from a browser of its own; paid at once when it is paid online. */
async function buy(lines: readonly (readonly [slug: string, quantity?: number])[], payment: object, { code, who = contact(), browser = newBrowser() }: { code?: string; who?: ReturnType<typeof contact>; browser?: Browser } = {}) {
  const placed = await asBrowser(browser, async () => {
    for (const [slug, quantity] of lines) await addToBag((await item(slug)).id, quantity)
    if (code) expect(await enterCodeAction(code)).toMatchObject({ ok: true })
    return placeOrder(checkout(who, payment))
  })
  if (!placed.ok) throw new Error(placed.message)
  if (payment !== COD) await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
  const order = await orderOf(placed.orderNumber)
  return { order, lines: await db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id)), who, browser }
}

/** What the invoice of an order adds up to, with its rows. */
function invoice(order: typeof orders.$inferSelect, lines: readonly (typeof orderLines.$inferSelect)[]) {
  return invoiceRows({ lines: lines.map((l) => ({ description: l.name, ...l })), fees: orderFees(order), interState: order.igst > 0, cgst: order.cgst })
}

describe('a code shown in the shop', () => {
  /** What this browser reads of codes on a product's page and in its bag. */
  const onPage = async (slug: string) => {
    const viewer = await getViewer()
    return (await getProductCodes((await item(slug)).productId, { userId: viewer?.userId ?? null, sessionId: viewer?.sessionId ?? null, mobile: null })).map((one) => one.code)
  }
  const inBag = async () => (await getCart()).codes.map((one) => one.code)

  it('is told only while the office shows it, on the pages of the products it covers and in the bag', async () => {
    const id = await add({ code: 'FESTIVE15', percent: '15', minimumGoods: '1,999' })
    const oxford = await item('the-oxford-shirt')
    await addToBag(oxford.id)
    expect(await onPage('the-oxford-shirt')).toEqual([])
    expect(await getProductOffers(oxford.productId)).toEqual({ offers: [], codeLines: 0 })
    expect(await inBag()).toEqual([])

    expect(await change(id, { shown: true })).toMatchObject({ ok: true, message: 'FESTIVE15 saved.' })
    expect(await getProductCodes(oxford.productId, { userId: null, sessionId: null, mobile: null })).toEqual([{ code: 'FESTIVE15', label: '15% off orders of ₹1,999 or more', conditions: null }])
    expect(await getProductOffers(oxford.productId)).toEqual({ offers: [], codeLines: 1 })
    expect((await getCart()).codes).toEqual([{ code: 'FESTIVE15', label: '15% off orders of ₹1,999 or more', conditions: null }])
    // The Chambray Shirt is on Sale, which the code leaves out.
    expect(await onPage('the-chambray-shirt')).toEqual([])

    // Applied with one press, and no longer offered then; what it still asks for is said when it does not suit the bag.
    const asks = 'This code applies to orders of ₹1,999 or more. Add items worth ₹1,000 to use it.'
    expect(await enterCodeAction('FESTIVE15')).toMatchObject({ ok: true, cart: { code: { code: 'FESTIVE15', applied: false, refused: true, message: asks }, codes: [] } })
    await addToBag(oxford.id, 2)
    expect(await getCart()).toMatchObject({ code: { code: 'FESTIVE15', applied: true, message: '15% off orders of ₹1,999 or more.' }, codes: [] })
    await removeCodeAction()
    expect(await inBag()).toEqual(['FESTIVE15'])

    await setDiscountActive(await actor('manager'), id, false)
    expect(await onPage('the-oxford-shirt')).toEqual([])
    expect(await inBag()).toEqual([])
  })

  it('leaves both at the moment it ends, and is not told before it starts', async () => {
    const id = await add({ code: 'WEEKEND10', shown: true })
    const oxford = await item('the-oxford-shirt')
    await addToBag(oxford.id)
    expect(await inBag()).toEqual(['WEEKEND10'])
    await db.update(discounts).set({ endsAt: new Date(Date.now() - 1000) }).where(eq(discounts.id, id))
    expect(await onPage('the-oxford-shirt')).toEqual([])
    expect(await inBag()).toEqual([])
    expect(await getProductOffers(oxford.productId)).toMatchObject({ codeLines: 0 })
    await db.update(discounts).set({ endsAt: null, startsAt: new Date(Date.now() + 60_000) }).where(eq(discounts.id, id))
    expect(await onPage('the-oxford-shirt')).toEqual([])
    expect(await inBag()).toEqual([])
  })

  it('is told with its last day and how often each customer can use it: on the page, in the bag, and once it is entered', async () => {
    const lastDay = addDays(new Date(), 3)
    const id = await add({ code: 'DIWALI15', percent: '15', shown: true, customerLimit: '1', endDate: istDay(lastDay) })
    const oxford = await item('the-oxford-shirt')
    await addToBag(oxford.id)
    const told = { code: 'DIWALI15', label: '15% off your order', conditions: `Valid until ${formatDate(lastDay)}. One use per customer.` }
    expect(await getProductCodes(oxford.productId, { userId: null, sessionId: null, mobile: null })).toEqual([told])
    // The page keeps the room of both lines until the code is read.
    expect(await getProductOffers(oxford.productId)).toEqual({ offers: [], codeLines: 2 })
    expect((await getCart()).codes).toEqual([told])
    expect(await enterCodeAction('DIWALI15')).toMatchObject({ ok: true, cart: { code: { applied: true, message: `15% off your order. ${told.conditions}` } } })

    expect(await change(id, { endTime: '18:00', customerLimit: '3' })).toMatchObject({ ok: true })
    expect((await getCart()).code).toMatchObject({ applied: true, message: `15% off your order. Valid until ${formatDate(lastDay)} at 6 pm. Up to 3 uses per customer.` })
  })

  it('is told only to customers who can use it: not once it is used up, nor a first-order code to one who has ordered', async () => {
    await add({ code: 'ONLYONE', shown: true, totalLimit: '1' })
    await add({ code: 'NEWHERE', shown: true, firstOrderOnly: true })
    const browser = newBrowser()
    await asBrowser(browser, async () => expect(await onPage('the-oxford-shirt')).toEqual(['ONLYONE', 'NEWHERE']))
    const { who } = await buy([['the-oxford-shirt']], COD, { code: 'ONLYONE', browser })
    // This browser has ordered, though nobody has signed in on it; another one still sees the code for a first order.
    await asBrowser(browser, async () => {
      expect(await onPage('the-oxford-shirt')).toEqual([])
      await addToBag((await item('the-oxford-shirt')).id)
      expect(await inBag()).toEqual([])
    })
    expect(await onPage('the-oxford-shirt')).toEqual(['NEWHERE'])
    // The same customer signed in on another phone: known by the mobile number.
    const [customer] = await db.insert(users).values({ mobile: who.mobile, name: 'Meera Iyer' }).returning()
    await asBrowser(newBrowser(), async () => {
      await signInAs(customer!.id)
      expect(await onPage('the-oxford-shirt')).toEqual([])
    })
  })

  it('is not offered in a bag it would save nothing on', async () => {
    await add({ code: 'FIVER', type: 'amount', amount: '50', minimumGoods: '500', shown: true })
    await add({ kind: 'offer', code: '', percent: '20' })
    await addToBag((await item('the-oxford-shirt')).id)
    // The offer saves ₹200, four times as much.
    expect(await getCart()).toMatchObject({ discount: { code: null, label: '20% off your order' }, codes: [] })
    expect(await onPage('the-oxford-shirt')).toEqual(['FIVER'])
  })
})

describe('what a discount covers', () => {
  it('is asked again of a page left open since the last update, and nothing is guessed', async () => {
    // What it sends has no word of how the items are covered.
    const before = { ...form({ code: 'OLDPAGE' }), covers: undefined, everyCategory: false, categoryIds: [1] }
    expect(await addDiscount(await actor('manager'), before)).toEqual({ ok: false, message: 'Please reload the page and try again.' })
    const id = await add({ code: 'KEPT10' })
    expect(await updateDiscount(await actor('manager'), id, before, 1)).toEqual({ ok: false, message: 'Please reload the page and try again.' })
    expect(await labelOf(id)).toBe('10% off your order')
  })

  it('is a hand-picked collection’s products as they are now, under its name once the shop shows it', async () => {
    const priya = await actor('owner')
    expect(await addPickedCollection(priya, { name: 'The Office Edit', slug: 'office-edit', introduction: '', addToMenu: false, hidden: true })).toMatchObject({ ok: true })
    expect(await setPickedProducts(priya, 'office-edit', ['the-poplin-shirt', 'the-oxford-shirt'], [])).toMatchObject({ ok: true })
    const [collection] = await db.select().from(collections).where(eq(collections.slug, 'office-edit'))
    const id = await add({ code: 'OFFICE10', covers: 'collection', collectionId: collection!.id })
    // Its name is not told while the shop does not show it.
    expect(await labelOf(id)).toBe('10% off eligible items')
    await setCollectionHidden(priya, 'office-edit', false)
    expect(await labelOf(id)).toBe('10% off items from the Office Edit')

    const oxford = await item('the-oxford-shirt')
    await addToBag(oxford.id)
    expect(await enterCodeAction('OFFICE10')).toMatchObject({ ok: true })
    expect((await getCart()).discount).toMatchObject({ code: 'OFFICE10', amount: Math.ceil(oxford.price / 1000) * 100 })
    // Taken out of the collection, it is no longer covered: the bag follows at once.
    await setPickedProducts(priya, 'office-edit', ['the-poplin-shirt'], ['the-poplin-shirt', 'the-oxford-shirt'])
    expect(await getCart()).toMatchObject({ discount: null, code: { applied: false, refused: true, message: 'This code applies to items from the Office Edit only.' } })

    // It is kept while the discount covers it, which the refusal names.
    const remove = async () => {
      const [{ version }] = (await db.select({ version: collections.version }).from(collections).where(eq(collections.id, collection!.id))) as [{ version: number }]
      return removePickedCollection(priya, 'office-edit', version)
    }
    expect(await remove()).toMatchObject({ ok: false, message: 'The Office Edit cannot be removed while the discount OFFICE10 applies to it. Change the items covered in Discounts first.' })
    expect(await change(id, { covers: 'all' })).toMatchObject({ ok: true })
    expect(await labelOf(id)).toBe('10% off your order')
    expect(await remove()).toMatchObject({ ok: true })
  })

  it('is the products chosen one by one, less any removed or archived since', async () => {
    const [denim, poplin] = [await item('the-denim-shirt'), await item('the-poplin-shirt')]
    const id = await add({ code: 'CHOSEN', type: 'amount', amount: '100', minimumGoods: '500', covers: 'products', productIds: [denim.productId, poplin.productId] })
    expect(await labelOf(id)).toBe('₹100 off eligible items on orders of ₹500 or more')
    await addToBag((await item('the-oxford-shirt')).id)
    expect(await enterCodeAction('CHOSEN')).toMatchObject({ ok: true, cart: { code: { refused: true, message: 'This code does not apply to the items in your bag.' } } })
    await addToBag(denim.id)
    const cart = await getCart()
    expect(cart.code).toMatchObject({ code: 'CHOSEN', applied: true })
    expect(cart.lines.map((line) => line.discount)).toEqual([0, rupees(100)])

    await db.update(products).set({ status: 'archived' }).where(eq(products.id, denim.productId))
    const { discount } = (await getDiscountDetail(id))!
    expect((await pickedProductsById(discount.productIds!)).map((one) => one.slug)).toEqual(['the-poplin-shirt'])
    // A save with the old list keeps what is left of it.
    expect(await change(id, { percent: '', amount: '150' })).toMatchObject({ ok: true })
    expect((await getDiscountDetail(id))!.discount.productIds).toEqual([poplin.productId])
    expect(await change(id, { productIds: [denim.productId] })).toMatchObject({ ok: false, fieldErrors: { productIds: 'The products you chose are no longer in the shop. Choose at least one product.' } })
    await db.update(products).set({ status: 'active' }).where(eq(products.id, denim.productId))
  })

  it('names its items after what it covers, and follows a change until staff type a name', async () => {
    const linen = await item('the-linen-shirt')
    const id = await add({ code: 'LINEN15', type: 'multibuy', percent: '15', quantity: '3', covers: 'categories', categoryIds: [linen.categoryId] })
    expect(await labelOf(id)).toBe('15% off 3 or more linen shirts')
    expect(await change(id, { covers: 'all' })).toMatchObject({ ok: true })
    // The shop shows only shirts; with T-shirts it would say items.
    expect(await labelOf(id)).toBe('15% off 3 or more shirts')
    expect(await change(id, { covers: 'categories', categoryIds: [linen.categoryId] })).toMatchObject({ ok: true })

    // Renamed in Categories: every page says the new name.
    const [category] = await db.select().from(categories).where(eq(categories.id, linen.categoryId))
    await db.update(categories).set({ name: 'Summer linens', inSentence: 'summer linens' }).where(eq(categories.id, category!.id))
    expect(await labelOf(id)).toBe('15% off 3 or more summer linens')
    // Typed, it stays as typed.
    expect(await change(id, { goods: 'festive shirts' })).toMatchObject({ ok: true })
    await db.update(categories).set({ name: category!.name, inSentence: category!.inSentence }).where(eq(categories.id, category!.id))
    expect(await labelOf(id)).toBe('15% off 3 or more festive shirts')
  })
})

describe('buy some, get some free', () => {
  it('gives the lowest priced of each full group, shared so that GST, the invoice and each return stay right to the paisa', async () => {
    const [linen, band] = [await item('the-linen-shirt'), await item('the-band-collar-linen')]
    await add({ kind: 'offer', code: '', type: 'getfree', buy: '2', free: '1', covers: 'categories', categoryIds: [linen.categoryId] })
    expect((await getProductOffers(linen.productId)).offers).toEqual([{ label: 'Buy 2 linen shirts, get 1 free', conditions: null }])
    const [customer] = await db.insert(users).values({ mobile: '+919900488001', name: 'Meera Iyer' }).returning()
    const browser = newBrowser()
    await asBrowser(browser, () => signInAs(customer!.id))
    const { order, lines, who } = await buy([['the-linen-shirt', 2], ['the-band-collar-linen']], UPI, { browser, who: { email: 'meera.488@example.in', mobile: '+919900488001', typed: '99004 88001' } })

    // The band collar shirt costs least, so its price is the saving, shared by all three.
    expect(band.price).toBeLessThan(linen.price)
    expect(order).toMatchObject({ discount: band.price, discountLabel: 'Buy 2 linen shirts, get 1 free', discountCode: null, deliveryDiscount: 0 })
    expect(lines.reduce((t, l) => t + l.discount, 0)).toBe(band.price)
    expect(order.total).toBe(linen.price * 2 + order.deliveryFee)
    for (const line of lines) expect(line.taxable + line.tax).toBe(line.unitPrice * line.quantity - line.discount)
    expect(order.taxTotal).toBe(lines.reduce((t, l) => t + l.tax, 0) + order.deliveryFeeTax)
    const { rows, totals } = invoice(order, lines)
    for (const row of rows) expect(row.unitTaxable * row.quantity - row.discount).toBe(row.taxable)
    expect(totals.total).toBe(order.total)
    const [message] = await sent(who.email, 'order-confirmed')
    expect(message!.body).toContain('(buy 2 linen shirts, get 1 free)')

    // Returned one at a time, the three refund what was paid for the three.
    await db.update(orders).set({ status: 'delivered', paymentStatus: 'paid' }).where(eq(orders.id, order.id))
    await db.insert(shipments).values({ orderId: order.id, carrier: 'Delhivery', awb: 'DL48800001', events: [{ at: new Date(Date.now() - 86_400_000).toISOString(), label: 'Delivered', location: 'Bengaluru' }] })
    await asBrowser(browser, async () => {
      for (const line of [lines[0]!, lines[1]!, lines[0]!]) {
        const { pickupDates } = (await getReturnable(order.number))!
        expect(await requestReturn({ orderNumber: order.number, lines: [{ orderLineId: line.id, quantity: 1, reason: 'Too big', resolution: 'refund' }], pickupDate: pickupDates[0], refundTo: 'original' })).toMatchObject({ ok: true })
      }
    })
    const back = await db.select({ paid: returnLines.paid }).from(returnLines).where(inArray(returnLines.orderLineId, lines.map((l) => l.id)))
    expect(back.reduce((t, l) => t + l.paid, 0)).toBe(order.subtotal - order.discount)
  })
})

describe('free delivery', () => {
  it('takes the fee off an order that meets its terms, on its papers and in the count of uses', async () => {
    const id = await add({ kind: 'offer', code: '', type: 'delivery', minimumGoods: '799' })
    const rules = await getShopRules()
    const poplin = await item('the-poplin-shirt')
    expect(poplin.price).toBeLessThan(rules.freeDeliveryFrom)
    expect((await getProductOffers(poplin.productId)).offers).toEqual([{ label: 'Free delivery on orders of ₹799 or more', conditions: null }])
    const { order, lines, who, browser } = await buy([['the-poplin-shirt']], UPI)
    expect(order).toMatchObject({ discountId: id, discount: 0, deliveryDiscount: rules.standardFee, deliveryFee: 0, deliveryFeeTax: 0, total: poplin.price })
    expect(lines[0]!.discount).toBe(0)

    // The order's page, its confirmation and its invoice: no fee, and why.
    await asBrowser(browser, async () => {
      const shown = (await getOrderForViewer(order.number))!
      expect(orderTotals(shown, shopRules(await getSettings()))).toMatchObject({ deliveryFee: 0, deliveryDiscount: rules.standardFee, discount: 0, total: poplin.price })
      expect(orderDiscountLabel(shown)).toBe('Free delivery on orders of ₹799 or more')
    })
    const [message] = await sent(who.email, 'order-confirmed')
    expect(message!.body).toContain('with free delivery.')
    expect(message!.body).not.toContain('A discount of')
    const { rows, totals } = invoice(order, lines)
    expect(rows.map((row) => row.description)).toEqual(['The Poplin Shirt'])
    expect(totals.total).toBe(order.total)

    // It counts as a use, by the fee it took off.
    expect((await getDiscountDetail(id))!).toMatchObject({ discount: { uses: 1, given: rules.standardFee }, orders: [{ number: order.number, discount: rules.standardFee }] })
    expect(await removeDiscount(await actor('manager'), id, 1)).toMatchObject({ ok: false, message: expect.stringContaining(`was used in order ${order.number}`) })
  })

  it('gives way to a discount that saves more, and a code says when delivery is already free', async () => {
    await add({ code: 'FREEDEL', type: 'delivery' })
    const cuban = await item('the-cuban-collar-shirt')
    await addToBag(cuban.id)
    expect(await enterCodeAction('FREEDEL')).toMatchObject({ ok: true })
    const rules = await getShopRules()
    expect(await getCart()).toMatchObject({ totals: { deliveryFee: 0, deliveryDiscount: rules.standardFee, discount: 0 }, discount: { code: 'FREEDEL', label: 'Code FREEDEL', amount: 0 } })
    // ₹140 off the shirt saves more than ₹79 of delivery.
    await add({ kind: 'offer', code: '', percent: '20' })
    expect(await getCart()).toMatchObject({ totals: { deliveryFee: rules.standardFee, deliveryDiscount: 0 }, discount: { code: null, label: '20% off your order' }, code: { applied: false, message: '20% off your order saves you more, so FREEDEL was not used.' } })
    await db.update(discounts).set({ active: false }).where(eq(discounts.kind, 'offer'))
    await addToBag((await item('the-linen-shirt')).id)
    expect((await getCart()).code).toEqual({ code: 'FREEDEL', applied: false, refused: false, message: 'Delivery on this order is already free, so FREEDEL was not used.' })
  })

  it('a code that made delivery free is used up like any other', async () => {
    const id = await add({ code: 'FREEONCE', type: 'delivery', customerLimit: '1' })
    const { who } = await buy([['the-cuban-collar-shirt']], COD, { code: 'FREEONCE' })
    expect((await getDiscountDetail(id))!.discount.uses).toBe(1)
    await expect(buy([['the-cuban-collar-shirt']], COD, { code: 'FREEONCE', who })).rejects.toThrow('You have already used this code.')
  })
})

describe('online payment only', () => {
  it('is given to an order paid online, and not to one paid in cash, as checkout showed for each', async () => {
    await add({ kind: 'offer', code: '', percent: '5', onlineOnly: true })
    const linen = await item('the-linen-shirt')
    const off = Math.ceil(linen.price / 2000) * 100
    await addToBag(linen.id)
    const cart = await getCart()
    expect(cart.discount).toEqual({ code: null, label: '5% off your order when you pay online', amount: off, ends: null })
    const { standard } = await getDeliveryTotals(cart, await getShopRules())
    expect(standard.online).toMatchObject({ discount: off, total: linen.price - off })
    expect(standard.cod).toMatchObject({ discount: 0, total: linen.price + standard.cod.codFee })
    expect(standard.words.cod.discount).toBeNull()
    expect(standard.leftOutInCash).toBe('5% off your order applies only when you pay online, so it is not included with cash on delivery.')

    const online = await buy([['the-linen-shirt']], UPI)
    expect(online.order).toMatchObject({ discount: off, discountOnlineOnly: true, total: standard.online.total })
    const cash = await buy([['the-linen-shirt']], COD)
    expect(cash.order).toMatchObject({ discount: 0, discountId: null, discountLabel: null, discountOnlineOnly: false, total: standard.cod.total })
    expect(cash.lines[0]!.discount).toBe(0)
  })

  it('refuses a cash order that was shown the online price', async () => {
    await add({ kind: 'offer', code: '', percent: '5', onlineOnly: true })
    const linen = await item('the-linen-shirt')
    await addToBag(linen.id)
    const cart = await getCart()
    const refused = await placeOrder({ ...checkout(contact(), COD), expected: { total: cart.totals.total, lines: [{ variantId: linen.id, quantity: 1, unitPrice: linen.price }] } })
    expect(refused).toMatchObject({ ok: false, changed: { total: linen.price + (await getShopRules()).codFee } })
  })

  it('leaves an order paid in cash after all, which is then charged what the payment page showed', async () => {
    await add({ code: 'PAYNOW10', onlineOnly: true })
    const linen = await item('the-linen-shirt')
    await addToBag(linen.id)
    expect(await enterCodeAction('PAYNOW10')).toMatchObject({ ok: true, cart: { code: { applied: true, message: '10% off your order when you pay online.' } } })
    const who = contact()
    const placed = await placeOrder(checkout(who, UPI))
    if (!placed.ok) throw new Error(placed.message)
    const before = await orderOf(placed.orderNumber)
    expect(before).toMatchObject({ discountCode: 'PAYNOW10', discountOnlineOnly: true })
    expect(before.discount).toBeGreaterThan(0)

    const page = (await getPaymentPage(placed.paymentId!))!
    expect(page).toMatchObject({ codDiscountLabel: null, codLeavesOut: 'Code PAYNOW10 applies only when you pay online, so it is not included with cash on delivery.', codTotals: { discount: 0 } })
    expect(page.codTotals.total).toBe(linen.price + page.codTotals.codFee)
    // The total the customer saw online is not the one in cash: refused, with the new one.
    expect(await retryPayment(before.number, COD, before.total + page.codTotals.codFee)).toMatchObject({ ok: false, changed: { total: page.codTotals.total } })
    expect(await retryPayment(before.number, COD, page.codTotals.total)).toMatchObject({ ok: true })

    const after = await orderOf(before.number)
    expect(after).toMatchObject({ status: 'confirmed', paymentMethod: 'cod', discount: 0, discountId: null, discountCode: null, discountLabel: null, discountOnlineOnly: false, total: page.codTotals.total, taxTotal: page.codTotals.tax })
    const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, after.id))
    expect(lines.map((l) => [l.discount, l.taxable + l.tax])).toEqual([[0, linen.price]])
    expect(invoice(after, lines).totals.total).toBe(after.total)
    const [message] = await sent(who.email, 'order-confirmed')
    expect(message!.body).not.toContain('A discount of')
    // Its use is given back.
    expect((await db.select({ id: orders.id }).from(orders).where(eq(orders.discountCode, 'PAYNOW10')))).toEqual([])
    const [due] = await db.select({ amount: payments.amount }).from(payments).where(and(eq(payments.orderId, after.id), eq(payments.method, 'cod')))
    expect(due!.amount).toBe(after.total)
  })

  it('gives way to an offer for every way to pay, when the order turns to cash', async () => {
    await add({ kind: 'offer', code: '', percent: '10', onlineOnly: true })
    const id = await add({ kind: 'offer', code: '', percent: '5' })
    const linen = await item('the-linen-shirt')
    await addToBag(linen.id)
    const placed = await placeOrder(checkout(contact(), UPI))
    if (!placed.ok) throw new Error(placed.message)
    expect(await orderOf(placed.orderNumber)).toMatchObject({ discountLabel: '10% off your order when you pay online' })
    const page = (await getPaymentPage(placed.paymentId!))!
    expect(page.codDiscountLabel).toBe('5% off your order')
    expect(await retryPayment(placed.orderNumber, COD, page.codTotals.total)).toMatchObject({ ok: true })
    expect(await orderOf(placed.orderNumber)).toMatchObject({ discountId: id, discountLabel: '5% off your order', discount: Math.ceil(linen.price / 2000) * 100, total: page.codTotals.total })
  })

  it('follows the payment staff record on an order they take', async () => {
    await add({ kind: 'offer', code: '', percent: '5', onlineOnly: true })
    const linen = await item('the-linen-shirt')
    const off = Math.ceil(linen.price / 2000) * 100
    const take = async (payment: 'upi' | 'cod', expectedTotal: number) => {
      const who = contact()
      const made = await createOrder(await actor('manager'), {
        id: randomUUID(),
        source: 'whatsapp',
        lines: [{ variantId: linen.id, quantity: 1 }],
        mobile: who.typed,
        email: who.email,
        fullName: address.fullName,
        address,
        deliveryMethod: 'standard',
        payment,
        reference: payment === 'cod' ? '' : '428911223344',
        expectedTotal,
      })
      if (!made.ok) throw new Error(made.message)
      return orderOf(made.number!)
    }
    expect(await take('upi', linen.price - off)).toMatchObject({ discount: off, discountOnlineOnly: true, discountLabel: '5% off your order when you pay online' })
    expect(await take('cod', linen.price + (await getShopRules()).codFee)).toMatchObject({ discount: 0, discountId: null, discountLabel: null, discountOnlineOnly: false })
  })
})
