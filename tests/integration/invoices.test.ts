import { execSync } from 'node:child_process'
import { asc, eq, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { migrationNamed, statementsOf } from './migrations'
import { actor, deliver, nextAwb, orderOf, packAndShip, place, sent, variant, type Placed } from './office-orders'
import { istDateValue } from '@/lib/admin-orders'
import { documentNumber, financialYear } from '@/lib/invoice'
import { rupees } from '@/lib/money'
import { contactFromForm, contactToForm } from '@/lib/site/settings-forms'
import { gstForMonth } from '@/server/admin/gst'
import { changeNextInvoiceNumber } from '@/server/admin/invoices'
import { cancelItem } from '@/server/admin/order-changes'
import { cancelOrder, markPacked } from '@/server/admin/orders'
import { issueRefund, payRefund } from '@/server/admin/refunds'
import { bookReturn } from '@/server/admin/return-changes'
import { markReceived, refundReturn } from '@/server/admin/returns'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import { db } from '@/server/db/client'
import { creditNotes, documentCounters, orderLines, orders, payments, rateLimitHits, refunds, returnLines, returns } from '@/server/db/schema'
import { creditNotesOf, invoiceCounter, issueInvoice } from '@/server/invoices'
import { applyPaymentOutcome } from '@/server/orders'
import { getSettings } from '@/server/site'

/* The numbers of GST invoices and credit notes, and GST on clothing as the owner sets it (STITCHFORD.md §12). */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

const year = financialYear(new Date())
const oxford = () => variant('the-oxford-shirt', 'White', 'M')
const linen = () => variant('the-linen-shirt', 'White', 'M')
const inRupees = (paise: number) => String(paise / 100)
const linesOf = (order: Placed) => db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(orderLines.id)

/** The order paid for again: an earlier attempt the bank confirms late, which the order engine marks for a refund. */
async function paidAgain(order: Placed): Promise<string> {
  const [attempt] = await db.insert(payments).values({ orderId: order.id, provider: 'test', method: 'card', amount: order.total, status: 'cancelled' }).returning()
  await applyPaymentOutcome(attempt!.id, { kind: 'captured', cardLast4: '4242' })
  return attempt!.id
}

/** A return of one item of a delivered order, received and accepted. */
async function sentBack(order: Placed, orderLineId: number): Promise<{ number: string; id: string }> {
  const owner = await actor('owner')
  const booked = await bookReturn(owner, { number: order.number, lines: [{ orderLineId, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'customer' })
  if (!booked.ok) throw new Error(booked.message)
  const [ret] = await db.select().from(returns).where(eq(returns.number, booked.returnNumber!))
  const [line] = await db.select().from(returnLines).where(eq(returnLines.returnId, ret!.id))
  expect(await markReceived(owner, { number: ret!.number, lines: [{ id: line!.id, restock: true }] })).toMatchObject({ ok: true })
  return ret!
}

/** Saves Contact and legal as the owner's form does, with some fields changed. */
async function saveContact(changes: Record<string, string>) {
  const document = await readDocument('settings.contact')
  return saveDocument(await actor('owner'), 'settings.contact', contactFromForm({ ...contactToForm(document.published), ...changes }), document.info.version, { publish: true })
}

describe('invoice numbers', () => {
  it('are given once, when the order is packed, one after another', async () => {
    const { last } = await invoiceCounter()
    const [first, second] = [await place([{ id: (await oxford()).id }]), await place([{ id: (await oxford()).id }])]
    expect((await orderOf(first.number)).invoiceNumber).toBeNull()
    // Packed in another order than they were placed: the series follows the packing.
    expect(await markPacked(await actor('assistant'), { number: second.number })).toMatchObject({ ok: true, message: `Order ${second.number} marked as packed.` })
    await packAndShip(first.number, nextAwb())
    const packed = await orderOf(second.number)
    expect(packed).toMatchObject({ invoiceNumber: documentNumber('SF', year, last + 1), invoiceDetails: {} })
    expect(packed.invoicedAt).toBeInstanceOf(Date)
    const shipped = await orderOf(first.number)
    expect(shipped.invoiceNumber).toBe(documentNumber('SF', year, last + 2))
    expect((await sent(first.email, 'order-dispatched'))[0]!.body).toContain(`GST tax invoice ${shipped.invoiceNumber}, dated`)
    // Asked again, the order keeps the one it has.
    expect(await db.transaction((tx) => issueInvoice(tx, first.id))).toBe(shipped.invoiceNumber)
    expect((await invoiceCounter()).last).toBe(last + 2)
  })

  it('are never shared by orders packed at the same moment, and are not lost when packing fails', async () => {
    const placed: Awaited<ReturnType<typeof place>>[] = []
    for (let i = 0; i < 4; i++) placed.push(await place([{ id: (await oxford()).id }]))
    const { last } = await invoiceCounter()
    await expect(
      db.transaction(async (tx) => {
        await issueInvoice(tx, placed[0]!.id)
        throw new Error('the printer caught fire')
      }),
    ).rejects.toThrow('printer')
    const neha = await actor('assistant')
    await Promise.all(placed.map((o) => markPacked(neha, { number: o.number })))
    const numbers = await Promise.all(placed.map(async (o) => (await orderOf(o.number)).invoiceNumber))
    expect(numbers.sort()).toEqual([1, 2, 3, 4].map((n) => documentNumber('SF', year, last + n)))
  })

  it('start again on 1 April, and are set by the owner only, to any number above the last one used', async () => {
    const order = await place([{ id: (await oxford()).id }])
    const april = new Date('2031-03-31T19:00:00Z')
    expect(await db.transaction((tx) => issueInvoice(tx, order.id, april))).toBe('SF/2031-32/0001')

    const { last } = await invoiceCounter()
    expect(await invoiceCounter()).toEqual({ year, last, used: last })
    expect(await changeNextInvoiceNumber(await actor('manager'), { next: '900' })).toMatchObject({ ok: false })
    const owner = await actor('owner')
    expect(await changeNextInvoiceNumber(owner, { next: String(last) })).toMatchObject({ ok: false, fieldErrors: { next: `Number ${last} is already used. Enter ${last + 1} or higher.` } })
    // Typed wrong, it can be put right until an invoice has it: not from a page opened before, which showed another.
    const opened = { seen: String(last + 1), seenYear: year }
    expect(await changeNextInvoiceNumber(owner, { next: '50000', ...opened })).toMatchObject({ ok: true, message: `The next invoice will be SF/${year}/50000.` })
    expect(await invoiceCounter()).toEqual({ year, last: 49_999, used: last })
    expect(await changeNextInvoiceNumber(owner, { next: '600', ...opened })).toEqual({
      ok: false,
      conflict: true,
      message: `The next invoice number has changed since you opened this page. It is now SF/${year}/50000.`,
    })
    expect(await changeNextInvoiceNumber(owner, { next: '5000', seen: '50000', seenYear: year })).toMatchObject({ ok: true, message: `The next invoice will be SF/${year}/5000.` })
    const next = await place([{ id: (await oxford()).id }])
    await markPacked(owner, { number: next.number })
    expect((await orderOf(next.number)).invoiceNumber).toBe(`SF/${year}/5000`)
    const used = { seen: '5001', seenYear: year }
    expect(await changeNextInvoiceNumber(owner, { next: '5000', ...used })).toMatchObject({ ok: false, fieldErrors: { next: 'Number 5000 is already used. Enter 5001 or higher.' } })
    // A page opened before 1 April knows nothing of the new year's numbers.
    expect(await changeNextInvoiceNumber(owner, { next: '5400', ...used }, april)).toEqual({
      ok: false,
      conflict: true,
      message: 'The financial year 2031-32 has begun since you opened this page, and its invoices start again from 1.',
    })
    expect(await invoiceCounter(april)).toEqual({ year: '2031-32', last: 1, used: 1 })
  })

  it('carry the prefix, PAN, note and signatory of the day they were issued', async () => {
    const pan = (await getSettings()).contact.gstin.slice(2, 12)
    expect(await saveContact({ 'invoice.prefix': 'CN' })).toMatchObject({ ok: false, fieldErrors: { 'invoice.prefix': expect.stringContaining('Credit notes use CN') } })
    expect(await saveContact({ 'invoice.pan': 'ZZZZZ1234Z' })).toMatchObject({ ok: false, fieldErrors: { 'invoice.pan': `The PAN must match characters 3 to 12 of the GSTIN, ${pan}.` } })
    expect(await saveContact({ 'invoice.prefix': 'stf', 'invoice.pan': pan, 'invoice.signatory': 'Priya Nair', 'invoice.note': 'Thank you for your order.' })).toMatchObject({ ok: true })
    const order = await place([{ id: (await oxford()).id }])
    await markPacked(await actor('owner'), { number: order.number })
    const { last } = await invoiceCounter()
    expect(await orderOf(order.number)).toMatchObject({ invoiceNumber: documentNumber('STF', year, last), invoiceDetails: { pan, signatory: 'Priya Nair', note: 'Thank you for your order.' } })
    await saveContact({ 'invoice.prefix': 'SF', 'invoice.pan': '', 'invoice.signatory': '', 'invoice.note': '' })
    expect((await orderOf(order.number)).invoiceNumber).toMatch(/^STF/)
  })

  it('keep the number and date of orders invoiced before the change', async () => {
    const before = await orderOf('SF-0396')
    await db.update(orders).set({ invoiceNumber: null, invoicedAt: null }).where(eq(orders.id, before.id))
    await db.delete(documentCounters).where(eq(documentCounters.kind, 'invoice'))
    for (const again of [1, 2]) {
      await db.transaction(async (tx) => {
        for (const statement of statementsOf(migrationNamed('invoice_numbers'))) await tx.execute(sql.raw(statement))
      })
      expect(await orderOf('SF-0396'), `run ${again}`).toMatchObject({ invoiceNumber: 'SF/2026-27/0396', invoicedAt: before.placedAt })
    }
    // The counter goes on from the highest number used.
    expect((await invoiceCounter(new Date('2026-12-01T06:00:00Z'))).last).toBeGreaterThanOrEqual(396)
  })
})

describe('credit notes', () => {
  it('are issued for a refund on an invoiced order, over its invoice, and not before there is one', async () => {
    const owner = await actor('owner')
    const order = await place([{ id: (await oxford()).id }])
    expect(await issueRefund(owner, { number: order.number, amount: '100', method: 'original', reason: 'goodwill' })).toMatchObject({ ok: true })
    expect(await creditNotesOf(order.id)).toEqual([])
    // Packed: the invoice is for the whole order, so what was given back comes off it at once.
    await markPacked(owner, { number: order.number })
    const [first] = await creditNotesOf(order.id)
    expect(first).toMatchObject({ amount: rupees(100), reason: 'goodwill', number: expect.stringMatching(new RegExp(`^CN/${year}/\\d{4}$`)) })
    expect(first!.taxable + first!.igst).toBe(rupees(100))
    await issueRefund(owner, { number: order.number, amount: String(order.total / 100 - 100), method: 'original', reason: 'goodwill' })
    const notes = await creditNotesOf(order.id)
    const total = (key: 'amount' | 'igst' | 'taxable') => notes.reduce((t, n) => t + n[key], 0)
    const row = await orderOf(order.number)
    expect([total('amount'), total('igst'), total('taxable')]).toEqual([row.total, row.igst, row.total - row.igst])
  })

  it('take back the whole invoice when a packed order is cancelled, once, paid or not', async () => {
    const owner = await actor('owner')
    const paid = await place([{ id: (await oxford()).id }])
    await markPacked(owner, { number: paid.number })
    expect(await cancelOrder(owner, { number: paid.number, reason: 'customer' })).toMatchObject({ ok: true })
    const [refund] = await db.select().from(refunds).where(eq(refunds.orderId, paid.id))
    expect(await payRefund(owner, { refundId: refund!.id })).toMatchObject({ ok: true })
    expect(await creditNotesOf(paid.id)).toMatchObject([{ amount: paid.total, reason: 'cancelled', refundId: refund!.id }])

    const cash = await place([{ id: (await oxford()).id }], { method: 'cod' })
    await markPacked(owner, { number: cash.number })
    await cancelOrder(owner, { number: cash.number, reason: 'customer' })
    expect(await creditNotesOf(cash.id)).toMatchObject([{ amount: cash.total, refundId: null }])

    // Cancelled before it was packed: no invoice, so nothing to take back.
    const early = await place([{ id: (await oxford()).id }])
    await cancelOrder(owner, { number: early.number, reason: 'customer' })
    expect(await creditNotesOf(early.id)).toEqual([])
  })

  it.each(['before', 'after'])('are for the return on an order paid twice, with none for the second payment, given back %s it', async (when) => {
    const owner = await actor('owner')
    const order = await place([{ id: (await linen()).id }])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    const second = await paidAgain(order)
    const ret = await sentBack(order, (await linesOf(order))[0]!.id)
    // Issue refund, with no payment named: it goes against the second one, so the order itself stays paid.
    const giveBack = async () => {
      expect(await issueRefund(owner, { number: order.number, amount: inRupees(order.total), method: 'original', reason: 'duplicate_payment' })).toMatchObject({ ok: true })
      expect(await db.select().from(refunds).where(eq(refunds.reason, 'duplicate_payment')).then((rows) => rows.filter((r) => r.orderId === order.id))).toMatchObject([{ paymentId: second }])
    }
    if (when === 'before') {
      await giveBack()
      expect(await creditNotesOf(order.id)).toEqual([])
      expect((await orderOf(order.number)).paymentStatus).toBe('paid')
    }
    expect(await refundReturn(owner, { number: ret.number, amount: inRupees(order.total), method: 'original' })).toMatchObject({ ok: true })
    const note = { amount: order.total, reason: 'returned', returnId: ret.id }
    expect(await creditNotesOf(order.id)).toMatchObject([{ ...note, rows: [{ quantity: 1, total: order.total }] }])
    if (when === 'after') await giveBack()
    expect(await creditNotesOf(order.id)).toMatchObject([note])
    expect((await orderOf(order.number)).paymentStatus).toBe('refunded')
  })

  it('are for what a refund takes off the price at once, though the order was paid twice', async () => {
    const owner = await actor('owner')
    const order = await place([{ id: (await linen()).id }])
    const second = await paidAgain(order)
    await markPacked(owner, { number: order.number })
    expect(await issueRefund(owner, { number: order.number, amount: '200', method: 'original', reason: 'goodwill' })).toMatchObject({ ok: true })
    expect(await creditNotesOf(order.id)).toMatchObject([{ amount: rupees(200), reason: 'goodwill' }])
    expect(await issueRefund(owner, { number: order.number, paymentId: second, amount: inRupees(order.total), method: 'original', reason: 'other' })).toMatchObject({ ok: true })
    expect(await creditNotesOf(order.id)).toMatchObject([{ amount: rupees(200), reason: 'goodwill' }])
  })

  it('are for a return while a cancelled item is still to be refunded, which has none of its own', async () => {
    const owner = await actor('owner')
    const order = await place([{ id: (await linen()).id }, { id: (await oxford()).id }])
    await markPacked(owner, { number: order.number })
    // Cancelled after the invoice was made: the invoice loses the item with the order, so its refund takes nothing off.
    const [kept, gone] = await linesOf(order)
    expect(await cancelItem(owner, { number: order.number, line: gone!.id, quantity: '1', reason: 'customer', restock: 'on' })).toMatchObject({ ok: true })
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    const { total } = await orderOf(order.number)
    expect(total).toBeLessThan(order.total)
    const [cancelled] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    expect(cancelled).toMatchObject({ reason: 'items_cancelled', status: 'pending', amount: order.total - total })

    expect(await issueRefund(owner, { number: order.number, amount: '100', method: 'original', reason: 'late_express' })).toMatchObject({ ok: true })
    const ret = await sentBack(order, kept!.id)
    expect(await refundReturn(owner, { number: ret.number, amount: inRupees(total - rupees(100)), method: 'original', lowerBecause: 'We refunded ₹100 when your order arrived late' })).toMatchObject({ ok: true })
    const notes = [{ amount: rupees(100), reason: 'late_express', returnId: null }, { amount: total - rupees(100), reason: 'returned', returnId: ret.id }]
    expect(await creditNotesOf(order.id)).toMatchObject(notes)
    expect(await payRefund(owner, { refundId: cancelled!.id })).toMatchObject({ ok: true })
    expect(await creditNotesOf(order.id)).toMatchObject(notes)
  })

  it('are downloaded by the month, without those of orders paid in test mode', async () => {
    const cash = await place([{ id: (await oxford()).id }], { method: 'cod' })
    await packAndShip(cash.number, nextAwb())
    await deliver(cash.number)
    await issueRefund(await actor('owner'), { number: cash.number, amount: '50', method: 'upi', upiId: 'meera@okicici', reference: 'UTR1', reason: 'goodwill' })
    const month = istDateValue(new Date()).slice(0, 7)
    const found = (await gstForMonth(month))!
    const [note] = await creditNotesOf(cash.id)
    // An amount for no item in particular is shared over the invoice's rows: the shirt's and the fee's.
    const rows = found.creditRows.filter((r) => r.order === cash.number)
    const invoice = (await orderOf(cash.number)).invoiceNumber
    expect(rows.length).toBeGreaterThan(1)
    for (const row of rows) expect(row).toMatchObject({ creditNote: note!.number, invoice, why: 'Goodwill gesture' })
    expect(rows.reduce((sum, row) => sum + row.total, 0)).toBe(rupees(50))
    const all = await db.select().from(creditNotes).orderBy(asc(creditNotes.id))
    expect(all.length).toBeGreaterThan(found.creditNotes)
    expect(await gstForMonth('2020-01')).toMatchObject({ invoices: [], creditRows: [], creditNotes: 0 })
  })
})

describe('GST on clothing', () => {
  it('changes for new orders on the day entered ahead, and orders placed keep their rates', async () => {
    const before = await place([{ id: (await oxford()).id }])
    const rate = async (number: string) => (await orderOf(number)).feeGstRate
    expect(await rate(before.number)).toBe(5)
    const next = { 'clothingGst.next.limit': '500', 'clothingGst.next.lowRate': '5', 'clothingGst.next.highRate': '12' }
    expect(await saveContact({ ...next, 'clothingGst.next.from': '2020-01-01' })).toMatchObject({ ok: false, fieldErrors: { 'clothingGst.next.from': 'Enter a date after the current rates began.' } })
    // Entered ahead: nothing changes yet.
    await saveContact({ ...next, 'clothingGst.next.from': '2099-04-01' })
    expect(await rate((await place([{ id: (await oxford()).id }])).number)).toBe(5)
    // Its first day has come.
    await saveContact({ ...next, 'clothingGst.next.from': '2026-01-01' })
    const after = await place([{ id: (await oxford()).id }])
    expect(await rate(after.number)).toBe(12)
    expect(await rate(before.number)).toBe(5)
    // The next save folds it into the current rates.
    expect(contactToForm((await getSettings()).contact)).toMatchObject({ 'clothingGst.highRate': '12', 'clothingGst.next.from': '' })
  })
})
