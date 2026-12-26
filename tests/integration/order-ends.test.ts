import { execSync } from 'node:child_process'
import { eq, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readPage } from './customer-pages'
import { actor, checkOut, deliver, nextAwb, packAndShip, place, setStock, stockOf, variant, type Placed } from './office-orders'
import { asBrowser, jar } from './setup'
import AccountOrderPage from '@/app/(shop)/account/orders/[number]/page'
import OrderPage from '@/app/(shop)/order/[number]/page'
import { formatDate, formatWeekdayDate } from '@/lib/dates'
import { cancelOrder } from '@/server/admin/orders'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { orders, rateLimitHits, shipments, users } from '@/server/db/schema'
import { applyPaymentOutcome, expireStaleOrders, getOrderForViewer, placeOrder } from '@/server/orders'
import { returnsCloseOn } from '@/server/returns'
import { signInAs } from '@/server/session'
import { trackOrder } from '@/server/track'

/*
 * What the pages of an order say once there is nothing more to do with it: Track an order, its confirmation and its page
 * in the account. One is delivered, and its time for returns has gone; one is cancelled; one was never paid for, because
 * its customer let the time pass or placed another in its place.
 */

// The pages are drawn without a request, which they would wait for.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }) }))

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
}, 180_000)
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

/** Opens an account with an order's mobile number and signs in to it in the browser it was placed in: the order joins it. */
async function openAccount({ mobile, email, browser }: Placed) {
  const [user] = await db.insert(users).values({ mobile, email }).returning()
  await asBrowser(browser, () => signInAs(user!.id))
}

const poplin = async () => (await variant('the-poplin-shirt', 'White', 'M')).id
/** What each of the three says. */
async function pages(order: Placed) {
  const found = await asBrowser(order.browser, () => trackOrder(order.number, order.mobile))
  if (!found.ok) throw new Error(found.message)
  return { tracked: found.order, order: await readPage(order, OrderPage), account: await readPage(order, AccountOrderPage) }
}
const PROMISE = /free returns (and exchanges )?(within 15 days|until)/i
const NOT_CHARGED = 'You have not been charged. If your bank shows a deduction, it will be reversed within 5 to 7 working days.'

describe('a delivered order', () => {
  it('invites a return for as long as one can be asked for, and then says when that ended', async () => {
    const order = await place([{ id: await poplin() }])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    const view = async () => (await asBrowser(order.browser, () => getOrderForViewer(order.number)))!
    const open = await pages(order)
    expect(open.tracked.noMoreReturns).toBeNull()
    expect(open.order).toMatch(PROMISE)
    expect(open.account).toContain(`until ${formatWeekdayDate(returnsCloseOn(await view())!)}`)

    // Forty days on.
    await db
      .update(shipments)
      .set({ events: sql`(select jsonb_agg(jsonb_set(e, '{at}', to_jsonb((e->>'at')::timestamptz - interval '40 days')) order by nr) from jsonb_array_elements(${shipments.events}) with ordinality as t(e, nr))` })
      .where(eq(shipments.orderId, order.id))
    const over = `The return window closed on ${formatDate(returnsCloseOn(await view())!)}. If an item has a manufacturing defect, please contact customer care.`
    const closed = await pages(order)
    expect(closed.tracked.noMoreReturns).toBe(over)
    for (const says of [closed.order, closed.account]) {
      expect(says).toContain(over)
      expect(says).not.toMatch(PROMISE)
    }
  })
})

describe('a cancelled order', () => {
  it('leads on to the shop: its items have left the bag', async () => {
    const order = await place([{ id: await poplin() }], { method: 'cod' })
    await openAccount(order)
    expect(await cancelOrder(await actor('manager'), { number: order.number, reason: 'customer' })).toMatchObject({ ok: true })
    const says = await pages(order)
    expect(says.order).toContain(`Order ${order.number} has been cancelled. You have not been charged.`)
    expect(says.order).toContain('Continue shopping')
    expect(says.order).not.toContain('Go to your bag')
    expect(says.account).toContain('This order has been cancelled. You have not been charged.')
    expect(says.account).not.toContain('View your new order')
  })
})

describe('an order that was never paid for', () => {
  it('says that its time to pay passed, and that nothing was charged', async () => {
    const order = await checkOut([{ id: await poplin() }])
    await openAccount(order)
    await db.update(orders).set({ paymentDueBy: new Date(Date.now() - 60_000) }).where(eq(orders.id, order.id))
    expect(await expireStaleOrders()).toBeGreaterThan(0)
    const says = await pages(order)
    expect(says.order).toContain('Your payment session has expired. You have not been charged')
    expect(says.order).toContain('Go to your bag')
    expect(says.account).toContain(`The payment session for this order expired, so it was cancelled. ${NOT_CHARGED} If you have any questions, please contact customer care.`)
    expect(says.account).not.toMatch(/Any payment made|View your new order/)
    expect(says.tracked.refund).toBe(NOT_CHARGED)

    // The bank had taken it after all, too late: it goes back.
    await applyPaymentOutcome(order.paymentId, { kind: 'captured', cardLast4: '1111' })
    expect((await pages(order)).account).toContain('The payment session for this order expired, so it was cancelled. Your payment will be refunded to your original payment method within 5 to 7 working days.')
  })

  it('leads to the order placed in its place', async () => {
    const id = await poplin()
    const first = await checkOut([{ id }])
    await openAccount(first)
    await applyPaymentOutcome(first.paymentId, { kind: 'failed', reason: 'Declined by the bank' })
    await setStock(id, (await stockOf(id)) + 2)
    const again = await asBrowser(first.browser, async () => {
      await addToBag(id, 1)
      const [{ shippingAddress }] = (await db.select().from(orders).where(eq(orders.id, first.id))) as [typeof orders.$inferSelect]
      const { fullName, pin, line1, line2, city, stateCode } = shippingAddress
      return placeOrder({
        mobile: first.mobile, email: first.email, whatsappUpdates: false, newsletter: false,
        address: { fullName, pin, line1, line2: line2 ?? '', landmark: '', city, stateCode }, billingSame: true, deliveryMethod: 'standard', payment: { method: 'cod' },
      })
    })
    if (!again.ok) throw new Error(again.message)

    const says = await pages(first)
    expect(says.order).toContain('You have placed a new order, so this one has been cancelled. You have not been charged for it.')
    expect(says.order).toContain('View your new order')
    expect(says.account).toContain(`You placed a new order, so this one was cancelled. ${NOT_CHARGED}`)
    expect(says.account).toContain('View your new order')
    expect(says.tracked.refund).toBe(NOT_CHARGED)
  })
})

describe('the confirmation of an order placed as a guest', () => {
  const INVITED = 'to view this order at any time'

  it('invites its customer to create an account, unless somebody is signed in to one', async () => {
    expect(await readPage(await place([{ id: await poplin() }]), OrderPage)).toContain(INVITED)
    // Begun as a guest for somebody else, and paid for once its buyer had signed in: it does not join their account.
    const present = await checkOut([{ id: await poplin() }])
    const [buyer] = await db.insert(users).values({ mobile: '+919845098477', email: 'buys.presents@example.in' }).returning()
    await asBrowser(present.browser, () => signInAs(buyer!.id))
    await applyPaymentOutcome(present.paymentId, { kind: 'captured', cardLast4: '1111', detail: 'Test card' })
    const page = await readPage(present, OrderPage)
    expect(page).toContain(present.number)
    expect(page).not.toContain(INVITED)
  })
})
