import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { inspect } from 'node:util'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectionPool, valuesUntold } from '@/server/db/pool'

/*
 * A shop on a serverless host is stopped between two requests, and its database closes the connections nobody uses.
 * The way to the database below does the same: it gives up its connections, which stay open on the shop's side. The
 * first word on one is answered with a reset, as from a server that no longer knows it, or with what
 * PostgreSQL says when it is shut down.
 */

type Farewell = 'reset' | 'told'
let way: Server
let address: string
const open = new Set<{ shop: Socket; database: Socket; gone?: Farewell }>()

/** "terminating connection due to administrator command", as it stands on the wire. */
function shutDown(): Buffer {
  const fields = ['SFATAL', 'VFATAL', 'C57P01', 'Mterminating connection due to administrator command'].map((field) => `${field}\0`).join('') + '\0'
  const length = Buffer.alloc(4)
  length.writeInt32BE(4 + Buffer.byteLength(fields))
  return Buffer.concat([Buffer.from('E'), length, Buffer.from(fields)])
}

beforeAll(async () => {
  const database = new URL(process.env.DATABASE_URL!)
  way = createServer((shop) => {
    const pair: { shop: Socket; database: Socket; gone?: Farewell } = { shop, database: connect(Number(database.port || 5432), database.hostname) }
    open.add(pair)
    shop.on('data', (words) => {
      if (!pair.gone) pair.database.write(words)
      else if (pair.gone === 'told') shop.end(shutDown())
      else shop.resetAndDestroy()
    })
    pair.database.on('data', (words) => shop.write(words))
    pair.database.on('close', () => pair.gone ?? shop.destroy())
    shop.on('close', () => {
      open.delete(pair)
      pair.database.destroy()
    })
    for (const end of [shop, pair.database]) end.on('error', () => {})
  })
  await new Promise<void>((ready) => way.listen(0, '127.0.0.1', ready))
  const there = new URL(database)
  there.hostname = '127.0.0.1'
  there.port = String((way.address() as AddressInfo).port)
  address = there.href
})

afterAll(async () => {
  for (const { shop, database } of open) [shop, database].forEach((end) => end.destroy())
  await new Promise((done) => way.close(done))
})

/** The database gives up every connection that is open now. */
function giveUp(how: Farewell = 'reset') {
  const known = [...open].filter((pair) => !pair.gone)
  for (const pair of known) {
    pair.gone = how
    pair.database.destroy()
  }
  expect(known.length).toBeGreaterThan(0)
}

const shop = (most: number) => drizzle(connectionPool(address, most), { logger: valuesUntold })
/** A page that asks for three things at once. */
const page = (db: ReturnType<typeof shop>) => Promise.all([1, 2, 3].map(async (part) => (await db.execute(sql`select ${part}::int as part, now() as at, pg_sleep(0.05)`))[0]!))

describe('a shop whose connections went while nobody was there', () => {
  it.each(['reset', 'told'] as const)('shows the first customer the page, on new connections (%s)', async (how) => {
    const db = shop(3)
    await page(db)
    giveUp(how)
    const parts = await page(db)
    expect(parts.map(({ part }) => part)).toEqual([1, 2, 3])
    // Dates come as Drizzle asked the first pool for them: as written, not as the driver would read them.
    expect(parts[0]!.at).toBeTypeOf('string')
  })

  it('does the first step after it, once', async () => {
    const db = shop(2)
    await db.execute(sql`create table if not exists quiet_steps (step text)`)
    await db.execute(sql`truncate quiet_steps`)
    giveUp()
    let done = 0
    await db.transaction(async (tx) => {
      done++
      await tx.execute(sql`insert into quiet_steps values ('paid')`)
    })
    expect(done).toBe(1)
    expect(await db.execute(sql`select step from quiet_steps`)).toEqual([{ step: 'paid' }])
  })

  it('never sends twice what may have been done: a statement that writes, a transaction under way', async () => {
    const db = shop(2)
    await db.execute(sql`truncate quiet_steps`)
    giveUp()
    await expect(db.execute(sql`insert into quiet_steps values ('sent')`)).rejects.toThrow()
    // The next one has new connections already.
    await db.execute(sql`insert into quiet_steps values ('sent again by the customer')`)

    let done = 0
    const step = db.transaction(async (tx) => {
      done++
      await tx.execute(sql`insert into quiet_steps values ('half')`)
      giveUp()
      await tx.execute(sql`insert into quiet_steps values ('the rest')`)
    })
    await expect(step).rejects.toThrow()
    expect(done).toBe(1)
    expect(await db.execute(sql`select step from quiet_steps`)).toEqual([{ step: 'sent again by the customer' }])
    await db.execute(sql`drop table quiet_steps`)
  })

  it('tells every other failure as it is', async () => {
    const db = shop(1)
    await expect(db.execute(sql`select 1 / 0`)).rejects.toMatchObject({ cause: { code: '22012' } })
    await expect(db.transaction(async (tx) => tx.execute(sql`select * from no_such_table`))).rejects.toMatchObject({ cause: { code: '42P01' } })
    expect(await db.execute(sql`select 1::int as one`)).toEqual([{ one: 1 }])
  })
})

describe('a statement that fails', () => {
  it('tells the log which one and why, and none of the values it was given or found', async () => {
    const db = shop(1)
    const account = '998877001122'
    const keep = (by: Pick<typeof db, 'execute'>) => by.execute(sql`insert into kept_accounts (number) values (${account})`)
    await db.execute(sql`create table if not exists kept_accounts (number text constraint one_of_each unique, name text not null default '')`)
    await db.execute(sql`truncate kept_accounts`)
    await keep(db)
    const inTransaction = () => db.transaction((tx) => keep(tx))
    const begunAgain = () => {
      giveUp()
      return inTransaction()
    }
    const wrong = [() => keep(db), inTransaction, begunAgain, () => db.execute(sql`insert into kept_accounts values (${account} || '1', null)`)]
    for (const step of wrong) {
      const error = await step().then(() => null, (failure: Error) => failure)
      const log = `${inspect(error, { depth: 9 })} ${error!.message} ${error!.stack}`
      expect(log).toContain('Failed query: ')
      expect(log).toMatch(/\d values?, not shown/)
      expect(log).not.toContain(account)
    }
    await expect(keep(db)).rejects.toMatchObject({ cause: { code: '23505', table_name: 'kept_accounts', constraint_name: 'one_of_each' } })
    await db.execute(sql`drop table kept_accounts`)
  })
})
