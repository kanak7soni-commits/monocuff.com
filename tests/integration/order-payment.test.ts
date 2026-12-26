import { execSync } from 'node:child_process'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar } from './setup'
import { actor, deliver, nextAwb, orderOf, packAndShip, place, sent, variant, type Placed } from './office-orders'
import { wordsOf } from './page-words'
import { DeliverySteps, ItemSteps, OrderActions } from '@/app/(admin)/admin/(office)/orders/[number]/steps'
import { PaymentFact } from '@/app/(shop)/account/orders/[number]/PaymentFact'
import { formatDayMonth } from '@/lib/dates'
import { formatINR } from '@/lib/money'
import { cancelledRefund, orderMoney } from '@/lib/order-payment'
import type { RefundWindows } from '@/lib/refunds'
import { cancelItem } from '@/server/admin/order-changes'
import { cancelOrder, getOrderDetail } from '@/server/admin/orders'
import { issueRefund, payRefund, recordRefund } from '@/server/admin/refunds'
import { db } from '@/server/db/client'
import { orderLines, payments, rateLimitHits, refunds } from '@/server/db/schema'
import { applyPaymentOutcome, getOrderForViewer } from '@/server/orders'
import { getSettings } from '@/server/site'

/*
 * What the customer reads of an order's money on its page, against a real database: what was really
 * paid, whatever the order comes to since, and each refund, from the day it is due.
 */

let windows: RefundWindows
let window: string

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
  windows = (await getSettings()).policies.promises
  window = windows.refundWindow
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
  const html = renderToStaticMarkup(createElement(PaymentFact, { order: await viewOf(order), windows }))
  return html
    .split(/<span[^>]*class="[^"]*factNote[^"]*"[^>]*>/)
    .map((part) => part.replace(/<[^>]+>/g, '').trim())
}

