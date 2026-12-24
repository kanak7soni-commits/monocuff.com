import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { connectionPool } from '@/server/db/pool'

/*
 * A shop on a serverless host is stopped between two requests, and its database closes the connections nobody uses.
 * The way to the database below does the same: it forgets its connections, which stay open on the shop's side, and
 * the first word on one is answered with a reset, as from a server that no longer knows it.
 */

let way: Server
let address: string
const open = new Set<{ shop: Socket; database: Socket; forgotten: boolean }>()

beforeAll(async () => {
  const database = new URL(process.env.DATABASE_URL!)
  way = createServer((shop) => {
    const pair = { shop, database: connect(Number(database.port || 5432), database.hostname), forgotten: false }
    open.add(pair)
    shop.on('data', (words) => (pair.forgotten ? shop.resetAndDestroy() : pair.database.write(words)))
    pair.database.on('data', (words) => shop.write(words))
    for (const end of [shop, pair.database]) {
      end.on('error', () => {})
      end.on('close', () => {
        if (pair.forgotten && end === pair.database) return
        open.delete(pair)
        shop.destroy()
        pair.database.destroy()
      })
    }
  })
  await new Promise<void>((ready) => way.listen(0, '127.0.0.1', ready))
  const there = new URL(database)
  there.hostname = '127.0.0.1'
  there.port = String((way.address() as AddressInfo).port)
  address = there.href
})

afterEach(() => vi.useRealTimers())

afterAll(async () => {
  for (const { shop, database } of open) [shop, database].forEach((end) => end.destroy())
  await new Promise((done) => way.close(done))
})

/** The database forgets every connection that is open now. */
function forget() {
  const known = [...open].filter((pair) => !pair.forgotten)
  for (const pair of known) {
    pair.forgotten = true
    pair.database.destroy()
  }
  return known.length
}

/** The shop is stopped for this many seconds: its clock goes on, its timers do not. */
const stoppedFor = (seconds: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + seconds * 1000 })

describe('a shop that was stopped for a while', () => {
  it('opens new connections for the first customers after it', async () => {
    const db = drizzle(connectionPool(address, 3))
    const page = () => Promise.all([1, 2, 3].map((part) => db.execute(sql`select ${part}::int as part, now() as at, pg_sleep(0.05)`)))
    expect((await page()).map(([row]) => row!.part)).toEqual([1, 2, 3])
    expect(forget()).toBe(3)

    stoppedFor(300)
    const [first] = await page()
    // Dates come as Drizzle asked the first pool for them: as written, not as the driver would read them.
    expect(first![0]!.at).toBeTypeOf('string')
    expect(await db.transaction(async (tx) => (await tx.execute(sql`select 1::int as one`))[0]!.one)).toBe(1)
  })

  it('would fail on every one of the old', async () => {
    const db = drizzle(connectionPool(address, 1))
    await db.execute(sql`select 1`)
    expect(forget()).toBeGreaterThan(0)
    await expect(db.execute(sql`select 1`)).rejects.toThrow()
  })

  it('finishes what was still being done', async () => {
    const db = drizzle(connectionPool(address, 2))
    const long = db.transaction(async (tx) => {
      await tx.execute(sql`create temporary table kept (word text) on commit drop`)
      await tx.execute(sql`insert into kept values ('one')`)
      stoppedFor(60)
      expect(await db.execute(sql`select 1::int as other`)).toHaveLength(1)
      return (await tx.execute(sql`select word from kept`))[0]!.word
    })
    expect(await long).toBe('one')
  })
})
