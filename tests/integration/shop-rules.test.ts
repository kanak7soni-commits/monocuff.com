import { execFileSync } from 'node:child_process'
import { and, asc, desc, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { saveSettingsAction } from '@/app/actions/admin/site/settings'
import { checkPinAction } from '@/app/actions/checkout'
import { notifyMeAction } from '@/app/actions/subscriptions'
import { addDays, formatWeekdayDate, istNoon, istParts } from '@/lib/dates'
import { dispatchDate } from '@/lib/delivery'
import { CONFIRM_FIRST } from '@/lib/office-orders'
import type { DeliverySettings, PoliciesSettings } from '@/lib/site/settings'
import { deliveryToForm, policiesToForm } from '@/lib/site/settings-forms'
import { addWorkingDays, istDay } from '@/lib/working-days'
import { getAccountDetails, updateDetails } from '@/server/account'
import { signInStaff } from '@/server/admin/auth'
import { releaseHold } from '@/server/admin/order-changes'
import { addTrackingEvent, markPacked, shipOrder } from '@/server/admin/orders'
import { overviewWork } from '@/server/admin/overview'
import { stockCounts } from '@/server/admin/stock'
import { readDocument } from '@/server/admin/site/documents'
import { addToBag, enterCode, getCart, moveLineToWishlist, setLineQuantity } from '@/server/cart'
import { getDeliveryTotals } from '@/server/checkout-defaults'
import { db } from '@/server/db/client'
import { cartLines, discounts, newsletterSubscribers, orders, outbox, products, rateLimitHits, shipments, staff, users, variants } from '@/server/db/schema'
import { applyPaymentOutcome, getOrderForViewer, placeOrder, retryPayment } from '@/server/orders'
import { getPaymentPage } from '@/server/payment-page'
import { signInAs } from '@/server/session'
import { getPage, getShopRules } from '@/server/site'
import { loadStartingContent } from '@/server/site/load'
import { trackOrder } from '@/server/track'

/*
 * The rules the office sets for the shop's orders (Settings, Policies and Delivery), followed by the
 * server and stated by the pages at once, against a real database: working days and holidays, where
 * the shop delivers and what it charges there, the couriers and the delivery code, the limits of an
 * order, low stock and Notify me, and checkout's optional parts.
 */

const OWNER = 'priya@stitchford.com'
let office: Browser

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  office = newBrowser()
  const signed = await asBrowser(office, () => signInStaff(OWNER, 'stitchford-office-2026'))
  if (!signed.ok) throw new Error('could not sign in the owner')
}, 180_000)

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
  await loadStartingContent(db, { reset: true })
})

async function save(group: 'policies' | 'delivery', fields: Record<string, string>) {
  const { info } = await readDocument(`settings.${group}`)
  const form = new FormData()
  for (const [name, field] of Object.entries({ ...fields, group, version: String(info.version) })) form.set(name, field)
  return asBrowser(office, () => saveSettingsAction(null, form))
}
const setPolicies = async (change: Partial<PoliciesSettings>) =>
  expect(await save('policies', policiesToForm({ ...(await readDocument('settings.policies')).value, ...change }))).toMatchObject({ ok: true })
const setDelivery = async (change: Partial<DeliverySettings>) =>
  expect(await save('delivery', deliveryToForm({ ...(await readDocument('settings.delivery')).value, ...change }))).toMatchObject({ ok: true })

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }
const itanagar = { ...address, pin: '791111', city: 'Itanagar', stateCode: '12' }

function checkout(overrides: Record<string, unknown> = {}) {
  return { mobile: '99000 12345', email: 'meera.iyer@example.in', whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment: { method: 'cod' }, ...overrides }
}

async function variantOf(slug: string, size: string) {
  const [row] = await db.select({ id: variants.id }).from(variants).innerJoin(products, eq(products.id, variants.productId)).where(and(eq(products.slug, slug), eq(variants.size, size))).orderBy(asc(variants.id))
  return row!.id
}
async function bagOf(size = 'M', quantity = 1) {
  const variant = await variantOf('the-oxford-shirt', size)
  await db.update(variants).set({ stock: 40 }).where(eq(variants.id, variant))
  const added = await addToBag(variant, quantity)
  if (!added.ok) throw new Error(added.message)
  return variant
}

