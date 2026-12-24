import { execFileSync } from 'node:child_process'
import { and, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { saveSettingsAction } from '@/app/actions/admin/site/settings'
import { policiesToForm } from '@/lib/site/settings-forms'
import { listActions } from '@/server/admin/audit'
import { signInStaff } from '@/server/admin/auth'
import { holdOrder } from '@/server/admin/order-changes'
import { getOrderDetail, markPacked } from '@/server/admin/orders'
import { saveOfficeAddress } from '@/server/admin/office-notices'
import { issueRefund, payRefund } from '@/server/admin/refunds'
import { readDocument } from '@/server/admin/site/documents'
import { cancelOwnOrder, cancelTrackedOrder } from '@/server/cancel-online'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { orders, outbox, products, rateLimitHits, staff, variants } from '@/server/db/schema'
import { applyPaymentOutcome, placeOrder } from '@/server/orders'
import { getPage } from '@/server/site'
import { loadStartingContent } from '@/server/site/load'
import { NOT_FOUND_MESSAGE, trackOrder } from '@/server/track'

/*
 * Customers cancelling their own orders, against a real database: only while Settings, Policies allows
 * it, only until the order is packed, and only the order's own customer; the same steps as the office.
 */

let office: Browser
let owner: { id: string; role: 'owner' }
let size: number

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  office = newBrowser()
  const signed = await asBrowser(office, () => signInStaff('priya@stitchford.com', 'stitchford-office-2026'))
  if (!signed.ok) throw new Error('could not sign in the owner')
  const [priya] = await db.select({ id: staff.id }).from(staff).where(eq(staff.email, 'priya@stitchford.com'))
  owner = { id: priya!.id, role: 'owner' }
  const [oxford] = await db.select({ id: variants.id }).from(variants).innerJoin(products, eq(products.id, variants.productId)).where(and(eq(products.slug, 'the-oxford-shirt'), eq(variants.size, 'M'))).limit(1)
  size = oxford!.id
}, 180_000)

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
  await loadStartingContent(db, { reset: true })
})

async function allow() {
  const { info, value } = await readDocument('settings.policies')
  const form = new FormData()
  for (const [name, field] of Object.entries({ ...policiesToForm({ ...value, customerCancelOn: true }), group: 'policies', version: String(info.version) })) form.set(name, field)
  expect(await asBrowser(office, () => saveSettingsAction(null, form))).toMatchObject({ ok: true })
}

const stock = async () => (await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, size)))[0]!.stock
const status = async (number: string) => (await db.select({ status: orders.status }).from(orders).where(eq(orders.number, number)))[0]!.status

let customers = 0
async function place(how: 'card' | 'cod' = 'cod') {
  const tail = String(30_000 + ++customers)
  const typed = `98002 ${tail}`
  const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }
  const browser = newBrowser()
  const number = await asBrowser(browser, async () => {
    expect(await addToBag(size, 1)).toMatchObject({ ok: true })
    const placed = await placeOrder({ mobile: typed, email: `cancels.${tail}@example.in`, whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment: { method: how } })
    if (!placed.ok) throw new Error(placed.message)
    if (how === 'card') await applyPaymentOutcome(placed.paymentId!, { kind: 'captured', cardLast4: '1111', detail: 'Test card' })
    return placed.orderNumber
  })
  return { number, typed, email: `cancels.${tail}@example.in`, browser }
}

