import { randomUUID } from 'node:crypto'
import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar } from './setup'
import { actor, deliver, nextAwb, orderOf, packAndShip, place, sent, setStock, stockOf, variant, type Placed } from './office-orders'
import { wordsOf } from './page-words'
import { DeliverySteps } from '@/app/(admin)/admin/(office)/orders/[number]/steps'
import InvoicePage from '@/app/(print)/invoice/[number]/page'
import { accountOrder } from '@/app/(shop)/account/orders-data'
import { asSeen } from '@/lib/admin-products'
import { istDateValue } from '@/lib/admin-orders'
import { addDays } from '@/lib/dates'
import { billingShown, detailsSeen, itemSeen, itemsSeen, parcelSeen } from '@/lib/order-changes'
import { listActions } from '@/server/admin/audit'
import { createOrder } from '@/server/admin/new-order'
import { cancelItem, changeItemSize, correctOrder, holdOrder, releaseHold } from '@/server/admin/order-changes'
import { changeParcel, markReturnedToUs, recordAttempt, removeTrackingUpdate, reportLost, undoDelivered } from '@/server/admin/order-parcels'
import { addTrackingEvent, cancelOrder, getOrderDetail, listOrders, markPacked, shipOrder } from '@/server/admin/orders'
import { dispatchMany, markManyPacked, ordersToDispatch } from '@/server/admin/orders-together'
import { issueRefund } from '@/server/admin/refunds'
import { db } from '@/server/db/client'
import { orderLines, rateLimitHits, refunds, shipments } from '@/server/db/schema'
import { getOrderForViewer, type OrderView } from '@/server/orders'

/*
 * Two members of staff at one order: a page opened before the other's change never puts the old
 * values back, takes an item away twice, or rewrites a GST invoice the customer has been sent. And a
 * step recorded by mistake, taken back: the order is again what it was before it.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
})
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

const inDays = (n: number) => istDateValue(addDays(new Date(), n))
const linesOf = (orderId: string) => db.select().from(orderLines).where(eq(orderLines.orderId, orderId)).orderBy(orderLines.id)
const refundsOf = (orderId: string) => db.select().from(refunds).where(eq(refunds.orderId, orderId))
async function parcelOf(orderId: string) {
  const [row] = await db.select().from(shipments).where(eq(shipments.orderId, orderId))
  return row!
}

/** Someone else changed it first: who, and nothing saved. */
const CHANGED = { ok: false, conflict: true, message: expect.stringMatching(/^Arjun Shah changed this order at .+\. Open the latest version to see their changes\.$/) }

const billing = { fullName: 'Rao Textiles', pin: '400050', line1: 'Flat 402, Sea Breeze Apartments', line2: 'Turner Road, Bandra West', landmark: '', city: 'Mumbai', stateCode: '27' }
const elsewhere = { line1: '9 Residency Road', line2: 'Richmond Town', pin: '560025' }

/** The Edit details form as the order's page opens it, with what staff change in it. */
async function details(number: string, over: Record<string, string> = {}) {
  const order = await orderOf(number)
  const a = order.shippingAddress
  return {
    number,
    seen: detailsSeen(order),
    fullName: a.fullName,
    pin: a.pin,
    line1: a.line1,
    line2: a.line2,
    landmark: a.landmark ?? '',
    city: a.city,
    stateCode: a.stateCode,
    mobile: order.mobile,
    email: order.email,
    billingName: billingShown(order).name,
    gstin: order.gstin ?? '',
    arrives: order.estimatedDelivery,
    ...over,
  }
}

const shirt = (size: string) => variant('the-poplin-shirt', 'White', size)

/** Dispatched, and back with the shop: packed again, to be sent again. */
async function sentAndBack(order: Placed) {
  await packAndShip(order.number, nextAwb())
  const neha = await actor('assistant')
  await recordAttempt(neha, { number: order.number, reason: 'refused', next: 'back' })
  expect(await markReturnedToUs(neha, { number: order.number })).toMatchObject({ ok: true })
}