describe('working days', () => {
  it('move the delivery date of the product page and of the order past a holiday, and the help page states them', async () => {
    const now = new Date()
    const p = istParts(now)
    const today = istNoon(p.year, p.month, p.day)
    await setDelivery({ dispatchDays: [1, 2, 3, 4, 5], prepareDays: 2, holidays: [{ name: 'Stocktaking', from: istDay(addDays(today, 1)), to: istDay(addDays(today, 7)) }] })
    const rules = await getShopRules()
    const dispatched = addWorkingDays(now, 2, 'shop', rules)
    expect(istDay(dispatched) > istDay(addDays(today, 7))).toBe(true)
    const arrives = addWorkingDays(dispatched, rules.standardDays.metro, 'courier', rules)

    expect((await checkPinAction('560001')).standardArrives).toBe(formatWeekdayDate(arrives))
    await bagOf()
    const placed = await placeOrder(checkout())
    if (!placed.ok) throw new Error(placed.message)
    expect((await getOrderForViewer(placed.orderNumber))?.estimatedDelivery).toBe(istDay(arrives))

    const page = JSON.stringify(await getPage('/help/delivery'))
    expect(page).toContain('We deliver across India, and orders are dispatched within 2 working days.')
    expect(page).toContain('Our working days are Monday to Friday, except holidays.')
  })

  it('are agreed at checkout: a date made later while it was open is shown before the order is placed, and kept with it', async () => {
    const variant = await bagOf()
    const shown = await checkPinAction('560001')
    const total = (await getDeliveryTotals(await getCart(), await getShopRules())).standard.cod.total
    const expected = { lines: [{ variantId: variant, quantity: 1 }], total, arrives: shown.standardDay }
    const stock = async () => (await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variant)))[0]!.stock
    const before = await stock()
    const p = istParts(new Date())
    const today = istNoon(p.year, p.month, p.day)
    await setDelivery({ holidays: [{ name: 'Stocktaking', from: istDay(today), to: istDay(addDays(today, 7)) }] })
    const now = await checkPinAction('560001')
    expect(now.standardDay! > shown.standardDay!).toBe(true)
    expect(await placeOrder(checkout({ expected }))).toEqual({
      ok: false,
      laterArrival: true,
      message: `Your order will now arrive on ${now.standardArrives}. You have not been charged. Please review your order and place it again.`,
    })
    expect(await stock()).toBe(before)
    // The total has changed as well: both are said, and the new total is passed on for the page.
    await setPolicies({ codFee: 60_00 })
    const both = await placeOrder(checkout({ expected }))
    expect(both).toMatchObject({ ok: false, laterArrival: true, changed: { reason: `Your order will now arrive on ${now.standardArrives}.` } })
    if (both.ok) return
    const placed = await placeOrder(checkout({ expected: { ...expected, total: both.changed!.total, arrives: now.standardDay } }))
    if (!placed.ok) throw new Error(placed.message)
    const rules = await getShopRules()
    expect(await getOrderForViewer(placed.orderNumber)).toMatchObject({ estimatedDelivery: now.standardDay, dispatchBy: istDay(dispatchDate(new Date(), rules)) })
    // An earlier date than the one shown is no reason to stop.
    await setDelivery({ holidays: [] })
    await bagOf()
    const total2 = (await getDeliveryTotals(await getCart(), await getShopRules())).standard.cod.total
    expect(await placeOrder(checkout({ expected: { ...expected, total: total2, arrives: now.standardDay } }))).toMatchObject({ ok: true })
  })
})

