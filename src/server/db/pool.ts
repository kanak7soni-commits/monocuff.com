import 'server-only'

import type { Logger } from 'drizzle-orm/logger'
import postgres from 'postgres'
import { driverUrl, isPooledUrl } from '@/lib/hosting'

/** What the driver says when the connection was gone: closed or reset on the way, or ended by the database itself. */
const GONE = new Set(['ECONNRESET', 'EPIPE', 'CONNECTION_CLOSED', 'CONNECTION_DESTROYED', '57P01', '57P02', '57P05'])
const isGone = (error: unknown) => GONE.has(String((error as { code?: unknown } | null)?.code))

/*
 * A statement that fails is written into the server's log, by the shop or by the framework, and must not take the
 * customer's words there: an address, a bank account number, a sign-in code. The log knows nothing of the times
 * the privacy policy gives for them, nor of a customer who asks for their data to be erased.
 */

/** Drizzle words its error with every value of the statement. It hands the same list to its logger before it sends it: from then on the list tells how many there are. */
export const valuesUntold: Logger = {
  logQuery(_, values) {
    const told = { value: () => `${values.length} values, not shown`, configurable: true }
    Object.defineProperties(values, { toString: told, [Symbol.for('nodejs.util.inspect.custom')]: told })
  },
}

/** The database gives the values of a row as the detail of its error: "Key (mobile)=(…) already exists". Its code, table and constraint say what failed. */
async function withoutValues<T>(work: PromiseLike<T>): Promise<T> {
  try {
    return await work
  } catch (error) {
    for (let at = error; at instanceof Error; at = at.cause) delete (at as { detail?: string }).detail
    throw error
  }
}

const READS = /^\s*(select|with)\b/i
const WRITES = /\b(insert into|update|delete from|merge into)\b/i

/**
 * A pool of connections that outlives the connections in it. A serverless host stops the shop between two requests,
 * with its timers, and meanwhile the database closes a connection nobody uses, or the network forgets it. The
 * shop still takes it for open, and the statement sent on it fails: the first customers after a quiet while would
 * get an error page, one for every such connection. So a statement whose connection was gone brings new
 * connections, and is sent again on one of them: one that only reads, and the beginning of a transaction. One that
 * writes may have been done before its answer was lost, and is never sent twice.
 *
 * A connection nobody uses is closed after 20 seconds while the shop runs. A database that cannot be reached fails a
 * request within ten seconds (instead of the driver's thirty), so pages fall back quickly. A transaction pooler
 * cannot keep prepared statements.
 */
export function connectionPool(url: string, max: number): postgres.Sql {
  const open = () => postgres(driverUrl(url), { max, prepare: !isPooledUrl(url), connect_timeout: 10, idle_timeout: 20 })
  let pool = open()

  /** New connections for all: the others went with the one that was gone. What still runs on the old ones is finished there. */
  function renew(gone: postgres.Sql) {
    if (pool !== gone) return
    pool = open()
    // How Drizzle reads and writes dates and JSON, which it told the first pool.
    Object.assign(pool.options.parsers, gone.options.parsers)
    Object.assign(pool.options.serializers, gone.options.serializers)
  }

  /** Does it, and once more when its connection was gone before anything can have been `done`. */
  async function run<T>(work: (sql: postgres.Sql) => PromiseLike<T>, done: () => boolean): Promise<T> {
    const given = pool
    try {
      return await withoutValues(work(given))
    } catch (error) {
      if (!isGone(error)) throw error
      renew(given)
      if (done()) throw error
      return await withoutValues(work(pool))
    }
  }

  /** As the driver's own: sent once it is awaited, or asked for its values. */
  function unsafe(...asked: Parameters<postgres.Sql['unsafe']>) {
    const writes = !READS.test(asked[0]) || WRITES.test(asked[0])
    const send = <T>(read: (query: postgres.PendingQuery<postgres.Row[]>) => PromiseLike<T>) => run((sql) => read(sql.unsafe(...asked)), () => writes)
    return {
      values: () => send((query) => query.values()),
      then: (...told: Parameters<Promise<postgres.Row[]>['then']>) => send((query) => query).then(...told),
    }
  }

  function begin<T>(work: (tx: postgres.TransactionSql) => T | Promise<T>) {
    let begun = false
    return run(
      (sql) =>
        sql.begin((tx) => {
          begun = true
          return work(tx)
        }),
      () => begun,
    )
  }

  const own = new Map<string | symbol, unknown>([
    ['unsafe', unsafe],
    ['begin', begin],
  ])
  return new Proxy(pool, {
    get: (_, name) => own.get(name) ?? Reflect.get(pool, name),
    apply: (_, self, words) => Reflect.apply(pool, self, words),
  })
}
