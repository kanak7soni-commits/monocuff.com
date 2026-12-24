import 'server-only'

import postgres from 'postgres'
import { driverUrl, isPooledUrl } from '@/lib/hosting'

/** For how many seconds a connection nobody uses is kept. */
const KEPT_SECONDS = 20

/**
 * A pool of connections that gives none it cannot answer for. A serverless host stops the shop between two
 * requests, with its timers, and meanwhile the database closes a connection nobody uses, or the network forgets it.
 * The shop still takes it for open, and the statement sent on it fails: the first customers after a quiet while
 * would get an error page, one for every such connection. So when the clock says that nobody has asked for anything
 * for longer than a connection is kept, the next statement opens new ones. The old close with the driver's own
 * timers once the shop runs again, those still at work when they are done.
 *
 * A database that cannot be reached fails a request within ten seconds (instead of the driver's thirty), so pages
 * fall back quickly. A transaction pooler cannot keep prepared statements.
 */
export function connectionPool(url: string, max: number): postgres.Sql {
  const open = () => postgres(driverUrl(url), { max, prepare: !isPooledUrl(url), connect_timeout: 10, idle_timeout: KEPT_SECONDS })
  let pool = open()
  let asked = Date.now()

  function current() {
    const now = Date.now()
    if (now - asked > KEPT_SECONDS * 1000) {
      const { parsers, serializers } = pool.options
      pool = open()
      // How Drizzle reads and writes dates and JSON, which it told the first pool.
      Object.assign(pool.options.parsers, parsers)
      Object.assign(pool.options.serializers, serializers)
    }
    asked = now
    return pool
  }

  return new Proxy(pool, {
    get: (_, name) => Reflect.get(current(), name),
    apply: (_, self, words) => Reflect.apply(current(), self, words),
  })
}
