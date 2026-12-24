import 'server-only'

import postgres from 'postgres'
import { driverUrl, isPooledUrl } from '@/lib/hosting'

/** What the driver says when the connection was gone: closed or reset on the way, or ended by the database itself. */
const GONE = new Set(['ECONNRESET', 'EPIPE', 'CONNECTION_CLOSED', 'CONNECTION_DESTROYED', '57P01', '57P02', '57P05'])
const isGone = (error: unknown) => GONE.has(String((error as { code?: unknown } | null)?.code))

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
      return await work(given)
    } catch (error) {
      if (!isGone(error)) throw error
      renew(given)
      if (done()) throw error
      return await work(pool)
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