describe('cash on delivery confirmed before packing', () => {
  async function cash(mobile: string) {
    jar.clear()
    await bagOf()
    const placed = await placeOrder(checkout({ mobile }))
    if (!placed.ok) throw new Error(placed.message)
    return (await db.select().from(orders).where(eq(orders.number, placed.orderNumber)))[0]!
  }
  const waiting = { status: 'confirmed', holdReason: CONFIRM_FIRST, heldAt: expect.any(Date) }
  const free = { status: 'confirmed', holdReason: null, heldAt: null }
  const neha = async () => (await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, 'neha@stitchford.com')))[0]!

  it('is off to start with; holds every order, or a customer’s first, once it is on, and releasing one is the confirmation', async () => {
    expect(await cash('99000 70001')).toMatchObject(free)
    await setPolicies({ codCheck: 'first' })
    expect(await cash('99000 70001')).toMatchObject(free)
    const first = await cash('99000 70002')
    expect(first).toMatchObject(waiting)
    // The confirmation says that we may call, only for the order that waits for it.
    const confirmed = async (mobile: string) => (await db.select({ body: outbox.body }).from(outbox).where(and(eq(outbox.recipient, mobile), eq(outbox.template, 'order-confirmed'))).orderBy(desc(outbox.id)).limit(1))[0]!.body
    expect(await confirmed('+919900070002')).toMatch(/ready in cash for the courier\. We may call you to confirm the order before it is dispatched\. We will send your tracking number/)
    expect(await confirmed('+919900070001')).not.toContain('We may call you')
    expect(await markPacked(await neha(), { number: first.number })).toMatchObject({ ok: false, message: expect.stringContaining('on hold (Confirm the order with the customer)') })
    const { onHold, toPack } = await overviewWork(100)
    expect(onHold.rows.find((o) => o.number === first.number)).toMatchObject({ holdReason: CONFIRM_FIRST })
    expect(toPack.rows.map((o) => o.number)).not.toContain(first.number)
    expect(await releaseHold(await neha(), { number: first.number })).toMatchObject({ ok: true })
    expect(await markPacked(await neha(), { number: first.number })).toMatchObject({ ok: true })
    expect(await cash('99000 70002')).toMatchObject(free)
    // One that was cancelled does not count.
    await db.update(orders).set({ status: 'cancelled' }).where(eq(orders.mobile, '+919900070002'))
    expect(await cash('99000 70002')).toMatchObject(waiting)
    await setPolicies({ codCheck: 'all' })
    expect(await cash('99000 70001')).toMatchObject(waiting)
  })

  it('holds one paid in cash after an online payment failed, by the account as well as the number, and none paid online', async () => {
    await setPolicies({ codCheck: 'first' })
    const online = async (mobile: string) => {
      await bagOf()
      const placed = await placeOrder(checkout({ mobile, payment: { method: 'card' } }))
      if (!placed.ok) throw new Error(placed.message)
      return placed
    }
    const paid = await online('99000 70003')
    await applyPaymentOutcome(paid.paymentId!, { kind: 'captured' })
    expect(await getOrderForViewer(paid.orderNumber)).toMatchObject(free)
    jar.clear()
    const failed = await online('99000 70004')
    await applyPaymentOutcome(failed.paymentId!, { kind: 'failed', reason: 'Declined' })
    const page = (await getPaymentPage(failed.paymentId!))!
    expect(page.rules.codCheck).toBe('first')
    expect(await retryPayment(failed.orderNumber, { method: 'cod' }, page.codTotals.total)).toMatchObject({ ok: true })
    expect(await getOrderForViewer(failed.orderNumber)).toMatchObject(waiting)
    // The same account with another number: not its first.
    jar.clear()
    const [user] = await db.insert(users).values({ mobile: '+919900070005' }).returning()
    await signInAs(user!.id)
    await bagOf()
    expect(await placeOrder(checkout({ mobile: '99000 70005' }))).toMatchObject({ ok: true })
    await bagOf()
    const second = await placeOrder(checkout({ mobile: '99000 70006' }))
    if (!second.ok) throw new Error(second.message)
    expect(await getOrderForViewer(second.orderNumber)).toMatchObject(free)
  })
})

