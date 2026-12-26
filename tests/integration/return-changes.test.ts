import { execSync } from 'node:child_process'
import { and, eq, gt, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, jar } from './setup'
import { migrationNamed, statementsOf } from './migrations'
import { actor, auditOf, deliver, nextAwb, orderOf, packAndShip, place, rowsOf, sent, setStock, stockOf, variant, type Placed } from './office-orders'
import { isActiveReturn } from '@/app/(shop)/account/orders-data'
import { ReturnProgress } from '@/app/(shop)/account/ReturnProgress'
import { guestRef } from '@/lib/admin-customers'
import { auditDetail, canCancelReturn, istDateValue, itemsToSendBack, newSizeGone, newSizesToSend, type ReturnFacts } from '@/lib/admin-orders'
import { addDays, formatDayMonth, formatWeekdayDate } from '@/lib/dates'
import { formatINR } from '@/lib/money'
import { policiesFromForm, policiesToForm } from '@/lib/site/settings-forms'
import type { DeliverySettings, PoliciesSettings } from '@/lib/site/settings'
import { listAccountReturns } from '@/server/account'
import { eraseByStaff } from '@/server/admin/customer-changes'
import { cancelItem, changeItemSize } from '@/server/admin/order-changes'
import { exportReturns } from '@/server/admin/order-export'
import { undoDelivered } from '@/server/admin/order-parcels'
import { cancelOrder } from '@/server/admin/orders'
import { navigationCounts, overviewWork } from '@/server/admin/overview'
import { renameSize } from '@/server/admin/products'
import { issueRefund } from '@/server/admin/refunds'
import {
  addReturnNote,
  bookReturn,
  changePickup,
  changeReturnItem,
  changesOffered,
  closeReturn,
  customerSends,
  getBookable,
  itemSeen,
  pickupSeen,
  receiptSeen,
  saveRefundAccount,
  sendBackRefused,
  sendNewSize,
  sizesInStock,
  undoReceived,
} from '@/server/admin/return-changes'
import { accountMark, cancelReturn, getReturnDetail, listReturns, markExchanged, markPickedUp, markReceived, newSizesSeen, refundReturn, returnQueueCounts } from '@/server/admin/returns'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import { notifyBackInStock } from '@/server/back-in-stock'
import { addToBag, getCart } from '@/server/cart'
import { db } from '@/server/db/client'
import { notifyRequests, orderLines, orders, outbox, products, rateLimitHits, refunds, returnLines, returns, stockMovements, users, variants } from '@/server/db/schema'
import { creditNotesOf } from '@/server/invoices'
import { getReturnable, newSizeToCome, parcelToSend, requestReturn, returnOpen, staffPickupDates } from '@/server/returns'
import { signInAs } from '@/server/session'
import { getPage, getSettings } from '@/server/site'
import { moveStock } from '@/server/stock-movements'

/*
 * What staff do with a return besides its usual steps (src/server/admin/return-changes.ts): booking one
 * for a customer, changing it, items refused and sent back, a new size sent on its own; and the rules
 * for returns the owner sets in Settings, Policies, as orders, returns and the written pages follow them.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

/** Saves Settings, Policies as the owner's form does, with some values changed. */
async function savePolicies(change: Partial<PoliciesSettings>) {
  const document = await readDocument('settings.policies')
  const value = policiesFromForm(policiesToForm({ ...(document.published as PoliciesSettings), ...change }))
  const saved = await saveDocument(await actor('owner'), 'settings.policies', value, document.info.version, { publish: true })
  if (!saved.ok) throw new Error(saved.message)
}

async function saveCouriers(couriers: DeliverySettings['couriers']) {
  const document = await readDocument('settings.delivery')
  const saved = await saveDocument(await actor('owner'), 'settings.delivery', { ...(document.published as DeliverySettings), couriers }, document.info.version, { publish: true })
  if (!saved.ok) throw new Error(saved.message)
}

const linen = (size: string) => variant('the-linen-shirt', 'White', size)

async function delivered(lines: { id: number; quantity?: number }[], payment?: Record<string, unknown>): Promise<Placed> {
  const order = await place(lines, payment)
  await packAndShip(order.number, nextAwb())
  await deliver(order.number)
  return order
}

/** A return the customer asks for, of everything in the order. */
async function asked(order: Placed, reason = 'Too big', exchangeSize?: string) {
  return asBrowser(order.browser, async () => {
    const info = (await getReturnable(order.number))!
    return requestReturn({
      orderNumber: order.number,
      lines: info.lines.map((l) => ({ orderLineId: l.orderLineId, quantity: l.quantity, reason, ...(exchangeSize ? { resolution: 'exchange', exchangeSize } : { resolution: 'refund' }) })),
      pickupDate: info.pickupDates[0],
      refundTo: 'original',
    })
  })
}
async function returned(order: Placed, reason?: string, exchangeSize?: string): Promise<string> {
  const result = await asked(order, reason, exchangeSize)
  if (!result.ok) throw new Error(result.message)
  return result.returnNumber
}

const retOf = async (number: string) => (await db.select().from(returns).where(eq(returns.number, number)))[0]!
const linesOf = async (number: string) => db.select().from(returnLines).where(eq(returnLines.returnId, (await retOf(number)).id)).orderBy(returnLines.id)
const orderLinesOf = (order: Placed) => db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(orderLines.id)

describe('booking a return for a customer', () => {
  it('works like the customer’s own booking, by pickup or with their own courier', async () => {
    const order = await delivered([{ id: (await linen('M')).id }])
    const [bought] = await orderLinesOf(order)
    const neha = await actor('assistant')
    const page = (await getBookable(order.number))!
    expect(page).toMatchObject({ open: true, terms: { days: 15, fee: 0, exchanges: true }, lines: [{ orderLineId: bought!.id, quantity: 1, refunds: [1_199_00] }] })
    expect(page.pickupDates).toHaveLength(10)
    const line = { orderLineId: bought!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }
    expect(await bookReturn(neha, { number: order.number, lines: [{ ...line, reason: 'Felt like it', quantity: 2 }], sentBy: 'pickup' })).toEqual({
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { 'lines.0.reason': 'Choose a reason.', 'lines.0.quantity': 'Enter 1 or fewer.', pickupDate: 'Choose a pickup date.' },
    })
    const booked = await bookReturn(neha, { number: order.number, lines: [line], sentBy: 'customer', carrier: 'India Post', awb: 'EM 1234 56789 IN' })
    expect(booked).toMatchObject({ ok: true })
    const number = (booked as { returnNumber: string }).returnNumber
    expect(await retOf(number)).toMatchObject({ sentBy: 'customer', pickupDate: null, carrier: 'India Post', awb: 'EM123456789IN', bookedBy: neha.id, lateReason: null, refundAmount: 1_199_00, exchangeAt: 'after' })
    const [message] = await sent(order.email, 'return-scheduled')
    expect(message!.body).not.toMatch(/collect/)
    expect(message!.body).toContain('India Post')
    expect(await auditOf(number, 'return')).toEqual(['return.booked'])
    // Its item cannot be booked again.
    expect((await getBookable(order.number))!.lines[0]!.quantity).toBe(0)
    // The parcel is received without a pickup, and nothing says that we collected it.
    expect(await markPickedUp(neha, { number })).toMatchObject({ ok: false, message: expect.stringContaining('The customer sends return') })
    expect(await markReceived(neha, { number, lines: (await linesOf(number)).map((l) => ({ id: l.id, restock: true })) })).toMatchObject({ ok: true })
    expect(await sent(order.email, 'return-picked-up')).toHaveLength(0)
  })

  it('is refused before delivery, and after the window is for managers and owners, with a reason', async () => {
    const early = await place([{ id: (await linen('M')).id }])
    expect(await getBookable(early.number)).toBeNull()
    const order = await delivered([{ id: (await linen('M')).id }])
    const [bought] = await orderLinesOf(order)
    const late = addDays(new Date(), 30)
    const page = (await getBookable(order.number, late))!
    expect(page.open).toBe(false)
    const input = { number: order.number, lines: [{ orderLineId: bought!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'pickup', pickupDate: page.pickupDates[7] }
    expect(await bookReturn(await actor('assistant'), input, late)).toEqual({ ok: false, message: 'This return is outside the policy: the return window has closed. A manager or owner can book it.' })
    const arjun = await actor('manager')
    expect(await bookReturn(arjun, input, late)).toMatchObject({ ok: false, fieldErrors: { lateReason: expect.stringContaining('Enter why it is accepted.') } })
    const booked = await bookReturn(arjun, { ...input, lateReason: 'In hospital during the window' }, late)
    expect(booked).toMatchObject({ ok: true })
    const detail = await getReturnDetail((booked as { returnNumber: string }).returnNumber)
    expect(detail).toMatchObject({ bookedBy: 'Arjun Shah', ret: { lateReason: 'In hospital during the window', pickupDate: page.pickupDates[7] } })
  })

  it('is refused, for the customer and for staff, when Delivered is undone at that very moment; and once it is booked, Delivered stays', async () => {
    const [arjun, m] = [await actor('manager'), await linen('M')]
    await setStock(m.id, 10)
    type Step = () => Promise<{ ok: boolean }>
    /** Two steps begun while the order is held, so that both have read it: the first has it before the other. */
    const together = async (order: Placed, ...steps: [Step, Step]) => {
      const begun: ReturnType<Step>[] = []
      await db.transaction(async (tx) => {
        await tx.select().from(orders).where(eq(orders.id, order.id)).for('update')
        for (const step of steps) {
          begun.push(step())
          await vi.waitFor(async () => {
            const [waiting] = (await db.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[]
            expect(waiting!.n).toBe(begun.length)
          }, 10_000)
        }
      })
      return Promise.all(begun)
    }
    const byStaff = async (order: Placed) => {
      const page = (await getBookable(order.number))!
      return bookReturn(arjun, { number: order.number, lines: [{ orderLineId: page.lines[0]!.orderLineId, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'pickup', pickupDate: page.firstPickup })
    }
    for (const book of [asked, byStaff]) {
      const order = await delivered([{ id: m.id }])
      const undo = () => undoDelivered(arjun, { number: order.number, reason: 'Wrong order' })
      const [undone, refused] = await together(order, undo, () => book(order))
      expect(undone).toMatchObject({ ok: true })
      expect(refused).toEqual({ ok: false, message: 'The delivery of this order has just been changed. Please reload the page and try again.' })
      expect(await db.select().from(returns).where(eq(returns.orderId, order.id))).toEqual([])
      await deliver(order.number)
      const [booked, stays] = await together(order, () => book(order), undo)
      expect(booked).toMatchObject({ ok: true })
      expect(stays).toMatchObject({ ok: false, message: expect.stringContaining('has been requested for order') })
      expect((await orderOf(order.number)).status).toBe('delivered')
    }
    // From a page opened before it, a while later.
    const order = await delivered([{ id: m.id }])
    await undoDelivered(arjun, { number: order.number, reason: 'Wrong order' })
    expect(await asked(order)).toEqual({ ok: false, message: `Order ${order.number} has not been delivered, so a return cannot be requested.` })
  })
})

describe('receiving a return', () => {
  it('refunds what came and was accepted, and sends back what was refused', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    const order = await delivered([{ id: m.id, quantity: 2 }, { id: l.id }])
    // Three items take the shop's offer, and each is refunded for what was paid for it.
    const each = (await getBookable(order.number))!.lines[0]!.refunds[0]!
    expect(each).toBeLessThan(1_199_00)
    const number = await returned(order)
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    await markPickedUp(neha, { number })
    expect((await retOf(number)).refundAmount).toBe(order.total)
    const [two, one] = await linesOf(number)
    const receipt = (extra: object) => ({ number, lines: [{ id: two!.id, received: '1', restock: '1' }, { id: one!.id, received: '1', restock: '0', accepted: false, ...extra }] })
    expect(await markReceived(neha, receipt({}))).toMatchObject({ ok: false, fieldErrors: { 'lines.1.refusal': 'Enter the reason, in words for the customer.' } })
    expect(await markReceived(neha, { number, lines: [{ id: two!.id, received: '3', restock: '3' }, { id: one!.id, restock: '2' }] })).toMatchObject({
      ok: false,
      fieldErrors: { 'lines.0.received': 'Enter 2 or fewer.', 'lines.1.restock': 'Enter 1 or fewer.' },
    })
    const before = await stockOf(m.id)
    expect(await markReceived(neha, receipt({ refusal: 'The item has been worn and washed' }))).toMatchObject({ ok: true, message: `Return ${number} marked as received, 1 item returned to stock. Next, refund ${formatINR(each)}.` })
    expect(await stockOf(m.id)).toBe(before + 1)
    expect((await retOf(number)).refundAmount).toBe(each)
    const [message] = await sent(order.email, 'return-received')
    expect(message!.body).toContain('For the Linen Shirt in White, size M, we received 1 item instead of 2. We could not accept the Linen Shirt in White, size L: The item has been worn and washed.')
    expect(message!.body).toContain(formatINR(each))
    // The one that did not come can still be returned later.
    expect((await getBookable(order.number))!.lines.map((x) => x.quantity)).toEqual([1, 0])

    // A lower amount says why, to the customer.
    expect(await refundReturn(arjun, { number, amount: '800', method: 'original' })).toMatchObject({ ok: false, fieldErrors: { lowerBecause: expect.any(String) } })
    expect(await refundReturn(arjun, { number, amount: '800', method: 'original', lowerBecause: 'A button is missing.' })).toMatchObject({ ok: true })
    expect((await sent(order.email, 'return-refunded'))[0]!.body).toContain('A button is missing.')
    // Refunded, the refused item still goes back.
    expect(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: '' })).toMatchObject({ ok: false, fieldErrors: { awb: expect.any(String) } })
    expect(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: nextAwb() })).toMatchObject({ ok: true })
    expect((await sent(order.email, 'return-sent-back'))[0]!.body).toContain('back to you with Delhivery')
    expect(await retOf(number)).toMatchObject({ status: 'refunded', sentBackCarrier: 'Delhivery' })
    expect(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: nextAwb() })).toMatchObject({ ok: false })
  })

  it('counts the items sent back in pieces, once there are too many to name', async () => {
    const neha = await actor('assistant')
    const order = await delivered([{ id: (await linen('S')).id, quantity: 2 }, { id: (await linen('M')).id, quantity: 2 }, { id: (await linen('L')).id }])
    const number = await returned(order)
    await markPickedUp(neha, { number })
    const lines = (await linesOf(number)).map((line) => ({ id: line.id, restock: '0', accepted: false, refusal: 'The item has been worn' }))
    expect(lines).toHaveLength(3)
    expect(await markReceived(neha, { number, lines })).toMatchObject({ ok: true })
    expect(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: nextAwb() })).toMatchObject({ ok: true })
    expect((await sent(order.email, 'return-sent-back'))[0]!.body).toContain(`We have sent 5 items from your Stitchford return ${number} back to you with Delhivery`)
  })

  it('closes a return whose only item is refused once it is sent back, and one refunded from the order', async () => {
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    const order = await delivered([{ id: (await linen('M')).id }])
    const number = await returned(order)
    await markPickedUp(neha, { number })
    const [line] = await linesOf(number)
    expect(await markReceived(neha, { number, lines: [{ id: line!.id, restock: '0', accepted: false, refusal: 'The tags have been removed' }] })).toMatchObject({ ok: true, message: expect.stringContaining('send back the items not accepted') })
    expect(await refundReturn(arjun, { number, amount: '1199', method: 'original' })).toMatchObject({ ok: false })
    expect(await sendBackRefused(neha, { number, carrier: 'Own delivery' })).toMatchObject({ ok: true })
    expect((await retOf(number)).status).toBe('closed')

    const second = await delivered([{ id: (await linen('M')).id }])
    const other = await returned(second)
    await markPickedUp(neha, { number: other })
    await markReceived(neha, { number: other, lines: [{ id: (await linesOf(other))[0]!.id, restock: true }] })
    expect(await issueRefund(arjun, { number: second.number, amount: String(second.total / 100), reason: 'goodwill', method: 'original' })).toMatchObject({ ok: true })
    expect(await closeReturn(neha, { number: other, reason: 'refunded' })).toEqual({ ok: false, message: 'Only managers and owners can do this.' })
    expect(await closeReturn(arjun, { number: other, reason: 'other' })).toMatchObject({ ok: false, fieldErrors: { note: 'Enter the reason.' } })
    expect(await closeReturn(arjun, { number: other, reason: 'refunded' })).toMatchObject({ ok: true })
    expect(await retOf(other)).toMatchObject({ status: 'closed', refundAmount: 0 })
    expect(await sent(second.email, 'return-refunded')).toHaveLength(0)
  })

  it('keeps an item exchanged once its new size has gone to the customer, though the parcel did not hold it', async () => {
    const [m, l, xl] = [await linen('M'), await linen('L'), await linen('XL')]
    const [neha, today] = [await actor('assistant'), istDateValue(new Date())]
    /** What can still be returned of an order, in the customer's account and in the office. */
    const left = async (order: Placed) => [
      (await asBrowser(order.browser, async () => (await getReturnable(order.number))!)).lines.map((line) => line.quantity),
      (await getBookable(order.number))!.lines.map((line) => line.quantity),
    ]

    // Handed over by the courier: three new sizes for three items, of which one comes.
    const first = await delivered([{ id: m.id, quantity: 2 }, { id: l.id }])
    await setStock(xl.id, 5)
    const number = await returned(first, 'Too small', 'XL')
    expect(await markPickedUp(neha, { number })).toMatchObject({ ok: true })
    expect(await stockOf(xl.id)).toBe(2)
    const [two, one] = await linesOf(number)
    expect(await markReceived(neha, { number, lines: [{ id: two!.id, received: '1', restock: true }, { id: one!.id, received: '0', restock: true }] })).toMatchObject({
      ok: true,
      message: `Return ${number} marked as received, 1 item returned to stock. Next, mark it as exchanged.`,
    })
    expect((await linesOf(number)).map((line) => [line.receivedQuantity, line.newSizeQuantity, line.paid])).toEqual([[1, 2, two!.paid], [0, 1, one!.paid]])
    expect(await left(first)).toEqual([[0, 0], [0, 0]])
    expect(await asked(first)).toMatchObject({ ok: false })
    expect(await markExchanged(neha, { number })).toMatchObject({ ok: true })
    expect(await left(first)).toEqual([[0, 0], [0, 0]])

    // Sent on its own as soon as the courier had the parcel, which then held one item of the two.
    await savePolicies({ exchangeHandover: 'after' })
    try {
      const second = await delivered([{ id: m.id }, { id: l.id }])
      await setStock(xl.id, 5)
      const other = await returned(second, 'Too small', 'XL')
      expect(await markPickedUp(neha, { number: other })).toMatchObject({ ok: true })
      expect(await sendNewSize(neha, { number: other, carrier: 'Delhivery', awb: nextAwb(), sentOn: today })).toMatchObject({ ok: true })
      const [here, missing] = await linesOf(other)
      expect(await markReceived(neha, { number: other, lines: [{ id: here!.id, restock: true }, { id: missing!.id, received: '0', restock: true }] })).toMatchObject({ ok: true })
      expect(await left(second)).toEqual([[0, 0], [0, 0]])
      // Received first, only what came is exchanged; the other can still be returned.
      const third = await delivered([{ id: m.id }, { id: l.id }])
      await setStock(xl.id, 5)
      const last = await returned(third, 'Too small', 'XL')
      expect(await markPickedUp(neha, { number: last })).toMatchObject({ ok: true })
      const [came, not] = await linesOf(last)
      expect(await markReceived(neha, { number: last, lines: [{ id: came!.id, restock: true }, { id: not!.id, received: '0', restock: true }] })).toMatchObject({ ok: true })
      expect(await sendNewSize(neha, { number: last, carrier: 'Delhivery', awb: nextAwb(), sentOn: today })).toMatchObject({ ok: true })
      expect(await stockOf(xl.id)).toBe(4)
      expect((await retOf(last)).status).toBe('exchanged')
      expect(await left(third)).toEqual([[0, 1], [0, 1]])
    } finally {
      await savePolicies({ exchangeHandover: 'pickup' })
    }
  })
})

