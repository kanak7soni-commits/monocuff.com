import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { createElement, type ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { actor, contact, deliver, nextAwb, orderOf, packAndShip, place, sent, setStock, stockOf, variant } from './office-orders'
import { wordsOf } from './page-words'
import { PaymentSection } from '@/app/(admin)/admin/(office)/orders/[number]/parts'
import { DeliverySteps, OrderActions } from '@/app/(admin)/admin/(office)/orders/[number]/steps'
import InvoicePage from '@/app/(print)/invoice/[number]/page'
import OrderPage from '@/app/(shop)/account/orders/[number]/page'
import { NEW_DISCOUNT } from '@/lib/admin-discounts'
import { istDateTimeValue } from '@/lib/admin-orders'
import type { PoliciesSettings } from '@/lib/site/settings'
import { policiesFromForm, policiesToForm } from '@/lib/site/settings-forms'
import { cashWithCouriers } from '@/server/admin/courier-money'
import { addDiscount } from '@/server/admin/discounts'
import { createOrder } from '@/server/admin/new-order'
import { cancelItem } from '@/server/admin/order-changes'
import { exportOrders } from '@/server/admin/order-export'
import { addTrackingEvent, cancelOrder, getOrderDetail, markDelivered } from '@/server/admin/orders'
import { undoDelivered } from '@/server/admin/order-parcels'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import { cancelTrackedOrder } from '@/server/cancel-online'
import { db } from '@/server/db/client'
import { discounts, orderLines, payments, products, rateLimitHits, refunds, users } from '@/server/db/schema'
import { signInAs } from '@/server/session'
import { trackOrder } from '@/server/track'

/*
 * An order of ₹0 that is not a replacement: staff take one with a discount that covers all of it, or a cash on
 * delivery order keeps only the item an offer made free. Nothing is charged, collected at the door, refunded or
 * expected from the courier, and every page, paper and message says so.
 */

// The pages are drawn without a request, which they would wait for.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }) }))

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  const { published, info } = await readDocument('settings.policies')
  const value = policiesFromForm(policiesToForm({ ...(published as PoliciesSettings), customerCancelOn: true, codFee: 0 }))
  expect(await saveDocument(await actor('owner'), 'settings.policies', value, info.version, { publish: true })).toMatchObject({ ok: true })
}, 180_000)
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
  await db.update(discounts).set({ active: false })
})

interface Order {
  number: string
  id: string
  email: string
  /** As the customer types it into Track an order. */
  typed: string
  browser: Browser
}

/** Opens an account with this mobile number and signs in to it in the customer's browser: their orders join it. */
async function openAccount({ mobile, email, browser }: { mobile: string; email: string; browser: Browser }) {
  const [user] = await db.insert(users).values({ mobile, email }).returning()
  await asBrowser(browser, () => signInAs(user!.id))
}

