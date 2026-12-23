import { execSync } from 'node:child_process'
import { and, eq, like } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { actor, deliver, nextAwb, orderOf, packAndShip, place, setStock, variant } from './office-orders'
import { removeOfficeAddress, saveOfficeAddress } from '@/server/admin/office-notices'
import { markReceived } from '@/server/admin/returns'
import { db } from '@/server/db/client'
import { officeNotices, orderLines, orders, outbox, payments, returnLines, returns, staffActions } from '@/server/db/schema'
import { applyPaymentOutcome } from '@/server/orders'
import { insertReturn } from '@/server/returns'

/* Settings, Office notices: who in the shop is emailed, and what about. */

let oxford: number
beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  oxford = (await variant('the-oxford-shirt', 'White', 'M')).id
})

const ALL = { newOrder: 'on', returnBooked: 'on', refundDue: 'on', soldOut: 'on' }
const notices = (recipient: string) => db.select().from(outbox).where(and(eq(outbox.recipient, recipient), like(outbox.template, 'office-%'))).orderBy(outbox.createdAt)

describe('the list of addresses', () => {
  it('is changed by owners, one row for each address, with at least one notice', async () => {
    const priya = await actor('owner')
    expect(await saveOfficeAddress(await actor('manager'), { email: 'a@stitchford.com', ...ALL })).toMatchObject({ ok: false })
    expect(await saveOfficeAddress(priya, { email: 'orders', ...ALL })).toMatchObject({ ok: false, fieldErrors: { email: 'Enter a valid email address.' } })
    expect(await saveOfficeAddress(priya, { email: 'a@stitchford.com' })).toMatchObject({ ok: false, fieldErrors: { notices: 'Choose at least one notice.' } })
    expect(await saveOfficeAddress(priya, { email: 'A@stitchford.com', ...ALL })).toMatchObject({ ok: true })
    expect(await saveOfficeAddress(priya, { email: 'a@stitchford.com', ...ALL })).toMatchObject({ ok: false, fieldErrors: { email: 'This address is already on the list.' } })
    expect(await saveOfficeAddress(priya, { was: 'a@stitchford.com', email: 'b@stitchford.com', newOrder: 'on' })).toMatchObject({ ok: true })
    expect(await db.select().from(officeNotices)).toMatchObject([{ email: 'b@stitchford.com', newOrder: true, returnBooked: false, soldOut: false }])
    expect(await removeOfficeAddress(priya, { email: 'b@stitchford.com' })).toMatchObject({ ok: true })
    expect(await removeOfficeAddress(priya, { email: 'b@stitchford.com' })).toMatchObject({ ok: false })
    expect(await db.select().from(staffActions).where(eq(staffActions.action, 'site.notices_changed'))).toHaveLength(3)
  })
})

describe('the notices', () => {
  it('say nothing until an address asks for them', async () => {
    await place([{ id: oxford }], { method: 'cod' })
    expect(await db.select().from(outbox).where(like(outbox.template, 'office-%'))).toHaveLength(0)
  })

  it('tell each address what it asked for, without the customer’s details', async () => {
    const priya = await actor('owner')
    await saveOfficeAddress(priya, { email: 'all@stitchford.com', ...ALL })
    await saveOfficeAddress(priya, { email: 'stock@stitchford.com', soldOut: 'on' })

    await setStock(oxford, 2)
    const order = await place([{ id: oxford, quantity: 2 }], { method: 'cod' })
    const placed = await notices('all@stitchford.com')
    expect(placed.map((m) => m.template)).toEqual(['office-sold-out', 'office-order'])
    expect(placed[0]!.subject).toBe('Sold out: The Oxford Shirt in White, size M')
    expect(placed[1]!.body).toContain(`Order ${order.number}: 2 items`)
    expect(placed[1]!.body).toContain('cash on delivery.')
    expect(placed[1]!.body).toContain(`/admin/orders/${order.number}`)
    for (const m of placed) for (const detail of [order.mobile, order.email, 'Meera']) expect(m.body).not.toContain(detail)
    expect((await notices('stock@stitchford.com')).map((m) => m.template)).toEqual(['office-sold-out'])

    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id))
    const { shippingAddress: pickupAddress } = await orderOf(order.number)
    const number = await db.transaction((tx) =>
      insertReturn(tx, { id: order.id, returnFee: 0, lines }, [{ orderLineId: lines[0]!.id, quantity: 1, reason: { words: 'Too big', fault: false }, comment: null, exchangeSize: null } as never], {
        pickupDate: '2026-12-31',
        pickupAddress,
        exchangeAt: 'pickup',
      }),
    )
    expect((await notices('all@stitchford.com')).at(-1)).toMatchObject({ template: 'office-return', subject: `Return ${number} booked` })

    await db.update(returns).set({ status: 'picked_up' }).where(eq(returns.number, number!))
    const [ret] = await db.select().from(returns).where(eq(returns.number, number!))
    const [line] = await db.select().from(returnLines).where(eq(returnLines.returnId, ret!.id))
    expect(await markReceived(priya, { number, lines: [{ id: line!.id, restock: true }] })).toMatchObject({ ok: true })
    const due = (await notices('all@stitchford.com')).at(-1)!
    expect(due).toMatchObject({ template: 'office-refund', subject: `Refund due on order ${order.number}` })
    expect(due.body).toContain(`Return ${number} has been received.`)
  })

  it('tell of a payment that arrives after its order was cancelled, or placed by another', async () => {
    const order = await place([{ id: oxford }], { method: 'card' })
    const late = async () => {
      const [payment] = await db.insert(payments).values({ orderId: order.id, provider: 'test', method: 'card', amount: order.total, status: 'expired', events: [] }).returning()
      await applyPaymentOutcome(payment!.id, { kind: 'captured' })
      return (await notices('all@stitchford.com')).at(-1)!.body
    }
    expect(await late()).toContain('Payment received for an order already placed.')
    // As its time to pay runs out: cancelled, and never placed.
    await db.update(orders).set({ status: 'cancelled', placedAt: null }).where(eq(orders.id, order.id))
    expect(await late()).toContain('Payment received after the order was cancelled.')
  })
})
