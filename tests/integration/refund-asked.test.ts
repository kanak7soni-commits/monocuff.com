import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { actor, auditOf, deliver, nextAwb, packAndShip, place, sent, variant, type Placed } from './office-orders'
import { auditDetail } from '@/lib/admin-orders'
import { listActions } from '@/server/admin/audit'
import { cancelItem } from '@/server/admin/order-changes'
import { getOrderDetail } from '@/server/admin/orders'
import { issueRefund, listRefunds, payRefund, withdrawRefund } from '@/server/admin/refunds'
import { bookReturn, changeReturnItem, getBookable, itemSeen, saveRefundAccount } from '@/server/admin/return-changes'
import { accountMark, getReturnDetail, markReceived, outcomesSeen, refundReturn } from '@/server/admin/returns'
import { db } from '@/server/db/client'
import { orderLines, rateLimitHits, refunds, returns } from '@/server/db/schema'
import { paymentProvider } from '@/server/orders'

/*
 * A refund the payment provider is asked to pay (src/server/admin/refunds.ts, `askedUntil`): while it is being
 * asked, and once it did not confirm, nobody pays the refund another way or withdraws it without having looked
 * it up, so the customer never has the money twice; and a refund it made in the end is always in the books.
 * And the refund of a return, from a page opened before a colleague's change.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})
beforeEach(async () => {
  await db.delete(rateLimitHits)
})
afterEach(() => {
  vi.restoreAllMocks()
})

const BEING_PAID = { ok: false, message: 'The payment provider is being asked to pay this refund. Please reload the page in a few minutes.' }
const PERHAPS_PAID = { ok: false, message: 'The payment provider may have made this refund. Please look it up in the provider’s dashboard, then tick the box to confirm that it has not been made.' }
const minutes = (n: number, from = new Date()) => new Date(from.getTime() + n * 60_000)

const refundsOf = (order: Placed) => db.select().from(refunds).where(eq(refunds.orderId, order.id))

/** Three shirts paid by card, one of them cancelled: its refund waits to be paid. */
async function due(): Promise<{ order: Placed; id: string; amount: number }> {
  const order = await place([{ id: (await variant('the-poplin-shirt', 'White', 'M')).id, quantity: 3 }])
  const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id))
  expect(await cancelItem(await actor('manager'), { number: order.number, line: line!.id, quantity: '1', reason: 'other' })).toMatchObject({ ok: true })
  const [refund] = await refundsOf(order)
  expect(refund).toMatchObject({ status: 'pending', askedUntil: null })
  return { order, id: refund!.id, amount: refund!.amount }
}

/** The payment provider answers with this reference, after `meanwhile` has happened. */
function answers(reference: string, meanwhile: () => Promise<unknown> = async () => undefined) {
  return vi.spyOn(paymentProvider(), 'refund').mockImplementation(async () => {
    await meanwhile()
    return { providerRef: reference }
  })
}
const silent = () => vi.spyOn(paymentProvider(), 'refund').mockRejectedValue(new Error('gateway timeout'))

const byUpi = (refundId: string, over: Record<string, unknown> = {}) => ({ refundId, method: 'upi', upiId: 'meera@okicici', reference: '612233445566', ...over })

