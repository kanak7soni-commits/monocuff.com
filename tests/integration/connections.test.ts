import { execSync } from 'node:child_process'
import { inspect } from 'node:util'
import { eq, inArray, sql } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser } from './setup'
import { actor, deliver, nextAwb, packAndShip, place, setStock, variant } from './office-orders'
import { eraseByStaff } from '@/server/admin/customer-changes'
import { cancelOrder } from '@/server/admin/orders'
import { changeReturnItem } from '@/server/admin/return-changes'
import { markPickedUp, markReceived, refundReturn } from '@/server/admin/returns'
import { db } from '@/server/db/client'
import { orders, rateLimitHits, returnLines, returns } from '@/server/db/schema'
import { driverUrl } from '@/lib/hosting'
import { getReturnable, requestReturn } from '@/server/returns'

/*
 * The shop on one connection for its transactions and one for everything else (src/server/db/client.ts),
 * with several customers and staff at once. A transaction that waited for a second connection of its own
 * kind, or shared one with what it reads beside it, would never end: these steps would stop here instead
 * of on a busy day. (Settings are never cached in these tests, so every message reads them.)
 */

await vi.hoisted(async () => {
  const { default: postgres } = await import('postgres')
  const one = () => postgres(process.env.DATABASE_URL!, { max: 1 })
  Object.assign(globalThis, { shopSql: { statements: one(), transactions: one() } })
})

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
})

describe('the address of the database', () => {
  it('opens it with what a host or another program has written behind the question mark', async () => {
    const { default: postgres } = await import('postgres')
    const address = process.env.DATABASE_URL!
    const sql = postgres(driverUrl(`${address}${address.includes('?') ? '&' : '?'}supa=base-pooler.x&pgbouncer=true&channel_binding=require&schema=public&statement_timeout=4000`), { max: 1 })
    expect((await sql`select current_setting('statement_timeout') as kept`)[0]!.kept).toBe('4s')
    await sql.end()
  })
})

describe('a statement of the shop that fails', () => {
  it('takes none of a customer’s words to the log, in a transaction or out of one', async () => {
    const code = '316554 is your sign-in code'
    for (const failed of [db.execute(sql`select ${code}, 1 / 0`), db.transaction((tx) => tx.execute(sql`select ${code}, 1 / 0`))]) {
      const log = await failed.then(() => '', (error: Error) => `${inspect(error, { depth: 9 })} ${error.message}`)
      expect(log).toContain('Failed query: select $1')
      expect(log).not.toContain('316554')
    }
  })
})

describe('many orders at the same moment', () => {
  it('are placed, packed, dispatched, delivered, returned, refunded and cancelled without waiting on each other', async () => {
    const shirt = await variant('the-linen-shirt', 'White', 'M')
    await setStock(shirt.id, 40)
    await setStock((await variant('the-linen-shirt', 'White', 'L')).id, 40)
    const [placed, waiting] = await Promise.all([
      Promise.all(Array.from({ length: 5 }, () => place([{ id: shirt.id }]))),
      Promise.all(Array.from({ length: 5 }, () => place([{ id: shirt.id }], { method: 'cod' }))),
    ])
    const [neha, arjun] = await Promise.all([actor('assistant'), actor('manager')])

    await Promise.all([
      ...placed.map(async (order) => {
        await packAndShip(order.number, nextAwb())
        await deliver(order.number)
      }),
      ...waiting.map(async (order) => expect(await cancelOrder(arjun, { number: order.number, reason: 'customer' })).toMatchObject({ ok: true })),
    ])

    const refunded = placed.map(async (order) => {
      const asked = await asBrowser(order.browser, async () => {
        const { lines, pickupDates } = (await getReturnable(order.number))!
        return requestReturn({
          orderNumber: order.number,
          lines: lines.map((l) => ({ orderLineId: l.orderLineId, quantity: 1, reason: 'Too small', resolution: 'exchange', exchangeSize: 'L' })),
          pickupDate: pickupDates[0],
          refundTo: 'original',
        })
      })
      if (!asked.ok) throw new Error(asked.message)
      const number = asked.returnNumber
      const [line] = await db.select({ id: returnLines.id }).from(returnLines).innerJoin(returns, eq(returns.id, returnLines.returnId)).where(eq(returns.number, number))
      expect(await changeReturnItem(neha, { number, lineId: line!.id, outcome: 'refund' })).toMatchObject({ ok: true })
      expect(await markPickedUp(neha, { number })).toMatchObject({ ok: true })
      expect(await markReceived(neha, { number, lines: [{ id: line!.id, restock: true }] })).toMatchObject({ ok: true })
      expect(await refundReturn(arjun, { number, amount: String(order.total / 100), method: 'original' })).toMatchObject({ ok: true })
    })
    await Promise.all(refunded)

    const now = await db.select({ status: orders.status }).from(orders).where(inArray(orders.number, [...placed, ...waiting].map((o) => o.number)))
    expect(now.map((o) => o.status).sort()).toEqual([...waiting.map(() => 'cancelled'), ...placed.map(() => 'delivered')])
    const erased = await Promise.all(waiting.map((order) => eraseByStaff(arjun, { customer: order.mobile.slice(1) })))
    expect(erased).toEqual(waiting.map(() => expect.objectContaining({ ok: true })))
  }, 60_000)
})