/** What the page of a cancelled order says first. */
const cancelled = async (order: Placed) => {
  const view = await viewOf(order)
  return cancelledRefund(view, orderMoney(view, windows), windows)
}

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
    expect(await payment(order)).toEqual([paid, 'Card ending 1111', `We will refund ${back} to your card ending 1111 within ${window}, for the cancelled part of your order.`])

    expect(await payRefund(arjun, { refundId: refund!.id, method: 'original' })).toMatchObject({ ok: true })
    expect(await payment(order)).toEqual([paid, 'Card ending 1111', `${back} refunded to your card ending 1111 on ${today()}, for the cancelled part of your order.`])
  })

  it('of a cancelled order says its payment will be refunded, then that it has been', async () => {
    const order = await place([{ id: await poplin() }])
    const arjun = await actor('manager')
    expect(await cancelOrder(arjun, { number: order.number, reason: 'customer' })).toMatchObject({ ok: true })
    expect(await cancelled(order)).toBe(`Your payment will be refunded to your original payment method within ${window}.`)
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

describe('cancelling an order', () => {
  /** The order's steps as a manager reads them, its closed dialogs too. */
  const steps = async (order: Placed) => {
    const detail = (await getOrderDetail(order.number))!
    const page = { detail, role: 'manager' as const, told: false, now: new Date() }
    return `${wordsOf(await OrderActions(page))}${wordsOf(await DeliverySteps(page))}`
  }
  const NOT_TAKEN = 'No payment was taken, so no refund is due.'
  const PAID_BACK = 'The payment has already been refunded in full, so no further refund is due.'

  it('whose payment has been refunded in full does not say that none was taken', async () => {
    const unpaid = await place([{ id: await poplin() }], { method: 'cod' })
    expect(await steps(unpaid)).toContain(NOT_TAKEN)
    const order = await place([{ id: await poplin() }])
    expect(await steps(order)).toContain(`A refund of ${formatINR(order.total)}`)
    expect(await issueRefund(await actor('manager'), { number: order.number, amount: String(order.total / 100), reason: 'other', method: 'original' })).toMatchObject({ ok: true })
    expect(await steps(order)).toContain(PAID_BACK)
    expect(await steps(order)).not.toContain('No payment was taken')
    // Once its parcel is on its way, the same of one that is lost.
    await packAndShip(order.number, nextAwb())
    expect(await steps(order)).toContain(`Cancelling closes the order. ${PAID_BACK}`)
  })

  it('whose payment has been refunded in full tells the customer so, not that nothing was charged', async () => {
    const arjun = await actor('manager')
    const about = async (order: Placed) => (await sent(order.email, 'order-cancelled')).map((m) => m.body)
    const unpaid = await place([{ id: await poplin() }], { method: 'cod' })
    expect(await cancelOrder(arjun, { number: unpaid.number, reason: 'customer' })).toMatchObject({ ok: true })
    expect(await about(unpaid)).toEqual([expect.stringContaining('has been cancelled at your request. You have not been charged.')])

    const order = await place([{ id: await poplin() }])
    expect(await issueRefund(arjun, { number: order.number, amount: String(order.total / 100), reason: 'other', method: 'original' })).toMatchObject({ ok: true })
    expect(await cancelOrder(arjun, { number: order.number, reason: 'customer' })).toMatchObject({ ok: true })
    expect(await about(order)).toEqual([expect.stringContaining(`has been cancelled at your request. Your payment of ${formatINR(order.total)} has been refunded in full.`)])
  })

  it('whose refund the payment provider has not confirmed yet tells staff and the customer of that one', async () => {
    const order = await place([{ id: await poplin() }])
    const arjun = await actor('manager')
    const paid = formatINR(order.total)
    await db.transaction(async (tx) => recordRefund(tx, arjun, await orderOf(order.number), { amount: order.total, reason: 'other', method: 'original', payee: null }))
    expect(await steps(order)).toContain(`A refund of ${paid} is already due, so no further refund is added.`)
    expect(await cancelOrder(arjun, { number: order.number, reason: 'customer' })).toMatchObject({ ok: true, refund: order.total, message: expect.stringContaining(`A refund of ${paid} is due. Pay it under Payment and refunds.`) })
    expect(await db.select().from(refunds).where(eq(refunds.orderId, order.id))).toHaveLength(1)
    const [email] = await sent(order.email, 'order-cancelled')
    expect(email!.body).toContain(`We will refund ${paid} to your card ending 1111 within ${window}`)
    expect(email!.body).not.toContain('You have not been charged')
  })

  it('paid twice, by card and by UPI, names both refunds and the time of each', async () => {
    const order = await place([{ id: await poplin() }])
    const [second] = await db
      .insert(payments)
      .values({ orderId: order.id, provider: 'test', method: 'upi', amount: order.total, status: 'cancelled', upiId: 'meera@okicici', events: [{ at: new Date().toISOString(), type: 'created' }] })
      .returning()
    await applyPaymentOutcome(second!.id, { kind: 'captured' })
    expect(await cancelOrder(await actor('manager'), { number: order.number, reason: 'customer' })).toMatchObject({ ok: true, refund: order.total * 2 })
    const both = `within ${windows.fastRefundWindow} for UPI and within ${window} for cards and net banking`
    const [email] = await sent(order.email, 'order-cancelled')
    expect(email!.body).toContain(`We will refund ${formatINR(order.total * 2)} to your card ending 1111 and the UPI account you paid from (meera@okicici) ${both}, and notify you when the refund has been issued.`)
    expect(await cancelled(order)).toBe(`Your payment will be refunded to your original payment method ${both}.`)
    expect((await payment(order)).slice(-2)).toEqual([
      `We will refund ${formatINR(order.total)} to your card ending 1111 within ${window}.`,
      `We will refund ${formatINR(order.total)} to the UPI account you paid from (meera@okicici) within ${windows.fastRefundWindow}.`,
    ])
  })

  it('in part, while it is to be paid on delivery, lowers what is collected and leaves a late payment out of it', async () => {
    const order = await place([{ id: await poplin(), quantity: 2 }], { method: 'cod' })
    const [late] = await db
      .insert(payments)
      .values({ orderId: order.id, provider: 'test', method: 'upi', amount: order.total, status: 'cancelled', upiId: 'meera@okicici', events: [{ at: new Date().toISOString(), type: 'created' }] })
      .returning()
    await applyPaymentOutcome(late!.id, { kind: 'captured' })
    const detail = (await getOrderDetail(order.number))!
    const dialog = wordsOf(ItemSteps({ detail, line: detail.lines[0]!, sizes: [], role: 'manager', reach: { email: true, mobile: 'by SMS' } }))
    expect(dialog).toContain('The amount to collect on delivery is reduced.')
    expect(dialog).not.toContain('refund')
    expect(await cancelItem(await actor('manager'), { number: order.number, line: detail.lines[0]!.id, quantity: '1', reason: 'customer', restock: 'on' })).toMatchObject({ ok: true, message: expect.stringContaining('The amount to collect is now ') })
    expect(await db.select().from(refunds).where(eq(refunds.orderId, order.id))).toEqual([])
  })
})