describe('a refund the payment provider is asked to pay', () => {
  it('is neither withdrawn nor paid by hand while its answer may still come, and is paid once', async () => {
    const { order, id, amount } = await due()
    const arjun = await actor('manager')
    const priya = await actor('owner')
    let asked: string | null | undefined
    const provider = answers('rfnd_once', async () => {
      asked = (await listRefunds(order.id))[0]!.asked
      // Even with the box ticked: nobody can have looked up what is being made.
      expect(await withdrawRefund(priya, { refundId: id, reason: 'Paid at the shop', checked: 'on' })).toEqual(BEING_PAID)
      expect(await payRefund(priya, byUpi(id, { checked: 'on' }))).toEqual(BEING_PAID)
    })
    expect(await payRefund(arjun, { refundId: id })).toMatchObject({ ok: true, message: expect.stringContaining(`refunded on order ${order.number}.`) })
    expect(asked).toBe('waiting')
    expect(provider).toHaveBeenCalledTimes(1)
    expect(await refundsOf(order)).toMatchObject([{ id, amount, status: 'processed', providerRef: 'rfnd_once', method: 'original' }])
    expect((await listRefunds(order.id))[0]!.asked).toBeNull()
    expect(await sent(order.email, 'refund-issued')).toHaveLength(1)
  })

  it('that it did not confirm asks staff to look it up first, whether they withdraw it or pay it another way', async () => {
    const arjun = await actor('manager')
    silent()
    const [one, two] = [await due(), await due()]
    for (const { id, order } of [one, two]) {
      expect(await payRefund(arjun, { refundId: id })).toMatchObject({ ok: false, message: expect.stringMatching(/^The payment provider did not confirm the refund\. The refund of ₹[\d,]+ is still due\. Please try again in a few minutes\.$/) })
      expect((await listRefunds(order.id))[0]).toMatchObject({ status: 'pending', asked: 'unconfirmed' })
    }
    expect(await withdrawRefund(arjun, { refundId: one.id, reason: 'Paid at the shop' })).toEqual(PERHAPS_PAID)
    expect(await payRefund(arjun, byUpi(two.id))).toEqual(PERHAPS_PAID)
    expect(await refundsOf(two.order)).toMatchObject([{ status: 'pending', method: 'original', payee: null }])
    // Looked up, and not made.
    expect(await withdrawRefund(arjun, { refundId: one.id, reason: 'Paid at the shop', checked: 'on' })).toMatchObject({ ok: true })
    expect(await refundsOf(one.order)).toEqual([])
    expect(await payRefund(arjun, byUpi(two.id, { checked: 'on' }))).toMatchObject({ ok: true })
    expect(await refundsOf(two.order)).toMatchObject([{ status: 'processed', method: 'upi', providerRef: '612233445566' }])
  })

  it('can be asked for again without a question, and entered with the reference from its dashboard', async () => {
    const arjun = await actor('manager')
    const [one, two] = [await due(), await due()]
    const failed = silent()
    for (const { id } of [one, two]) expect(await payRefund(arjun, { refundId: id })).toMatchObject({ ok: false })
    failed.mockRestore()
    answers('rfnd_second')
    expect(await payRefund(arjun, { refundId: one.id })).toMatchObject({ ok: true })
    expect(await refundsOf(one.order)).toMatchObject([{ status: 'processed', providerRef: 'rfnd_second' }])
    expect(await payRefund(arjun, { refundId: two.id, method: 'original', reference: 'rfnd_dashboard' })).toMatchObject({ ok: true })
    expect(await refundsOf(two.order)).toMatchObject([{ status: 'processed', providerRef: 'rfnd_dashboard' }])
  })

  it('never asked for from the provider is withdrawn without a question, as nothing can have been paid', async () => {
    const { order, id } = await due()
    expect(await withdrawRefund(await actor('manager'), { refundId: id, reason: 'Paid at the shop' })).toMatchObject({ ok: true })
    expect(await refundsOf(order)).toEqual([])
  })
})

