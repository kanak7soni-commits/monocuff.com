import 'server-only'

import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local.')

// Reuse one connection pool across hot reloads in development. A database that cannot be reached
// fails a request within ten seconds (instead of the driver's thirty), so pages fall back quickly.
const globalForDb = globalThis as unknown as { shopSql?: ReturnType<typeof postgres> }
const client = globalForDb.shopSql ?? postgres(url, { max: 10, prepare: true, connect_timeout: 10 })
if (process.env.NODE_ENV !== 'production') globalForDb.shopSql = client

export const db = drizzle(client, { schema, casing: 'snake_case' })
export type Db = typeof db
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
