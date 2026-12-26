import { execSync } from 'node:child_process'
import { eq, inArray, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser } from './setup'
import { actor, auditOf, deliver, nextAwb, packAndShip, place, rowsOf, setStock, variant, type Placed } from './office-orders'
import { GET as download } from '@/app/(admin)/admin/(office)/sales/export/route'
import { guestRef } from '@/lib/admin-customers'
import { creditForRefund } from '@/lib/credit-note'
import { listActions } from '@/server/admin/audit'
import { subjectsOf } from '@/server/admin/audit-subjects'
import { signInStaff } from '@/server/admin/auth'
import { getCustomer } from '@/server/admin/customers'
import { salesByDate, salesByProduct } from '@/server/admin/figures'
import { cancelItem } from '@/server/admin/order-changes'
import { exportOrders, isTestPaid, testPaidOrders } from '@/server/admin/order-export'
import { cancelOrder, markPacked } from '@/server/admin/orders'
import { overviewFigures } from '@/server/admin/overview'
import { issueRefund, payRefund, refundsOffTotal, withdrawRefund } from '@/server/admin/refunds'
import { bookReturn } from '@/server/admin/return-changes'
import { markReceived, refundReturn } from '@/server/admin/returns'
import { db } from '@/server/db/client'
import { orderLines, orders, payments, productColours, products, rateLimitHits, refunds, returnLines, returns, variants } from '@/server/db/schema'
import { creditNotesOf } from '@/server/invoices'

/*
 * Shop, Sales figures, against a real database: which orders count and on which day in India, which
 * refunds come off the sales, what each product sold under the name it has now, and the downloads. The
 * orders are placed as customers place them, then dated in months no other test uses.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
})

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

const PASSWORD = 'stitchford-office-2026'
const ist = (local: string) => new Date(`${local}+05:30`)
const placedAt = (order: Placed, at: string) => db.update(orders).set({ placedAt: ist(at) }).where(eq(orders.id, order.id))
const orderRow = async (order: Placed) => (await db.select().from(orders).where(eq(orders.id, order.id)))[0]!
const COD = { method: 'cod' }

/** A paid refund as the office records one, dated on a day. */
async function refunded(order: Placed, amount: number, reason: string, at: string | null, extra: Partial<typeof refunds.$inferInsert> = {}) {
  await db.insert(refunds).values({ orderId: order.id, amount, method: 'upi', reason, status: at ? 'processed' : 'pending', processedAt: at ? ist(at) : null, staffId: (await actor('manager')).id, ...extra })
}