describe('where the shop delivers', () => {
  it('says so in the delivery check and refuses the order where it does not', async () => {
    expect(JSON.stringify(await getPage('/help/delivery'))).not.toContain('outside our delivery area')
    await setDelivery({ notServed: ['79'], notServedMessage: 'We do not deliver to Arunachal Pradesh at present.' })
    expect(await checkPinAction('791111')).toMatchObject({ ok: true, notServed: 'We do not deliver to Arunachal Pradesh at present.' })
    expect((await checkPinAction('560001')).notServed).toBeUndefined()
    await bagOf()
    expect(await placeOrder(checkout({ address: itanagar }))).toMatchObject({ ok: false, fieldErrors: { 'address.pin': 'We do not deliver to Arunachal Pradesh at present.' } })
    // Someone there may still pay: it is the delivery address that counts.
    expect(await placeOrder(checkout({ billingSame: false, billingAddress: itanagar }))).toMatchObject({ ok: true })
    expect(JSON.stringify(await getPage('/help/delivery'))).toContain('outside our delivery area')
  })

  it('reads a PIN code the office added or corrected before the country’s own list', async () => {
    expect((await checkPinAction('999999')).ok).toBe(false)
    await setDelivery({ pinCodes: [{ pin: '999999', town: 'New Town', state: '29' }, { pin: '560001', town: 'Bengaluru City', state: '29' }] })
    expect(await checkPinAction('999999')).toMatchObject({ ok: true, city: 'New Town' })
    expect(await checkPinAction('560001')).toMatchObject({ ok: true, city: 'Bengaluru City' })
    await bagOf()
    expect(await placeOrder(checkout({ address: { ...address, pin: '999999', city: 'New Town' } }))).toMatchObject({ ok: true })
  })

  it('charges the remote fee to remote PIN codes, in checkout’s totals and on the order alike', async () => {
    await setPolicies({ remoteFee: 149_00, freeDeliveryFrom: 5_000_00 })
    await bagOf()
    const shown = await getDeliveryTotals(await getCart(), await getShopRules())
    expect(shown.standard.online.deliveryFee).toBe(79_00)
    expect(shown.remote?.online.deliveryFee).toBe(149_00)
    const near = await placeOrder(checkout())
    if (!near.ok) throw new Error(near.message)
    expect((await getOrderForViewer(near.orderNumber))?.deliveryFee).toBe(79_00)
    await bagOf()
    const far = await placeOrder(checkout({ address: itanagar }))
    if (!far.ok) throw new Error(far.message)
    expect((await getOrderForViewer(far.orderNumber))?.deliveryFee).toBe(149_00)
    expect(JSON.stringify(await getPage('/help/delivery'))).toContain('₹149 in remote areas')
  })
})