describe('an answer of the payment provider that comes after its time', () => {
  const [asked, later] = [new Date(), minutes(5)]

  it('puts a refund withdrawn meanwhile back in the books: the money has gone', async () => {
    const { order, id, amount } = await due()
    const arjun = await actor('manager')
    answers('rfnd_late', async () => expect(await withdrawRefund(arjun, { refundId: id, reason: 'Paid at the shop', checked: 'on' }, later)).toMatchObject({ ok: true }))
    expect(await payRefund(arjun, { refundId: id }, asked)).toMatchObject({ ok: true })
    expect(await refundsOf(order)).toMatchObject([{ amount, status: 'processed', providerRef: 'rfnd_late', reason: 'items_cancelled' }])
    expect((await getOrderDetail(order.number))!.money).toMatchObject({ refunded: amount, refundable: order.total - amount })
    expect(await sent(order.email, 'refund-issued')).toHaveLength(1)
    expect((await auditOf(order.number)).slice(0, 2)).toEqual(['refund.processed', 'refund.issued'])
  })

  it('says that the customer may have the money twice when it was paid by hand meanwhile', async () => {
    const { order, id, amount } = await due()
    const arjun = await actor('manager')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    answers('rfnd_twice', async () => expect(await payRefund(arjun, byUpi(id, { checked: 'on' }), later)).toMatchObject({ ok: true }))
    expect(await payRefund(arjun, { refundId: id }, asked)).toEqual({
      ok: false,
      message: 'The payment provider has made this refund, with the reference rfnd_twice, after it had been recorded as paid. Please check whether the customer has been refunded twice.',
    })
    // The books hold the refund staff made; the history says that there is another.
    expect(await refundsOf(order)).toMatchObject([{ amount, status: 'processed', method: 'upi', providerRef: '612233445566' }])
    const [entry] = await listActions({ entity: 'order', entityId: order.number })
    expect(entry).toMatchObject({ action: 'refund.also_sent', detail: { amount, reference: 'rfnd_twice' } })
    expect(auditDetail(entry!.action, entry!.detail)).toContain('rfnd_twice')
  })

  it('finds its own refund entered from the dashboard, and adds nothing', async () => {
    const { order, id } = await due()
    const arjun = await actor('manager')
    answers('rfnd_Same', async () => expect(await payRefund(arjun, { refundId: id, method: 'original', reference: 'rfnd_same' }, later)).toMatchObject({ ok: true }))
    expect(await payRefund(arjun, { refundId: id }, asked)).toEqual({ ok: false, message: 'This refund has already been paid.' })
    expect(await refundsOf(order)).toHaveLength(1)
    expect(await auditOf(order.number)).not.toContain('refund.also_sent')
  })

  it('is told apart when a refund withdrawn cannot be put back, as all that was paid has been refunded since', async () => {
    const { order, id } = await due()
    const arjun = await actor('manager')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    answers('rfnd_over', async () => {
      expect(await withdrawRefund(arjun, { refundId: id, reason: 'Refunding the whole order', checked: 'on' }, later)).toMatchObject({ ok: true })
      expect(await issueRefund(arjun, { number: order.number, amount: String(order.total / 100), reason: 'goodwill', method: 'upi', upiId: 'meera@okicici', reference: '712233445566' }, later)).toMatchObject({ ok: true })
    })
    expect(await payRefund(arjun, { refundId: id }, asked)).toMatchObject({ ok: false, message: expect.stringContaining('after it had been withdrawn.') })
    expect(await refundsOf(order)).toMatchObject([{ amount: order.total, method: 'upi' }])
    expect((await auditOf(order.number))[0]).toBe('refund.also_sent')
  })
})

/* ───────────────────────── The refund of a return ───────────────────────── */

/** A delivered order of two shirts sent back and accepted: each for a refund, or the first for another size. */
async function received(method: 'card' | 'cod' = 'card', first: 'refund' | 'L' = 'refund') {
  const [white, blue] = [(await variant('the-poplin-shirt', 'White', 'M')).id, (await variant('the-oxford-shirt', 'White', 'M')).id]
  const order = await place([{ id: white }, { id: blue }], { method })
  await packAndShip(order.number, nextAwb())
  await deliver(order.number)
  const neha = await actor('assistant')
  const found = (await getBookable(order.number))!
  const booked = await bookReturn(neha, { number: order.number, lines: found.lines.map((l, i) => ({ orderLineId: l.orderLineId, quantity: 1, reason: 'Too small', outcome: i === 0 ? first : 'refund' })), sentBy: 'customer' })
  if (!booked.ok) throw new Error(booked.message)
  const number = booked.returnNumber!
  expect(await markReceived(neha, { number, lines: (await getReturnDetail(number))!.lines.map((l) => ({ id: l.id, restock: true })) })).toMatchObject({ ok: true })
  return { order, number }
}

