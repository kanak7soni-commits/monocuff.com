import { execSync } from 'node:child_process'
import { and, desc, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser } from './setup'
import { deliver, rowsOf } from './office-orders'
import { istDateValue } from '@/lib/admin-orders'
import { addDays } from '@/lib/dates'
import { sheetCsv } from '@/lib/admin-newsletter'
import { gstTotals, ORDERS_SHEET } from '@/lib/office-downloads'
import { isTestPaid } from '@/server/admin/order-export'
import { signInStaff } from '@/server/admin/auth'
import { GET as downloadOrders } from '@/app/(admin)/admin/(office)/orders/export/route'
import { GET as downloadGst } from '@/app/(admin)/admin/(office)/orders/gst/export/route'
import { GET as downloadReturns } from '@/app/(admin)/admin/(office)/returns/export/route'
import { gstForMonth } from '@/server/admin/gst'
import { longList } from '@/server/admin/download'
import { exportOrders, exportReturns } from '@/server/admin/order-export'
import { orderInvoices, orderPapers, pickingList } from '@/server/admin/order-papers'
import { holdOrder, releaseHold } from '@/server/admin/order-changes'
import { markReturnedToUs, recordAttempt } from '@/server/admin/order-parcels'
import { dispatchMany, markManyPacked, ordersOnHold, ordersToDispatch } from '@/server/admin/orders-together'
import { navigationCounts, overviewWork } from '@/server/admin/overview'
import { cancelOrder, couriersUsed, listOrders, markPacked, orderFilterFrom, orderQueueCounts, shipOrder } from '@/server/admin/orders'
import type { StaffRole } from '@/server/admin/permissions'
import { listReturns } from '@/server/admin/returns'
import { issueRefund, type Actor } from '@/server/admin/refunds'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { creditNotes, orders, outbox, payments, productColours, products, rateLimitHits, returns, staff, staffActions, variants } from '@/server/db/schema'
import { creditNotesOf } from '@/server/invoices'
import { applyPaymentOutcome, placeOrder } from '@/server/orders'
import { moveStock } from '@/server/stock-movements'

/*
 * Orders by the dozen, against a real database: several packed and dispatched together, finding them,
 * the papers printed for them, the downloads and a month's GST.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
})

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }

const PASSWORD = 'stitchford-office-2026'

async function actor(role: StaffRole = 'assistant'): Promise<Actor> {
  const [row] = await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

async function size(slug: string, colour: string, name: string) {
  const [row] = await db
    .select({ id: variants.id, sku: variants.sku })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(eq(products.slug, slug), eq(productColours.name, colour), eq(variants.size, name)))
  if (!row) throw new Error(`no ${slug} ${colour} ${name}`)
  return row
}

let customers = 0
const bengaluru = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }
const mumbai = { fullName: 'Rohan Shah', pin: '400001', line1: '5 Horniman Circle', line2: 'Fort', landmark: '', city: 'Mumbai', stateCode: '27' }

async function place(id: number, how: 'card' | 'cod' | 'unpaid' = 'cod', address = bengaluru, quantity = 1) {
  const tail = String(30_000 + ++customers)
  const [now] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, id))
  if (now!.stock < 8) await db.transaction((tx) => moveStock(tx, { variantId: id, delta: 8 - now!.stock, reason: 'received', note: 'Test stock' }))
  const placed = await asBrowser(newBrowser(), async () => {
    const added = await addToBag(id, quantity)
    if (!added.ok) throw new Error(added.message)
    return placeOrder({ mobile: `98001 ${tail}`, email: `together.${tail}@example.in`, whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment: how === 'cod' ? { method: 'cod' } : { method: 'card' } })
  })
  if (!placed.ok) throw new Error(placed.message)
  if (how === 'card') await applyPaymentOutcome(placed.paymentId!, { kind: 'captured', cardLast4: '1111', detail: 'Test card' })
  return orderOf(placed.orderNumber)
}

async function orderOf(number: string) {
  const [row] = await db.select().from(orders).where(eq(orders.number, number))
  return row!
}

const inDays = (n: number) => istDateValue(addDays(new Date(), n))
let awbs = 0
const nextAwb = () => `7711${String(5_000_000 + ++awbs)}`
const row = (number: string, awb: string, over: Record<string, string> = {}) => ({ number, carrier: 'Delhivery', awb, arrives: inDays(3), ...over })
const found = async (params: Record<string, string>) => (await listOrders({ ...orderFilterFrom(params), pageSize: 100 })).rows.map((r) => r.number)

/* ───────────────────────── Several at once ───────────────────────── */