describe('a page opened before someone else’s change', () => {
  it('Edit details never writes the old address, GSTIN and date back over a newer version', async () => {
    const order = await place([{ id: (await shirt('M')).id }])
    const priya = await actor('owner')
    const old = await details(order.number, { fullName: 'Meera R. Iyer' })
    expect(await correctOrder(await actor('manager'), await details(order.number, { ...elsewhere, billingName: 'Iyer Textiles', gstin: '29ABCDE1234F1Z5' }))).toMatchObject({ ok: true })
    const changed = await orderOf(order.number)

    expect(await correctOrder(priya, old)).toMatchObject(CHANGED)
    expect(await orderOf(order.number)).toEqual(changed)
    // From the latest version it goes through, and keeps what the other changed.
    expect(await correctOrder(priya, await details(order.number, { fullName: 'Meera R. Iyer' }))).toMatchObject({ ok: true })
    expect(await orderOf(order.number)).toMatchObject({ gstin: '29ABCDE1234F1Z5', billingAddress: { fullName: 'Iyer Textiles' }, shippingAddress: { fullName: 'Meera R. Iyer', ...elsewhere } })
  })

  it('Cancel item and Change size take an item once', async () => {
    const m = await shirt('M')
    const l = await shirt('L')
    await setStock(l.id, 5)
    const order = await place([{ id: m.id, quantity: 3 }])
    const line = (await linesOf(order.id))[0]!
    const arjun = await actor('manager')
    const priya = await actor('owner')

    const one = { number: order.number, line: line.id, quantity: '1', reason: 'customer', restock: 'on', seen: itemSeen(line) }
    expect(await cancelItem(arjun, one)).toMatchObject({ ok: true })
    const stock = await stockOf(m.id)
    expect(await cancelItem(priya, one)).toMatchObject(CHANGED)
    expect((await linesOf(order.id))[0]!.quantity).toBe(2)
    expect(await refundsOf(order.id)).toHaveLength(1)
    expect(await stockOf(m.id)).toBe(stock)

    const two = (await linesOf(order.id))[0]!
    const toL = { number: order.number, line: two.id, quantity: '1', variant: String(l.id), restock: 'on', seen: itemSeen(two) }
    expect(await changeItemSize(arjun, toL)).toMatchObject({ ok: true })
    expect(await changeItemSize(priya, toL)).toMatchObject(CHANGED)
    expect((await linesOf(order.id)).map((x) => [x.size, x.quantity])).toEqual([['M', 1], ['L', 1]])

    // A size changed whole keeps its place in the order: the old page would cancel the new one.
    const left = (await linesOf(order.id))[0]!
    expect(await changeItemSize(arjun, { ...toL, line: left.id, seen: itemSeen(left) })).toMatchObject({ ok: true })
    expect(await cancelItem(priya, { ...one, line: left.id, seen: itemSeen(left) })).toMatchObject(CHANGED)
    expect((await linesOf(order.id)).map((x) => x.size)).toEqual(['L', 'L'])
  })

  it('Cancel order asks again when its items have changed, so none is left out of stock', async () => {
    const m = await shirt('M')
    const l = await shirt('L')
    await setStock(l.id, 5)
    const order = await place([{ id: m.id, quantity: 2 }])
    const lines = await linesOf(order.id)
    const old = { number: order.number, reason: 'customer', restock: String(lines[0]!.id), seen: itemsSeen(lines) }
    expect(await changeItemSize(await actor('manager'), { number: order.number, line: lines[0]!.id, quantity: '1', variant: String(l.id), restock: 'on' })).toMatchObject({ ok: true })
    expect(await cancelOrder(await actor('owner'), old)).toMatchObject(CHANGED)
    expect((await orderOf(order.number)).status).toBe('confirmed')
    const now = await linesOf(order.id)
    expect(await cancelOrder(await actor('owner'), { ...old, restock: now.map((x) => x.id).join(','), seen: itemsSeen(now) })).toMatchObject({ ok: true, restocked: 2 })
  })

  it('an order is neither packed nor dispatched from a page opened before its size or its address was changed', async () => {
    const l = await shirt('L')
    await setStock(l.id, 5)
    const order = await place([{ id: (await shirt('M')).id }])
    const { number } = order
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    const shown = async () => parcelSeen(await orderOf(number), await linesOf(order.id))
    // Size M is on the packing table; the customer has asked for L meanwhile.
    const m = await shown()
    const [line] = await linesOf(order.id)
    expect(await changeItemSize(arjun, { number, line: line!.id, quantity: '1', variant: String(l.id), restock: 'on' })).toMatchObject({ ok: true })
    expect(await markPacked(neha, { number, seenParcel: m })).toMatchObject(CHANGED)
    expect(await markManyPacked(neha, [number], { [number]: m })).toEqual({ ok: false, message: `Order ${number} has been changed since you opened this page. Please check its items and address first.` })
    expect(await orderOf(number)).toMatchObject({ status: 'confirmed', invoiceNumber: null })
    const listed = (await listOrders({ numbers: [number] })).rows[0]!
    expect(listed).toMatchObject({ items: 1, seenParcel: await shown() })
    expect(await markManyPacked(neha, [number], { [number]: listed.seenParcel })).toMatchObject({ ok: true, notDone: [] })

    // The label is printed; then the address is corrected.
    const label = await shown()
    expect(await correctOrder(arjun, await details(number, elsewhere))).toMatchObject({ ok: true })
    const arrives = (await orderOf(number)).estimatedDelivery
    const dispatch = { number, carrier: 'Delhivery', awb: nextAwb(), arrives, seen: arrives }
    expect(await shipOrder(neha, { ...dispatch, seenParcel: label })).toMatchObject(CHANGED)
    expect(await dispatchMany(neha, [{ ...dispatch, seenParcel: label }])).toMatchObject({
      ok: false,
      errors: { [number]: { awb: 'This order has been changed since you opened this page. Please check the items and the label first.' } },
    })
    expect((await orderOf(number)).status).toBe('packed')
    const [row] = await ordersToDispatch([number])
    expect(await dispatchMany(neha, [{ ...dispatch, seenParcel: row!.seenParcel }])).toMatchObject({ ok: true, errors: {} })
  })

  it('Change courier or AWB, and the delivery date sent with a dispatch, never put old ones back', async () => {
    const order = await place([{ id: (await shirt('M')).id }])
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    await markPacked(neha, { number: order.number })
    // Dispatched from a page opened before the date was moved: alone, and with others.
    const first = (await orderOf(order.number)).estimatedDelivery
    expect(await correctOrder(arjun, await details(order.number, { arrives: inDays(9) }))).toMatchObject({ ok: true })
    const now = { arrives: expect.stringMatching(/^The delivery date is now \w+day \d+ \w+\.$/) }
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: first, seen: first })).toMatchObject({ ...CHANGED, fieldErrors: now })
    expect(await dispatchMany(neha, [{ number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: first, seen: first }])).toMatchObject({ ok: false, errors: { [order.number]: now } })
    expect(await orderOf(order.number)).toMatchObject({ status: 'packed', estimatedDelivery: inDays(9) })
    // The same date, or a page that shows it, goes through.
    expect(await shipOrder(neha, { number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: inDays(9), seen: first })).toMatchObject({ ok: true })

    const parcel = await parcelOf(order.id)
    const old = { number: order.number, carrier: parcel.carrier, awb: parcel.awb!, reason: 'Label misread', seen: asSeen(parcel.carrier, parcel.awb) }
    const awb = nextAwb()
    expect(await changeParcel(arjun, { ...old, awb })).toMatchObject({ ok: true })
    expect(await changeParcel(neha, old)).toMatchObject(CHANGED)
    expect(await parcelOf(order.id)).toMatchObject({ awb })

    // Sent again after it was lost: its new date is not the one an old page still shows.
    expect(await addTrackingEvent(arjun, { number: order.number, kind: 'in_transit', place: 'Pune', arrives: inDays(12) })).toMatchObject({ ok: true })
    const lost = { number: order.number, next: 'again', arrives: inDays(9), seen: inDays(9) }
    expect(await reportLost(await actor('owner'), lost)).toMatchObject({ ...CHANGED, fieldErrors: now })
    // The same person's own step, on another tab.
    expect(await reportLost(arjun, lost)).toMatchObject({ ok: false, conflict: true, message: expect.stringMatching(/^You changed this order at .+\. Open the latest version to see your changes\.$/), fieldErrors: now })
    expect(await orderOf(order.number)).toMatchObject({ status: 'shipped', estimatedDelivery: inDays(12) })
  })
})

