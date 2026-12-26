import { randomUUID } from 'node:crypto'
import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { istDateValue } from '@/lib/admin-orders'

/*
 * An order no message can reach: taken by phone without an email address, while the shop sends emails and
 * no SMS or WhatsApp messages. The office asks staff to tell the customer by phone, in the dialogs before
 * a step and in the answer after it (src/lib/updates.ts `customerTold`), and the customer's own pages
 * promise no message either.
 */

const env = { ...process.env }

/** The shop's modules as they start with an email provider: it is read once, when they load. */
async function shopWithEmails() {
  vi.resetModules()
  vi.stubEnv('MESSAGE_PROVIDER', 'resend')
  vi.stubEnv('RESEND_API_KEY', 're_test_key')
  vi.stubEnv('RESEND_API_URL', 'http://127.0.0.1:9')
  // First: a module that asks for cookies before it is there would keep every browser's in one jar.
  const setup = await import('./setup')
  const [office, { wordsOf }, { db }, schema, { createOrder }, changes, parcels, orders, together, items, parts, steps, account, words, { listOrdersForUser }, { trackOrder }, { deliveryCodeWords }, returnSteps, returnChanges, returnParts, site, complaints, customers] = await Promise.all([
    import('./office-orders'),
    import('./page-words'),
    import('@/server/db/client'),
    import('@/server/db/schema'),
    import('@/server/admin/new-order'),
    import('@/server/admin/order-changes'),
    import('@/server/admin/order-parcels'),
    import('@/server/admin/orders'),
    import('@/server/admin/orders-together'),
    import('@/server/admin/order-items'),
    import('@/app/(admin)/admin/(office)/orders/[number]/parts'),
    import('@/app/(admin)/admin/(office)/orders/[number]/steps'),
    import('@/app/(shop)/account/orders-data'),
    import('@/app/(shop)/account/shared'),
    import('@/server/orders'),
    import('@/server/track'),
    import('@/ui/ParcelWords'),
    import('@/server/admin/returns'),
    import('@/server/admin/return-changes'),
    import('@/app/(admin)/admin/(office)/returns/[number]/parts'),
    import('@/server/site'),
    import('@/server/admin/complaints'),
    Promise.all([import('@/server/admin/customer-changes'), import('@/server/admin/customers'), import('@/server/customer-reach'), import('@/lib/updates')]).then((parts) => Object.assign({}, ...parts) as (typeof parts)[0] & (typeof parts)[1] & (typeof parts)[2] & (typeof parts)[3]),
  ])
  return { ...setup, office, wordsOf, db, schema, createOrder, ...changes, ...parcels, ...orders, ...together, ...items, ...parts, ...steps, ...account, ...words, listOrdersForUser, trackOrder, deliveryCodeWords, returns: { ...returnSteps, ...returnChanges, ...returnParts }, site, complaints, customers }
}

let shop: Awaited<ReturnType<typeof shopWithEmails>>

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
  shop = await shopWithEmails()
}, 180_000)
afterAll(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})
beforeEach(() => shop.jar.clear())

const BY_PHONE = 'This order has no email address. Please tell the customer by phone.'
const THEM_BY_PHONE = 'This customer has no email address. Please tell them by phone.'
/** Every way the office says that a message goes out. */
const PROMISED = /queued|sends? the customer|(?<!No message is )sent to the customer|dispatch message/