describe('several orders at once', () => {
  it('packs those ticked, says which could not be and why, and dispatches the rows with an AWB', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const [a, b, held, unpaid] = [await place(m.id), await place(m.id), await place(m.id), await place(m.id, 'unpaid')]
    await holdOrder(await actor(), { number: held.number, reason: 'The customer is confirming the address.' })
    const neha = await actor()
    const packed = await markManyPacked(neha, [a.number, b.number, held.number, unpaid.number])
    if (!packed.ok) throw new Error(packed.message)
    expect(packed.message).toBe('2 orders marked as packed.')
    expect(packed.notDone.map((n) => n.number)).toEqual([held.number, unpaid.number])
    expect((await ordersToDispatch([a.number, b.number, held.number])).map((o) => o.number)).toEqual([a.number, b.number])
    expect((await ordersToDispatch([a.number]))[0]).toMatchObject({ customer: 'Meera Iyer', city: 'Bengaluru', items: 1, collect: a.total })

    // Two parcels cannot have one AWB; the first takes it and the second is said beside its row.
    const awb = nextAwb()
    const first = await dispatchMany(neha, [row(a.number, awb), row(b.number, 'x')])
    expect(first).toMatchObject({ ok: true, errors: { [b.number]: { awb: expect.any(String) } } })
    expect((await orderOf(a.number)).status).toBe('shipped')
    expect((await orderOf(b.number)).status).toBe('packed')
    // A row left without an AWB stays packed; the shop's own delivery needs none.
    expect(await dispatchMany(neha, [row(b.number, '  ')])).toMatchObject({ ok: false })
    expect(await dispatchMany(neha, [row(b.number, '', { carrier: 'Own delivery' })])).toMatchObject({ ok: true, errors: {} })
    expect((await orderOf(b.number)).status).toBe('shipped')
  })

  it('names apart the orders that are not on the table any more, with the reason and whatever else was dispatched', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const [fine, held, gone, typo] = [await place(m.id), await place(m.id), await place(m.id), await place(m.id)]
    const [neha, arjun] = [await actor(), await actor('manager')]
    expect(await markManyPacked(neha, [fine.number, held.number, gone.number, typo.number])).toMatchObject({ ok: true })
    // The table is open; meanwhile a manager holds one order and cancels another.
    expect(await holdOrder(arjun, { number: held.number, reason: 'The customer is confirming the address.' })).toMatchObject({ ok: true })
    expect(await cancelOrder(arjun, { number: gone.number, reason: 'customer' })).toMatchObject({ ok: true })
    const rows = [row(fine.number, nextAwb()), row(held.number, nextAwb()), row(gone.number, nextAwb()), row(typo.number, 'x')]
    const sent = await dispatchMany(neha, rows)
    expect(sent).toMatchObject({ ok: true, message: expect.stringMatching(/^1 order marked as dispatched\. /) })
    expect(sent.errors).toEqual({ [typo.number]: { awb: expect.any(String) } })
    const onHold = { number: held.number, why: `Order ${held.number} is on hold (The customer is confirming the address). Release it first.`, onHold: true }
    expect(sent.gone).toEqual([onHold, { number: gone.number, why: `Order ${gone.number} has been cancelled, so it cannot be marked as dispatched.`, onHold: false }])
    expect(await ordersOnHold()).toContain(held.number)
    // Alone, too; and once released, it is on the table again.
    expect(await dispatchMany(neha, [rows[1]!])).toMatchObject({ ok: false, message: 'No orders were marked as dispatched. Please check the details marked.', errors: {}, gone: [onHold] })
    expect(await releaseHold(arjun, { number: held.number })).toMatchObject({ ok: true })
    expect((await ordersToDispatch([held.number, typo.number])).map((o) => o.number)).toEqual([held.number, typo.number])
    expect(await ordersOnHold()).not.toContain(held.number)
    expect(await dispatchMany(neha, [rows[1]!])).toMatchObject({ ok: true, errors: {}, gone: [] })
    for (const { number } of [fine, held]) expect((await orderOf(number)).status).toBe('shipped')
  })

  it('answers a table sent again after its answer was lost as it did the first time, and dispatches nothing twice', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const [a, b] = [await place(m.id), await place(m.id)]
    const neha = await actor()
    expect(await markManyPacked(neha, [a.number, b.number])).toMatchObject({ ok: true })
    const rows = [row(a.number, nextAwb()), row(b.number, '', { carrier: 'Own delivery' })]
    const first = await dispatchMany(neha, rows)
    expect(first).toMatchObject({ ok: true, message: expect.stringMatching(/^2 orders marked as dispatched\. /), errors: {}, gone: [] })
    const written = async () => [await db.select().from(outbox).where(eq(outbox.template, 'order-dispatched')), await db.select().from(staffActions).where(eq(staffActions.action, 'order.shipped'))].map((found) => found.length)
    const before = await written()
    expect(Math.min(...before)).toBeGreaterThanOrEqual(2)
    expect(await dispatchMany(neha, rows)).toEqual(first)
    expect(await written()).toEqual(before)
    // With another AWB it is not the same parcel.
    expect(await dispatchMany(neha, [{ ...rows[0]!, awb: nextAwb() }])).toMatchObject({ ok: false, errors: {}, gone: [{ number: a.number, why: expect.stringContaining('dispatched'), onHold: false }] })
  })
})