describe('the billing address of an order', () => {
  it('stays when another detail is corrected, even under the customer’s own name, and goes only when its name is cleared', async () => {
    const own = { ...billing, fullName: 'Meera Iyer' }
    const order = await place([{ id: (await shirt('M')).id }], { method: 'card' }, { billingSame: false, billingAddress: own })
    const arjun = await actor('manager')
    expect(await correctOrder(arjun, await details(order.number, elsewhere))).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).billingAddress).toMatchObject({ fullName: 'Meera Iyer', line1: own.line1, pin: own.pin })
    expect(await correctOrder(arjun, await details(order.number, { billingName: 'Rao Textiles' }))).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).billingAddress).toMatchObject({ fullName: 'Rao Textiles', line1: own.line1, pin: own.pin })
    expect(await correctOrder(arjun, await details(order.number, { billingName: '' }))).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).billingAddress).toBeNull()
  })

  it('stays while it is the delivery address too, and nothing is noted or told of an invoice nobody changed', async () => {
    // Typed again at checkout, in place of “Same as delivery address”.
    const own = { ...billing, fullName: 'Meera Iyer' }
    const order = await place([{ id: (await shirt('M')).id }], { method: 'card' }, { address: own, billingSame: false, billingAddress: own })
    const arjun = await actor('manager')
    expect(await correctOrder(arjun, await details(order.number, { mobile: '98200 41999', tell: 'on' }))).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).billingAddress).toMatchObject({ fullName: 'Meera Iyer', line1: own.line1, mobile: '+919820041999' })
    const [told] = await sent(order.email, 'order-updated')
    expect(told!.body).toContain(`Updates will be sent to ${order.email} and +91 98200 41999.`)
    expect(told!.body).not.toContain('invoice')
    expect((await listActions({ entity: 'order', entityId: order.number }))[0]).toMatchObject({ detail: { changes: [{ field: 'Mobile' }] } })
    // Corrected with the delivery address.
    expect(await correctOrder(arjun, await details(order.number, { line1: 'Flat 403, Sea Breeze Apartments' }))).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).billingAddress).toMatchObject({ fullName: 'Meera Iyer', line1: 'Flat 403, Sea Breeze Apartments' })
  })
})

