import { execSync } from 'node:child_process'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar } from './setup'
import { actor, deliver, nextAwb, packAndShip, place, variant, type Placed } from './office-orders'
import { PaymentFact } from '@/app/(shop)/account/orders/[number]/PaymentFact'
import { formatDayMonth } from '@/lib/dates'
import { formatINR } from '@/lib/money'
import { cancelledRefund, orderMoney } from '@/lib/order-payment'
import { cancelItem } from '@/server/admin/order-changes'
import { cancelOrder } from '@/server/admin/orders'
import { issueRefund, payRefund } from '@/server/admin/refunds'
import { db } from '@/server/db/client'
import { orderLines, payments, rateLimitHits, refunds } from '@/server/db/schema'
import { applyPaymentOutcome, getOrderForViewer } from '@/server/orders'
import { getSettings } from '@/server/site'

/*
 * What the customer reads of an order's money on its page, against a real database: what was really
 * paid, whatever the order comes to since, and each refund, from the day it is due.
 */

let window: string

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
  window = (await getSettings()).policies.promises.refundWindow
}, 180_000)
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

const poplin = async () => (await variant('the-poplin-shirt', 'White', 'M')).id
const today = () => formatDayMonth(new Date())
const viewOf = async (order: Placed) => (await asBrowser(order.browser, () => getOrderForViewer(order.number)))!

/** The Payment entry of the order's page as its customer opens it now: its sentences, in plain words. */
async function payment(order: Placed): Promise<string[]> {
  const html = renderToStaticMarkup(createElement(PaymentFact, { order: await viewOf(order), refundWindow: window }))
  return html
    .split(/<span[^>]*class="[^"]*factNote[^"]*"[^>]*>/)
    .map((part) => part.replace(/<[^>]+>/g, '').trim())
}

/** What the page of a cancelled order says first. */
const cancelled = async (order: Placed) => cancelledRefund(orderMoney(await viewOf(order), window), window)

describe('the payment on the customer’s order page', () => {
  it('stays what was paid after an item is cancelled, with the refund to come and then the day it was made', async () => {
    const order = await place([{ id: await poplin(), quantity: 2 }])
    const paid = `Paid ${formatINR(order.total)} by card`
    expect(await payment(order)).toEqual([paid, 'Card ending 1111'])

    const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id))
    const arjun = await actor('manager')
    expect(await cancelItem(arjun, { number: order.number, line: line!.id, quantity: '1', reason: 'customer', restock: 'on' })).toMatchObject({ ok: true })
    const [refund] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    const back = formatINR(refund!.amount)
    expect(await payment(order)).toEqual([paid, 'Card ending 1111', `We will refund ${back} for the cancelled part of your order to your card ending 1111 within ${window}.`])

    expect(await payRefund(arjun, { refundId: refund!.id, method: 'original' })).toMatchObject({ ok: true })
    expect(await payment(order)).toEqual([paid, 'Card ending 1111', `${back} refunded for the cancelled part of your order to your card ending 1111 on ${today()}.`])
  })

  it('of a cancelled order says its payment will be refunded, then that it has been', async () => {
    const order = await place([{ id: await poplin() }])
    const arjun = await actor('manager')
    expect(await cancelOrder(arjun, { number: order.number, reason: 'customer' })).toMatchObject({ ok: true })
    expect(await cancelled(order)).toBe(`Any payment made will be refunded to your original payment method within ${window}.`)
    const [refund] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    expect(await payRefund(arjun, { refundId: refund!.id, method: 'original' })).toMatchObject({ ok: true })
    expect(await cancelled(order)).toBe('Your payment has been refunded in full.')
    expect(await payment(order)).toEqual([`Paid ${formatINR(order.total)} by card`, 'Card ending 1111', `${formatINR(order.total)} refunded to your card ending 1111 on ${today()}.`])
  })

  it('names a second payment taken for the same order, and its refund', async () => {
    const order = await place([{ id: await poplin() }])
    const [second] = await db
      .insert(payments)
      .values({ orderId: order.id, provider: 'test', method: 'upi', amount: order.total, status: 'cancelled', upiId: 'meera@okicici', events: [{ at: new Date().toISOString(), type: 'created' }] })
      .returning()
    await applyPaymentOutcome(second!.id, { kind: 'captured' })
    const own = [`Paid ${formatINR(order.total)} by card`, 'Card ending 1111']
    expect(await payment(order)).toEqual([...own, `We also received ${formatINR(order.total)} for this order, which will be refunded in full.`])
    expect(await issueRefund(await actor('manager'), { number: order.number, paymentId: second!.id, amount: String(order.total / 100), reason: 'duplicate_payment', method: 'original' })).toMatchObject({ ok: true })
    expect(await payment(order)).toEqual([
      ...own,
      `We also received ${formatINR(order.total)} for this order.`,
      `${formatINR(order.total)} refunded to the UPI account you paid from (meera@okicici) on ${today()}.`,
    ])
  })

  it('is what the courier collected, once cash on delivery is paid', async () => {
    const order = await place([{ id: await poplin() }], { method: 'cod' })
    expect((await payment(order))[0]).toBe(`Pay ${formatINR(order.total)} in cash on delivery`)
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    expect((await payment(order))[0]).toBe(`Paid ${formatINR(order.total)} in cash on delivery`)
  })
})