describe('Cancelling an order online', () => {
  it('is off to start with: nothing is offered, a request is refused, and the FAQs send customers to customer care', async () => {
    const order = await place()
    expect(await trackOrder(order.number, order.typed)).toMatchObject({ ok: true, order: { cancel: null, cancelNote: expect.stringContaining('please contact customer care before it is dispatched') } })
    expect(await asBrowser(order.browser, () => cancelOwnOrder(order.number))).toMatchObject({ ok: false })
    expect(await cancelTrackedOrder(order.number, order.typed)).toMatchObject({ ok: false })
    expect(await status(order.number)).toBe('confirmed')
    expect(JSON.stringify(await getPage('/help/faqs'))).toContain('please call or message customer care')
    expect(JSON.stringify(await getPage('/help/faqs'))).not.toContain('Track an order](/track). After that')
  })

  it('returns the items, records the refund due and tells the customer, as the office does, by the customer', async () => {
    await allow()
    for (const href of ['/help/faqs', '/legal/terms'] as const) expect(JSON.stringify(await getPage(href)), href).toContain('You can cancel an order online until it is packed')
    const before = await stock()
    const order = await place('card')
    expect(await stock()).toBe(before - 1)
    expect(await trackOrder(order.number, order.typed)).toMatchObject({ ok: true, order: { cancel: expect.stringContaining('We will refund the full amount you paid') } })
    expect(await asBrowser(order.browser, () => cancelOwnOrder(order.number))).toMatchObject({ ok: true })
    expect(await status(order.number)).toBe('cancelled')
    expect(await stock()).toBe(before)
    const [entry] = await listActions({ entity: 'order', entityId: order.number })
    expect(entry).toMatchObject({ action: 'order.cancelled', staff: { id: null, name: 'the customer' } })
    const detail = (await getOrderDetail(order.number))!
    expect(detail.refunds).toMatchObject([{ amount: detail.order.total, status: 'pending', staffName: 'the customer' }])
    expect(await db.select().from(outbox).where(and(eq(outbox.recipient, order.email), eq(outbox.template, 'order-cancelled')))).toHaveLength(1)
    // Track an order says what becomes of the payment, and that it has gone back once it has. It names no amount.
    expect(await trackOrder(order.number, order.typed)).toMatchObject({ ok: true, order: { refund: 'Your payment will be refunded to your original payment method within 5 to 7 working days.' } })
    expect(await payRefund(owner, { refundId: detail.refunds[0]!.id, method: 'original' })).toMatchObject({ ok: true })
    expect(await trackOrder(order.number, order.typed)).toMatchObject({ ok: true, order: { refund: 'Your payment has been refunded in full.' } })
    expect(await asBrowser(order.browser, () => cancelOwnOrder(order.number))).toEqual({ ok: false, message: 'This order has already been cancelled.' })
  })

  it('of an order refunded in part says in Track an order that the rest will be refunded, without naming an amount', async () => {
    await allow()
    const order = await place('card')
    const { order: placed } = (await getOrderDetail(order.number))!
    const read = async () => {
      const found = await trackOrder(order.number, order.typed)
      if (!found.ok) throw new Error(found.message)
      return found.order
    }
    expect((await read()).cancel).toBe('We will refund the full amount you paid within 5 to 7 working days.')
    // Goodwill for a late delivery: until it is paid, all of the payment is still to go back.
    expect(await issueRefund(owner, { number: order.number, amount: '100', reason: 'goodwill', method: 'original' })).toMatchObject({ ok: true })
    expect((await read()).cancel).toBe('We will refund the remaining amount of your payment within 5 to 7 working days.')
    expect(JSON.stringify(await read())).not.toContain('₹')
    expect(await cancelTrackedOrder(order.number, order.typed)).toMatchObject({ ok: true, order: { status: 'cancelled', cancel: null, refund: 'Your payment will be refunded to your original payment method within 5 to 7 working days.' } })
    const rest = (await getOrderDetail(order.number))!.refunds.filter((refund) => refund.status === 'pending')
    expect(rest).toMatchObject([{ amount: placed.total - 100_00, reason: 'cancelled' }])
    expect(await payRefund(owner, { refundId: rest[0]!.id, method: 'original' })).toMatchObject({ ok: true })
    expect((await read()).refund).toBe('Your payment has been refunded in full.')

    // All of it refunded before the order is cancelled: nothing more is promised, before or after.
    const all = await place('card')
    expect(await issueRefund(owner, { number: all.number, amount: String(placed.total / 100), reason: 'goodwill', method: 'original' })).toMatchObject({ ok: true })
    expect(await trackOrder(all.number, all.typed)).toMatchObject({ ok: true, order: { cancel: 'Your payment has already been refunded in full.' } })
    expect(await cancelTrackedOrder(all.number, all.typed)).toMatchObject({ ok: true, order: { refund: 'Your payment has been refunded in full.' } })
    expect((await getOrderDetail(all.number))!.refunds).toHaveLength(1)
  })

  it('tells the office of the refund due, and of none where nothing was paid', async () => {
    await allow()
    expect(await saveOfficeAddress(owner, { email: 'refunds@stitchford.com', refundDue: 'on' })).toMatchObject({ ok: true })
    const [paid, cash] = [await place('card'), await place('cod')]
    for (const order of [cash, paid]) expect(await asBrowser(order.browser, () => cancelOwnOrder(order.number))).toMatchObject({ ok: true })
    const notices = await db.select().from(outbox).where(eq(outbox.recipient, 'refunds@stitchford.com'))
    expect(notices).toMatchObject([{ template: 'office-refund', subject: `Refund due on order ${paid.number}`, body: expect.stringContaining('The customer cancelled the order.') }])
  })

  it('works in Track an order with the order number and its mobile number, on hold or not', async () => {
    await allow()
    const order = await place()
    expect(await holdOrder(owner, { number: order.number, reason: 'Confirming the address' })).toMatchObject({ ok: true })
    expect(await trackOrder(order.number, order.typed)).toMatchObject({ ok: true, order: { cancel: 'You have not been charged.', cancelNote: null } })
    expect(await cancelTrackedOrder(order.number, '98002 99999')).toMatchObject({ ok: false, message: NOT_FOUND_MESSAGE })
    expect(await status(order.number)).toBe('confirmed')
    expect(await cancelTrackedOrder(order.number, order.typed)).toMatchObject({ ok: true, order: { status: 'cancelled', cancel: null, refund: 'You have not been charged.' } })
    expect(await status(order.number)).toBe('cancelled')
  })

  it('is refused once the order is packed, and for somebody else’s order', async () => {
    await allow()
    const order = await place()
    expect(await asBrowser(newBrowser(), () => cancelOwnOrder(order.number))).toMatchObject({ ok: false, message: expect.stringContaining('could not find') })
    expect(await markPacked(owner, { number: order.number })).toMatchObject({ ok: true })
    // Until it is dispatched, customer care still can.
    expect(await trackOrder(order.number, order.typed)).toMatchObject({ ok: true, order: { cancel: null, cancelNote: expect.stringContaining('please contact customer care') } })
    expect(await asBrowser(order.browser, () => cancelOwnOrder(order.number))).toMatchObject({ ok: false, message: expect.stringContaining('can no longer be cancelled online') })
    expect(await status(order.number)).toBe('packed')
  })

  it('happens once when asked twice at the same moment', async () => {
    await allow()
    const before = await stock()
    const order = await place()
    const both = await Promise.all([asBrowser(order.browser, () => cancelOwnOrder(order.number)), cancelTrackedOrder(order.number, order.typed)])
    expect(both.filter((r) => r.ok)).toHaveLength(1)
    expect(await stock()).toBe(before)
  })
})