/** Every order a list can be in. */
const arrangements = <T>(list: readonly T[]): T[][] => (list.length < 2 ? [list.slice()] : list.flatMap((first, i) => arrangements([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [first, ...rest])))

describe('orders and refunds by date', () => {
  it('counts an order on its day in India, and leaves out what was cancelled, replaced or paid in test mode', async () => {
    const linen = (await variant('the-linen-shirt', 'White', 'M')).id
    const first = await place([{ id: linen, quantity: 2 }], COD)
    const last = await place([{ id: linen }], COD)
    const cancelled = await place([{ id: linen }], COD)
    const test = await place([{ id: linen }])
    const replacement = await place([{ id: linen }], COD)
    const next = await place([{ id: linen }], COD)
    await placedAt(first, '2031-05-01T00:00:00')
    await placedAt(last, '2031-05-31T23:59:59')
    await placedAt(cancelled, '2031-05-12T12:00:00')
    expect(await cancelOrder(await actor('manager'), { number: cancelled.number, reason: 'customer' })).toMatchObject({ ok: true })
    await placedAt(test, '2031-05-12T13:00:00')
    await placedAt(replacement, '2031-05-12T14:00:00')
    await db.update(orders).set({ source: 'replacement' }).where(eq(orders.id, replacement.id))
    await placedAt(next, '2031-06-01T00:00:00')

    const { by, total, rows, otherRefunds } = await salesByDate({ from: '2031-05-01', to: '2031-05-31' })
    const [a, b] = [await orderRow(first), await orderRow(last)]
    expect(by).toBe('day')
    expect(total).toEqual({
      orders: 2,
      items: 3,
      sales: a.total + b.total,
      tax: a.taxTotal + b.taxTotal,
      net: a.total + b.total - a.taxTotal - b.taxTotal,
      fees: a.deliveryFee + a.codFee + b.deliveryFee + b.codFee,
      average: Math.round((a.total + b.total) / 2),
      refunds: 0,
      kept: a.total + b.total,
      cancelled: 1,
      test: 1,
    })
    expect(otherRefunds).toBe(0)
    expect(rows).toHaveLength(31)
    expect(rows.filter((row) => row.orders).map((row) => [row.key, row.orders, row.items, row.sales])).toEqual([
      ['2031-05-01', 1, 2, a.total],
      ['2031-05-31', 1, 1, b.total],
    ])
    expect(rows[11]).toMatchObject({ key: '2031-05-12', orders: 0, cancelled: 1, test: 1 })

    // Longer than a month: the same orders, by month, the last one for the days asked for.
    const months = await salesByDate({ from: '2031-04-10', to: '2031-06-15' })
    expect(months.by).toBe('month')
    expect(months.rows.map((row) => [row.key, row.from, row.to, row.orders])).toEqual([
      ['2031-04', '2031-04-10', '2031-04-30', 0],
      ['2031-05', '2031-05-01', '2031-05-31', 2],
      ['2031-06', '2031-06-01', '2031-06-15', 1],
    ])
    expect(months.total).toMatchObject({ orders: 3, cancelled: 1, test: 1 })
    // Overview counts with the same rules.
    const { today } = await overviewFigures(ist('2031-05-12T18:00:00'))
    expect(today).toMatchObject({ day: '2031-05-12', orders: 0, sales: 0, cancelled: 1, test: 1 })
  })

  it('takes off the refunds paid in the period, whenever the order was placed, and says those that were never in the sales', async () => {
    const linen = (await variant('the-linen-shirt', 'White', 'M')).id
    const [sold, cancelled, test] = [await place([{ id: linen, quantity: 2 }], COD), await place([{ id: linen }], COD), await place([{ id: linen }])]
    for (const order of [sold, cancelled, test]) await placedAt(order, '2031-07-20T12:00:00')
    await db.update(orders).set({ status: 'cancelled' }).where(eq(orders.id, cancelled.id))
    const [own] = await db.select().from(payments).where(eq(payments.orderId, sold.id))
    const [late] = await db
      .insert(payments)
      .values({ orderId: sold.id, provider: 'razorpay', method: 'upi', amount: 500_00, status: 'cancelled', events: [{ at: '2031-07-20T07:00:00Z', type: 'captured' }, { at: '2031-07-20T07:00:00Z', type: 'refund_due' }] })
      .returning()

    // Taken off: part of the price given back, on the last moment of the month it was paid in.
    await refunded(sold, 100_00, 'goodwill', '2031-08-31T23:59:59', { paymentId: own!.id })
    await refunded(sold, 40_00, 'late_delivery', '2031-09-01T00:00:00', { paymentId: own!.id })
    // Never in the sales: a cancelled order, a cancelled item, a payment made twice.
    await refunded(cancelled, 7_00, 'order_cancelled', '2031-08-02T10:00:00')
    await refunded(sold, 11_00, 'items_cancelled', '2031-08-03T10:00:00', { paymentId: own!.id })
    await refunded(sold, 13_00, 'duplicate_payment', '2031-08-04T10:00:00', { paymentId: own!.id })
    await refunded(sold, 17_00, 'other', '2031-08-05T10:00:00', { paymentId: late!.id })
    // Not paid yet, and one on an order paid in test mode: nowhere.
    await refunded(sold, 1_000_00, 'goodwill', null, { paymentId: own!.id })
    await refunded(test, 2_000_00, 'goodwill', '2031-08-06T10:00:00')

    const august = await salesByDate({ from: '2031-08-01', to: '2031-08-31' })
    expect(august.total).toMatchObject({ orders: 0, sales: 0, average: null, refunds: 100_00, kept: -100_00 })
    expect(august.otherRefunds).toBe(48_00)
    expect(august.rows.at(-1)).toMatchObject({ key: '2031-08-31', refunds: 100_00 })
    const summer = await salesByDate({ from: '2031-07-01', to: '2031-09-30' })
    expect(summer.rows.map((row) => [row.key, row.orders, row.refunds])).toEqual([
      ['2031-07', 1, 0],
      ['2031-08', 0, 100_00],
      ['2031-09', 0, 40_00],
    ])
    expect(summer.total.kept).toBe((await orderRow(sold)).total - 140_00)
  })

  it('takes an item cancelled before dispatch out of the sales once, not twice', async () => {
    const [m, s] = [(await variant('the-linen-shirt', 'White', 'M')).id, (await variant('the-linen-shirt', 'White', 'S')).id]
    const order = await place([{ id: m }, { id: s }])
    // Paid by a provider that takes money, so that it is a sale.
    await db.update(payments).set({ provider: 'razorpay' }).where(eq(payments.orderId, order.id))
    await placedAt(order, '2031-10-05T12:00:00')
    const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id))
    const before = await orderRow(order)
    expect(await cancelItem(await actor('manager'), { number: order.number, line: line!.id, quantity: '1', reason: 'customer', restock: 'on' })).toMatchObject({ ok: true })
    await db.update(refunds).set({ status: 'processed', processedAt: ist('2031-10-06T12:00:00') }).where(eq(refunds.orderId, order.id))
    const after = await orderRow(order)
    expect(after.total).toBeLessThan(before.total)

    const { total, otherRefunds } = await salesByDate({ from: '2031-10-01', to: '2031-10-31' })
    expect(total).toMatchObject({ orders: 1, items: 1, sales: after.total, refunds: 0, kept: after.total })
    expect(otherRefunds).toBe(before.total - after.total)
  })

  it.each([
    ['as the refund recorded with the cancellation', '2032-01', false],
    ['as another, once that one was withdrawn', '2032-02', true],
  ])('counts a cancelled item once, on the customer’s page and in the orders download too, with its money sent back %s', async (_, month, withdrawn) => {
    const [m, s] = [(await variant('the-linen-shirt', 'White', 'M')).id, (await variant('the-linen-shirt', 'White', 'S')).id]
    const manager = await actor('manager')
    const order = await place([{ id: m }, { id: s }])
    // Paid by a provider that takes money, so that it is a sale.
    await db.update(payments).set({ provider: 'razorpay' }).where(eq(payments.orderId, order.id))
    await placedAt(order, `${month}-05T12:00:00`)
    const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id))
    expect(await cancelItem(manager, { number: order.number, line: line!.id, quantity: '1', reason: 'customer', restock: 'on' })).toMatchObject({ ok: true })
    const { total } = await orderRow(order)
    const owed = order.total - total

    const [due] = await db.select().from(refunds).where(eq(refunds.orderId, order.id))
    expect(due).toMatchObject({ amount: owed, reason: 'items_cancelled', status: 'pending' })
    const upi = { method: 'upi', upiId: 'meera@okaxis', reference: 'UTR55120' }
    const issue = async (amount: number, reason: string) => expect(await issueRefund(manager, { number: order.number, amount: (amount / 100).toFixed(2), reason, ...upi })).toMatchObject({ ok: true })
    if (withdrawn) {
      expect(await withdrawRefund(manager, { refundId: due!.id, reason: 'To be sent by UPI' })).toMatchObject({ ok: true })
      await issue(owed, 'other')
    } else expect(await payRefund(manager, { refundId: due!.id, ...upi })).toMatchObject({ ok: true })

    /** The total and what was refunded of it: in Sales figures, on the customer's page and in the orders download. */
    const shown = async () => {
      await db.update(refunds).set({ processedAt: ist(`${month}-06T12:00:00`) }).where(eq(refunds.orderId, order.id))
      const figures = await salesByDate({ from: `${month}-01`, to: `${month}-28` })
      const customer = (await getCustomer(guestRef(order.mobile)))!.totals
      const [row] = await rowsOf(exportOrders({ numbers: [order.number] }))
      return { sales: [figures.total.sales, figures.total.refunds], customer: [customer.spent, customer.refunded], download: [row!.total, row!.refunded], others: figures.otherRefunds }
    }
    expect(await shown()).toEqual({ sales: [total, 0], customer: [total, 0], download: [total, 0], others: owed })
    // Something given back beyond it comes off, on every page alike: what is left is the money kept.
    await issue(100_00, 'goodwill')
    expect(await shown()).toEqual({ sales: [total, 100_00], customer: [total, 100_00], download: [total, 100_00], others: owed })
    // So it does off the GST invoice.
    expect(await markPacked(manager, { number: order.number })).toMatchObject({ ok: true })
    expect((await creditNotesOf(order.id)).map((note) => note.amount)).toEqual([100_00])
  })

  it('takes off the sales what a credit note takes off the invoice, whichever refund is paid first', async () => {
    // Paid twice; an item at ₹300 was cancelled before dispatch, and its refund kept, or withdrawn and issued again as another.
    const order = await place([{ id: (await variant('the-linen-shirt', 'White', 'M')).id, quantity: 2 }])
    const second = (await db.insert(payments).values({ orderId: order.id, provider: 'razorpay', method: 'upi', amount: order.total, status: 'cancelled', events: ['captured', 'refund_due'].map((type) => ({ at: '2032-03-01T07:00:00Z', type })) }).returning())[0]!
    const total = order.total - 300_00
    await db.update(orders).set({ total, status: 'delivered' }).where(eq(orders.id, order.id))
    const { shippingAddress } = await orderRow(order)
    const [ret] = await db.insert(returns).values({ number: 'RT-810000', orderId: order.id, status: 'refunded', resolution: 'refund', pickupAddress: shippingAddress, refundAmount: 700_00 }).returning()
    for (const cancelled of ['items_cancelled', 'other']) {
      await db.delete(refunds).where(eq(refunds.orderId, order.id))
      const base = { orderId: order.id, paymentId: order.paymentId, method: 'original' as const, status: 'pending' as const }
      const rows = await db
        .insert(refunds)
        .values([
          { ...base, amount: 300_00, reason: cancelled },
          { ...base, amount: 100_00, reason: 'goodwill' },
          { ...base, amount: 700_00, reason: 'returned', returnId: ret!.id },
          { ...base, amount: order.total, reason: 'other', paymentId: second.id },
        ])
        .returning()
      for (const paid of arrangements(rows)) {
        const state = rows.map((r) => ({ ...r, status: 'pending' as 'pending' | 'processed', duplicate: r.paymentId === second.id }))
        await db.update(refunds).set({ status: 'pending', processedAt: null }).where(eq(refunds.orderId, order.id))
        let credited = 0
        const expected: number[] = []
        for (const [i, { id }] of paid.entries()) {
          const refund = state.find((r) => r.id === id)!
          refund.status = 'processed'
          expected.push(creditForRefund(refund, { total, credited, paid: order.total, refunds: state }))
          credited += expected[i]!
          await db.update(refunds).set({ status: 'processed', processedAt: ist(`2032-03-02T1${i}:00:00`) }).where(eq(refunds.id, id))
          const off = (await db.execute(sql`select r.off_total from ${refundsOffTotal(sql`r.order_id = ${order.id}`)} r order by r.processed_at`)) as unknown as { off_total: string }[]
          expect(off.map((r) => Number(r.off_total)), `${cancelled}: ${paid.map((r) => r.reason).join(', ')}`).toEqual(expected)
        }
        // The money kept: what the order's own payment took, less what went back of it.
        expect(total - credited).toBe(order.total - 1_100_00)
      }
    }
    await db.delete(returns).where(eq(returns.id, ret!.id))
  })

  it('tells an order paid in test mode as the downloads do, for every order there is', async () => {
    const rows = await db.select({ id: orders.id, test: sql<boolean>`${orders.id} in (select t.order_id from ${testPaidOrders} t)` }).from(orders)
    const paid = await db.select().from(payments)
    expect(rows.some((row) => row.test)).toBe(true)
    expect(rows.some((row) => !row.test)).toBe(true)
    for (const row of rows) expect(row.test).toBe(isTestPaid(paid.filter((p) => p.orderId === row.id)))
  })
})

