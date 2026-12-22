import 'server-only'

import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { databaseUrl, isPooledUrl, MISSING_DATABASE_URL } from '@/lib/hosting'
import * as schema from './schema'

const url = databaseUrl()
if (!url) throw new Error(MISSING_DATABASE_URL)

/**
 * A pool of connections. A database that cannot be reached fails a request within ten seconds (instead
 * of the driver's thirty), so pages fall back quickly. A transaction pooler cannot keep prepared
 * statements.
 */
const pool = (max: number) => postgres(url, { max, prepare: !isPooledUrl(url), connect_timeout: 10 })

/*
 * Transactions have connections of their own. A transaction keeps its connection until it ends, and
 * many read something beside it on the way, such as the settings for a message's words. In one pool,
 * as many transactions at once as it holds would each wait for a connection that none gives up, and the
 * shop would stop answering. Every other statement holds a connection only while it runs. (So never
 * open a transaction inside another: pass `tx` on.) On a serverless host each instance keeps small
 * pools; in development they are reused across hot reloads.
 */
const globalForDb = globalThis as unknown as { shopSql?: { statements: ReturnType<typeof pool>; transactions: ReturnType<typeof pool> } }
const pools = globalForDb.shopSql ?? { statements: pool(process.env.VERCEL ? 3 : 8), transactions: pool(process.env.VERCEL ? 3 : 8) }
if (process.env.NODE_ENV !== 'production') globalForDb.shopSql = pools

const transactions = drizzle(pools.transactions, { schema, casing: 'snake_case' })
export const db = drizzle(pools.statements, { schema, casing: 'snake_case' })
db.transaction = transactions.transaction.bind(transactions)
export type Db = typeof db
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
