import 'server-only'

import { drizzle } from 'drizzle-orm/postgres-js'
import type { Sql } from 'postgres'
import { databaseUrl, MISSING_DATABASE_URL } from '@/lib/hosting'
import { connectionPool, valuesUntold } from './pool'
import * as schema from './schema'

const url = databaseUrl()
if (!url) throw new Error(MISSING_DATABASE_URL)

/*
 * Transactions have connections of their own. A transaction keeps its connection until it ends, and
 * many read something beside it on the way, such as the settings for a message's words. In one pool,
 * as many transactions at once as it holds would each wait for a connection that none gives up, and the
 * shop would stop answering. Every other statement holds a connection only while it runs. (So never
 * open a transaction inside another: pass `tx` on.) On a serverless host each instance keeps small
 * pools; in development they are reused across hot reloads.
 */
const globalForDb = globalThis as unknown as { shopSql?: { statements: Sql; transactions: Sql } }
const most = process.env.VERCEL ? 3 : 8
const pools = globalForDb.shopSql ?? { statements: connectionPool(url, most), transactions: connectionPool(url, most) }
if (process.env.NODE_ENV !== 'production') globalForDb.shopSql = pools

const options = { schema, casing: 'snake_case', logger: valuesUntold } as const
const transactions = drizzle(pools.transactions, options)
export const db = drizzle(pools.statements, options)
db.transaction = transactions.transaction.bind(transactions)
export type Db = typeof db
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