describe('what each product sold', () => {
  it('follows a product through a new name, address and archive, with what came back and the stock now', async () => {
    const neha = await actor('assistant')
    const [m, s, sky] = [await variant('the-linen-shirt', 'White', 'M'), await variant('the-linen-shirt', 'White', 'S'), await variant('the-oxford-shirt', 'White', 'M')]
    const before = await place([{ id: m.id, quantity: 2 }], COD)
    await placedAt(before, '2031-11-02T12:00:00')
    const [linen] = await db.select().from(products).where(eq(products.slug, 'the-linen-shirt'))
    const [white] = await db.select().from(productColours).where(sql`${productColours.productId} = ${linen!.id} and ${productColours.name} = 'White'`)
    await db.update(products).set({ name: 'The Summer Linen Shirt', slug: 'the-summer-linen-shirt' }).where(eq(products.id, linen!.id))
    await db.update(productColours).set({ name: 'Chalk' }).where(eq(productColours.id, white!.id))
    try {
      const since = await place([{ id: m.id }, { id: s.id }, { id: sky.id }], COD)
      await placedAt(since, '2031-11-20T12:00:00')
      const other = await place([{ id: m.id }], COD)
      await placedAt(other, '2031-12-01T00:00:00')

      // One of the first order's two came back and was accepted; the other was refused, and one of the second order's is on its way.
      await packAndShip(before.number, nextAwb())
      await deliver(before.number)
      const [bought] = await db.select().from(orderLines).where(eq(orderLines.orderId, before.id))
      for (const accepted of [true, false]) {
        const booked = await bookReturn(neha, { number: before.number, lines: [{ orderLineId: bought!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'customer' })
        if (!booked.ok || !booked.returnNumber) throw new Error('The return was not booked.')
        const lines = await db.select({ id: returnLines.id }).from(returnLines).innerJoin(returns, eq(returns.id, returnLines.returnId)).where(eq(returns.number, booked.returnNumber))
        expect(await markReceived(neha, { number: booked.returnNumber, lines: lines.map(({ id }) => ({ id, restock: false, ...(accepted ? {} : { accepted: false, refusal: 'It has been worn.' }) })) })).toMatchObject({ ok: true })
        if (accepted) {
          const [ret] = await db.select({ amount: returns.refundAmount }).from(returns).where(eq(returns.number, booked.returnNumber))
          expect(await refundReturn(await actor('manager'), { number: booked.returnNumber, amount: (ret!.amount / 100).toFixed(2), method: 'upi', upiId: 'meera@okaxis', reference: 'UTR990011' })).toMatchObject({ ok: true })
        }
      }
      await setStock(m.id, 6)
      await db.update(products).set({ status: 'archived' }).where(eq(products.id, linen!.id))

      const sold = await salesByProduct({ from: '2031-11-01', to: '2031-11-30' })
      const lines = await db.select().from(orderLines).where(inArray(orderLines.orderId, [before.id, since.id]))
      const amountOf = (variantId: number) => lines.filter((line) => line.variantId === variantId).reduce((total, line) => total + line.unitPrice * line.quantity - line.discount, 0)
      expect(sold.map((product) => [product.name, product.slug, product.status, product.sold, product.returned])).toEqual([
        ['The Summer Linen Shirt', 'the-summer-linen-shirt', 'archived', 4, 1],
        ['The Oxford Shirt', 'the-oxford-shirt', 'active', 1, 0],
      ])
      const chalk = sold[0]!.colours.find((colour) => colour.name === 'Chalk')!
      expect(sold[0]!.colours.map((colour) => colour.name)).not.toContain('White')
      expect(chalk).toMatchObject({ sold: 4, returned: 1, amount: amountOf(m.id) + amountOf(s.id) })
      expect(chalk.sizes.find((size) => size.size === 'M')).toMatchObject({ sold: 3, returned: 1, amount: amountOf(m.id), stock: 6 })
      expect(chalk.sizes.find((size) => size.size === 'S')).toMatchObject({ sold: 1, returned: 0, amount: amountOf(s.id) })
      // The sizes in the order of the catalogue, those that sold nothing among them.
      const listed = await db.select({ size: variants.size }).from(variants).where(eq(variants.colourId, white!.id)).orderBy(variants.sort)
      expect(chalk.sizes.map((size) => size.size)).toEqual(listed.map((row) => row.size))
      // The products and the fees make up the sales.
      const { total } = await salesByDate({ from: '2031-11-01', to: '2031-11-30' })
      expect(sold.reduce((sum, product) => sum + product.amount, 0) + total.fees).toBe(total.sales)
      expect(sold.reduce((sum, product) => sum + product.sold, 0)).toBe(total.items)
    } finally {
      await db.update(products).set({ name: linen!.name, slug: linen!.slug, status: linen!.status }).where(eq(products.id, linen!.id))
      await db.update(productColours).set({ name: 'White' }).where(eq(productColours.id, white!.id))
    }
  })
})

describe('the downloads', () => {
  const get = (query: string) => new Request(`http://shop.test/admin/sales/export${query}`)

  it('are for managers and owners, and are recorded in History', async () => {
    const linen = (await variant('the-linen-shirt', 'White', 'M')).id
    const order = await place([{ id: linen, quantity: 3 }], COD)
    await placedAt(order, '2025-02-14T12:00:00')
    const { total, taxTotal } = await orderRow(order)

    expect((await asBrowser(newBrowser(), () => download(get('?from=2025-02-01&to=2025-02-28')))).status).toBe(401)
    await signInStaff('neha@stitchford.com', PASSWORD)
    expect((await download(get('?from=2025-02-01&to=2025-02-28'))).status).toBe(403)

    jar.clear()
    await signInStaff('arjun@stitchford.com', PASSWORD)
    const products = await download(get('?from=2025-02-01&to=2025-02-28'))
    expect(products.headers.get('Content-Disposition')).toBe('attachment; filename="sales-by-product-2025-02-01-to-2025-02-28.csv"')
    const rows = (await products.text()).split('\r\n')
    expect(rows[0]).toBe('Product,Colour,Size,SKU,Sold,Returned,Amount,Stock now')
    expect(rows.find((row) => row.startsWith('The Linen Shirt,White,M,'))).toMatch(/^The Linen Shirt,White,M,[A-Z0-9-]+,3,0,\d+\.\d{2},\d+$/)
    const days = await download(get('?from=2025-02-01&to=2025-02-28&part=date'))
    expect(days.headers.get('Content-Disposition')).toContain('sales-by-day-')
    const rupees = (paise: number) => (paise / 100).toFixed(2)
    expect(await days.text()).toContain(`2025-02-14,2025-02-14,1,3,${rupees(total)},${rupees(taxTotal)},${rupees(total - taxTotal)},0.00,${rupees(total)}`)
    const months = await download(get('?from=2025-01-01&to=2025-03-31&part=date'))
    expect(months.headers.get('Content-Disposition')).toContain('sales-by-month-')
    expect((await months.text()).split('\r\n')[1]).toMatch(/^2025-02-01,2025-02-28,1,3,/)

    expect((await auditOf('figures')).filter((action) => action === 'order.figures_exported')).toHaveLength(3)
    const [latest] = await listActions({ entity: 'order', entityId: 'figures' })
    expect(latest!.detail).toEqual({ from: '2025-01-01', to: '2025-03-31', part: 'month' })
    expect(await subjectsOf([latest!])).toEqual([{ name: 'Sales figures', href: '/admin/sales' }])
  })
})

describe('refunds from the office', () => {
  it('come off the sales on the day they are paid', async () => {
    const linen = (await variant('the-linen-shirt', 'White', 'M')).id
    const order = await place([{ id: linen }], COD)
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    const before = await overviewFigures()
    expect(await issueRefund(await actor('manager'), { number: order.number, amount: '100', method: 'upi', upiId: 'meera@okaxis', reference: 'UTR77110', reason: 'goodwill' })).toMatchObject({ ok: true })
    const after = await overviewFigures()
    expect(after.today.sales).toBe(before.today.sales)
    expect(after.today.refunds - before.today.refunds).toBe(100_00)
  })
})