describe('an order whose GST invoice has been sent', () => {
  const GONE = (what: string) => `The GST invoice for this order has been sent, so its ${what} can no longer be changed. Cancel the order and place a new one.`

  it('keeps the state, the billing name and the GSTIN of the invoice', async () => {
    const order = await place([{ id: (await shirt('M')).id }])
    await sentAndBack(order)
    const arjun = await actor('manager')
    const before = await orderOf(order.number)
    const mumbai = { pin: billing.pin, line1: billing.line1, line2: billing.line2, city: billing.city, stateCode: billing.stateCode }
    expect(await correctOrder(arjun, await details(order.number, { ...mumbai, billingName: 'Iyer Textiles', gstin: '27ABCDE1234F1Z5' }))).toMatchObject({
      ok: false,
      fieldErrors: { stateCode: GONE('state'), billingName: GONE('billing name'), gstin: GONE('GSTIN') },
    })
    expect(await orderOf(order.number)).toEqual(before)
  })

  it('goes on reading as the customer received it when the name or the address is corrected', async () => {
    const order = await place([{ id: (await shirt('M')).id }])
    await sentAndBack(order)
    const arjun = await actor('manager')
    const was = (await orderOf(order.number)).shippingAddress
    expect(await correctOrder(arjun, await details(order.number, { ...elsewhere, fullName: 'Meera R. Iyer', tell: 'on' }))).toMatchObject({ ok: true })
    const once = await orderOf(order.number)
    expect(once).toMatchObject({ billingAddress: was, shippingAddress: { ...elsewhere, fullName: 'Meera R. Iyer' }, igst: once.taxTotal, placeOfSupply: '29' })
    const [told] = await sent(order.email, 'order-updated')
    expect(told!.body).toContain('9 Residency Road')
    expect(told!.body).not.toContain('invoice')
    const [entry] = await listActions({ entity: 'order', entityId: order.number })
    expect(JSON.stringify(entry)).not.toContain('Billing name')
    // Corrected again, the invoice still names the first address; the name on it cannot be cleared.
    expect(await correctOrder(arjun, await details(order.number, { line1: '11 Residency Road' }))).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).billingAddress).toEqual(was)
    expect(await correctOrder(arjun, await details(order.number, { billingName: '' }))).toMatchObject({ ok: false, fieldErrors: { billingName: GONE('billing name') } })
    // The date and the mobile number can still be corrected.
    expect(await correctOrder(arjun, await details(order.number, { arrives: inDays(8), mobile: '98200 41999' }))).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).billingAddress).toEqual(was)
  })

  it('leaves it with the customer while a parcel that came back or was lost waits to be sent again', async () => {
    const shirts = [{ id: (await shirt('M')).id }]
    const [back, lost] = [await place(shirts), await place(shirts)]
    /** Whether the account offers the invoice, and what the page of the invoice itself says when it is not there. */
    const seenBy = async (order: Placed, over: Partial<OrderView> = {}) => {
      const view = (await asBrowser(order.browser, () => getOrderForViewer(order.number)))!
      const page = await asBrowser(order.browser, () => InvoicePage({ params: Promise.resolve({ number: order.number }) }))
      return [(await accountOrder({ ...view, ...over }, [])).invoice, !wordsOf(page).includes('Your invoice is not available yet')]
    }
    expect(await seenBy(back)).toEqual([false, false])
    await sentAndBack(back)
    await packAndShip(lost.number, nextAwb())
    expect(await reportLost(await actor('manager'), { number: lost.number, next: 'again', arrives: inDays(6) })).toMatchObject({ ok: true })
    expect([await seenBy(back), await seenBy(lost)]).toEqual([[true, true], [true, true]])
    expect(await markPacked(await actor('assistant'), { number: lost.number })).toMatchObject({ ok: true })
    expect(await seenBy(lost)).toEqual([true, true])
    // A replacement has none, however far it is.
    expect((await seenBy(back, { source: 'replacement', status: 'shipped' }))[0]).toBe(false)
  })

  it('is so once a lost parcel is sent again, and never for a replacement, which has no invoice', async () => {
    const m = await shirt('M')
    const order = await place([{ id: m.id }], { method: 'cod' })
    await packAndShip(order.number, nextAwb())
    const arjun = await actor('manager')
    expect(await reportLost(arjun, { number: order.number, next: 'again', arrives: inDays(6) })).toMatchObject({ ok: true })
    expect(await correctOrder(arjun, await details(order.number, { gstin: '29ABCDE1234F1Z5' }))).toMatchObject({ ok: false, fieldErrors: { gstin: GONE('GSTIN') } })

    const { mobile, shippingAddress: address } = await orderOf(order.number)
    await setStock(m.id, 5)
    const free = await createOrder(arjun, { id: randomUUID(), source: 'replacement', replaces: order.number, lines: [{ variantId: m.id, quantity: 1 }], mobile, email: '', fullName: address.fullName, address, deliveryMethod: 'standard', payment: 'cash', expectedTotal: 0 })
    if (!free.ok) throw new Error(free.message)
    await sentAndBack({ ...order, number: free.number! })
    expect(await correctOrder(arjun, await details(free.number!, { billingName: 'Iyer Textiles' }))).toMatchObject({ ok: true })
  })
})