describe('couriers and the delivery code', () => {
  async function packedOrder() {
    await bagOf()
    const placed = await placeOrder(checkout())
    if (!placed.ok) throw new Error(placed.message)
    await db.update(orders).set({ status: 'packed' }).where(eq(orders.number, placed.orderNumber))
    return placed.orderNumber
  }
  const actor = async () => (await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, OWNER)))[0]!
  const arrives = () => istDay(addDays(new Date(), 4))
  /** What was written to the customer about the order, as one text. */
  const messages = async (number: string) => JSON.stringify((await db.select().from(outbox).orderBy(desc(outbox.createdAt)).limit(20)).filter((m) => JSON.stringify(m).includes(number)))

  it('link the customer to the courier’s tracking page, with the courier’s own code when it gives one', async () => {
    await setDelivery({ couriers: [{ name: 'Shree Maruti', trackingUrl: 'https://track.example.in/{number}', on: true }], deliveryCode: 'courier' })
    const number = await packedOrder()
    expect(await shipOrder(await actor(), { number, carrier: 'Delhivery', awb: '88312045001', arrives: arrives() })).toMatchObject({ ok: false, fieldErrors: { carrier: 'Choose the courier.' } })
    expect(await shipOrder(await actor(), { number, carrier: 'Shree Maruti', awb: '88312045001', code: 'AB12', arrives: arrives() })).toMatchObject({ ok: true })
    const tracked = await trackOrder(number, '9900012345')
    expect(tracked.ok && tracked.order.parcel).toEqual({ carrier: 'Shree Maruti', awb: '88312045001', trackingUrl: 'https://track.example.in/88312045001' })
    const sent = await messages(number)
    expect(sent).toContain('https://track.example.in/88312045001')
    expect(sent).toContain('AB12')
    expect(JSON.stringify(await getPage('/help/delivery'))).toContain('The courier may send a delivery code')
    // The code typed has been sent: tracking does not promise another. Renamed or removed, the courier leaves the parcel's link as it was.
    expect(tracked.ok && tracked.order.codeKind).toBe('shop')
    await setDelivery({ couriers: [{ name: 'Shree Maruti Express', trackingUrl: 'https://new.example.in/{number}', on: true }] })
    const later = await trackOrder(number, '9900012345')
    expect(later.ok && later.order.parcel).toEqual({ carrier: 'Shree Maruti', awb: '88312045001', trackingUrl: 'https://track.example.in/88312045001' })
  })

  it('may move a delivery date up to 30 days past the one the customer was given, however far away that is', async () => {
    const number = await packedOrder()
    const p = istParts(new Date())
    const today = istNoon(p.year, p.month, p.day)
    const promised = istDay(addDays(today, 40))
    await db.update(orders).set({ estimatedDelivery: promised }).where(eq(orders.number, number))
    const parcel = { number, carrier: 'Delhivery', awb: '88312045002' }
    expect(await shipOrder(await actor(), { ...parcel, arrives: istDay(addDays(today, 71)) })).toMatchObject({ ok: false, fieldErrors: { arrives: `Enter a date no later than ${formatWeekdayDate(addDays(today, 70))}.` } })
    expect(await shipOrder(await actor(), { ...parcel, arrives: promised })).toMatchObject({ ok: true })
    const update = (arrives: string) => (async () => addTrackingEvent(await actor(), { number, kind: 'in_transit', place: 'Bhiwandi', arrives }))()
    expect(await update(istDay(addDays(today, -1)))).toMatchObject({ ok: false, fieldErrors: { arrives: 'The delivery date cannot be in the past.' } })
    expect(await update(istDay(addDays(today, 45)))).toMatchObject({ ok: true })
    // Near its date, the limit counts from today.
    await db.update(orders).set({ estimatedDelivery: istDay(today) }).where(eq(orders.number, number))
    expect(await update(istDay(addDays(today, 31)))).toMatchObject({ ok: false, fieldErrors: { arrives: 'Enter a date within the next 30 days.' } })
  })

  it('are not needed when the shop delivers an order itself, and no code is made or mentioned when codes are not used', async () => {
    await setDelivery({ deliveryCode: 'none' })
    const number = await packedOrder()
    const shipped = await shipOrder(await actor(), { number, carrier: 'Own delivery', awb: '', arrives: arrives() })
    expect(shipped).toMatchObject({ ok: true })
    const [parcel] = await db.select().from(shipments).innerJoin(orders, eq(orders.id, shipments.orderId)).where(eq(orders.number, number))
    expect(parcel!.shipments).toMatchObject({ carrier: 'Own delivery', awb: null, deliveryCode: null })
    const sent = await messages(number)
    expect(sent).toContain('our own delivery team')
    expect(sent).not.toMatch(/delivery code|AWB/i)
    expect(JSON.stringify(await getPage('/help/delivery'))).not.toMatch(/delivery code/i)
    expect(JSON.stringify(await getPage('/legal/terms'))).not.toMatch(/delivery code/i)
  })
})

