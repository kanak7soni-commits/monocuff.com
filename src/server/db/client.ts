import 'server-only'

import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local.')

// Reuse one connection pool across hot reloads in development.
const globalForDb = globalThis as unknown as { tenterSql?: ReturnType<typeof postgres> }
const client = globalForDb.tenterSql ?? postgres(url, { max: 10, prepare: true })
if (process.env.NODE_ENV !== 'production') globalForDb.tenterSql = client

export const db = drizzle(client, { schema, casing: 'snake_case' })
export type Db = typeof db
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