/* ───────────────────────── Finding ───────────────────────── */

describe('finding orders', () => {
  it('searches by AWB, product, SKU, city and PIN code, and filters by payment method, courier and lateness', async () => {
    const l = await size('the-poplin-shirt', 'White', 'L')
    const cod = await place(l.id, 'cod', mumbai)
    const card = await place(l.id, 'card')
    const neha = await actor()
    await markManyPacked(neha, [cod.number])
    const awb = nextAwb()
    expect(await shipOrder(neha, { number: cod.number, carrier: 'Blue Dart', awb, arrives: inDays(2) })).toMatchObject({ ok: true })

    expect(await found({ q: awb })).toEqual([cod.number])
    expect(await found({ q: `${awb.slice(0, 5)} ${awb.slice(5)}` })).toEqual([cod.number])
    expect(await found({ q: l.sku! })).toEqual(expect.arrayContaining([cod.number, card.number]))
    expect(await found({ q: 'poplin white', from: inDays(0) })).toEqual(expect.arrayContaining([cod.number, card.number]))
    expect(await found({ q: 'mumbai', from: inDays(0) })).toContain(cod.number)
    expect(await found({ q: 'mumbai', from: inDays(0) })).not.toContain(card.number)
    expect(await found({ q: '400001', from: inDays(0) })).toContain(cod.number)
    expect(await found({ method: 'cod', from: inDays(0) })).toContain(cod.number)
    expect(await found({ method: 'cod', from: inDays(0) })).not.toContain(card.number)
    expect(await couriersUsed()).toContain('Blue Dart')
    expect(await found({ courier: 'Blue Dart', delivery: 'standard' })).toContain(cod.number)
    expect(await found({ orders: `${card.number},${cod.number}` })).toHaveLength(2)

    const before = (await orderQueueCounts()).late
    await db.update(orders).set({ estimatedDelivery: inDays(-2) }).where(eq(orders.id, cod.id))
    expect((await orderQueueCounts()).late).toBe(before + 1)
    const late = await listOrders({ ...orderFilterFrom({ view: 'late' }), pageSize: 100 })
    expect(late.rows.find((r) => r.number === cod.number)).toMatchObject({ late: true })
    const soonest = await listOrders({ ...orderFilterFrom({ sort: 'arrives', dir: 'asc' }), pageSize: 100 })
    const dates = soonest.rows.map((r) => r.estimatedDelivery)
    expect(dates).toEqual([...dates].sort())
  })
})

/* ───────────────────────── What waits ───────────────────────── */