/** What Refund return sends from the page as it is now. */
async function form(number: string, over: Record<string, unknown> = {}) {
  const { ret, lines } = (await getReturnDetail(number))!
  return { number, amount: String(ret.refundAmount / 100), method: 'original', seen: outcomesSeen(lines), seenAmount: String(ret.refundAmount), ...over }
}

describe('the refund of a return, from a page opened before a change', () => {
  it('is refused once another item has been changed to a refund, which it would have left unpaid', async () => {
    const { order, number } = await received('card', 'L')
    const [arjun, priya] = [await actor('manager'), await actor('owner')]
    const old = await form(number)
    const { ret, lines } = (await getReturnDetail(number))!
    const line = lines.find((l) => l.exchangeSize === 'L')!
    expect(await changeReturnItem(arjun, { number, lineId: line.id, outcome: 'refund', seen: itemSeen(ret, line) })).toMatchObject({ ok: true })
    // Whether a reason for a lower amount was typed or not: that is not what is wrong.
    for (const lowerBecause of [undefined, 'As agreed on the phone']) {
      expect(await refundReturn(priya, { ...old, lowerBecause })).toEqual({ ok: false, conflict: true, message: expect.stringMatching(/^Arjun Shah changed this return .+\. Open the latest version to see their changes\.$/) })
    }
    expect(await refundsOf(order)).toEqual([])
    // From the page as it is now, both items are refunded.
    expect(await refundReturn(priya, await form(number))).toMatchObject({ ok: true })
    expect((await refundsOf(order)).reduce((sum, r) => sum + r.amount, 0)).toBe(order.total)
    expect((await getReturnDetail(number))!.ret.status).toBe('refunded')
  })

  it('is refused once a refund of the order has left another amount due', async () => {
    const { order, number } = await received()
    const [arjun, priya] = [await actor('manager'), await actor('owner')]
    const old = await form(number)
    expect(await issueRefund(arjun, { number: order.number, amount: String((order.total - 500_00) / 100), reason: 'goodwill', method: 'original' })).toMatchObject({ ok: true })
    expect(await refundReturn(priya, old)).toEqual({ ok: false, conflict: true, message: expect.stringMatching(/^Arjun Shah changed this order .+\. Open the latest version to see their changes\.$/) })
    expect(await refundReturn(priya, await form(number))).toMatchObject({ ok: true })
    expect((await refundsOf(order)).reduce((sum, r) => sum + r.amount, 0)).toBe(order.total)
  })

  it('keeps the account the customer or a colleague gave meanwhile', async () => {
    const { number } = await received('cod')
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const upi = (upiId: string, seen?: string) => ({ number, method: 'upi', upiId, ...(seen === undefined ? {} : { seen }) })
    const stored = async () => (await db.select({ account: returns.refundAccount }).from(returns).where(eq(returns.number, number)))[0]!.account
    // Both dialogs were opened while no account was kept.
    expect(await saveRefundAccount(neha, upi('meera@okicici', ''))).toMatchObject({ ok: true })
    expect(await saveRefundAccount(arjun, upi('mira@okicici', ''))).toEqual({ ok: false, conflict: true, message: expect.stringMatching(/^Neha Kulkarni changed this return .+\. Open the latest version to see their changes\.$/) })
    expect(await stored()).toEqual({ kind: 'upi', upiId: 'meera@okicici' })
    // The same account once more, as when the answer was lost, is no conflict; nor is a change from the page as it is now.
    expect(await saveRefundAccount(neha, upi('meera@okicici', ''))).toMatchObject({ ok: true })
    expect(await saveRefundAccount(arjun, upi('mira@okicici', accountMark((await stored())!)))).toMatchObject({ ok: true })
    expect(await stored()).toEqual({ kind: 'upi', upiId: 'mira@okicici' })
  })
})