describe('an update or a step recorded by mistake', () => {
  /** Dispatched to arrive in three days, with the assistant to record what follows. */
  async function onItsWay(lines: { id: number; quantity?: number }[]) {
    const order = await place(lines)
    await packAndShip(order.number, nextAwb())
    return order
  }
  const removeLatest = async (order: Placed) => {
    const last = (await parcelOf(order.id)).events.at(-1)!
    return removeTrackingUpdate(await actor('assistant'), { number: order.number, at: last.at, label: last.label, reason: 'Wrong order' })
  }

  it('leaves a parcel coming back on its way back, whichever later update or step is taken back', async () => {
    const order = await onItsWay([{ id: (await shirt('M')).id }])
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    await recordAttempt(neha, { number: order.number, reason: 'refused', next: 'back' })
    await addTrackingEvent(neha, { number: order.number, kind: 'in_transit', place: 'Bhiwandi hub' })
    await markReturnedToUs(neha, { number: order.number })
    expect(await removeLatest(order)).toMatchObject({ ok: true })
    expect([(await orderOf(order.number)).status, (await parcelOf(order.id)).state]).toEqual(['shipped', 'coming_back'])
    // Marked as delivered by mistake, and undone: the dialog and the answer say where the parcel is again.
    await deliver(order.number)
    const steps = async (told: boolean) => wordsOf(await DeliverySteps({ detail: (await getOrderDetail(order.number))!, role: 'manager', told, now: new Date() }))
    expect(await steps(true)).toContain('The order is marked as being returned to us again.')
    // A correction is offered only when there is something to correct ("Order delivered" can be switched off).
    expect(await steps(true)).toContain('Notify the customer')
    expect(await steps(false)).not.toContain('Notify the customer')
    expect(await steps(false)).toContain('No message is sent to the customer.')
    expect(await undoDelivered(arjun, { number: order.number, reason: 'Wrong order', tell: 'on' })).toMatchObject({ ok: true, message: expect.stringContaining(`Order ${order.number} is being returned to us again.`) })
    const [correction] = await sent(order.email, 'delivery-corrected')
    expect(correction).toMatchObject({
      subject: `A correction about your order ${order.number}`,
      body: expect.stringContaining('had been delivered was incorrect. Your parcel is being returned to us, and we will contact you to arrange another delivery or, if you have paid, a full refund.'),
    })
    expect(correction!.body).not.toContain('Track your order')
    expect([(await orderOf(order.number)).status, (await parcelOf(order.id)).state]).toEqual(['shipped', 'coming_back'])
    // The courier tries again after all: from then on it is on its way to the customer.
    await recordAttempt(neha, { number: order.number, reason: 'no_one', next: 'again' })
    await addTrackingEvent(neha, { number: order.number, kind: 'in_transit', place: 'Pune hub' })
    expect(await removeLatest(order)).toMatchObject({ ok: true })
    expect((await parcelOf(order.id)).state).toBe('with_courier')
    expect(await removeLatest(order)).toMatchObject({ ok: true })
    expect((await parcelOf(order.id)).state).toBe('coming_back')
  })

  it('says, once there is an update, that an attempt made before it only joins the tracking', async () => {
    const order = await onItsWay([{ id: (await shirt('M')).id }])
    const dialogs = async () => wordsOf(await DeliverySteps({ detail: (await getOrderDetail(order.number))!, role: 'assistant', told: false, now: new Date() }))
    const told = 'The attempt and its reason appear in the customer’s order tracking. A message is queued for the customer.'
    expect(await dialogs()).toContain(`${told}\n`)
    await addTrackingEvent(await actor('assistant'), { number: order.number, kind: 'in_transit', place: 'Pune hub' })
    expect(await dialogs()).toContain(`${told} If the attempt was made before the latest update and the courier will try again, the status and the delivery date do not change and no message is sent.\n`)
  })

  it('puts back the delivery date the update moved, unless it has been changed since', async () => {
    const order = await onItsWay([{ id: (await shirt('M')).id }])
    const neha = await actor('assistant')
    const first = (await orderOf(order.number)).estimatedDelivery
    const due = async () => (await orderOf(order.number)).estimatedDelivery
    await recordAttempt(neha, { number: order.number, reason: 'no_one', next: 'again', arrives: inDays(8) })
    await addTrackingEvent(neha, { number: order.number, kind: 'in_transit', place: 'Pune hub', arrives: inDays(10) })
    expect(await due()).toBe(inDays(10))
    expect(await removeLatest(order)).toMatchObject({ ok: true, message: expect.stringMatching(/ The delivery date is \w+day \d+ \w+ again\.$/) })
    expect(await due()).toBe(inDays(8))
    expect(await removeLatest(order)).toMatchObject({ ok: true })
    expect(await due()).toBe(first)
    expect((await listActions({ entity: 'order', entityId: order.number }))[0]).toMatchObject({ action: 'order.tracking_removed', detail: { arrives: first } })
    // An update that moved no date moves none back.
    await addTrackingEvent(neha, { number: order.number, kind: 'in_transit', place: 'Pune hub' })
    expect((await removeLatest(order)).message).not.toContain('delivery date')

    // Given a third date meanwhile, the order keeps it.
    await recordAttempt(neha, { number: order.number, reason: 'no_one', next: 'again', arrives: inDays(8) })
    await markReturnedToUs(neha, { number: order.number })
    expect(await correctOrder(await actor('manager'), await details(order.number, { arrives: inDays(9) }))).toMatchObject({ ok: true })
    expect(await removeLatest(order)).toMatchObject({ ok: true })
    expect(await removeLatest(order)).toMatchObject({ ok: true })
    expect(await due()).toBe(inDays(9))
  })

  it('never sends an order on hold on its way: Returned to us stays until it is released', async () => {
    const order = await onItsWay([{ id: (await shirt('M')).id }])
    const neha = await actor('assistant')
    await markReturnedToUs(neha, { number: order.number })
    expect(await holdOrder(neha, { number: order.number, reason: 'Customer is confirming the address' })).toMatchObject({ ok: true })
    expect(await removeLatest(order)).toEqual({ ok: false, message: `Order ${order.number} is on hold (Customer is confirming the address). Release it first.` })
    expect([(await orderOf(order.number)).status, (await parcelOf(order.id)).state]).toEqual(['packed', 'back'])
    await releaseHold(neha, { number: order.number })
    expect(await removeLatest(order)).toMatchObject({ ok: true })
    expect([(await orderOf(order.number)).status, (await parcelOf(order.id)).state]).toEqual(['shipped', 'with_courier'])
  })

  it('undoes Delivered whatever was refunded before the delivery, and not once a refund follows it', async () => {
    const m = await shirt('M')
    const order = await place([{ id: m.id, quantity: 2 }])
    const arjun = await actor('manager')
    const line = (await linesOf(order.id))[0]!
    expect(await cancelItem(arjun, { number: order.number, line: line.id, quantity: '1', reason: 'customer', restock: 'on' })).toMatchObject({ ok: true })
    expect(await refundsOf(order.id)).toHaveLength(1)
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    expect(await undoDelivered(arjun, { number: order.number, reason: 'Wrong order' })).toMatchObject({ ok: true })
    expect((await orderOf(order.number)).status).toBe('shipped')
    await deliver(order.number)
    expect(await issueRefund(arjun, { number: order.number, amount: '100', reason: 'goodwill', method: 'original' })).toMatchObject({ ok: true })
    expect(await undoDelivered(arjun, { number: order.number, reason: 'Wrong order' })).toEqual({
      ok: false,
      message: `A refund has been recorded on order ${order.number} since it was marked as delivered, so its delivery cannot be undone.`,
    })
  })
})