describe('what waits', () => {
  it('counts orders to pack without those on hold and open returns, and lists returns to close by when they arrived', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const before = await navigationCounts()
    const [a, held, first, second] = [await place(m.id), await place(m.id), await place(m.id), await place(m.id)]
    await holdOrder(await actor(), { number: held.number, reason: 'The customer is confirming the address.' })
    for (const [o, number, days] of [[second, 'RT-9802', 1], [first, 'RT-9801', 4]] as const) {
      await db.insert(returns).values({ number, orderId: o.id, status: 'received', resolution: 'refund', refundAmount: o.total, pickupAddress: o.shippingAddress })
      await db.insert(staffActions).values({ staffId: (await actor()).id, action: 'return.received', entity: 'return', entityId: number, createdAt: addDays(new Date(), -days) })
    }
    expect(await navigationCounts()).toEqual({ orders: before.orders + 3, returns: before.returns + 2 })
    const work = await overviewWork(50)
    expect(work.toClose.rows.map((r) => r.number)).toEqual(['RT-9801', 'RT-9802'])
    expect(work.toClose.rows[0]!.receivedAt!.getTime()).toBeLessThan(addDays(new Date(), -3).getTime())
    await db.update(orders).set({ estimatedDelivery: inDays(-3) }).where(eq(orders.id, a.id))
    expect((await overviewWork(50)).late.rows.map((o) => o.number)).toContain(a.number)
  })
})

/* ───────────────────────── Papers ───────────────────────── */

describe('papers', () => {
  it('gathers the orders to pack by product and size, and leaves out what has nothing to print', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const [a, b, unpaid] = [await place(m.id, 'cod', bengaluru, 2), await place(m.id), await place(m.id, 'unpaid')]
    const list = await pickingList([a.number, b.number, unpaid.number])
    expect(list.orders).toEqual([a.number, b.number])
    expect(list.rows).toHaveLength(1)
    expect(list.rows[0]).toMatchObject({ sku: m.sku, quantity: 3, orders: [{ number: a.number, quantity: 2 }, { number: b.number, quantity: 1 }] })
    const { papers, leftOut } = await orderPapers([b.number, unpaid.number, a.number])
    expect(papers.map((p) => p.order.number)).toEqual([b.number, a.number])
    expect(papers[1]!.lines[0]).toMatchObject({ sku: m.sku, quantity: 2 })
    expect(leftOut).toEqual([unpaid.number])
  })

  it('gives the GST invoices of several orders in the order asked, a delivery note for a replacement, and says why others have none', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const [a, b, early, unpaid, unused] = [await place(m.id), await place(m.id, 'card'), await place(m.id), await place(m.id, 'unpaid'), await place(m.id)]
    const neha = await actor()
    for (const o of [a, b]) expect(await markPacked(neha, { number: o.number })).toMatchObject({ ok: true })
    // One that left before invoices were numbered gets its number when it is opened.
    await db.update(orders).set({ invoiceNumber: null, invoicedAt: null }).where(eq(orders.id, b.id))
    expect(await cancelOrder(await actor('manager'), { number: unused.number, reason: 'customer' })).toMatchObject({ ok: true })
    await db.update(orders).set({ source: 'replacement', replacesOrderId: a.id }).where(eq(orders.id, early.id))
    const { papers, leftOut } = await orderInvoices([b.number, early.number, unpaid.number, unused.number, 'SF-9999', a.number])
    expect(papers.map((p) => [p.order.number, p.replaces])).toEqual([[b.number, null], [early.number, a.number], [a.number, null]])
    expect(papers[0]!.order.invoiceNumber).toMatch(/^SF\/\d{4}-\d{2}\/\d{4}$/)
    expect(papers[0]!.payments).toHaveLength(1)
    expect(papers[2]!.lines[0]).toMatchObject({ name: 'The Poplin Shirt', quantity: 1 })
    expect(leftOut).toEqual([
      { number: unpaid.number, status: 'pending_payment' },
      { number: unused.number, status: 'cancelled' },
      { number: 'SF-9999', status: null },
    ])
    await db.update(orders).set({ source: 'shop', replacesOrderId: null }).where(eq(orders.id, early.id))
    expect((await orderInvoices([early.number])).leftOut).toEqual([{ number: early.number, status: 'confirmed' }])
  })
})