describe('the limits of an order', () => {
  it('hold in the bag, and a bag past a limit lowered since cannot be ordered', async () => {
    const variant = await bagOf('M', 4)
    await setPolicies({ maxPerItem: 2, maxItems: 3 })
    const refusal = 'You can order up to 2 of each item. Please reduce the quantity of the Oxford Shirt in White to continue.'
    expect((await getCart()).refusal).toBe(refusal)
    expect(await placeOrder(checkout())).toEqual({ ok: false, message: refusal, overLimit: true })
    expect(await addToBag(variant)).toMatchObject({ ok: false, message: expect.stringContaining('up to 2 of each item') })
    const [line] = (await getCart()).lines
    // It comes down one press at a time, past the limit too, and never goes up again beyond it.
    expect(await setLineQuantity(line!.id, 3)).toMatchObject({ ok: true })
    expect(await setLineQuantity(line!.id, 4)).toMatchObject({ ok: false, message: expect.stringContaining('up to 2 of each item') })
    expect(await setLineQuantity(line!.id, 2)).toMatchObject({ ok: true })
    expect((await getCart()).refusal).toBeNull()
    await bagOf('L', 1)
    expect(await addToBag(await variantOf('the-oxford-shirt', 'L'))).toMatchObject({ ok: false, message: expect.stringContaining('up to 3 items at a time') })
    // An item no longer offered stays in the bag and is not counted: another can take its place.
    await db.update(variants).set({ hidden: true }).where(eq(variants.id, variant))
    try {
      expect(await addToBag(await variantOf('the-oxford-shirt', 'L'))).toMatchObject({ ok: true })
    } finally {
      await db.update(variants).set({ hidden: false }).where(eq(variants.id, variant))
    }
    const [large] = (await getCart()).lines.filter((l) => l.size === 'L')
    await setLineQuantity(large!.id, 1)
    expect(await placeOrder(checkout())).toMatchObject({ ok: true })
  })

  it('leave the customer’s own reserved items in their bag, while anyone else finds them sold out', async () => {
    const variant = await bagOf('M', 2)
    await db.update(variants).set({ stock: 2 }).where(eq(variants.id, variant))
    const waiting = await placeOrder(checkout({ payment: { method: 'card' } }))
    if (!waiting.ok) throw new Error(waiting.message)
    const mine = await getCart()
    expect(mine.lines[0]).toMatchObject({ stock: 2, quantity: 2, maxQuantity: 2 })
    expect(await setLineQuantity(mine.lines[0]!.id, 1)).toMatchObject({ ok: true })
    expect(await setLineQuantity(mine.lines[0]!.id, 2)).toMatchObject({ ok: true })
    expect(await setLineQuantity(mine.lines[0]!.id, 3)).toMatchObject({ ok: false, message: 'Only 2 left in M.' })
    // Taken out and added again (Undo, say), they are still the customer's own.
    expect(await setLineQuantity(mine.lines[0]!.id, 0)).toMatchObject({ ok: true, cart: { lines: [] } })
    expect(await addToBag(variant, 2)).toMatchObject({ ok: true, cart: { lines: [{ stock: 2, quantity: 2 }], refusal: null } })
    expect(await addToBag(variant)).toMatchObject({ ok: false, message: 'Only 2 left in M. You already have 2 in your bag.' })
    expect(await asBrowser(newBrowser(), () => addToBag(variant))).toMatchObject({ ok: false, message: 'Size M is sold out.' })
    // Placed again, the first order gives its items to the second.
    expect(await placeOrder(checkout())).toMatchObject({ ok: true })
    expect((await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variant)))[0]!.stock).toBe(0)
  })

  it('say what is left of a size that others have bought since, and show the line as it now is', async () => {
    const variant = await bagOf('M', 1)
    const { id } = (await getCart()).lines[0]!
    const left = (stock: number, size = 'M') => db.update(variants).set({ stock, size }).where(eq(variants.id, variant))
    try {
      // More are asked for on a page that shows it in stock; the bag that comes back says so by itself.
      await left(0)
      expect(await setLineQuantity(id, 2)).toMatchObject({
        ok: false,
        message: 'Size M is sold out. Please remove this item to continue.',
        cart: { lines: [{ id, quantity: 1, stock: 0 }], refusal: 'The Oxford Shirt in White, size M (40), is now sold out. Please remove it from your bag.' },
      })
      // The bag does not lead on to checkout with it, and an order from a page drawn before is refused in the same words.
      const refused = await placeOrder(checkout())
      expect(refused).toEqual({ ok: false, message: (await getCart()).refusal })
      await left(1)
      expect(await setLineQuantity(id, 2)).toMatchObject({ ok: false, message: 'Only 1 left in M.', cart: { lines: [{ quantity: 1, stock: 1, maxQuantity: 1 }] } })
      // An item in one size names none.
      await left(0, 'One size')
      expect(await setLineQuantity(id, 2)).toMatchObject({ ok: false, message: 'This item is sold out. Please remove this item to continue.' })
      await left(1, 'One size')
      expect(await setLineQuantity(id, 2)).toMatchObject({ ok: false, message: 'Only 1 left.' })
    } finally {
      await left(40)
    }
  })

  it('bring the bag as it is when the item pressed has left it, in another tab or because the office took it off the shop', async () => {
    const variant = await bagOf('M', 1)
    await bagOf('L', 1)
    const [medium, large] = (await getCart()).lines
    await db.update(variants).set({ hidden: true }).where(eq(variants.id, variant))
    try {
      for (const answer of [await setLineQuantity(medium!.id, 2), await moveLineToWishlist(medium!.id)]) {
        expect(answer).toMatchObject({ ok: false, message: 'This item is no longer available.', cart: { lines: [{ id: large!.id }], unavailable: [{ id: medium!.id }] } })
      }
    } finally {
      await db.update(variants).set({ hidden: false }).where(eq(variants.id, variant))
    }
    await db.delete(cartLines).where(eq(cartLines.id, medium!.id))
    for (const answer of [await setLineQuantity(medium!.id, 2), await setLineQuantity(medium!.id, 0), await moveLineToWishlist(medium!.id)]) {
      expect(answer).toMatchObject({ ok: false, message: 'This item is no longer in your bag.', cart: { lines: [{ id: large!.id }], unavailable: [] } })
    }
  })

  it('refuse an order below the smallest value set', async () => {
    await setPolicies({ minOrder: 2_500_00 })
    await bagOf()
    expect(await placeOrder(checkout())).toMatchObject({ ok: false, overLimit: true, message: expect.stringMatching(/^The minimum order value is ₹2,500\./) })
  })

  it('count that value before any discount, so a code never takes an order below it', async () => {
    await bagOf()
    const goods = (await getCart()).totals.subtotal
    await setPolicies({ minOrder: goods })
    const [{ code }] = (await db.select({ code: discounts.code }).from(discounts).where(eq(discounts.kind, 'code')).limit(1)) as [{ code: string }]
    expect(await enterCode(code)).toMatchObject({ ok: true })
    const bag = await getCart()
    expect(bag.totals.discount).toBeGreaterThan(0)
    expect(bag.refusal).toBeNull()
    expect(await placeOrder(checkout({ mobile: '99011 20304' }))).toMatchObject({ ok: true })
    // One rupee more than the items are worth is refused, with or without the code.
    await setPolicies({ minOrder: goods + 1_00 })
    await bagOf()
    expect(await placeOrder(checkout({ mobile: '99011 20304' }))).toMatchObject({ ok: false, overLimit: true })
  })
})