/** One of an order's pages, as its customer reads it. */
async function page({ number, browser }: Pick<Order, 'number' | 'browser'>, Page: (props: { params: Promise<{ number: string }> }) => ReactNode | Promise<ReactNode>) {
  return asBrowser(browser, async () => {
    let failed: unknown
    const { prelude } = await prerender(createElement(Page, { params: Promise.resolve({ number }) }), { onError: (error) => void (failed ??= error) })
    const html = await new Response(prelude).text()
    if (failed) throw failed
    return html
      .replace(/<(script|style)[^>]*>.*?<\/\1>/gs, '')
      .replace(/<!--.*?-->/gs, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
  })
}

/** The order's page in the office, as a manager reads its steps, with the words of their dialogs, and its payments. */
async function office(number: string) {
  const detail = (await getOrderDetail(number))!
  const props = { detail, role: 'manager' as const, now: new Date() }
  return [await OrderActions(props), await DeliverySteps(props), await PaymentSection(props)].map(wordsOf).join('')
}

const tracked = async (order: Order) => {
  const found = await trackOrder(order.number, order.typed)
  if (!found.ok) throw new Error(found.message)
  return found.order
}

const paymentsOf = (order: Order) => db.select().from(payments).where(eq(payments.orderId, order.id))
const refundsOf = (order: Order) => db.select().from(refunds).where(eq(refunds.orderId, order.id))

/** The one message of a kind about an order. */
async function told(order: Order, template: string): Promise<string> {
  const messages = await sent(order.email, template)
  expect(messages).toHaveLength(1)
  return messages[0]!.body.replace(/\s+/g, ' ')
}

async function dispatch(order: Order) {
  await packAndShip(order.number, nextAwb())
  const neha = await actor('assistant')
  expect(await addTrackingEvent(neha, { number: order.number, kind: 'out_for_delivery', at: istDateTimeValue(new Date()) })).toMatchObject({ ok: true })
}

/** Nothing of the order is money the courier holds, or that the customer paid. */
async function nothingCollected(order: Order) {
  expect((await cashWithCouriers()).flatMap((c) => c.orders.map((o) => o.number))).not.toContain(order.number)
  expect((await paymentsOf(order)).reduce((sum, p) => sum + (p.status === 'captured' ? p.amount : 0), 0)).toBe(0)
  expect(await office(order.number)).toMatch(/Paid\n₹0\nRefunded\n₹0\nAvailable to refund\n₹0\nOrder total\n₹0\n/)
}

describe('an order staff take with a discount that covers all of it', () => {
  /** A customer with an account telephones; the order is one Poplin Shirt in White, size M. */
  async function take(choices: Record<string, unknown>): Promise<Order> {
    const who = contact()
    const browser = newBrowser()
    await openAccount({ ...who, browser })
    const [shirt] = [await variant('the-poplin-shirt', 'White', 'M')]
    await setStock(shirt.id, 5)
    const [{ price }] = (await db.select({ price: products.price }).from(products).where(eq(products.slug, 'the-poplin-shirt'))) as [{ price: number }]
    const made = await createOrder(await actor('manager'), {
      id: randomUUID(),
      source: 'phone',
      lines: [{ variantId: shirt.id, quantity: 1 }],
      mobile: who.mobile,
      email: who.email,
      fullName: 'Meera Iyer',
      address: { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' },
      waiveFees: true,
      amountOff: String(price / 100),
      discountReason: 'Goodwill',
      expectedTotal: 0,
      ...choices,
    })
    if (!made.ok) throw new Error(JSON.stringify(made))
    return { number: made.number!, id: (await orderOf(made.number!)).id, email: who.email, typed: who.typed, browser }
  }

  it.each([
    ['cash on delivery', { payment: 'cod' }],
    ['UPI', { payment: 'upi', reference: 'UTR112233' }],
    ['cash', { payment: 'cash' }],
  ])('is free of charge from the order to its delivery, taken as %s', async (_, payment) => {
    const order = await take(payment)
    expect(await orderOf(order.number)).toMatchObject({ status: 'confirmed', total: 0, deliveryFee: 0, codFee: 0, paymentMethod: null, paymentStatus: 'paid' })
    expect(await paymentsOf(order)).toEqual([])
    const confirmed = await told(order, 'order-confirmed')
    expect(confirmed).toContain('The total is ₹0, with free delivery. We will send your tracking number')
    expect(confirmed).not.toMatch(/in cash|cash on delivery/i)
    const own = await page(order, OrderPage)
    expect(own).toMatch(/ Total Free Delivery and payment .* Payment Free of charge /)
    expect(own).toContain('All items in this order will be cancelled. You have not been charged.')
    expect(await tracked(order)).toMatchObject({ cancel: 'You have not been charged.', refund: null })
    const words = await office(order.number)
    expect(words).toContain('This order is free of charge, so no payment is due.')
    expect(words).toContain('No payment was taken, so no refund is due.')

    await dispatch(order)
    // Delivered today: the message with the code asks for no cash.
    expect(await told(order, 'out-for-delivery')).not.toMatch(/₹|cash/)
    expect(await page(order, InvoicePage)).toMatch(/Amount in words Rupees zero only No payment is due\. .* Total ₹0\.00 /)
    expect(await office(order.number)).toContain('Mark as delivered\nDelivered at')
    expect(await office(order.number)).not.toMatch(/Payment collected|Amount collected/)
    const delivered = await markDelivered(await actor('assistant'), { number: order.number, at: istDateTimeValue(new Date()) })
    expect(delivered).toMatchObject({ ok: true, message: expect.stringMatching(/^Order SF-\d+ marked as delivered\. /) })
    await nothingCollected(order)
    expect(await page(order, OrderPage)).toMatch(/ Payment Free of charge /)
    expect(await page(order, InvoicePage)).toContain(' No payment is due. ')
    expect(await exportOrders({ q: order.number })).toMatchObject([{ number: order.number, total: 0, paymentMethod: 'Free of charge', refunded: 0 }])
  })

  it('sold at a stall has a receipt that names no way of paying', async () => {
    const order = await take({ source: 'stall', handedOver: true, address: {}, payment: 'cash' })
    expect(await paymentsOf(order)).toEqual([])
    const receipt = await told(order, 'stall-receipt')
    expect(receipt).toContain(`Thank you for shopping with Stitchford, Meera. Your order number is ${order.number}, and we have received ₹0. If an item does not fit`)
    expect(await page(order, OrderPage)).toMatch(/ Payment Free of charge /)
    expect(await page(order, InvoicePage)).toContain(' No payment is due. ')
    await nothingCollected(order)
  })

  it('is cancelled with nothing promised, by staff or by its customer in Track an order', async () => {
    const byStaff = await take({ payment: 'cod' })
    const left = await stockOf((await variant('the-poplin-shirt', 'White', 'M')).id)
    expect(await cancelOrder(await actor('manager'), { number: byStaff.number, reason: 'customer' })).toMatchObject({ ok: true, refund: 0, restocked: 1, message: expect.not.stringMatching(/refund/i) })
    expect(await stockOf((await variant('the-poplin-shirt', 'White', 'M')).id)).toBe(left + 1)
    const online = await take({ payment: 'upi', reference: 'UTR112244' })
    expect(await cancelTrackedOrder(online.number, online.typed)).toMatchObject({ ok: true, order: { status: 'cancelled', refund: 'You have not been charged.' } })
    for (const order of [byStaff, online]) {
      expect(await refundsOf(order)).toEqual([])
      expect(await told(order, 'order-cancelled')).toMatch(new RegExp(`^Your Stitchford order ${order.number} has been cancelled at your request\\. You have not been charged\\. `))
      expect(await page(order, OrderPage)).toContain('This order has been cancelled. You have not been charged.')
      expect(await tracked(order)).toMatchObject({ cancel: null, refund: 'You have not been charged.' })
    }
  })
})

describe('a cash on delivery order of which only the item an offer made free is left', () => {
  it('leaves nothing to collect: not at the door, on the invoice, with the courier, or once Delivered is undone', async () => {
    const [poplin, linen] = [await variant('the-poplin-shirt', 'White', 'M'), await variant('the-linen-shirt', 'White', 'M')]
    const [shirt] = await db.select({ id: products.id, price: products.price }).from(products).where(eq(products.slug, 'the-poplin-shirt'))
    const offer = { ...NEW_DISCOUNT, kind: 'offer' as const, code: '', type: 'amount' as const, amount: String(shirt!.price / 100), minimumGoods: '1500', covers: 'products' as const, productIds: [shirt!.id] }
    expect(await addDiscount(await actor('manager'), offer)).toMatchObject({ ok: true })
    const placed = await place([{ id: poplin.id }, { id: linen.id }], { method: 'cod' })
    await openAccount(placed)
    const order: Order = { ...placed, typed: placed.mobile.replace('+91', '') }
    const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id))
    expect(lines.map((l) => l.unitPrice - l.discount).sort((a, b) => a - b)).toEqual([0, placed.total])

    const cancelled = await cancelItem(await actor('manager'), { number: order.number, line: lines.find((l) => l.variantId === linen.id)!.id, quantity: '1', reason: 'customer', restock: 'on' })
    expect(cancelled).toMatchObject({ ok: true, message: expect.stringContaining('1 item cancelled and returned to stock. Nothing is left to collect on delivery.') })
    expect(await orderOf(order.number)).toMatchObject({ total: 0, paymentMethod: 'cod', paymentStatus: 'cash_on_delivery' })
    expect(await told(order, 'order-items-changed')).toContain('We have cancelled the Linen Shirt in White, size M at your request. The new total is ₹0. ')
    expect(await page(order, OrderPage)).toMatch(/ Payment Free of charge /)

    await dispatch(order)
    expect(await told(order, 'out-for-delivery')).not.toMatch(/₹|cash/)
    expect(await page(order, InvoicePage)).toContain(' No payment is due. ')
    expect(await office(order.number)).not.toMatch(/Payment collected|Amount collected/)
    for (const again of [false, true]) {
      if (again) {
        // Marked by mistake: nothing is waiting to be collected again.
        expect(await office(order.number)).toContain('The order is marked as on its way again. This can be done')
        expect(await undoDelivered(await actor('manager'), { number: order.number, reason: 'Marked by mistake' })).toMatchObject({ ok: true })
      }
      await deliver(order.number)
      expect(await paymentsOf(order)).toMatchObject([{ method: 'cod', status: 'captured', amount: 0, collectedAs: null, events: [{ type: 'created' }, { type: 'captured', detail: 'Nothing was due on delivery.' }] }])
      await nothingCollected(order)
      expect(await page(order, OrderPage)).toMatch(/ Payment Free of charge /)
      expect(await page(order, InvoicePage)).toContain(' No payment is due. ')
    }
  })
})
