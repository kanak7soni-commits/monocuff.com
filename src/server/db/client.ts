import 'server-only'

import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { databaseUrl, isPooledUrl, MISSING_DATABASE_URL } from '@/lib/hosting'
import * as schema from './schema'

const url = databaseUrl()
if (!url) throw new Error(MISSING_DATABASE_URL)

// Reuse one connection pool across hot reloads in development. A database that cannot be reached
// fails a request within ten seconds (instead of the driver's thirty), so pages fall back quickly.
// On a serverless host each instance keeps a small pool, and a transaction pooler cannot keep
// prepared statements.
const globalForDb = globalThis as unknown as { shopSql?: ReturnType<typeof postgres> }
const client =
  globalForDb.shopSql ??
  postgres(url, { max: process.env.VERCEL ? 4 : 10, prepare: !isPooledUrl(url), connect_timeout: 10 })
if (process.env.NODE_ENV !== 'production') globalForDb.shopSql = client

export const db = drizzle(client, { schema, casing: 'snake_case' })
export type Db = typeof db
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