describe('a return marked as received by mistake', () => {
  const reason = 'The parcel of another customer had come'
  const receive = (number: string, lines: readonly { id: number }[], extra: object = {}) =>
    actor('assistant').then((neha) => markReceived(neha, { number, lines: lines.map((line, i) => ({ id: line.id, restock: true, ...(i === 0 ? extra : {}) })) }))
  const waiting = async () => (await db.select({ contact: notifyRequests.contact }).from(notifyRequests).where(isNull(notifyRequests.notifiedAt))).map(({ contact }) => contact).sort()

  it('is expected again as it was booked, with its stock, its refund and the customer told', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    const order = await delivered([{ id: m.id, quantity: 2 }, { id: l.id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    const [booked, amounts] = [await retOf(number), (await linesOf(number)).map((line) => line.paid)]
    const stock = [await stockOf(m.id), await stockOf(l.id)]
    expect(await undoReceived(neha, { number, reason })).toMatchObject({ ok: false, message: `Return ${number} has been picked up, so there is nothing to undo.` })

    // One of the two came by the wrong count, and nothing went back of the other size.
    expect(await receive(number, await linesOf(number), { received: '1', restock: '1' })).toMatchObject({ ok: true })
    expect([await stockOf(m.id), await stockOf(l.id)]).toEqual([stock[0]! + 1, stock[1]! + 1])
    expect((await retOf(number)).refundAmount).toBeLessThan(booked.refundAmount)
    expect((await listReturns({ status: 'received' })).rows.find((r) => r.number === number)?.receivedAt).toBeInstanceOf(Date)

    expect(await undoReceived(neha, { number, reason: '' })).toMatchObject({ ok: false, fieldErrors: { reason: 'Enter the reason.' } })
    expect(await undoReceived(neha, { number, reason, tell: 'on', seen: '1' })).toMatchObject({ ok: false, conflict: true })
    expect(await undoReceived(neha, { number, reason, tell: 'on' })).toMatchObject({
      ok: true,
      message: expect.stringMatching(new RegExp(`^Return ${number} is no longer marked as received\\. 2 items taken out of stock\\. A message is queued`)),
    })
    expect([await stockOf(m.id), await stockOf(l.id)]).toEqual(stock)
    expect(await retOf(number)).toMatchObject({ status: 'picked_up', receivedAt: null, refundAmount: booked.refundAmount })
    expect((await linesOf(number)).map((line) => [line.paid, line.receivedQuantity, line.restockedQuantity, line.accepted])).toEqual(amounts.map((paid) => [paid, null, null, null]))
    const [message] = await sent(order.email, 'return-corrected')
    expect(message!.subject).toBe(`A correction about your return ${number}`)
    expect(message!.body).toContain('Your parcel has not reached us yet. We will check the items within')
    const detail = (await getReturnDetail(number))!
    expect(detail.lines.map((line) => line.received)).toEqual([null, null])
    expect(auditDetail(detail.history[0]!.action, detail.history[0]!.detail)).toBe(`2 items taken out of stock. ${reason}.`)
    expect((await listReturns({ status: 'picked_up' })).rows.find((r) => r.number === number)?.receivedAt).toBeNull()

    // Its own parcel comes: all of it is counted afresh.
    expect(await receive(number, await linesOf(number))).toMatchObject({ ok: true, message: expect.stringContaining(`Next, refund ${formatINR(order.total)}.`) })
    expect([await stockOf(m.id), await stockOf(l.id)]).toEqual([stock[0]! + 2, stock[1]! + 1])
    expect((await getReturnDetail(number))!.lines.map((line) => line.received?.quantity)).toEqual([2, 1])
  })

  it('waits for the customer’s own parcel again, and names what is no longer in stock', async () => {
    const m = await linen('M')
    await setStock(m.id, 2)
    const order = await delivered([{ id: m.id, quantity: 2 }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await customerSends(neha, { number, carrier: '', awb: '' })
    await receive(number, await linesOf(number))
    // One of the two has been sold.
    await place([{ id: m.id }])
    expect(await undoReceived(neha, { number, reason })).toMatchObject({
      ok: true,
      message: `Return ${number} is no longer marked as received. 1 item taken out of stock. 1 item returned to stock is no longer there: The Linen Shirt in White, size M. Please check the orders to be packed.`,
    })
    expect(await stockOf(m.id)).toBe(0)
    expect(await retOf(number)).toMatchObject({ status: 'pickup_scheduled', sentBy: 'customer' })
    // Not ticked, nothing is sent.
    expect(await sent(order.email, 'return-corrected')).toEqual([])
    await setStock(m.id, 20)
  })

  it('leaves a size alone that was counted since: the count has found it without the pieces that never came', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    for (const size of [m, l]) await setStock(size.id, 5)
    const order = await delivered([{ id: m.id }, { id: l.id, quantity: 2 }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    await receive(number, await linesOf(number))
    const [had, other] = [await stockOf(m.id), await stockOf(l.id)]
    // Written to the ledger as a count is.
    await setStock(m.id, had - 1)
    expect(await undoReceived(neha, { number, reason })).toMatchObject({
      ok: true,
      message: `Return ${number} is no longer marked as received. 2 items taken out of stock. The stock has been counted since the return was received and stays as it was counted: The Linen Shirt in White, size M.`,
    })
    expect([await stockOf(m.id), await stockOf(l.id)]).toEqual([had - 1, other - 2])
    const { history } = (await getReturnDetail(number))!
    expect(auditDetail(history[0]!.action, history[0]!.detail)).toBe(`2 items taken out of stock. 1 item not taken out, as the stock has been counted since. ${reason}.`)
  })

  it('counts pieces sold before their parcel came once: they are for the orders that wait for them', async () => {
    const m = await linen('M')
    await setStock(m.id, 2)
    const order = await delivered([{ id: m.id, quantity: 2 }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    await receive(number, await linesOf(number))
    expect(await stockOf(m.id)).toBe(2)
    await place([{ id: m.id }])
    await undoReceived(neha, { number, reason })
    expect(await stockOf(m.id)).toBe(0)
    // The parcel comes, with both: one is sent to whoever bought it meanwhile, and the other is for sale.
    expect(await receive(number, await linesOf(number))).toMatchObject({ ok: true, message: expect.stringContaining('marked as received, 2 items returned to stock.') })
    expect(await stockOf(m.id)).toBe(1)
    // Undone once more, and counted without them: the next parcel adds what it brings.
    await undoReceived(neha, { number, reason })
    expect(await stockOf(m.id)).toBe(0)
    await setStock(m.id, 3)
    await setStock(m.id, 2)
    await receive(number, await linesOf(number))
    expect(await stockOf(m.id)).toBe(4)
    await setStock(m.id, 20)
  })

  it('puts a piece on sale once nobody waits for it: the order that had bought it has given it up', async () => {
    const [neha, arjun, m, l] = [await actor('assistant'), await actor('manager'), await linen('M'), await linen('L')]
    const firstOf = async (order: Placed) => String((await orderLinesOf(order))[0]!.id)
    /** Received by mistake, its only piece sold, and undone; the buyer's order then changes, and the parcel comes. */
    const parcelAfter = async (changed: (buyer: Placed) => Promise<{ ok: boolean }>) => {
      await setStock(m.id, 1)
      await setStock(l.id, 9)
      const number = await returned(await delivered([{ id: m.id }]))
      await markPickedUp(neha, { number })
      await receive(number, await linesOf(number))
      const buyer = await place([{ id: m.id }, { id: l.id }])
      expect(await undoReceived(neha, { number, reason })).toMatchObject({ ok: true, message: expect.stringContaining('1 item returned to stock is no longer there') })
      expect(await changed(buyer)).toMatchObject({ ok: true })
      const before = await stockOf(m.id)
      await db.insert(notifyRequests).values({ variantId: m.id, contact: 'once.more@example.in' })
      expect(await receive(number, await linesOf(number))).toMatchObject({ ok: true, message: expect.stringContaining('marked as received, 1 item returned to stock.') })
      const told = !(await waiting()).length
      await db.delete(notifyRequests)
      return { before, stock: await stockOf(m.id), told }
    }
    expect(await parcelAfter((buyer) => cancelOrder(arjun, { number: buyer.number, reason: 'unavailable', restock: '' }))).toEqual({ before: 0, stock: 1, told: true })
    expect(await parcelAfter(async (buyer) => cancelItem(arjun, { number: buyer.number, line: await firstOf(buyer), quantity: '1', reason: 'unavailable' }))).toEqual({ before: 0, stock: 1, told: true })
    const change = async (buyer: Placed, restock: object) => changeItemSize(arjun, { number: buyer.number, line: await firstOf(buyer), variant: String(l.id), quantity: '1', ...restock })
    expect(await parcelAfter((buyer) => change(buyer, {}))).toEqual({ before: 0, stock: 1, told: true })
    // Returned to stock with that step, it is on sale already: the parcel brings the same piece.
    expect(await parcelAfter((buyer) => change(buyer, { restock: 'on' }))).toEqual({ before: 1, stock: 1, told: false })
    // Another item given up leaves it to the order that waits for it.
    expect(await parcelAfter(async (buyer) => cancelItem(arjun, { number: buyer.number, line: String((await orderLinesOf(buyer))[1]!.id), quantity: '1', reason: 'unavailable' }))).toEqual({ before: 0, stock: 0, told: false })
    for (const size of [m, l]) await setStock(size.id, 20)
  })

  it('counts a size as a whole, whichever of its two items is in good condition', async () => {
    const [neha, arjun, m, l] = [await actor('assistant'), await actor('manager'), await linen('M'), await linen('L')]
    /** A return of two items in size M, one of them bought in L and changed before it was sent; none is in stock. */
    const twoItems = async () => {
      for (const size of [m, l]) await setStock(size.id, 9)
      const order = await place([{ id: m.id }, { id: l.id }])
      expect(await changeItemSize(arjun, { number: order.number, line: String((await orderLinesOf(order))[1]!.id), variant: String(m.id), quantity: '1', restock: 'on' })).toMatchObject({ ok: true })
      await packAndShip(order.number, nextAwb())
      await deliver(order.number)
      await setStock(m.id, 0)
      const number = await returned(order)
      await markPickedUp(neha, { number })
      const lines = await linesOf(number)
      expect(lines.map(({ quantity }) => quantity)).toEqual([1, 1])
      return { number, lines }
    }
    for (const good of [0, 1]) {
      const { number, lines } = await twoItems()
      await receive(number, lines)
      await place([{ id: m.id }])
      await undoReceived(neha, { number, reason })
      expect(await stockOf(m.id)).toBe(0)
      // One of the two is damaged: the other is for the order that waits.
      expect(await markReceived(neha, { number, lines: lines.map(({ id }, i) => ({ id, restock: i === good ? '1' : '0' })) })).toMatchObject({ ok: true, message: expect.stringContaining('marked as received, 1 item returned to stock. Next,') })
      expect(await stockOf(m.id)).toBe(0)
    }
    // The stock history has what was written of the piece that went in, not of the damaged one beside it.
    for (const [good, note, words] of [[0, '', 'Returned in good condition'], [1, 'Washed', 'Washed']] as const) {
      const { number, lines } = await twoItems()
      expect(await markReceived(neha, { number, lines: lines.map(({ id }, i) => (i === good ? { id, restock: '1', note } : { id, restock: '0', note: 'Stained at the collar' })) })).toMatchObject({ ok: true })
      expect(await db.select({ delta: stockMovements.delta, note: stockMovements.note }).from(stockMovements).where(eq(stockMovements.returnId, (await retOf(number)).id))).toEqual([{ delta: 1, note: words }])
    }
    await setStock(m.id, 20)
  })

  it('leaves its items in stock while they are checked again, and then moves only the difference', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    for (const size of [m, l]) await setStock(size.id, 5)
    const order = await delivered([{ id: m.id, quantity: 2 }, { id: l.id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    const [had, other] = [await stockOf(m.id), await stockOf(l.id)]
    const lines = await linesOf(number)
    // Size L is refused by mistake, and one of the two in M put on the shelf though it is damaged.
    await receive(number, [lines[1]!, lines[0]!], { restock: false, accepted: false, refusal: 'The item has been worn' })
    expect([await stockOf(m.id), await stockOf(l.id)]).toEqual([had + 2, other])
    const [sold, told] = [await place([{ id: m.id }]), (await sent(order.email, 'return-received')).length]
    // A count finds what the ledger says, but one.
    await setStock(m.id, had)
    const again = { number, reason: 'Size L is as new, and one in M is stained', again: 'on' }
    expect(await undoReceived(neha, { ...again, tell: 'on', seen: receiptSeen(await retOf(number)) })).toMatchObject({
      ok: true,
      message: `Return ${number} is no longer marked as received. Please check its items, then mark it as received again.`,
    })
    expect(await stockOf(m.id)).toBe(had)
    expect(await retOf(number)).toMatchObject({ status: 'picked_up', receivedAt: null })
    expect(await sent(order.email, 'return-corrected')).toEqual([])
    const { history, lines: shown } = (await getReturnDetail(number))!
    expect(auditDetail(history[0]!.action, history[0]!.detail)).toBe(`Its items are to be checked again. ${again.reason}.`)
    expect(shown.map((line) => line.received)).toEqual([null, null])

    expect(await receive(number, lines, { restock: '1' })).toMatchObject({ ok: true, message: expect.stringContaining('marked as received, 2 items returned to stock.') })
    expect([await stockOf(m.id), await stockOf(l.id)]).toEqual([had - 1, other + 1])
    expect(await sent(order.email, 'return-received')).toHaveLength(told + 1)
    expect((await linesOf(number)).map((line) => line.restockedQuantity)).toEqual([1, 1])

    // All of it sold by the time the last one turns out to be damaged as well: the orders that wait for it are to be looked at.
    await setStock(m.id, 0)
    await undoReceived(neha, again)
    expect(await receive(number, lines, { restock: '0' })).toMatchObject({
      ok: true,
      message: expect.stringContaining('marked as received, 1 item returned to stock. 1 item returned to stock before is no longer there: The Linen Shirt in White, size M. Please check the orders to be packed.'),
    })
    expect([await stockOf(m.id), await stockOf(l.id)]).toEqual([0, other + 1])
    const last = (await getReturnDetail(number))!.history[0]!
    expect(auditDetail(last.action, last.detail)).toContain('1 item no longer in stock.')
    expect(sold.number).toMatch(/^SF-/)
    for (const size of [m, l]) await setStock(size.id, 20)
  })

  it('counts a piece sold once, however often its parcel is checked again, and says in the stock history what each check did', async () => {
    const m = await linen('M')
    await setStock(m.id, 2)
    const order = await delivered([{ id: m.id, quantity: 2 }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    const lines = await linesOf(number)
    const moves = async () =>
      (await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, m.id), eq(stockMovements.returnId, (await retOf(number)).id))).orderBy(stockMovements.id)).map(({ delta, note }) => `${delta} ${note}`)
    await receive(number, lines)
    // One of them is stained, and good after all.
    await undoReceived(neha, { number, reason: 'One is stained', again: 'on' })
    expect(await receive(number, lines, { restock: '1' })).toMatchObject({ ok: true, message: expect.stringContaining('marked as received, 1 item returned to stock. Next,') })
    expect([await stockOf(m.id), await moves()]).toEqual([1, ['2 Returned in good condition', '-1 Items checked again']])
    await undoReceived(neha, { number, reason: 'It could be washed', again: 'on' })
    await receive(number, lines, { restock: '2', note: 'Washed' })
    expect([await stockOf(m.id), await moves()]).toEqual([2, ['2 Returned in good condition', '-1 Items checked again', '1 Washed']])

    // Both sold, not to stay, and good once more: they are for the two orders that wait, and none is left to sell.
    await place([{ id: m.id }])
    await place([{ id: m.id }])
    for (const [restock, answer] of [['1', '1 item returned to stock before is no longer there'], ['2', 'marked as received, 2 items returned to stock. Next,']] as const) {
      await undoReceived(neha, { number, reason: 'Counted again', again: 'on' })
      expect(await receive(number, lines, { restock })).toMatchObject({ ok: true, message: expect.stringContaining(answer) })
      expect(await stockOf(m.id)).toBe(0)
    }
    expect(await moves()).toHaveLength(3)
    await setStock(m.id, 20)
  })

  it('stays where its own courier has brought it while it is checked again: it cannot be cancelled, and the customer reads that it is here', async () => {
    const m = await linen('M')
    await setStock(m.id, 5)
    const order = await delivered([{ id: m.id }])
    const [user] = await db.insert(users).values({ mobile: order.mobile, email: order.email }).returning()
    await db.update(orders).set({ userId: user!.id }).where(eq(orders.id, order.id))
    await asBrowser(order.browser, () => signInAs(user!.id))
    const theirs = () => asBrowser(order.browser, async () => (await listAccountReturns())[0]!)
    const number = await returned(order)
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const totalOf = async (status: 'to_receive' | 'awaiting_parcel' | 'picked_up') => (await listReturns({ q: number, status })).total
    await customerSends(neha, { number, carrier: '', awb: '' })
    expect(canCancelReturn((await retOf(number)).status)).toBe(true)
    const had = await stockOf(m.id)
    await receive(number, await linesOf(number))
    const received = await theirs()
    expect(received).toMatchObject({ status: 'received' })

    expect(await undoReceived(neha, { number, reason: 'It is another shirt than ours', again: 'on' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'picked_up', sentBy: 'customer', receivedAt: null })
    expect(await theirs()).toMatchObject({ status: 'received', lines: received.lines.map(({ quantity }) => ({ quantity })) })
    expect(canCancelReturn((await retOf(number)).status)).toBe(false)
    expect(await cancelReturn(arjun, { number, reason: 'other' })).toMatchObject({ ok: false, message: `Return ${number} has arrived, so it can no longer be cancelled.` })
    expect(await markPickedUp(neha, { number, collectedOn: istDateValue(new Date()) })).toMatchObject({ ok: false, message: `Return ${number} has arrived, so it cannot be marked as picked up.` })
    expect(await customerSends(neha, { number, carrier: 'India Post', awb: 'EM123456789IN' })).toMatchObject({ ok: false, message: expect.stringContaining(`Return ${number} has arrived, so `) })
    // To be received: not on its way, nor picked up by our courier.
    expect([await totalOf('to_receive'), await totalOf('awaiting_parcel'), await totalOf('picked_up')]).toEqual([1, 0, 0])
    expect(await stockOf(m.id)).toBe(had + 1)
    await receive(number, await linesOf(number))
    expect(await stockOf(m.id)).toBe(had + 1)

    // Not here at all: it is on its way with the customer's courier once more, and can be cancelled.
    expect(await undoReceived(neha, { number, reason })).toMatchObject({ ok: true })
    expect(await stockOf(m.id)).toBe(had)
    expect(await cancelReturn(arjun, { number, reason: 'other' })).toMatchObject({ ok: true })
    await setStock(m.id, 20)
  })

  it('has the customers it told of their size told again, once it is really there', async () => {
    const m = await linen('M')
    await setStock(m.id, 1)
    const order = await delivered([{ id: m.id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    expect(await stockOf(m.id)).toBe(0)
    // One was told long ago, of another piece.
    const [before, waits, too] = ['told.before@example.in', 'waits@example.in', 'waits.too@example.in']
    await db.insert(notifyRequests).values([{ variantId: m.id, contact: before, notifiedAt: new Date(Date.now() - 86_400_000) }, { variantId: m.id, contact: waits }, { variantId: m.id, contact: too }])
    const told = async () =>
      (await db.select({ to: outbox.recipient }).from(outbox).where(and(eq(outbox.template, 'back-in-stock'), inArray(outbox.recipient, [before, waits, too])))).map(({ to }) => to).sort()
    await receive(number, await linesOf(number))
    expect(await told()).toEqual([too, waits].sort())

    expect(await undoReceived(neha, { number, reason })).toMatchObject({
      ok: true,
      message: `Return ${number} is no longer marked as received. 1 item taken out of stock. 2 customers had been told that their size is back in stock, and will be told again once it is.`,
    })
    const { history } = (await getReturnDetail(number))!
    expect(auditDetail(history[0]!.action, history[0]!.detail)).toBe(`1 item taken out of stock. 2 customers to be told again that their size is back in stock. ${reason}.`)
    // One of them has bought it elsewhere and asks for nothing more.
    await db.delete(notifyRequests).where(eq(notifyRequests.contact, too))
    await receive(number, await linesOf(number))
    expect(await told()).toEqual([too, waits, waits].sort())

    // Once other pieces of the size have come, what they were told is true.
    await setStock(m.id, 4)
    expect(await undoReceived(neha, { number, reason })).toMatchObject({ ok: true, message: `Return ${number} is no longer marked as received. 1 item taken out of stock.` })
    expect(await stockOf(m.id)).toBe(3)
    expect((await db.select().from(notifyRequests).where(isNull(notifyRequests.notifiedAt)))).toEqual([])
    await db.delete(notifyRequests)
  })

  it('has customers told again too when the check of its items is what leaves the size sold out', async () => {
    const m = await linen('M')
    await setStock(m.id, 1)
    const order = await delivered([{ id: m.id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    const [one, two] = ['one@example.in', 'two@example.in']
    await db.insert(notifyRequests).values([one, two].map((contact) => ({ variantId: m.id, contact })))
    const lines = await linesOf(number)
    await receive(number, lines)
    expect(await waiting()).toEqual([])
    await undoReceived(neha, { number, reason: 'It is stained', again: 'on' })
    expect(await waiting()).toEqual([])
    expect(await receive(number, lines, { restock: '0' })).toMatchObject({
      ok: true,
      message: expect.stringContaining('marked as received, no items returned to stock. 2 customers had been told that their size is back in stock, and will be told again once it is.'),
    })
    expect([await stockOf(m.id), await waiting()]).toEqual([0, [one, two]])
    const [last] = (await getReturnDetail(number))!.history
    expect(auditDetail(last!.action, last!.detail)).toContain('2 customers to be told again that their size is back in stock.')
    // Good after all: they are told, and whoever is told wrongly once more waits once more.
    await undoReceived(neha, { number, reason: 'It could be washed', again: 'on' })
    await receive(number, lines)
    expect([await stockOf(m.id), await waiting()]).toEqual([1, []])
    expect(await undoReceived(neha, { number, reason })).toMatchObject({ ok: true, message: expect.stringContaining('2 customers had been told') })
    expect(await waiting()).toEqual([one, two])
    await db.delete(notifyRequests)
    await setStock(m.id, 20)
  })

  it('tells nobody again who was told rightly, or has ordered the size since', async () => {
    const m = await linen('M')
    await setStock(m.id, 1)
    const order = await delivered([{ id: m.id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    const [misled, bought, later] = ['misled@example.in', 'bought@example.in', 'later@example.in']
    const ask = (...contacts: string[]) => db.insert(notifyRequests).values(contacts.map((contact) => ({ variantId: m.id, contact })))
    await ask(misled, bought)
    await receive(number, await linesOf(number))
    expect(await waiting()).toEqual([])
    // One of them orders it; then pieces are delivered, and another customer is told of those.
    const theirs = await place([{ id: m.id }])
    await db.update(orders).set({ email: 'Bought@example.in' }).where(eq(orders.number, theirs.number))
    await ask(later)
    await db.transaction(async (tx) => {
      await moveStock(tx, { variantId: m.id, delta: 1, reason: 'received' })
      await notifyBackInStock(tx, [m.id])
    })
    expect(await waiting()).toEqual([])

    // The parcel is here: whoever was told of its items was told rightly.
    await undoReceived(neha, { number, reason, again: 'on' })
    await receive(number, await linesOf(number))
    expect(await waiting()).toEqual([])

    // It never came: whoever was told by its receipt waits again, checked again since or not, but for the one who has ordered the size.
    const oneWaits = '1 customer had been told that their size is back in stock, and will be told again once it is.'
    expect(await undoReceived(neha, { number, reason })).toMatchObject({ ok: true, message: `Return ${number} is no longer marked as received. 1 item taken out of stock. ${oneWaits}` })
    expect(await waiting()).toEqual([misled])
    await db.delete(notifyRequests)
    await ask(misled, bought)
    await receive(number, await linesOf(number))
    await db.update(orders).set({ placedAt: new Date() }).where(eq(orders.number, theirs.number))
    // A count finds none: they had been told of nothing all the same.
    await setStock(m.id, 0)
    expect(await undoReceived(neha, { number, reason })).toMatchObject({
      ok: true,
      message: `Return ${number} is no longer marked as received. The stock has been counted since the return was received and stays as it was counted: The Linen Shirt in White, size M. 1 customer had been told that their size is back in stock, and will be told again once it is.`,
    })
    expect(await waiting()).toEqual([misled])
    await db.delete(notifyRequests)
    await setStock(m.id, 20)
  })

  it('stops the next steps of a page opened before it, which name another item', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    for (const size of [m, l]) await setStock(size.id, 20)
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const order = await delivered([{ id: m.id }, { id: l.id }])
    const number = await returned(order)
    await markPickedUp(neha, { number })
    const lines = await linesOf(number)
    /** One of the two is not accepted, the first or the second. */
    const checked = async (refusedOne: number) => {
      expect(await markReceived(neha, { number, lines: lines.map(({ id }, i) => (i === refusedOne ? { id, received: '1', accepted: false, restock: '0', refusal: 'A button is missing' } : { id, received: '1', restock: '1' })) })).toMatchObject({ ok: true })
      return receiptSeen(await retOf(number))
    }
    const old = await checked(0)
    await undoReceived(arjun, { number, reason: 'The other one lacks the button' })
    const now = await checked(1)
    expect(old).not.toBe(now)
    const conflict = { ok: false, conflict: true, message: expect.stringMatching(/^Neha .* changed this return .* Open the latest version to see their changes\.$/) }
    const parcel = { carrier: 'Delhivery', awb: nextAwb() }
    expect(await sendBackRefused(arjun, { number, ...parcel, seen: old })).toMatchObject(conflict)
    expect(await closeReturn(arjun, { number, reason: 'not_wanted', seen: old })).toMatchObject(conflict)
    expect(await closeReturn(arjun, { number, reason: 'other', note: 'Settled by phone', seen: old })).toMatchObject(conflict)
    expect(await retOf(number)).toMatchObject({ status: 'received', sentBackAt: null })
    expect(await sendBackRefused(arjun, { number, ...parcel, seen: now })).toMatchObject({ ok: true })
  })

  it('keeps the new size handed over at the pickup with the customer', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    for (const size of [m, l]) await setStock(size.id, 5)
    const order = await delivered([{ id: m.id }])
    const number = await returned(order, 'Too small', 'L')
    const neha = await actor('assistant')
    await markPickedUp(neha, { number })
    const left = [await stockOf(m.id), await stockOf(l.id)]
    await receive(number, await linesOf(number))
    expect(await undoReceived(neha, { number, reason })).toMatchObject({ ok: true })
    expect([await stockOf(m.id), await stockOf(l.id)]).toEqual(left)
    expect(await retOf(number)).toMatchObject({ status: 'picked_up', resolution: 'exchange', refundAmount: 0 })
    expect((await linesOf(number))[0]).toMatchObject({ newSizeQuantity: 1, receivedQuantity: null })
    await receive(number, await linesOf(number))
    expect(await markExchanged(neha, { number })).toMatchObject({ ok: true })
  })

  it('stays received once money has been recorded for it, a parcel has gone because of it, or a missing item is in another return', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    for (const size of [m, l]) await setStock(size.id, 20)
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const undo = (number: string) => undoReceived(neha, { number, reason })
    const inside = async (lines: { id: number; quantity?: number }[], why?: string, size?: string) => {
      const order = await delivered(lines)
      const number = await returned(order, why, size)
      await markPickedUp(neha, { number })
      return { order, number }
    }

    const refundWaits = await inside([{ id: m.id }])
    await receive(refundWaits.number, await linesOf(refundWaits.number))
    await db.insert(refunds).values({ orderId: refundWaits.order.id, returnId: (await retOf(refundWaits.number)).id, amount: 100_00, method: 'original', reason: 'returned', status: 'pending' })
    expect(await undo(refundWaits.number)).toMatchObject({ ok: false, message: `A refund has been recorded for return ${refundWaits.number}, so it stays marked as received.` })

    const reimbursed = await inside([{ id: m.id }])
    await receive(reimbursed.number, await linesOf(reimbursed.number))
    await db.update(returns).set({ courierPaidAt: new Date(), courierPaid: 80_00 }).where(eq(returns.number, reimbursed.number))
    expect(await undo(reimbursed.number)).toMatchObject({ ok: false, message: expect.stringContaining('The courier charge for return') })

    const sentBack = await inside([{ id: m.id }, { id: l.id }])
    await receive(sentBack.number, await linesOf(sentBack.number), { restock: '0', accepted: false, refusal: 'The item has been worn' })
    expect(await sendBackRefused(neha, { number: sentBack.number, carrier: 'Own delivery' })).toMatchObject({ ok: true })
    expect(await undo(sentBack.number)).toMatchObject({ ok: false, message: expect.stringContaining('have been sent back') })

    // The new size sent before the parcel was opened stays sent; sent after it, the receipt stays.
    await savePolicies({ exchangeHandover: 'after' })
    try {
      for (const early of [true, false]) {
        const order = await delivered([{ id: m.id }, { id: l.id }])
        const [first, second] = await orderLinesOf(order)
        const booked = await bookReturn(neha, {
          number: order.number,
          lines: [{ orderLineId: first!.id, quantity: 1, reason: 'Too small', outcome: 'L' }, { orderLineId: second!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }],
          sentBy: 'pickup',
          pickupDate: (await getBookable(order.number))!.pickupDates[0]!,
        })
        if (!booked.ok) throw new Error(booked.message)
        const number = booked.returnNumber!
        await markPickedUp(neha, { number })
        const send = async () => expect(await sendNewSize(neha, { number, carrier: 'Delhivery', awb: nextAwb(), sentOn: istDateValue(new Date()) })).toMatchObject({ ok: true })
        if (early) await send()
        await receive(number, await linesOf(number))
        if (!early) await send()
        expect(await undo(number)).toMatchObject(early ? { ok: true } : { ok: false, message: `The exchange for return ${number} has been dispatched since it was received, so it stays marked as received.` })
        if (early) expect(await retOf(number)).toMatchObject({ status: 'picked_up', exchangeCarrier: 'Delhivery' })
      }
    } finally {
      await savePolicies({ exchangeHandover: 'pickup' })
    }

    const partly = await inside([{ id: m.id, quantity: 2 }])
    await receive(partly.number, await linesOf(partly.number), { received: '1', restock: '1' })
    const rest = await returned(partly.order)
    expect(await undo(partly.number)).toMatchObject({ ok: false, message: `The Linen Shirt in White, size M, was missing from the parcel and is now in return ${rest}, so return ${partly.number} stays marked as received.` })
    expect(await cancelReturn(arjun, { number: rest, reason: 'customer' })).toMatchObject({ ok: true })
    expect(await undo(partly.number)).toMatchObject({ ok: true })
  })
})

describe('changing a return', () => {
  it('exchanges only for a size with enough left, and says how many there are', async () => {
    const [m, l, xl] = [await linen('M'), await linen('L'), await linen('XL')]
    const [two, both] = [await delivered([{ id: m.id, quantity: 2 }]), await delivered([{ id: m.id }, { id: l.id }])]
    await setStock(xl.id, 1)
    const few = { ok: false, message: 'Only 1 left in XL. Please reduce the quantity, or choose another size or a refund.' }
    expect(await asked(two, 'Too small', 'XL')).toEqual(few)
    // Two items of an order take from the same stock.
    expect(await asked(both, 'Too small', 'XL')).toEqual(few)
    const neha = await actor('assistant')
    const [line] = await orderLinesOf(two)
    const book = (quantity: number, outcome: string) => bookReturn(neha, { number: two.number, lines: [{ orderLineId: line!.id, quantity, reason: 'Too small', outcome }], sentBy: 'customer' })
    expect(await book(2, 'XL')).toEqual(few)
    expect((await getBookable(two.number))!.lines[0]!.sizes).toContainEqual({ size: 'XL', stock: 1 })
    const number = await returned(two, 'Too small')
    const change = async () => changeReturnItem(neha, { number, lineId: (await linesOf(number))[0]!.id, outcome: 'XL' })
    expect(await change()).toMatchObject({ ok: false, fieldErrors: { outcome: 'Only 1 left in XL. Choose another size or a refund.' } })
    await setStock(xl.id, 2)
    expect(await change()).toMatchObject({ ok: true })
    expect(await asked(both, 'Too small', 'XL')).toMatchObject({ ok: true })
  })

  it('never promises the last of a size to two items of a return', async () => {
    const order = await delivered([{ id: (await linen('M')).id }, { id: (await linen('L')).id }])
    const number = await returned(order, 'Too small')
    const [neha, xl] = [await actor('assistant'), await linen('XL')]
    await setStock(xl.id, 1)
    const [first, second] = await linesOf(number)
    const change = (line: typeof first, outcome: string) => changeReturnItem(neha, { number, lineId: line!.id, outcome })
    /** Whether the office's page offers the size for each of them. */
    const offered = async () => {
      const changes = await changesOffered((await getReturnDetail(number))!, 'assistant', { exchangesOn: true })
      return [first, second].map((line) => changes.get(line!.id)!.some(({ value }) => value === 'XL'))
    }
    expect(await offered()).toEqual([true, true])
    expect(await change(first, 'XL')).toMatchObject({ ok: true })
    expect(await offered()).toEqual([false, false])
    expect(await change(second, 'XL')).toMatchObject({ ok: false, fieldErrors: { outcome: 'Only 1 left in XL. Choose another size or a refund.' } })
    // Refunded after all, the first leaves it to the second. With one more in stock, both have theirs.
    expect(await change(first, 'refund')).toMatchObject({ ok: true })
    expect(await offered()).toEqual([true, true])
    expect(await change(second, 'XL')).toMatchObject({ ok: true })
    await setStock(xl.id, 2)
    expect(await offered()).toEqual([true, false])
    expect(await change(first, 'XL')).toMatchObject({ ok: true })
    expect(await markPickedUp(neha, { number })).toMatchObject({ ok: true })
    expect(await stockOf(xl.id)).toBe(0)
  })

  it('turns a refund into an exchange for a size in stock, and back, until the parcel has gone', async () => {
    const order = await delivered([{ id: (await linen('M')).id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    const [line] = await linesOf(number)
    const xl = await linen('XL')
    await setStock(xl.id, 0)
    expect(await changeReturnItem(neha, { number, lineId: line!.id, outcome: 'XL' })).toMatchObject({ ok: false, fieldErrors: { outcome: 'Size XL is not in stock. Choose another size or a refund.' } })
    await setStock(xl.id, 1)
    expect(await changeReturnItem(neha, { number, lineId: line!.id, outcome: 'XL' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ resolution: 'exchange', refundAmount: 0 })
    expect((await sent(order.email, 'return-changed'))[0]!.body).toMatch(/exchange RT-\d+ has been updated\. The Linen Shirt in White, size M, will be exchanged for size XL\./)
    expect(await changeReturnItem(neha, { number, lineId: line!.id, outcome: 'refund' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ resolution: 'refund', refundAmount: 1_199_00 })
    expect((await sent(order.email, 'return-changed'))[0]!.body).toContain('we will refund ₹1,199 to your card ending 1111.')
    await markPickedUp(neha, { number })
    expect(await changeReturnItem(neha, { number, lineId: line!.id, outcome: 'XL' })).toMatchObject({ ok: false, message: expect.stringContaining('can no longer be changed') })
  })

  it('records the day it was collected, today or an earlier one, and that is the day the customer reads', async () => {
    const order = await delivered([{ id: (await linen('M')).id }])
    const [user] = await db.insert(users).values({ mobile: order.mobile, email: order.email }).returning()
    await db.update(orders).set({ userId: user!.id }).where(eq(orders.id, order.id))
    await asBrowser(order.browser, () => signInAs(user!.id))
    /** The progress of the return in the customer's account, in plain words. */
    const progress = () =>
      asBrowser(order.browser, async () => renderToStaticMarkup(await ReturnProgress({ ret: (await listAccountReturns())[0]! })).replace(/<[^>]+>/g, ''))
    const number = await returned(order)
    const neha = await actor('assistant')
    const day = (days: number) => istDateValue(addDays(new Date(), days))
    const booked = (await retOf(number)).pickupDate!
    expect(await progress()).toContain(formatWeekdayDate(new Date(`${booked}T12:00:00+05:30`)))

    expect(await markPickedUp(neha, { number, collectedOn: '' })).toMatchObject({ ok: false, fieldErrors: { collectedOn: 'Enter the date it was collected.' } })
    expect(await markPickedUp(neha, { number, collectedOn: day(1) })).toMatchObject({ ok: false, fieldErrors: { collectedOn: 'The date cannot be in the future.' } })
    expect(await markPickedUp(neha, { number, collectedOn: day(-1) })).toMatchObject({ ok: false, fieldErrors: { collectedOn: 'Enter a date after the return was booked.' } })
    // Collected yesterday, two days after it was booked, and marked today.
    await db.update(returns).set({ createdAt: addDays(new Date(), -3) }).where(eq(returns.number, number))
    expect(await markPickedUp(neha, { number, collectedOn: day(-1) })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'picked_up', pickupDate: booked, collectedOn: day(-1) })
    const collected = formatDayMonth(addDays(new Date(), -1))
    expect(await progress()).toContain(`The courier collected the Linen Shirt on ${collected}.`)
    expect(await progress()).toContain(`Picked up, latest update${collected}`)
    expect(await progress()).not.toContain(formatDayMonth(new Date(`${booked}T12:00:00+05:30`)))
    expect((await getReturnDetail(number))!.history[0]).toMatchObject({ action: 'return.picked_up', detail: { collectedOn: day(-1) } })

    // A return collected before the day was kept has the day staff marked it (the migration returns_ways), and one still to be collected none.
    const other = await delivered([{ id: (await linen('M')).id }])
    const waiting = await returned(other)
    await db.update(returns).set({ collectedOn: null })
    await db.execute(sql.raw(statementsOf(migrationNamed('returns_ways')).find((statement) => statement.includes('UPDATE "returns"'))!))
    expect((await retOf(number)).collectedOn).toBe(day(0))
    expect((await retOf(waiting)).collectedOn).toBeNull()
  })

  it('names the new size and the item refunded, when one item is exchanged and another refunded', async () => {
    const [kept, tooSmall] = [await linen('L'), await linen('M')]
    await setStock((await linen('XL')).id, 3)
    const order = await delivered([{ id: kept.id }, { id: tooSmall.id }])
    const [user] = await db.insert(users).values({ mobile: order.mobile, email: order.email }).returning()
    await db.update(orders).set({ userId: user!.id }).where(eq(orders.id, order.id))
    await asBrowser(order.browser, () => signInAs(user!.id))
    const progress = () =>
      asBrowser(order.browser, async () => renderToStaticMarkup(await ReturnProgress({ ret: (await listAccountReturns())[0]! })).replace(/<[^>]+>/g, ''))
    const booked = await asBrowser(order.browser, async () => {
      const info = (await getReturnable(order.number))!
      const [first, second] = info.lines
      return requestReturn({
        orderNumber: order.number,
        lines: [
          { orderLineId: first!.orderLineId, quantity: 1, reason: 'Changed my mind', resolution: 'refund' },
          { orderLineId: second!.orderLineId, quantity: 1, reason: 'Too small', resolution: 'exchange', exchangeSize: 'XL' },
        ],
        pickupDate: info.pickupDates[0],
        refundTo: 'original',
      })
    })
    if (!booked.ok) throw new Error(booked.message)
    const day = formatWeekdayDate(new Date(`${(await retOf(booked.returnNumber)).pickupDate!}T12:00:00+05:30`))
    expect(await progress()).toMatch(
      new RegExp(
        `The courier will collect the Linen Shirt \\(White, size L\\) and the Linen Shirt \\(White, size M\\) on ${day}, .+, and deliver the Linen Shirt in size XL at the same time\\. We check returns within .+ of receiving them, and will then refund ₹[\\d,.]+ for the Linen Shirt \\(White, size L\\) to your card ending 1111\\.`,
      ),
    )
    expect(await markPickedUp(await actor('assistant'), { number: booked.returnNumber, collectedOn: istDateValue(new Date()) })).toMatchObject({ ok: true })
    expect(await progress()).toContain(`The courier collected the Linen Shirt (White, size L) and the Linen Shirt (White, size M) on ${formatDayMonth(new Date())} and delivered the Linen Shirt in size XL. We check returns`)
  })

  it('tells the customer of a new day or address, not of the courier’s details, and of sending it themselves', async () => {
    const order = await delivered([{ id: (await linen('M')).id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    const ret = await retOf(number)
    const a = ret.pickupAddress
    const same = { number, pickupDate: ret.pickupDate!, carrier: 'Delhivery', awb: 'PKP123456', fullName: a.fullName, mobile: a.mobile, line1: a.line1, line2: a.line2, landmark: a.landmark ?? '', city: a.city, pin: a.pin }
    expect(await changePickup(neha, same)).toEqual({ ok: true, message: 'Pickup saved.' })
    expect(await changePickup(neha, same)).toEqual({ ok: false, message: 'Nothing has been changed.' })
    expect(await sent(order.email, 'return-pickup-changed')).toHaveLength(0)
    const day = (await getBookable(order.number))!.pickupDates[5]!
    expect(await changePickup(neha, { ...same, pickupDate: '2020-01-01' })).toMatchObject({ ok: false, fieldErrors: { pickupDate: expect.any(String) } })
    expect(await changePickup(neha, { ...same, pin: '000000' })).toMatchObject({ ok: false, fieldErrors: { pin: expect.any(String) } })
    // The customer reads the address in a message: a link in it would be the shop's own.
    expect(await changePickup(neha, { ...same, fullName: 'Visit www.win.example.com' })).toMatchObject({ ok: false, fieldErrors: { fullName: 'Enter the name without a web or email address.' } })
    expect(await changePickup(neha, { ...same, pickupDate: day, line1: '9 Hill Road', line2: 'Bandra West', city: 'Mumbai', pin: '400050' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ pickupDate: day, awb: 'PKP123456', pickupAddress: { line1: '9 Hill Road', stateCode: '27', stateName: 'Maharashtra' } })
    expect((await sent(order.email, 'return-pickup-changed'))[0]!.body).toContain('from Meera Iyer, 9 Hill Road, Bandra West, Mumbai 400050.')

    expect(await customerSends(neha, { number, carrier: '', awb: '' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ sentBy: 'customer', pickupDate: null, carrier: null, awb: null, exchangeAt: 'after' })
    expect((await sent(order.email, 'return-sent-by-customer'))[0]!.body).toContain('as you will send the parcel yourself')
    expect(await customerSends(neha, { number, awb: 'EM123456789IN' })).toMatchObject({ ok: false, fieldErrors: { carrier: expect.any(String) } })
    // And a pickup after all.
    expect(await changePickup(neha, { ...same, pickupDate: day, awb: '', carrier: '' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ sentBy: 'pickup', pickupDate: day, exchangeAt: 'pickup' })
  })

  it('asks for another day once the day of the pickup has gone, but not to add the courier’s details', async () => {
    const order = await delivered([{ id: (await linen('M')).id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    const { pickupDate, pickupAddress: a } = await retOf(number)
    const same = { number, pickupDate: pickupDate!, carrier: 'Delhivery', awb: 'PKP765432', fullName: a.fullName, mobile: a.mobile, line1: a.line1, line2: a.line2, landmark: a.landmark ?? '', city: a.city, pin: a.pin }
    const later = new Date(new Date(`${pickupDate}T12:00:00+05:30`).getTime() + 4 * 86_400_000)
    expect(await changePickup(neha, { ...same, line1: '15 Hill Road' }, later)).toMatchObject({ ok: false, fieldErrors: { pickupDate: 'This day has passed. Choose the day on which the courier will collect the parcel.' } })
    expect(await changePickup(neha, same, later)).toEqual({ ok: true, message: 'Pickup saved.' })
    expect(await sent(order.email, 'return-pickup-changed')).toHaveLength(0)
    const next = staffPickupDates(await getSettings(), later).firstPickup
    expect(await changePickup(neha, { ...same, line1: '15 Hill Road', pickupDate: next }, later)).toMatchObject({ ok: true })
    expect((await sent(order.email, 'return-pickup-changed'))[0]!.body).toContain('15 Hill Road')
  })

  it('is refused from a page opened before a colleague’s change, which it would undo', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    await setStock(l.id, 3)
    const order = await delivered([{ id: m.id }])
    const number = await returned(order)
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    /** The fields of Change pickup as a page opened now fills them, and what it sends back with them. */
    const opened = async () => {
      const ret = await retOf(number)
      const at = ret.pickupAddress
      return { number, seen: pickupSeen(ret), pickupDate: ret.pickupDate ?? '', carrier: ret.carrier ?? '', awb: ret.awb ?? '', fullName: at.fullName, mobile: at.mobile, line1: at.line1, line2: at.line2, landmark: at.landmark ?? '', city: at.city, pin: at.pin }
    }
    const changedBy = (who: string) => ({ ok: false, conflict: true, message: expect.stringMatching(new RegExp(`^${who} changed this return at \\d.*\\. Open the latest version to see their changes\\.$`)) })

    // Neha's page is open when Arjun corrects the address; she then adds a landmark.
    const page = await opened()
    expect(await changePickup(arjun, { ...page, line1: '9 Hill Road', line2: 'Bandra West', city: 'Mumbai', pin: '400050' })).toMatchObject({ ok: true })
    const saved = await retOf(number)
    expect(await changePickup(neha, { ...page, landmark: 'Opposite the park' })).toEqual(changedBy('Arjun Shah'))
    expect(await customerSends(neha, { number, seen: page.seen, carrier: 'DTDC', awb: 'D1234567' })).toEqual(changedBy('Arjun Shah'))
    expect(await retOf(number)).toEqual(saved)
    expect(await sent(order.email, 'return-pickup-changed')).toHaveLength(1)
    expect(await sent(order.email, 'return-sent-by-customer')).toHaveLength(0)
    // On the latest version, both changes stay.
    expect(await changePickup(neha, { ...(await opened()), landmark: 'Opposite the park' })).toMatchObject({ ok: true })
    expect((await retOf(number)).pickupAddress).toMatchObject({ line1: '9 Hill Road', landmark: 'Opposite the park', pin: '400050' })

    // The customer sends it: an old page neither books a pickup again, nor takes the courier's details away.
    const before = await opened()
    expect(await customerSends(neha, { number, seen: before.seen, carrier: '', awb: '' })).toMatchObject({ ok: true })
    expect(await changePickup(arjun, before)).toMatchObject({ ok: false, conflict: true, message: expect.stringContaining(' changed this return at ') })
    const parcel = { number, seen: (await opened()).seen, carrier: '', awb: '' }
    expect(await customerSends(arjun, { ...parcel, carrier: 'DTDC', awb: 'D1234567' })).toMatchObject({ ok: true })
    expect(await customerSends(neha, { ...parcel, carrier: 'Blue Dart' })).toEqual(changedBy('Arjun Shah'))
    expect(await retOf(number)).toMatchObject({ sentBy: 'customer', carrier: 'DTDC', awb: 'D1234567' })

    // An item's outcome: the customer asked Arjun for the refund, and an old page still offers another size.
    const itemOpened = async () => {
      const [line] = await linesOf(number)
      return { number, lineId: line!.id, seen: itemSeen(await retOf(number), line!) }
    }
    expect(await changeReturnItem(neha, { ...(await itemOpened()), outcome: 'L' })).toMatchObject({ ok: true })
    const item = await itemOpened()
    expect(await changeReturnItem(arjun, { ...item, outcome: 'refund' })).toMatchObject({ ok: true })
    expect(await changeReturnItem(neha, { ...item, outcome: 'M' })).toEqual(changedBy('Arjun Shah'))
    expect((await linesOf(number))[0]!.exchangeSize).toBeNull()
  })

  it('sends the new size on its own once the old one is back, and that completes the exchange', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    await setStock(l.id, 3)
    await savePolicies({ exchangeHandover: 'after' })
    try {
      const order = await delivered([{ id: m.id }])
      const number = await returned(order, 'Too small', 'L')
      expect((await retOf(number)).exchangeAt).toBe('after')
      const neha = await actor('assistant')
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      const parcel = { number, carrier: 'Delhivery', awb: nextAwb(), sentOn: today }
      expect(await sendNewSize(neha, parcel)).toMatchObject({ ok: false, message: expect.stringMatching(/has not been (collected|received) yet, so its new size cannot be sent\./) })
      await markPickedUp(neha, { number })
      // Nothing was handed over at the pickup.
      expect(await stockOf(l.id)).toBe(3)
      await markReceived(neha, { number, lines: [{ id: (await linesOf(number))[0]!.id, restock: true }] })
      expect(await markExchanged(neha, { number })).toMatchObject({ ok: false, message: `First send the new size for return ${number}, then mark it as exchanged.` })
      expect(await closeReturn(await actor('owner'), { number, reason: 'refunded' })).toMatchObject({ ok: false })
      expect(await sendNewSize(neha, parcel)).toMatchObject({ ok: true })
      expect(await stockOf(l.id)).toBe(2)
      expect(await retOf(number)).toMatchObject({ status: 'exchanged', exchangeCarrier: 'Delhivery', exchangeSentOn: today })
      expect((await sent(order.email, 'return-new-size-sent'))[0]!.body).toMatch(/We have dispatched size L for your Stitchford exchange RT-\d+ with Delhivery/)
      expect(await sendNewSize(neha, parcel)).toMatchObject({ ok: false })
    } finally {
      await savePolicies({ exchangeHandover: 'pickup' })
    }
  })

  it('keeps the tracking link of every parcel of a return once its courier has been renamed', async () => {
    const [m, l] = [await linen('M'), await linen('L')]
    for (const size of [m, l]) await setStock(size.id, 5)
    const neha = await actor('assistant')
    const { couriers } = (await getSettings()).delivery
    const [exchanged, refusedOne] = [await delivered([{ id: m.id }]), await delivered([{ id: m.id }])]
    for (const order of [exchanged, refusedOne]) {
      const [user] = await db.insert(users).values({ mobile: order.mobile, email: order.email }).returning()
      await db.update(orders).set({ userId: user!.id }).where(eq(orders.id, order.id))
      await asBrowser(order.browser, () => signInAs(user!.id))
    }
    const [exchange, unwanted] = [await returned(exchanged, 'Too small', 'L'), await returned(refusedOne, 'Too small')]
    const links = async (order: Placed) => {
      const ret = (await asBrowser(order.browser, () => listAccountReturns()))[0]!
      return [ret.parcel, ret.newSize?.parcel, ret.sentBack?.parcel].map((parcel) => parcel?.trackingUrl)
    }
    const carrier = 'Shree Maruti'
    try {
      await saveCouriers([{ name: carrier, trackingUrl: 'https://track.example.in/{number}', on: true }])
      for (const [number, awb] of [[exchange, '88312045011'], [unwanted, '88312045012']] as const) expect(await customerSends(neha, { number, carrier, awb })).toMatchObject({ ok: true })
      expect(await markReceived(neha, { number: exchange, lines: [{ id: (await linesOf(exchange))[0]!.id, restock: true }] })).toMatchObject({ ok: true })
      expect(await markReceived(neha, { number: unwanted, lines: [{ id: (await linesOf(unwanted))[0]!.id, received: '1', restock: '0', accepted: false, refusal: 'The item has been worn' }] })).toMatchObject({ ok: true })
      expect(await sendNewSize(neha, { number: exchange, carrier, awb: '88312045013', sentOn: istDateValue(new Date()) })).toMatchObject({ ok: true })
      expect(await sendBackRefused(neha, { number: unwanted, carrier, awb: '88312045014' })).toMatchObject({ ok: true })
      const kept = async () => [await links(exchanged), await links(refusedOne)]
      const page = (awb: string) => `https://track.example.in/${awb}`
      const before = [
        [page('88312045011'), page('88312045013'), undefined],
        [page('88312045012'), undefined, page('88312045014')],
      ]
      expect(await kept()).toEqual(before)
      await saveCouriers([{ name: 'Shree Maruti Express', trackingUrl: 'https://new.example.in/{number}', on: true }])
      expect(await kept()).toEqual(before)
    } finally {
      await saveCouriers(couriers)
    }
  })

  it('takes from stock only the new sizes that the page showed, at the pickup and in a parcel of their own', async () => {
    const [m, l, xl] = [await linen('M'), await linen('L'), await linen('XL')]
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    /** What the dialogs of a page opened now send back. */
    const opened = async (number: string) => ({ number, seen: newSizesSeen(await retOf(number), await linesOf(number)) })
    const change = async (number: string, outcome: string) => expect(await changeReturnItem(arjun, { number, lineId: (await linesOf(number))[0]!.id, outcome })).toMatchObject({ ok: true })
    const changed = { ok: false, conflict: true, message: expect.stringMatching(/^Arjun Shah changed this return at \d.*\. Open the latest version to see their changes\.$/) }

    // Handed over by the courier. Meanwhile the customer asked Arjun for size XL.
    const first = await delivered([{ id: m.id }])
    for (const size of [l, xl]) await setStock(size.id, 5)
    const picked = await returned(first, 'Too small', 'L')
    const page = await opened(picked)
    await change(picked, 'XL')
    expect(await markPickedUp(neha, page)).toEqual(changed)
    expect([await stockOf(l.id), await stockOf(xl.id), (await retOf(picked)).status]).toEqual([5, 5, 'pickup_scheduled'])
    expect(await markPickedUp(neha, await opened(picked))).toMatchObject({ ok: true })
    expect([await stockOf(l.id), await stockOf(xl.id)]).toEqual([5, 4])

    // Sent on its own: packed from a page that still showed the first size.
    await savePolicies({ exchangeHandover: 'after' })
    try {
      const second = await delivered([{ id: m.id }])
      for (const size of [l, xl]) await setStock(size.id, 5)
      const number = await returned(second, 'Too small', 'L')
      expect(await markPickedUp(neha, await opened(number))).toMatchObject({ ok: true })
      const parcel = { ...(await opened(number)), carrier: 'Delhivery', awb: nextAwb(), sentOn: today }
      await change(number, 'XL')
      expect(await sendNewSize(neha, parcel)).toEqual(changed)
      expect([await stockOf(l.id), await stockOf(xl.id), (await retOf(number)).exchangeSentOn]).toEqual([5, 5, null])
      expect(await sendNewSize(neha, { ...parcel, ...(await opened(number)) })).toMatchObject({ ok: true })
      expect([await stockOf(l.id), await stockOf(xl.id)]).toEqual([5, 4])
    } finally {
      await savePolicies({ exchangeHandover: 'pickup' })
    }
  })

  it('sends the size asked for when it has been renamed meanwhile, never another given its old name', async () => {
    const [m, l, xl] = [await linen('M'), await linen('L'), await linen('XL')]
    const rename = async (from: string, to: string) => expect(await renameSize(await actor('manager'), 'the-linen-shirt', from, to)).toMatchObject({ ok: true })
    await savePolicies({ exchangeHandover: 'after' })
    try {
      const order = await delivered([{ id: m.id }])
      for (const size of [l, xl]) await setStock(size.id, 3)
      const number = await returned(order, 'Too small', 'L')
      const neha = await actor('assistant')
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      await markPickedUp(neha, { number })
      await rename('L', 'Large')
      await markReceived(neha, { number, lines: [{ id: (await linesOf(number))[0]!.id, restock: true }] })
      await rename('XL', 'L')
      expect(await sendNewSize(neha, { number, carrier: 'Delhivery', awb: nextAwb(), sentOn: today })).toMatchObject({ ok: true })
      expect([await stockOf(l.id), await stockOf(xl.id)]).toEqual([2, 3])
      expect((await sent(order.email, 'return-new-size-sent'))[0]!.body).toContain('We have dispatched size Large for your Stitchford exchange')
    } finally {
      await rename('L', 'XL')
      await rename('Large', 'L')
      await savePolicies({ exchangeHandover: 'pickup' })
    }
  })

  it('keeps the account for the refund and pays to it, with the courier charge apart', async () => {
    const order = await delivered([{ id: (await linen('M')).id }])
    const number = await returned(order)
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    expect(await saveRefundAccount(neha, { number, method: 'upi', upiId: 'not an id' })).toMatchObject({ ok: false, fieldErrors: { upiId: expect.any(String) } })
    expect(await saveRefundAccount(neha, { number, method: 'upi', upiId: 'meera@okaxis' })).toMatchObject({ ok: true })
    expect(await addReturnNote(neha, { number, body: 'Prefers a call after 5 pm.' })).toEqual({ ok: true, message: 'Note added.' })
    expect((await getReturnDetail(number))!.notes).toEqual([expect.objectContaining({ body: 'Prefers a call after 5 pm.', staffName: 'Neha Kulkarni' })])
    // History never holds the whole account.
    const { history } = (await getReturnDetail(number))!
    expect(JSON.stringify(history)).not.toContain('meera@okaxis')
    await customerSends(neha, { number, carrier: 'DTDC', awb: 'D1234567' })
    await markReceived(neha, { number, lines: [{ id: (await linesOf(number))[0]!.id, restock: true }] })
    const pay = { number, amount: '1199', method: 'saved', account: accountMark((await retOf(number)).refundAccount!), reference: 'UTR770011', courierPaid: 'on', courierReference: 'UTR770012' }
    expect(await refundReturn(arjun, { ...pay, courierAmount: '9000' })).toMatchObject({ ok: false, fieldErrors: { courierAmount: expect.stringMatching(/^Enter an amount of up to ₹[\d,]+, the maximum promised to the customer\.$/) } })
    expect(await refundReturn(arjun, { ...pay, courierAmount: '120' })).toMatchObject({ ok: true })
    const ret = await retOf(number)
    expect(ret).toMatchObject({ status: 'refunded', refundAmount: 1_199_00, courierPaid: 120_00, courierPaidReference: 'UTR770012' })
    expect(await db.select().from(refunds).where(eq(refunds.returnId, ret.id))).toEqual([expect.objectContaining({ amount: 1_199_00, method: 'upi', status: 'processed' })])
    const messages = await sent(order.email, 'return-refunded')
    expect(messages).toHaveLength(1)
    // Nor does a message.
    expect(messages[0]!.body).toContain('UPI ID me••••@okaxis')
    expect(messages[0]!.body).not.toContain('meera@okaxis')
    expect(messages[0]!.body).toContain('₹120')
  })

  it('gives the order’s fees back once, however many of its returns are refunded together', async () => {
    const order = await delivered([{ id: (await linen('M')).id }, { id: (await linen('L')).id }], { method: 'cod' })
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const numbers: string[] = []
    for (const line of await orderLinesOf(order)) {
      const booked = await bookReturn(neha, { number: order.number, lines: [{ orderLineId: line.id, quantity: 1, reason: 'Arrived damaged', outcome: 'refund' }], sentBy: 'customer' })
      if (!booked.ok || !booked.returnNumber) throw new Error('The return was not booked.')
      numbers.push(booked.returnNumber)
      await markReceived(neha, { number: booked.returnNumber, lines: (await linesOf(booked.returnNumber)).map((l) => ({ id: l.id, restock: false })) })
    }
    // Two items take the shop's offer: each is refunded for its share of what was paid.
    const each = (await retOf(numbers[0]!)).refundAmount
    const pay = (number: string, i: number) => refundReturn(arjun, { number, amount: String(each / 100), fees: 'on', method: 'upi', upiId: 'meera@okaxis', reference: `UTR99001${i}` })
    const results = await Promise.all(numbers.map(pay))
    // Both read the fees before either was recorded: the second is refused, never paid twice.
    expect(results.map((r) => r.ok).sort()).toEqual([false, true])
    expect(results.find((r) => !r.ok)!.message).toMatch(/^The order’s fees have already been refunded/)
    const paid = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    expect(paid.map((r) => [r.amount, r.codFee])).toEqual([[each + 49_00, 49_00]])
    // Reloaded, the second is refunded for its item alone.
    const second = numbers[results.findIndex((r) => !r.ok)]!
    expect(await pay(second, 9)).toMatchObject({ ok: true })
    expect(await retOf(second)).toMatchObject({ status: 'refunded', refundAmount: each })
  })
})

/** Two shirts back with us in one return the customer sent: the M to refund, the L to exchange for size S, in a parcel of its own. */
async function mixed() {
  const order = await delivered([{ id: (await linen('M')).id }, { id: (await linen('L')).id }])
  await setStock((await linen('S')).id, 1)
  const neha = await actor('assistant')
  const [m, l] = await orderLinesOf(order)
  const booked = await bookReturn(neha, {
    number: order.number,
    lines: [
      { orderLineId: m!.id, quantity: 1, reason: 'Too big', outcome: 'refund' },
      { orderLineId: l!.id, quantity: 1, reason: 'Too big', outcome: 'S' },
    ],
    sentBy: 'customer',
  })
  if (!booked.ok || !booked.returnNumber) throw new Error('The return was not booked.')
  const number = booked.returnNumber
  const lines = await linesOf(number)
  const receive = (extra: object = {}) => markReceived(neha, { number, lines: [{ id: lines[0]!.id, restock: true, ...extra }, { id: lines[1]!.id, restock: true }] })
  return { order, number, exchange: lines[1]!.id, receive, paid: lines.map((line) => line.paid), today: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) }
}
const inRupees = (paise: number) => String(paise / 100)

describe('an exchange whose new size is out of stock', () => {
  it('is marked in the lists of returns until the size is back, changed or handed over', async () => {
    const [s, order] = [await linen('S'), await delivered([{ id: (await linen('M')).id, quantity: 2 }])]
    await setStock(s.id, 5)
    const number = await returned(order, 'Too big', 'S')
    const short = async () => (await listReturns({ q: number })).rows[0]!.short
    expect(await short()).toBeNull()
    await setStock(s.id, 1)
    expect(await short()).toEqual({ size: 'S', stock: 1 })
    await setStock(s.id, 0)
    expect(await short()).toEqual({ size: 'S', stock: 0 })
    expect((await overviewWork()).toPickUp.rows.find((r) => r.number === number) ?? { short: { size: 'S', stock: 0 } }).toMatchObject({ short: { size: 'S', stock: 0 } })
    await setStock(s.id, 2)
    expect(await short()).toBeNull()
    // The new size leaves with the courier, and nothing is short from then on.
    expect(await markPickedUp(await actor('assistant'), { number })).toMatchObject({ ok: true })
    expect(await stockOf(s.id)).toBe(0)
    expect(await short()).toBeNull()
    await setStock(s.id, 8)
  })

  it('counts two items of one return together when both are to become the same size', async () => {
    const [s, order] = [await linen('S'), await delivered([{ id: (await linen('M')).id }, { id: (await linen('L')).id }])]
    await setStock(s.id, 5)
    const number = await returned(order, 'Too big', 'S')
    await setStock(s.id, 1)
    expect((await listReturns({ q: number })).rows[0]!.short).toEqual({ size: 'S', stock: 1 })
    await setStock(s.id, 2)
    expect((await listReturns({ q: number })).rows[0]!.short).toBeNull()
    await setStock(s.id, 8)
  })
})

describe('a return with an item to refund and a new size to send', () => {
  /** How many returns wait: in the list's shortcuts and on the Overview, and in the navigation. */
  const waiting = async () => {
    const queues = await returnQueueCounts()
    expect((await overviewWork()).toClose.total).toBe(queues.toClose)
    return { toClose: queues.toClose, open: (await navigationCounts()).returns }
  }

  it('sends the new size first, and still waits for it when the refund went first', async () => {
    const { order, number, receive, paid, today } = await mixed()
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const before = await waiting()
    expect(await receive()).toMatchObject({ ok: true, message: expect.stringContaining(`Next, send the new size, then refund ${formatINR(paid[0]!)}.`) })
    const received = { toClose: before.toClose + 1, open: before.open }
    expect(await waiting()).toEqual(received)

    expect(await refundReturn(arjun, { number, amount: inRupees(paid[0]!), method: 'original' })).toMatchObject({ ok: true })
    expect(await waiting()).toEqual(received)
    expect((await listReturns({ q: number, status: 'to_complete' })).rows).toMatchObject([{ number, status: 'refunded', toSend: true }])
    expect(await eraseByStaff(arjun, { customer: guestRef(order.mobile) })).toMatchObject({ ok: false, message: expect.stringContaining(`Return ${number} is still in progress.`) })

    expect(await sendNewSize(neha, { number, carrier: 'Delhivery', awb: nextAwb(), sentOn: today })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'refunded', refundAmount: paid[0]!, exchangeCarrier: 'Delhivery' })
    expect(await waiting()).toEqual({ toClose: before.toClose, open: before.open - 1 })
    expect((await listReturns({ q: number, status: 'to_complete' })).total).toBe(0)
    expect((await listReturns({ q: number })).rows).toMatchObject([{ status: 'refunded', toSend: false }])
    expect(await eraseByStaff(arjun, { customer: guestRef(order.mobile) })).toMatchObject({ ok: true })
  })

  it('refunds the other item as well when its size sells out after the first refund, and nothing twice', async () => {
    const { order, number, exchange, receive, paid, today } = await mixed()
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const [first, second] = paid as [number, number]
    const [user] = await db.insert(users).values({ mobile: order.mobile, email: order.email }).returning()
    await db.update(orders).set({ userId: user!.id }).where(eq(orders.id, order.id))
    await asBrowser(order.browser, () => signInAs(user!.id))
    /** What the customer's account shows of it. */
    const theirs = () => asBrowser(order.browser, async () => (await listAccountReturns())[0]!)
    const later = addDays(new Date(), 60)

    await receive()
    expect(await refundReturn(arjun, { number, amount: inRupees(first), method: 'original' })).toMatchObject({ ok: true })
    expect(await theirs()).toMatchObject({ status: 'refunded', refundAmount: first, refundedBefore: 0 })
    expect(isActiveReturn(await theirs(), later)).toBe(true)
    await setStock((await linen('S')).id, 0)
    const parcel = { number, carrier: 'Delhivery', awb: nextAwb(), sentOn: today }
    expect(await sendNewSize(neha, parcel)).toMatchObject({ ok: false, message: expect.stringContaining('is out of stock') })

    // Another size: the return stays as it is, and nothing is said of a refund.
    await setStock((await linen('XL')).id, 1)
    expect(await changeReturnItem(neha, { number, lineId: exchange, outcome: 'XL' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'refunded', refundAmount: first })
    const told = (await sent(order.email, 'return-changed'))[0]!.body
    expect(told).toContain('The Linen Shirt in White, size L, will be exchanged for size XL.')
    expect(told).not.toContain('refund')

    // A refund: received again, with only that item's amount due.
    expect(await changeReturnItem(neha, { number, lineId: exchange, outcome: 'refund' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'received', refundAmount: second })
    expect((await sent(order.email, 'return-changed'))[0]!.body).toContain(`We will refund ${formatINR(second)} to your card ending 1111.`)
    expect(await theirs()).toMatchObject({ status: 'received', refundAmount: first + second, refundedBefore: first, refundExpectedBy: null, refundedAt: null, lines: [{ inRefund: false }, { inRefund: true }] })
    // Nor does the download say that the amount still due was refunded with the first.
    expect(await rowsOf(exportReturns({ q: number }))).toMatchObject([{ status: 'Received', refundAmount: second, refundedAt: null }])
    expect(await sendNewSize(neha, parcel)).toMatchObject({ ok: false, message: `Return ${number} has no new size to send.` })
    const pay = (amount: number) => refundReturn(arjun, { number, amount: inRupees(amount), method: 'original' })
    expect(await pay(first + second)).toMatchObject({ ok: false, fieldErrors: { amount: `The maximum refund for this return is ${formatINR(second)}, the value of the items returned for a refund.` } })
    expect(await pay(second)).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'refunded', refundAmount: first + second })
    expect((await orderOf(order.number)).paymentStatus).toBe('refunded')
    expect(await theirs()).toMatchObject({ status: 'refunded', refundAmount: first + second, refundedBefore: first })
    expect(await rowsOf(exportReturns({ q: number }))).toMatchObject([{ status: 'Refunded', refundAmount: first + second, refundedAt: expect.any(Date) }])
    expect(isActiveReturn(await theirs(), later)).toBe(false)
    // Each refund's credit note is for its own item.
    expect((await creditNotesOf(order.id)).map((note) => [note.amount, note.rows.map((r) => [r.row, r.quantity, r.total])])).toEqual([
      [first, [[0, 1, first]]],
      [second, [[1, 1, second]]],
    ])
  })

  it('takes the return fee once, and closed instead of refunded again, stays refunded for what was paid', async () => {
    await savePolicies({ returnFee: 99_00 })
    try {
      const { order, number, exchange, receive, paid } = await mixed()
      const arjun = await actor('manager')
      await receive()
      const [first, second] = paid as [number, number]
      expect(await retOf(number)).toMatchObject({ refundAmount: first - 99_00, fee: 99_00 })
      expect(await refundReturn(arjun, { number, amount: inRupees(first - 99_00), method: 'original' })).toMatchObject({ ok: true })
      expect(await changeReturnItem(arjun, { number, lineId: exchange, outcome: 'refund' })).toMatchObject({ ok: true })
      expect(await retOf(number)).toMatchObject({ status: 'received', refundAmount: second })
      // More than the item's worth is refused: the fee is not given back with it.
      expect(await refundReturn(arjun, { number, amount: inRupees(second + 99_00), method: 'original' })).toMatchObject({ ok: false, fieldErrors: { amount: expect.any(String) } })
      expect(await issueRefund(arjun, { number: order.number, amount: inRupees(second), reason: 'other', method: 'original' })).toMatchObject({ ok: true })
      expect(await closeReturn(arjun, { number, reason: 'refunded' })).toMatchObject({ ok: true })
      expect(await retOf(number)).toMatchObject({ status: 'refunded', refundAmount: first - 99_00 })
    } finally {
      await savePolicies({ returnFee: 0 })
    }
  })
})

describe('items not accepted', () => {
  it('are sent back before the return can be closed, unless the customer does not want them', async () => {
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const notAccepted = async () => {
      const order = await delivered([{ id: (await linen('M')).id }])
      const number = await returned(order)
      await markPickedUp(neha, { number })
      await markReceived(neha, { number, lines: [{ id: (await linesOf(number))[0]!.id, restock: '0', accepted: false, refusal: 'The item has been worn' }] })
      return { order, number }
    }
    const first = await notAccepted()
    for (const reason of ['refused', 'refunded', 'other']) {
      expect(await closeReturn(arjun, { number: first.number, reason, note: 'Closed' }), reason).toMatchObject({ ok: false, message: expect.stringContaining('have not been sent back yet') })
    }
    expect(await sendBackRefused(neha, { number: first.number, carrier: 'Delhivery', awb: nextAwb() })).toMatchObject({ ok: true })
    expect(await retOf(first.number)).toMatchObject({ status: 'closed', sentBackCarrier: 'Delhivery' })

    const second = await notAccepted()
    expect(await closeReturn(neha, { number: second.number, reason: 'not_wanted' })).toMatchObject({ ok: false })
    expect(await closeReturn(arjun, { number: second.number, reason: 'not_wanted' })).toMatchObject({ ok: true, message: `Return ${second.number} closed without a refund.` })
    expect(await retOf(second.number)).toMatchObject({ status: 'closed', sentBackAt: null, notWantedAt: expect.any(Date) })
    const [closed] = (await getReturnDetail(second.number))!.history
    expect([closed!.label, auditDetail(closed!.action, closed!.detail)]).toEqual(['Closed without a refund', 'Customer does not want the items back.'])
    expect(await sent(second.order.email, 'return-sent-back')).toHaveLength(0)
    expect(await sendBackRefused(neha, { number: second.number, carrier: 'Delhivery', awb: nextAwb() })).toMatchObject({ ok: false })
  })

  it('that the customer does not want back leave what else is due as it is', async () => {
    const { number, receive, today } = await mixed()
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    expect(await receive({ restock: '0', accepted: false, refusal: 'A button is missing' })).toMatchObject({ ok: true })
    // The new size is still to be sent.
    expect(await closeReturn(arjun, { number, reason: 'not_wanted' })).toMatchObject({ ok: true, message: 'Saved. The items will not be sent back to the customer.' })
    expect(await retOf(number)).toMatchObject({ status: 'received', notWantedAt: expect.any(Date) })
    expect(await closeReturn(arjun, { number, reason: 'not_wanted' })).toMatchObject({ ok: false, message: `Return ${number} has no items to send back.` })
    expect(await sendNewSize(neha, { number, carrier: 'Delhivery', awb: nextAwb(), sentOn: today })).toMatchObject({ ok: true })
    expect((await retOf(number)).status).toBe('exchanged')

    // On a refunded return, it is what was left to do.
    const other = await delivered([{ id: (await linen('M')).id }, { id: (await linen('L')).id }])
    const back = await returned(other)
    await markPickedUp(neha, { number: back })
    const [m, l] = await linesOf(back)
    await markReceived(neha, { number: back, lines: [{ id: m!.id, restock: true }, { id: l!.id, restock: '0', accepted: false, refusal: 'The item has been worn' }] })
    expect(await refundReturn(arjun, { number: back, amount: inRupees(m!.paid), method: 'original' })).toMatchObject({ ok: true })
    expect(await eraseByStaff(arjun, { customer: guestRef(other.mobile) })).toMatchObject({ ok: false, message: expect.stringContaining(`Return ${back} is still in progress.`) })
    expect(await closeReturn(arjun, { number: back, reason: 'refunded' })).toMatchObject({ ok: false })
    expect(await closeReturn(arjun, { number: back, reason: 'not_wanted', note: 'Told us by phone' })).toMatchObject({ ok: true })
    expect(await retOf(back)).toMatchObject({ status: 'refunded', refundAmount: m!.paid })
    const [kept] = (await getReturnDetail(back))!.history
    expect([kept!.label, auditDetail(kept!.action, kept!.detail)]).toEqual(['Items not sent back', 'Customer does not want the items back. Told us by phone'])
    expect(await eraseByStaff(arjun, { customer: guestRef(other.mobile) })).toMatchObject({ ok: true })
  })
})

describe('a return refunded once, with nothing left to refund for the rest of it', () => {
  /** Three shirts back: one refunded, one changed to a refund after that, one not accepted. Then all that was left of the order was refunded, for another reason. */
  async function refundedOnce() {
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const order = await delivered([{ id: (await linen('S')).id }, { id: (await linen('M')).id }, { id: (await linen('L')).id }])
    await setStock((await linen('XL')).id, 2)
    const [s, m, l] = await orderLinesOf(order)
    const booked = await bookReturn(neha, {
      number: order.number,
      lines: [s, m, l].map((line, i) => ({ orderLineId: line!.id, quantity: 1, reason: 'Too big', outcome: i === 1 ? 'XL' : 'refund' })),
      sentBy: 'customer',
    })
    if (!booked.ok || !booked.returnNumber) throw new Error('The return was not booked.')
    const number = booked.returnNumber
    const lines = await linesOf(number)
    expect(await markReceived(neha, { number, lines: lines.map((line, i) => ({ id: line.id, restock: '0', ...(i === 2 ? { accepted: false, refusal: 'The item has been washed' } : {}) })) })).toMatchObject({ ok: true })
    const first = (await retOf(number)).refundAmount
    expect(await refundReturn(arjun, { number, amount: inRupees(first), method: 'original' })).toMatchObject({ ok: true })
    expect(await changeReturnItem(neha, { number, lineId: lines[1]!.id, outcome: 'refund' })).toMatchObject({ ok: true })
    expect(await issueRefund(arjun, { number: order.number, amount: inRupees(order.total - first), reason: 'goodwill', method: 'original' })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'received', refundAmount: 0 })
    return { order, number, first }
  }
  const row = async (number: string) => (await rowsOf(exportReturns({ q: number }))).map((r) => [r.status, r.outcome, r.refundAmount])

  it('ends as refunded for what it refunded, sent back or not, and the customer reads the same', async () => {
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const { order, number, first } = await refundedOnce()
    const [user] = await db.insert(users).values({ mobile: order.mobile, email: order.email }).returning()
    await db.update(orders).set({ userId: user!.id }).where(eq(orders.id, order.id))
    await asBrowser(order.browser, () => signInAs(user!.id))
    const progress = () => asBrowser(order.browser, async () => renderToStaticMarkup(await ReturnProgress({ ret: (await listAccountReturns())[0]! })).replace(/<[^>]+>/g, ''))
    const refunded = `We have refunded ${formatINR(first)} for the Linen Shirt (White, size S). It will reach your card ending 1111 by `
    const rest = 'No refund was due for the Linen Shirt (White, size M). We could not accept the Linen Shirt (White, size L): The item has been washed.'
    expect(await progress()).toContain(refunded)
    expect(await progress()).toContain(rest)
    expect(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: nextAwb() })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'refunded', refundAmount: first })
    expect(await row(number)).toEqual([['Refunded', 'Refund', first]])
    expect(await progress()).toContain(refunded)
    expect(await progress()).toContain(`${rest} We dispatched it back to you on `)

    const other = await refundedOnce()
    expect(await closeReturn(arjun, { number: other.number, reason: 'not_wanted' })).toMatchObject({ ok: true, message: 'Saved. The items will not be sent back to the customer.' })
    expect(await retOf(other.number)).toMatchObject({ status: 'refunded', refundAmount: other.first })
  })
})

describe('a return with a parcel still to send', () => {
  it('is found by the lists, and by a size renamed, as its own page sees it, in every state', async () => {
    const order = await delivered([{ id: (await linen('M')).id }])
    const [bought] = await orderLinesOf(order)
    const { shippingAddress } = await orderOf(order.number)
    const [yes, no] = [new Date(), null]
    const states = returns.status.enumValues.flatMap((status) =>
      (['pickup', 'after'] as const).flatMap((exchangeAt) =>
        [yes, no].flatMap((sentBackAt) =>
          [yes, no].flatMap((notWantedAt) =>
            ['2026-10-30', no].flatMap((exchangeSentOn) =>
              [
                { exchangeSize: 'L', accepted: true, receivedQuantity: 1 },
                { exchangeSize: 'L', accepted: null, receivedQuantity: null },
                { exchangeSize: 'L', accepted: true, receivedQuantity: 0 },
                { exchangeSize: 'L', accepted: false, receivedQuantity: 1 },
                { exchangeSize: null, accepted: true, receivedQuantity: 1 },
                { exchangeSize: null, accepted: false, receivedQuantity: 1 },
              ].map((line) => ({ ret: { status, exchangeAt, sentBackAt, notWantedAt, exchangeSentOn }, line })),
            ),
          ),
        ),
      ),
    )
    const made = await db
      .insert(returns)
      .values(states.map(({ ret }, i) => ({ ...ret, number: `RT-${800_000 + i}`, orderId: order.id, resolution: 'refund' as const, refundAmount: 0, pickupAddress: shippingAddress })))
      .returning()
    await db.insert(returnLines).values(states.map(({ line }, i) => ({ ...line, returnId: made[i]!.id, orderLineId: bought!.id, quantity: 1, paid: 0, reason: 'Too big' })))
    const facts = made.map((ret, i): ReturnFacts & { id: string } => ({ ...ret, lines: [{ ...states[i]!.line, quantity: 1, newSizeQuantity: null }] }))
    const found = async (which: SQL) => new Set((await db.select({ id: returns.id }).from(returns).where(and(eq(returns.orderId, order.id), which))).map((r) => r.id))
    const toSend = facts.filter((ret) => newSizesToSend(ret) || itemsToSendBack(ret))
    expect(toSend.length).toBeGreaterThan(20)
    expect(await found(parcelToSend)).toEqual(new Set(toSend.map((r) => r.id)))
    const over = new Set(['refunded', 'exchanged', 'closed', 'cancelled'])
    expect(await found(returnOpen)).toEqual(new Set(facts.filter((ret) => !over.has(ret.status) || toSend.includes(ret)).map((r) => r.id)))
    const toCome = facts.filter((ret) => !['exchanged', 'closed', 'cancelled'].includes(ret.status) && !newSizeGone(ret))
    expect(toSend.filter(newSizesToSend).every((ret) => toCome.includes(ret))).toBe(true)
    expect(await found(newSizeToCome)).toEqual(new Set(toCome.map((r) => r.id)))
    await db.delete(returns).where(eq(returns.orderId, order.id))
  })
})

describe('the rules the owner sets', () => {
  it('take a return fee from the refund, never when the fault is ours, as the order was sold', async () => {
    const free = await delivered([{ id: (await linen('M')).id }])
    await savePolicies({ returnFee: 99_00 })
    try {
      const order = await delivered([{ id: (await linen('M')).id }])
      expect((await orderOf(order.number)).returnFee).toBe(99_00)
      expect((await sent(order.email, 'order-delivered'))[0]!.body).toContain('a fee of ₹99 is deducted from the refund for a return')
      const number = await returned(order)
      expect(await retOf(number)).toMatchObject({ refundAmount: 1_100_00, fee: 99_00 })
      // An order placed while returns were free stays so.
      expect(await retOf(await returned(free))).toMatchObject({ refundAmount: 1_199_00, fee: 0 })
      const faulty = await delivered([{ id: (await linen('M')).id }])
      expect(await retOf(await returned(faulty, 'Delivery arrived late'))).toMatchObject({ refundAmount: 1_199_00, fee: 0 })
      expect(JSON.stringify(await getPage('/help/returns'))).toContain('A fee of ₹99 is deducted from the refund for each return.')
    } finally {
      await savePolicies({ returnFee: 0 })
    }
    expect(JSON.stringify(await getPage('/help/returns'))).not.toContain('A fee of')
  })

  it('offer the same size again only when the fault is ours, and no exchange while they are off', async () => {
    const m = await linen('M')
    await setStock(m.id, 5)
    const order = await delivered([{ id: m.id }])
    expect(await asked(order, 'Too big', 'M')).toMatchObject({ ok: false })
    await savePolicies({ exchangesOn: false })
    try {
      expect(await asked(order, 'Too big', 'L')).toMatchObject({ ok: false, message: expect.stringContaining('Exchanges are currently unavailable') })
      const page = JSON.stringify(await getPage('/help/returns'))
      expect(page).not.toContain('Exchanges for another size are free')
    } finally {
      await savePolicies({ exchangesOn: true })
    }
    const number = await returned(order, 'Arrived damaged', 'M')
    expect((await linesOf(number))[0]).toMatchObject({ exchangeSize: 'M', ourFault: true })
  })

  it('know the size bought by what it is, whatever it has been named since', async () => {
    const [l, xl] = [await linen('L'), await linen('XL')]
    const rename = async (from: string, to: string) => expect(await renameSize(await actor('manager'), 'the-linen-shirt', from, to)).toMatchObject({ ok: true })
    const order = await delivered([{ id: l.id }])
    for (const size of [l, xl]) await setStock(size.id, 3)
    await rename('L', 'Large')
    await rename('XL', 'L')
    try {
      // The order reads "L", which is now the name of the next size up.
      const [bought] = await orderLinesOf(order)
      expect(bought!.size).toBe('L')
      expect((await getBookable(order.number))!.lines[0]!.size).toBe('Large')
      const others = (await sizesInStock(bought!, false)).map(({ size }) => size)
      expect(others).toContain('L')
      expect(others).not.toContain('Large')
      expect(await asked(order, 'Too small', 'Large')).toEqual({ ok: false, message: 'Size Large is no longer in stock. Please choose another size or a refund.' })
      const number = await returned(order, 'Too small', 'L')
      await markPickedUp(await actor('assistant'), { number })
      expect([await stockOf(l.id), await stockOf(xl.id)]).toEqual([3, 2])
    } finally {
      await rename('L', 'XL')
      await rename('Large', 'L')
    }
  })

  it('keep on an order how its items were sold: for exchange only, or not returnable, unless the fault is ours', async () => {
    const [product] = await db.select().from(products).where(eq(products.slug, 'the-linen-shirt'))
    expect(JSON.stringify(await getPage('/legal/terms'))).not.toContain('Some items cannot be returned')
    await db.update(products).set({ details: { ...product!.details, exchangeOnly: true } }).where(eq(products.id, product!.id))
    const order = await delivered([{ id: (await linen('M')).id }])
    await db.update(products).set({ details: product!.details }).where(eq(products.id, product!.id))
    expect((await orderLinesOf(order))[0]).toMatchObject({ exchangeOnly: true, noReturns: false })
    expect(await asked(order)).toMatchObject({ ok: false })
    // Staff may accept it all the same: a manager, saying why.
    const [bought] = await orderLinesOf(order)
    const input = { number: order.number, lines: [{ orderLineId: bought!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'customer' }
    expect(await bookReturn(await actor('assistant'), input)).toMatchObject({ ok: false, message: expect.stringContaining('was sold for exchange only') })
    await setStock((await linen('L')).id, 2)
    expect(await asked(order, 'Too big', 'L')).toMatchObject({ ok: true })
  })

  it('follow the choice for Sale items when an order is placed', async () => {
    await savePolicies({ saleReturns: 'none' })
    try {
      const [size] = await db.select({ id: variants.id }).from(variants).innerJoin(products, eq(products.id, variants.productId)).where(and(isNotNull(products.priorPrice), eq(products.status, 'active'), gt(variants.stock, 1))).limit(1)
      jar.clear()
      await addToBag(size!.id, 1)
      expect((await getCart())!.lines[0]).toMatchObject({ noReturns: true })
      const order = await delivered([{ id: size!.id }])
      expect((await orderLinesOf(order))[0]).toMatchObject({ noReturns: true, exchangeOnly: false })
      expect(JSON.stringify(await getPage('/help/returns'))).toContain('Sale items cannot be returned or exchanged')
      expect(await asked(order, 'Too big')).toMatchObject({ ok: false })
      expect(await asked(order, 'Wrong item sent')).toMatchObject({ ok: true })
    } finally {
      await savePolicies({ saleReturns: 'policy' })
    }
  })
})