/* ───────────────────────── Downloads ───────────────────────── */

const get = (path: string) => new Request(`http://localhost${path}`)

describe('downloads', () => {
  it('gives the filtered orders, for managers and owners, with a record of it', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const a = await place(m.id)
    const b = await place(m.id, 'card')
    expect((await downloadOrders(get('/admin/orders/export'))).status).toBe(401)
    await signInStaff(EMAIL.assistant, PASSWORD)
    expect((await downloadOrders(get('/admin/orders/export'))).status).toBe(403)
    jar.clear()
    await signInStaff(EMAIL.manager, PASSWORD)
    const answer = await downloadOrders(get(`/admin/orders/export?orders=${a.number},${b.number}&sort=placed&dir=asc`))
    expect(answer.status).toBe(200)
    expect(answer.headers.get('Content-Disposition')).toMatch(/attachment; filename="orders-\d{4}-\d{2}-\d{2}\.csv"/)
    const text = await answer.text()
    const rows = text.trim().split('\r\n')
    expect(rows).toHaveLength(3)
    expect(rows[1]).toContain(`${(a.total / 100).toFixed(2)}`)
    expect(rows[1]).toContain(m.sku!)
    const exported = await rowsOf(exportOrders({ numbers: [a.number, b.number], sort: { key: 'placed', dir: 'asc' } }))
    // Paid in the provider's test mode: marked, never mixed up with a sale.
    expect(exported.map((o) => o.test)).toEqual([false, true])
    expect(sheetCsv(ORDERS_SHEET, exported).trim().split('\r\n')).toEqual(rows.map((r) => r.replace('\uFEFF', '')))
    const [entry] = await db.select().from(staffActions).where(eq(staffActions.action, 'order.exported')).orderBy(desc(staffActions.id)).limit(1)
    expect(entry!.detail).toEqual({ count: 2, ticked: 2 })
    expect((await downloadReturns(get('/admin/returns/export'))).status).toBe(200)
  })

  it('downloads all of a list, however long, in its order, reading some of it at a time', async () => {
    const all = Array.from({ length: 5_001 }, (_, i) => i)
    const read: number[] = []
    const list = longList(all, async (some) => {
      read.push(some.length)
      return some.map((n) => ({ n }))
    })
    expect(list.count).toBe(5_001)
    expect(read).toEqual([])
    expect((await rowsOf(Promise.resolve(list))).map(({ n }) => n)).toEqual(all)
    expect(Math.max(...read)).toBeLessThanOrEqual(2_000)

    // Read in the list's own order, whatever the order in which the rows of a part come.
    for (const sort of [{ key: 'total', dir: 'asc' }, { key: 'placed', dir: 'desc' }] as const) {
      const listed = (await listOrders({ sort, pageSize: 200 })).rows.map((o) => o.number)
      expect((await rowsOf(exportOrders({ sort }))).map((o) => o.number)).toEqual(listed)
    }
    expect((await rowsOf(exportReturns({}))).map((r) => r.number)).toEqual((await listReturns({})).rows.map((r) => r.number))
  })

  it('gives a month’s GST: the invoices and credit notes dated in it, without orders paid in test mode', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const month = '2031-03'
    const at = new Date('2031-03-12T11:00:00+05:30')
    const before = await gstForMonth(month)
    expect(before).toEqual({ invoices: [], count: 0, creditRows: [], creditNotes: 0, testOrders: 0 })

    const neha = await actor()
    const manager = await actor('manager')
    // Sold in Karnataka and at home in Maharashtra, one that came back, one cancelled before dispatch, and one paid in test mode.
    const [away, home, back, early, test, unpacked] = [await place(m.id), await place(m.id, 'cod', mumbai), await place(m.id), await place(m.id), await place(m.id, 'card'), await place(m.id)]
    for (const o of [away, home, back, test]) {
      expect(await markPacked(neha, { number: o.number })).toMatchObject({ ok: true })
      expect(await shipOrder(neha, row(o.number, nextAwb()))).toMatchObject({ ok: true })
    }
    expect(await cancelOrder(manager, { number: early.number, reason: 'customer' })).toMatchObject({ ok: true })
    await recordAttempt(neha, { number: back.number, reason: 'refused' })
    expect(await markReturnedToUs(neha, { number: back.number })).toMatchObject({ ok: true })
    expect(await cancelOrder(manager, { number: back.number, reason: 'undelivered', restock: '' })).toMatchObject({ ok: true })
    // Delivered and paid for in cash, then part of the price given back.
    await deliver(home.number)
    expect(await issueRefund(manager, { number: home.number, amount: '100', method: 'upi', upiId: 'rohan@okbank', reference: 'UTR77110', reason: 'goodwill' })).toMatchObject({ ok: true })
    // All of it dated in the month asked for, except that away's order was placed in the month before.
    for (const o of [away, home, back, early, test, unpacked]) {
      await db.update(orders).set({ placedAt: new Date('2031-02-27T11:00:00+05:30'), ...(o === early || o === unpacked ? {} : { invoicedAt: at }) }).where(eq(orders.id, o.id))
      await db.update(creditNotes).set({ issuedAt: at }).where(eq(creditNotes.orderId, o.id))
    }

    const figures = (await gstForMonth(month))!
    expect(figures.testOrders).toBe(1)
    expect(figures.count).toBe(3)
    expect(new Set(figures.invoices.map((r) => r.order))).toEqual(new Set([away.number, home.number, back.number]))
    const awayNow = await orderOf(away.number)
    const awayRows = gstTotals(figures.invoices.filter((r) => r.order === away.number))
    expect(awayRows).toMatchObject({ igst: awayNow.taxTotal, cgst: 0, sgst: 0, total: awayNow.total, taxable: awayNow.total - awayNow.taxTotal })
    const homeNow = await orderOf(home.number)
    const homeRows = gstTotals(figures.invoices.filter((r) => r.order === home.number))
    expect(homeRows).toMatchObject({ igst: 0, cgst: homeNow.cgst, sgst: homeNow.sgst, total: homeNow.total })

    // The numbers are those printed: the invoice's, and the credit note's against it.
    expect(figures.invoices.find((r) => r.order === home.number)).toMatchObject({ invoice: homeNow.invoiceNumber, invoiceDate: at, customer: 'Rohan Shah', placeOfSupply: '27' })
    const [note] = await creditNotesOf(home.id)
    const taken = figures.creditRows.filter((r) => r.order === home.number)
    expect(taken[0]).toMatchObject({ creditNote: note!.number, invoice: homeNow.invoiceNumber, why: 'Goodwill gesture', quantity: null, igst: 0 })
    expect(gstTotals(taken)).toEqual({ total: 10_000, taxable: note!.taxable, cgst: note!.cgst, sgst: note!.sgst, igst: 0 })
    // Cancelled after it was packed, paid or not: its invoice is credited in full.
    const undone = figures.creditRows.filter((r) => r.order === back.number)
    expect(gstTotals(undone)).toEqual(gstTotals(figures.invoices.filter((r) => r.order === back.number)))
    expect(figures.creditNotes).toBe(2)

    jar.clear()
    await signInStaff(EMAIL.owner, PASSWORD)
    const csv = await (await downloadGst(get(`/admin/orders/gst/export?month=${month}`))).text()
    expect(csv.split('\r\n')[0]).toContain('Invoice number,Invoice date,Order,Customer,Customer GSTIN,Place of supply,State code,HSN or SAC')
    expect(csv).toContain('2031-03-12')
    expect(csv).not.toContain(test.number)
    expect(await (await downloadGst(get(`/admin/orders/gst/export?month=${month}&part=credit-notes`))).text()).toContain(`${note!.number},2031-03-12,Goodwill gesture,${homeNow.invoiceNumber}`)
    expect(await gstForMonth('nonsense')).toBeNull()
  })

  it('tells a test payment by its provider', async () => {
    const m = await size('the-poplin-shirt', 'White', 'M')
    const [cod, card] = [await place(m.id), await place(m.id, 'card')]
    const of = (id: string) => db.select().from(payments).where(eq(payments.orderId, id))
    expect(isTestPaid(await of(cod.id))).toBe(false)
    expect(isTestPaid(await of(card.id))).toBe(true)
  })
})