/** An order taken by phone, paid in cash, with an email address or none. */
async function byPhone(lines: { variantId: number; quantity: number }[], email = '', over: Record<string, unknown> = {}) {
  const { office, createOrder } = shop
  for (const line of lines) await office.setStock(line.variantId, 20)
  const manager = await office.actor('manager')
  const order = {
    id: randomUUID(),
    source: 'phone',
    lines,
    mobile: office.contact().typed,
    email,
    fullName: 'Meera Iyer',
    address: { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' },
    deliveryMethod: 'standard',
    waiveFees: true,
    payment: 'cash',
    ...over,
  }
  // The form shows the total first; asked for without it, the refusal names it.
  const asked = await createOrder(manager, { ...order, expectedTotal: 1 })
  const total = Number(/₹([\d,.]+)/.exec(asked.message ?? '')![1]!.replaceAll(',', '')) * 100
  const made = await createOrder(manager, { ...order, expectedTotal: total })
  if (!made.ok) throw new Error(made.message)
  return { number: made.number!, message: made.message!, order: await office.orderOf(made.number!) }
}

/** The Edit details form as the order's page opens it, with what staff change in it. */
async function details(number: string, over: Record<string, string>) {
  const order = await shop.office.orderOf(number)
  const a = order.shippingAddress
  return { number, fullName: a.fullName, pin: a.pin, line1: a.line1, line2: a.line2, landmark: a.landmark ?? '', city: a.city, stateCode: a.stateCode, mobile: order.mobile, email: order.email, billingName: '', gstin: '', arrives: order.estimatedDelivery, ...over }
}

/** The order's page as a manager reads it: its steps and its items' with their dialogs, its delivery, payment and customer. */
async function page(number: string): Promise<string> {
  const { getOrderDetail, officeItems, otherSizes, reachOf, OrderActions, DeliverySteps, ItemSteps, DeliverySection, PaymentSection, CustomerSection, wordsOf } = shop
  const detail = (await getOrderDetail(number))!
  const props = { detail, role: 'manager' as const, told: false, now: new Date() }
  const reach = await reachOf(detail.order)
  const items = await officeItems(detail.lines.map((l) => l.variantId!))
  const itemSteps = detail.lines.map(async (line) => ItemSteps({ ...props, line, sizes: await otherSizes(items.get(line.variantId!)!), reach }))
  const parts = [OrderActions(props), DeliverySteps(props), ...itemSteps, DeliverySection(props), PaymentSection(props), CustomerSection(props)]
  return (await Promise.all(parts)).map(wordsOf).join('')
}

/** A return's steps as a manager reads them, with their dialogs. */
async function returnPage(number: string): Promise<string> {
  const { returns: { getReturnDetail, ReturnActions, PickupActions }, site, wordsOf } = shop
  const [detail, settings, messages] = [(await getReturnDetail(number))!, await site.getSettings(), await site.getMessageSettings()]
  const props = { detail, settings, now: new Date() }
  return [ReturnActions({ ...props, role: 'manager', messages }), PickupActions(props)].map(wordsOf).join('')
}

/** An order taken by phone, of three of a shirt in size M, delivered. */
async function deliveredByPhone(email = '', over: Record<string, unknown> = {}) {
  const { office, db, schema, markDelivered } = shop
  const [m, l] = [await office.variant('the-poplin-shirt', 'White', 'M'), await office.variant('the-poplin-shirt', 'White', 'L')]
  await office.setStock(l.id, 20)
  const { number, order } = await byPhone([{ variantId: m.id, quantity: 3 }], email, over)
  await office.packAndShip(number, office.nextAwb())
  expect(await markDelivered(await office.actor('assistant'), { number })).toMatchObject({ ok: true })
  const [line] = await db.select().from(schema.orderLines).where(eq(schema.orderLines.orderId, order.id))
  return { number, item: { orderLineId: line!.id, quantity: 1, reason: 'Too big' } }
}

describe('an order without an email address, while only emails are sent', () => {
  it('is taken, corrected, packed and dispatched with the customer told by phone', async () => {
    const { office, changeItemSize, cancelItem, correctOrder, markPacked, shipOrder, db, schema } = shop
    const [m, l] = [await office.variant('the-poplin-shirt', 'White', 'M'), await office.variant('the-poplin-shirt', 'White', 'L')]
    await office.setStock(l.id, 20)
    const { number, message, order } = await byPhone([{ variantId: m.id, quantity: 3 }])
    expect(message).toBe(`Order ${number} placed. ${BY_PHONE}`)
    const first = await page(number)
    expect(first).toContain(`The price stays the same. ${BY_PHONE}`)
    // Cancel item and Cancel order.
    expect(first.split(`This cannot be undone. ${BY_PHONE}`)).toHaveLength(3)
    expect(first).toContain('Order updates\nNot sent\nAdd an email address to send order updates.')
    expect(first).not.toMatch(PROMISED)

    const manager = await office.actor('manager')
    const [line] = await db.select().from(schema.orderLines).where(eq(schema.orderLines.orderId, order.id))
    expect(await changeItemSize(manager, { number, line: line!.id, variant: l.id, quantity: '1', restock: 'on' })).toEqual({ ok: true, message: `Size M changed to size L for 1 of 3. ${BY_PHONE}` })
    expect(await cancelItem(manager, { number, line: line!.id, quantity: '1', reason: 'customer', restock: 'on' })).toMatchObject({ ok: true, message: expect.stringContaining(BY_PHONE) })
    expect(await correctOrder(manager, await details(number, { landmark: 'Opposite the park' }))).toEqual({ ok: true, message: `Order ${number} updated. ${BY_PHONE}` })

    const neha = await office.actor('assistant')
    expect(await markPacked(neha, { number })).toMatchObject({ ok: true })
    const both = 'This order has no email address. Please give the customer the tracking number and the delivery code by phone.'
    expect(await page(number)).toContain(both)
    expect(await page(number)).not.toMatch(PROMISED)
    expect(await shipOrder(neha, { number, carrier: 'Delhivery', awb: office.nextAwb(), arrives: order.estimatedDelivery })).toMatchObject({ ok: true, message: expect.stringContaining(both) })
    // The code is on the page, to give by phone; nothing says it was sent, or that an address can still be added.
    const dispatched = await page(number)
    expect(dispatched).toContain('Please give it to the customer by phone. The courier asks for it on delivery.')
    expect(dispatched).not.toContain('Add an email address')
    expect(dispatched).not.toMatch(PROMISED)
  })

  it('says so at every step of its parcel', async () => {
    const { office, addTrackingEvent, changeParcel, recordAttempt, markDelivered, undoDelivered, reportLost, markPacked, shipOrder, cancelOrder } = shop
    const m = await office.variant('the-poplin-shirt', 'White', 'M')
    const { number, order } = await byPhone([{ variantId: m.id, quantity: 1 }])
    await office.packAndShip(number, office.nextAwb())
    const [manager, neha] = [await office.actor('manager'), await office.actor('assistant')]
    const told = async (step: Promise<{ ok: boolean; message?: string }>, sentence = BY_PHONE) => {
      expect(await step).toMatchObject({ ok: true, message: expect.stringContaining(sentence) })
      expect(await page(number)).not.toMatch(PROMISED)
    }
    // Nothing goes out for a parcel in transit, whatever the shop sends.
    expect((await addTrackingEvent(neha, { number, kind: 'in_transit', place: 'Bhiwandi' })).message).toMatch(/added to order SF-\d+\.$/)
    await told(addTrackingEvent(neha, { number, kind: 'out_for_delivery' }))
    await told(changeParcel(neha, { number, carrier: 'Delhivery', awb: office.nextAwb(), reason: 'Wrong label' }), 'This order has no email address. Please give the customer the new tracking number by phone.')
    await told(recordAttempt(neha, { number, reason: 'no_one', next: 'again' }))
    await told(markDelivered(neha, { number }))
    await told(undoDelivered(manager, { number, reason: 'Wrong order' }))
    await told(reportLost(manager, { number, next: 'again', arrives: order.estimatedDelivery }))
    expect(await markPacked(neha, { number })).toMatchObject({ ok: true })
    expect(await shipOrder(neha, { number, carrier: 'Own delivery', awb: '', arrives: order.estimatedDelivery })).toMatchObject({ ok: true, message: expect.stringContaining('Please give the customer the delivery code by phone.') })
    await told(reportLost(manager, { number, next: 'refund' }))
    const other = await byPhone([{ variantId: m.id, quantity: 1 }])
    expect(await cancelOrder(manager, { number: other.number, reason: 'customer' })).toMatchObject({ ok: true, message: expect.stringContaining(BY_PHONE) })
    // Its refund waits to be paid, and is told by phone too.
    expect(await page(other.number)).toContain(BY_PHONE)
    expect(await page(other.number)).not.toMatch(PROMISED)
  })

  it('is one of several dispatched together, and is named', async () => {
    const { office, markPacked, ordersToDispatch, dispatchMany } = shop
    const m = await office.variant('the-poplin-shirt', 'White', 'M')
    const neha = await office.actor('assistant')
    const [without, withOne] = [await byPhone([{ variantId: m.id, quantity: 1 }]), await byPhone([{ variantId: m.id, quantity: 1 }], office.contact().email)]
    for (const o of [without, withOne]) expect(await markPacked(neha, { number: o.number })).toMatchObject({ ok: true })
    const rows = await ordersToDispatch([without.number, withOne.number])
    expect(rows.map((r) => [r.number, r.reached])).toEqual([[without.number, false], [withOne.number, true]])
    const row = (o: (typeof rows)[number]) => ({ number: o.number, carrier: 'Delhivery', awb: office.nextAwb(), arrives: o.estimatedDelivery })
    expect(await dispatchMany(neha, rows.map(row))).toMatchObject({
      ok: true,
      message: `2 orders marked as dispatched. Order ${without.number} has no email address. Please give the customer the tracking number and the delivery code by phone. A message is queued for the other customer.`,
    })
  })

  it('is in its customer’s account with the tracking number and the code to come, and no message promised', async () => {
    const { office, db, schema, listOrdersForUser, accountOrder, orderCodeWords, wordsOf, trackOrder, deliveryCodeWords } = shop
    const m = await office.variant('the-poplin-shirt', 'White', 'M')
    const [ananya] = await db.select().from(schema.users).where(eq(schema.users.mobile, '+919820041873'))
    const { number } = await byPhone([{ variantId: m.id, quantity: 1 }], '', { mobile: '98200 41873' })
    const [{ default: InvoicePage }, { signInAs }] = await Promise.all([import('@/app/(print)/invoice/[number]/page'), import('@/server/session')])
    await signInAs(ananya!.id)
    const invoice = async (of: string) => wordsOf(await InvoicePage({ params: Promise.resolve({ number: of }) }))
    expect(await invoice(number)).toContain('when it is dispatched. It will be ready here.')
    const own = async (of: string) => accountOrder((await listOrdersForUser(ananya!.id)).find((o) => o.number === of)!, [])
    const code = async (of: string) => wordsOf(orderCodeWords(await own(of), '98200 41873')).replace(/\n/g, '')
    const tracked = async (of: string) => {
      const found = await trackOrder(of, '98200 41873')
      if (!found.ok) throw new Error(found.message)
      return found.order
    }
    const note = 'Your tracking number will be shown here as soon as Delhivery collects your parcel.'
    expect((await own(number)).trackingNote).toBe(note)
    expect((await tracked(number)).trackingNote).toBe(note)
    const shipment = await office.packAndShip(number, office.nextAwb())
    expect(await code(number)).toBe(`Your delivery code is ${shipment.deliveryCode}. Please share it with the courier only when your parcel arrives.`)
    // Track an order never shows the code, so it says who gives it.
    const { codeKind, reach, mobileEnding } = await tracked(number)
    expect(wordsOf(deliveryCodeWords({ kind: codeKind, code: null, reach, mobile: mobileEnding, ending: true, again: false })).trim()).toBe('Customer care will give you a delivery code by phone. Please share it with the courier only when your parcel arrives.')

    // One with an address has its messages, by email.
    const other = await byPhone([{ variantId: m.id, quantity: 1 }], ananya!.email!, { mobile: '98200 41873' })
    expect((await own(other.number)).trackingNote).toBe('We will send your tracking number as soon as Delhivery collects your parcel.')
    expect(await invoice(other.number)).toContain('It will be ready here, and we will email it to you.')
    const { deliveryCode } = await office.packAndShip(other.number, office.nextAwb())
    expect(await code(other.number)).toContain('We will also send it by email on the day of delivery.')
    // On that day it has been sent, and no other message is to come.
    expect(await shop.addTrackingEvent(await office.actor('assistant'), { number: other.number, kind: 'out_for_delivery' })).toMatchObject({ ok: true })
    expect(await code(other.number)).toBe(`Your delivery code is ${deliveryCode}. Please share it with the courier only when your parcel arrives.`)
  })

  it('has its returns told by phone, from the booking to the refund', async () => {
    const { office, returns: { bookReturn, cancelReturn, changePickup, changeReturnItem, customerSends, getBookable, getReturnDetail, markPickedUp, markReceived, refundReturn, sendBackRefused, sendNewSize } } = shop
    const [manager, neha] = [await office.actor('manager'), await office.actor('assistant')]
    const { number, item } = await deliveredByPhone()
    const give = (what: string) => `This order has no email address. Please give the customer ${what} by phone.`
    const { firstPickup, pickupDates } = (await getBookable(number))!
    const book = async (over: Record<string, unknown>) => {
      const booked = await bookReturn(neha, { number, lines: [{ ...item, outcome: 'refund' }], sentBy: 'pickup', pickupDate: firstPickup, ...over })
      if (!booked.ok) throw new Error(booked.message)
      return { rt: booked.returnNumber!, message: booked.message!, line: (await getReturnDetail(booked.returnNumber!))!.lines[0]!.id }
    }

    // Collected at the door, and refunded.
    const { rt, message, line } = await book({})
    expect(message).toBe(`Return ${rt} booked. ${give('the return number and the pickup date')}`)
    const first = await returnPage(rt)
    expect(first).toContain(`The pickup is cancelled. ${BY_PHONE} A new return can be requested within the return window.`)
    expect(first).toContain('This order has no email address. If the day or the address changes, please tell the customer by phone.')
    expect(first).toContain(`There is no pickup. ${give('the address for the parcel')}`)
    expect(first).not.toMatch(PROMISED)
    expect(await changeReturnItem(neha, { number: rt, lineId: line, outcome: 'L' })).toEqual({ ok: true, message: `Item changed to an exchange for size L. ${BY_PHONE}` })
    expect(await changeReturnItem(neha, { number: rt, lineId: line, outcome: 'refund' })).toEqual({ ok: true, message: `Item changed to a refund. ${BY_PHONE}` })
    expect(await customerSends(neha, { number: rt })).toEqual({ ok: true, message: `Saved. ${give('the address for the parcel')}` })
    const address = (await getReturnDetail(rt))!.ret.pickupAddress
    expect(await changePickup(neha, { number: rt, ...address, landmark: address.landmark ?? '', pickupDate: pickupDates[1] })).toEqual({ ok: true, message: `Pickup saved. ${BY_PHONE}` })
    expect(await markPickedUp(neha, { number: rt })).toEqual({ ok: true, message: `Return ${rt} marked as picked up. ${BY_PHONE}` })
    // Mark as received.
    expect(await returnPage(rt)).toContain(BY_PHONE)
    expect(await markReceived(neha, { number: rt, lines: [{ id: line, restock: true }] })).toEqual({ ok: true, message: expect.stringMatching(new RegExp(`^Return ${rt} marked as received, 1 item returned to stock\\. ${BY_PHONE} Next, refund ₹[\\d,]+\\.$`)) })
    const received = await returnPage(rt)
    expect(received).toContain(`The return will be marked as refunded. ${BY_PHONE}`)
    expect(received).not.toMatch(PROMISED)
    const amount = String((await getReturnDetail(rt))!.ret.refundAmount / 100)
    expect(await refundReturn(manager, { number: rt, amount, method: 'upi', upiId: 'meera@okaxis', reference: 'UTR445566' })).toMatchObject({ ok: true, message: expect.stringMatching(new RegExp(`refunded on order ${number}\\. ${BY_PHONE}$`)) })

    // Sent by the customer's own courier: one item in another size, then one that is not accepted.
    const exchange = await book({ lines: [{ ...item, outcome: 'L' }], sentBy: 'customer', carrier: 'India Post' })
    expect(exchange.message).toBe(`Return ${exchange.rt} booked. ${give('the return number')}`)
    expect(await markReceived(neha, { number: exchange.rt, lines: [{ id: exchange.line, restock: true }] })).toMatchObject({ ok: true })
    expect(await returnPage(exchange.rt)).toContain(`The stock is deducted. ${give('the tracking details')}`)
    const parcel = () => ({ carrier: 'Delhivery', awb: office.nextAwb() })
    expect(await sendNewSize(neha, { number: exchange.rt, ...parcel(), sentOn: istDateValue(new Date()) })).toEqual({ ok: true, message: `New size dispatched with Delhivery. ${give('the tracking details')}` })
    const worn = await book({ sentBy: 'customer' })
    expect(worn.message).toBe(`Return ${worn.rt} booked. ${give('the return number and the address for the parcel')}`)
    expect(await markReceived(neha, { number: worn.rt, lines: [{ id: worn.line, accepted: false, refusal: 'The collar is marked', restock: false }] })).toMatchObject({ ok: true, message: expect.stringContaining(BY_PHONE) })
    expect(await returnPage(worn.rt)).not.toMatch(PROMISED)
    expect(await sendBackRefused(neha, { number: worn.rt, ...parcel() })).toEqual({ ok: true, message: `Items sent back with Delhivery. ${give('the tracking details')}` })

    // Cancelled before the courier came.
    const other = await deliveredByPhone()
    const called = await bookReturn(neha, { number: other.number, lines: [{ ...other.item, outcome: 'refund' }], sentBy: 'pickup', pickupDate: firstPickup })
    expect(await cancelReturn(manager, { number: (called as { returnNumber: string }).returnNumber, reason: 'customer' })).toEqual({ ok: true, message: expect.stringMatching(new RegExp(`and its pickup cancelled\\. ${BY_PHONE}$`)) })
  })

  it('is told by phone that a receipt was a mistake, with no message offered', async () => {
    const { office, site, wordsOf, returns: { bookReturn, getBookable, getReturnDetail, markPickedUp, markReceived, undoReceived, ReceiptSteps } } = shop
    const neha = await office.actor('assistant')
    const received = async (email = '') => {
      const { number, item } = await deliveredByPhone(email)
      const booked = await bookReturn(neha, { number, lines: [{ ...item, outcome: 'refund' }], sentBy: 'pickup', pickupDate: (await getBookable(number))!.firstPickup })
      const rt = (booked as { returnNumber: string }).returnNumber
      await markPickedUp(neha, { number: rt })
      expect(await markReceived(neha, { number: rt, lines: [{ id: (await getReturnDetail(rt))!.lines[0]!.id, restock: true }] })).toMatchObject({ ok: true })
      return { rt, says: wordsOf(ReceiptSteps({ detail: (await getReturnDetail(rt))!, told: true, settings: await site.getSettings() })) }
    }
    const [without, withOne] = [await received(), await received(office.contact().email)]
    expect(without.says).toContain(BY_PHONE)
    expect(without.says).not.toMatch(/Notify the customer|The message says/)
    expect(await undoReceived(neha, { number: without.rt, reason: 'By mistake' })).toMatchObject({ ok: true, message: expect.stringMatching(new RegExp(`${BY_PHONE}$`)) })
    // One with an address is told by a message, if staff wish.
    expect(withOne.says).toContain('Notify the customer')
    expect(withOne.says).toContain('The message says that the parcel has not reached us yet.')
    expect(withOne.says).not.toContain('Please tell the customer by phone')
  })

  it('has the parcel of a new size to come in its customer’s account, and no message promised', async () => {
    const { asBrowser, newBrowser, office, db, schema, returns: { bookReturn, getReturnDetail, markReceived, sendNewSize } } = shop
    const neha = await office.actor('assistant')
    const [{ ReturnProgress }, { listAccountReturns }, { signInAs }] = await Promise.all([import('@/app/(shop)/account/ReturnProgress'), import('@/server/account'), import('@/server/session')])
    /** A return sent by the customer's own courier, whose new size follows once it is here: what the account says of it. */
    const exchange = async (email = '') => {
      const { mobile, typed } = office.contact()
      const [user] = await db.insert(schema.users).values({ mobile, name: 'Meera Iyer', ...(email ? { email } : {}) }).returning()
      const browser = newBrowser()
      await asBrowser(browser, () => signInAs(user!.id))
      const { number, item } = await deliveredByPhone(email, { mobile: typed })
      const booked = await bookReturn(neha, { number, lines: [{ ...item, outcome: 'L' }], sentBy: 'customer', carrier: 'India Post' })
      const rt = (booked as { returnNumber: string }).returnNumber
      const says = () => asBrowser(browser, async () => /<h2.*?<\/p>/s.exec(renderToStaticMarkup(await ReturnProgress({ ret: (await listAccountReturns())[0]! })))![0].replace(/<\/h2>/, ': ').replace(/<[^>]+>/g, ''))
      return { rt, says, line: (await getReturnDetail(rt))!.lines[0]!.id }
    }

    const [without, withOne] = [await exchange(), await exchange(office.contact().email)]
    for (const { rt, line } of [without, withOne]) expect(await markReceived(neha, { number: rt, lines: [{ id: line, restock: true }] })).toMatchObject({ ok: true })
    expect(await without.says()).toBe('We have received your parcel: We have received the Poplin Shirt (quantity 1 of 3). We will dispatch size L. The tracking details will be shown here.')
    expect(await withOne.says()).toBe('We have received your parcel: We have received the Poplin Shirt (quantity 1 of 3). We will dispatch size L and send you the tracking details.')
    const awb = office.nextAwb()
    expect(await sendNewSize(neha, { number: without.rt, carrier: 'Delhivery', awb, sentOn: istDateValue(new Date()) })).toMatchObject({ ok: true })
    expect(await without.says()).toContain(`with Delhivery, AWB ${awb}.`)
  })

  it('sold and handed over at a stall has its invoice printed', async () => {
    const m = await shop.office.variant('the-poplin-shirt', 'White', 'M')
    const { number, message } = await byPhone([{ variantId: m.id, quantity: 1 }], '', { source: 'stall', handedOver: true, address: {} })
    expect(message).toBe(`Order ${number} placed. This order has no email address. Please print the GST invoice for the customer.`)
  })
})

describe('a complaint, while only emails are sent', () => {
  const REFERENCE = 'Please give the customer the reference number and the date of the answer by phone.'
  const asReceived = (extra: object) => ({ name: 'Meera Iyer', mobile: '98765 43210', email: '', order: '', channel: 'phone', received: `${istDateValue(new Date(Date.now() - 86_400_000))}T10:00`, words: 'The shirt I received has a torn cuff.', ...extra })

  it('without an email address is acknowledged by phone, and its answer sent in writing by staff', async () => {
    const { office, complaints } = shop
    const manager = await office.actor('manager')
    const { number } = (await complaints.recordComplaint(manager, asReceived({}))) as { number: string }
    expect(await complaints.acknowledgeComplaint(manager, { number })).toEqual({ ok: true, message: `Complaint acknowledged. This complaint has no email address. ${REFERENCE}` })
    // Another mobile number: no message goes there either.
    expect(await complaints.updateComplaint(manager, asReceived({ number, mobile: '98765 43211' }))).toEqual({ ok: true, message: `Changes saved. This complaint has no email address. ${REFERENCE}` })
    expect(await complaints.answerComplaint(manager, { number, answer: 'We have refunded the shirt in full.' })).toEqual({
      ok: true,
      message: 'Answer recorded. This complaint has no email address. Please send the answer to the customer in writing.',
    })
  })

  it('given an email address after its acknowledgement is acknowledged again there, and answered by email', async () => {
    const { office, complaints } = shop
    const manager = await office.actor('manager')
    const { number } = (await complaints.recordComplaint(manager, asReceived({ acknowledge: 'on' }))) as { number: string }
    const { email } = office.contact()
    expect(await complaints.updateComplaint(manager, asReceived({ number, email }))).toEqual({
      ok: true,
      message: 'Changes saved. A message is queued for the customer, with the reference number and the date of the answer.',
    })
    expect((await office.sent(email, 'complaint-acknowledged'))[0]!.body).toContain(`Your reference number is ${number}.`)
    expect(await complaints.answerComplaint(manager, { number, answer: 'We have refunded the shirt in full.' })).toEqual({ ok: true, message: 'Answer sent to the customer.' })
    expect(await office.sent(email, 'complaint-answered')).toHaveLength(1)
  })
})

describe('an order with an email address, while only emails are sent', () => {
  it('has its messages promised, before and after each step', async () => {
    const { office, markPacked, shipOrder, addTrackingEvent } = shop
    const m = await office.variant('the-poplin-shirt', 'White', 'M')
    const { number, message, order } = await byPhone([{ variantId: m.id, quantity: 1 }], office.contact().email)
    expect(message).toBe(`Order ${number} placed. A message is queued for the customer.`)
    const first = await page(number)
    expect(first).toContain('This cannot be undone. A message is queued for the customer, with the reason.')
    expect(first).toContain('The price stays the same. A message is queued for the customer.')
    const neha = await office.actor('assistant')
    expect(await markPacked(neha, { number })).toMatchObject({ ok: true })
    expect(await page(number)).toContain('The customer receives the tracking number, the GST invoice and the delivery code by email.')
    expect(await shipOrder(neha, { number, carrier: 'Delhivery', awb: office.nextAwb(), arrives: order.estimatedDelivery })).toMatchObject({ ok: true, message: expect.stringContaining(' A message is queued for the customer, with the tracking number, the delivery code and the GST invoice.') })
    expect(await page(number)).toContain('In the customer’s dispatch message, for the courier to verify on delivery.')
    expect(await addTrackingEvent(neha, { number, kind: 'out_for_delivery' })).toMatchObject({ ok: true, message: expect.stringContaining(' A message is queued for the customer, with the delivery code.') })
    expect(await page(number)).not.toContain('no email address')
  })

  it('has the messages of its return promised, and no more than are sent', async () => {
    const { office, returns: { bookReturn, getBookable, getReturnDetail, markPickedUp, markReceived, refundReturn } } = shop
    const { number, item } = await deliveredByPhone(office.contact().email)
    const neha = await office.actor('assistant')
    const booked = await bookReturn(neha, { number, lines: [{ ...item, outcome: 'refund' }], sentBy: 'pickup', pickupDate: (await getBookable(number))!.firstPickup })
    const rt = (booked as { returnNumber: string }).returnNumber
    expect(booked).toMatchObject({ ok: true, message: `Return ${rt} booked. A message is queued for the customer.` })
    expect(await returnPage(rt)).toContain('The pickup is cancelled. A message is queued for the customer. A new return can be requested within the return window.')
    expect(await markPickedUp(neha, { number: rt })).toEqual({ ok: true, message: `Return ${rt} marked as picked up. A message is queued for the customer.` })
    const { lines: [line] } = (await getReturnDetail(rt))!
    expect(await markReceived(neha, { number: rt, lines: [{ id: line!.id, restock: true }] })).toEqual({ ok: true, message: expect.stringMatching(/returned to stock\. Next, refund ₹[\d,]+\.$/) })
    expect(await returnPage(rt)).toContain('A message is queued for the customer, with the amount and how it is paid.')
    const amount = String((await getReturnDetail(rt))!.ret.refundAmount / 100)
    expect(await refundReturn(await office.actor('manager'), { number: rt, amount, method: 'upi', upiId: 'meera@okaxis', reference: 'UTR445577' })).toMatchObject({ ok: true, message: expect.stringMatching(new RegExp(`refunded on order ${number}\\.$`)) })
    expect(await returnPage(rt)).not.toContain('no email address')
  })

  it('names in them only where its updates go: a corrected mobile number is the one for delivery', async () => {
    const { office, correctOrder } = shop
    const m = await office.variant('the-poplin-shirt', 'White', 'M')
    const { number, order } = await byPhone([{ variantId: m.id, quantity: 1 }], office.contact().email)
    const manager = await office.actor('manager')
    expect(await correctOrder(manager, await details(number, { mobile: '98200 41999', tell: 'on' }))).toEqual({ ok: true, message: `Order ${number} updated. A message is queued for the customer.` })
    const [mobile] = await office.sent(order.email, 'order-updated')
    expect(mobile!.body).toContain(`order ${number} has been updated. The mobile number for delivery is now +91 98200 41999.`)
    expect(mobile!.body).not.toContain('Updates will be sent')

    const { email } = office.contact()
    expect(await correctOrder(manager, await details(number, { email, tell: 'on' }))).toMatchObject({ ok: true })
    const [address] = await office.sent(email, 'order-updated')
    expect(address!.body).toContain(`order ${number} has been updated. Updates will be sent to ${email}.`)
  })
})

describe('a customer without an email address, while only emails are sent', () => {
  it('is told by phone of a new number and of their erased data, and by email once they have an address', async () => {
    const { office, db, schema, customers, site } = shop
    const arjun = await office.actor('manager')
    const settings = await site.getSettings()
    const [before, after] = [office.contact(), office.contact()]
    const [user] = await db.insert(schema.users).values({ name: 'Meera Iyer', mobile: before.mobile }).returning()
    const edit = (over: Record<string, string>) => customers.editCustomer(arjun, { customer: user!.id, name: 'Meera Iyer', mobile: before.typed, email: '', reason: 'Asked by phone', ...over })
    const seen = async () => (await customers.getCustomer(user!.id))!
    const erased = async () => customers.customerTold(customers.accountReach(await seen(), settings), [], [], 'customer')

    expect(customers.toldOfNewDetails(await seen(), settings)).toBe('This customer has no email address. If you add one, they are notified by email. Please tell them of a new mobile number by phone.')
    expect(await erased()).toBe(THEM_BY_PHONE)
    expect(await edit({ mobile: after.typed })).toEqual({ ok: true, message: `Customer updated and signed out on all devices. ${THEM_BY_PHONE}` })
    // A new name needs no message, and an address is told itself.
    expect(await edit({ mobile: after.typed, name: 'Meera S. Iyer' })).toEqual({ ok: true, message: 'Customer updated.' })
    expect(await edit({ mobile: after.typed, name: 'Meera S. Iyer', email: after.email })).toEqual({ ok: true, message: 'Customer updated.' })
    expect(await office.sent(after.email, 'email-changed')).toHaveLength(1)
    expect(customers.toldOfNewDetails(await seen(), settings)).toBe('The customer is notified of a new mobile number or email address by email.')
    expect(await erased()).toBe('A message is queued for the customer.')
    expect(await edit({ mobile: before.typed, name: 'Meera S. Iyer', email: after.email })).toEqual({ ok: true, message: 'Customer updated and signed out on all devices.' })
  })
})