describe('stock messages', () => {
  it('count low stock for the office from the number it sets, and take no Notify me request while it is off', async () => {
    const before = await stockCounts()
    await setPolicies({ officeLowStock: 100, notifyOn: false })
    expect((await stockCounts()).low).toBeGreaterThan(before.low)
    const variant = await variantOf('the-oxford-shirt', 'S')
    await db.update(variants).set({ stock: 0 }).where(eq(variants.id, variant))
    expect(await notifyMeAction(variant, 'meera@example.in')).toEqual({ ok: false, message: 'Back-in-stock messages are currently unavailable.' })
    expect(JSON.stringify(await getPage('/legal/privacy'))).not.toContain('Notifying you when a sold-out size')
    await setPolicies({ notifyOn: true })
    expect(await notifyMeAction(variant, 'meera@example.in')).toMatchObject({ ok: true })
  })
})

describe('checkout’s optional parts', () => {
  it('the newsletter joined at checkout shows in the account, and can be ended there', async () => {
    const [customer] = await db.insert(users).values({ email: 'joins.at.checkout@example.in', mobile: '+919810000077', name: 'Leela Menon' }).returning()
    await signInAs(customer!.id)
    await bagOf()
    expect(await placeOrder(checkout({ email: 'joins.at.checkout@example.in', newsletter: true }))).toMatchObject({ ok: true })
    expect(await getAccountDetails()).toMatchObject({ newsletter: true })
    expect(await updateDetails({ newsletter: false })).toMatchObject({ ok: true, details: { newsletter: false } })
    const onList = async (email: string) => (await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email)))[0]
    expect(await onList('joins.at.checkout@example.in')).toBeUndefined()
    // Another address, typed for this order alone, joins without changing the account's own choice.
    await bagOf()
    expect(await placeOrder(checkout({ email: 'a.relative@example.in', newsletter: true }))).toMatchObject({ ok: true })
    expect(await getAccountDetails()).toMatchObject({ email: 'joins.at.checkout@example.in', newsletter: false })
    expect(await onList('a.relative@example.in')).toMatchObject({ unsubscribedAt: null })
    // Ticked again beside an order that goes to the address, it is joined again, from the same moment on the list as in the account.
    await bagOf()
    expect(await placeOrder(checkout({ email: 'joins.at.checkout@example.in', newsletter: true }))).toMatchObject({ ok: true })
    expect(await getAccountDetails()).toMatchObject({ newsletter: true })
    const list = await onList('joins.at.checkout@example.in')
    const accountSince = async () => (await db.select().from(users).where(eq(users.id, customer!.id)))[0]!.marketingEmailConsentAt
    expect(await accountSince()).toEqual(list!.consentAt)
    // Ticked once more it changes nothing, and it goes to a new address as it was given.
    await bagOf()
    expect(await placeOrder(checkout({ email: 'joins.at.checkout@example.in', newsletter: true }))).toMatchObject({ ok: true })
    expect(await onList('joins.at.checkout@example.in')).toEqual(list)
    expect(await accountSince()).toEqual(list!.consentAt)
    expect(await updateDetails({ email: 'joined.at.checkout@example.in' })).toMatchObject({ ok: true, details: { newsletter: true } })
    expect(await onList('joined.at.checkout@example.in')).toEqual({ ...list, email: 'joined.at.checkout@example.in' })
    expect(await onList('joins.at.checkout@example.in')).toBeUndefined()
  })

  it('the newsletter of an address that had joined by itself is not ended by an account that ticks it at checkout', async () => {
    const theirs = { email: 'joined.before@example.in', source: 'footer', consentAt: new Date('2026-05-04T09:00:00Z'), unsubscribedAt: null }
    await db.insert(newsletterSubscribers).values(theirs)
    // An account without an email address takes the order's.
    const [customer] = await db.insert(users).values({ mobile: '+919810000078', name: 'Leela Menon' }).returning()
    await signInAs(customer!.id)
    await bagOf()
    expect(await placeOrder(checkout({ email: theirs.email, newsletter: true }))).toMatchObject({ ok: true })
    expect(await getAccountDetails()).toMatchObject({ email: theirs.email, newsletter: true })
    expect(await updateDetails({ newsletter: false })).toMatchObject({ ok: true, details: { newsletter: false } })
    expect(await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, theirs.email))).toEqual([theirs])
  })

  it('keep delivery instructions with the order only while they are offered', async () => {
    await bagOf()
    const without = await placeOrder(checkout({ deliveryInstructions: 'Leave with the guard.' }))
    if (!without.ok) throw new Error(without.message)
    await setPolicies({ deliveryNotesOn: true })
    await bagOf()
    const placed = await placeOrder(checkout({ deliveryInstructions: '  Leave with the guard.  ' }))
    if (!placed.ok) throw new Error(placed.message)
    const kept = async (number: string) => (await db.select({ words: orders.deliveryInstructions }).from(orders).where(eq(orders.number, number)))[0]!.words
    expect(await kept(without.orderNumber)).toBeNull()
    expect(await kept(placed.orderNumber)).toBe('Leave with the guard.')
    await bagOf()
    expect(await placeOrder(checkout({ deliveryInstructions: 'x'.repeat(201) }))).toMatchObject({ ok: false, fieldErrors: { deliveryInstructions: expect.any(String) } })
  })

  it('refuse a GSTIN and subscribe nobody while they are off, and need an account when guests cannot order', async () => {
    await setPolicies({ gstinOn: false, newsletterTickOn: false })
    await bagOf()
    expect(await placeOrder(checkout({ gstin: '29ABCDE1234F1Z5' }))).toMatchObject({ ok: false, fieldErrors: { gstin: expect.any(String) } })
    expect(await placeOrder(checkout({ email: 'nobody-new@example.in', newsletter: true }))).toMatchObject({ ok: true })
    expect(await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, 'nobody-new@example.in'))).toEqual([])
    expect(JSON.stringify(await getPage('/help/faqs'))).not.toContain('enter your GSTIN at checkout')

    await setPolicies({ guestOn: false })
    await bagOf()
    expect(await placeOrder(checkout())).toEqual({ ok: false, message: 'Please sign in to place your order.', signIn: true })
  })
})
