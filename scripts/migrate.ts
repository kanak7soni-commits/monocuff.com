import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { directDatabaseUrl, driverUrl, isPooledUrl, MISSING_DATABASE_URL } from '../src/lib/hosting'

const url = directDatabaseUrl()
if (!url) throw new Error(MISSING_DATABASE_URL)

const client = postgres(driverUrl(url), { max: 1, prepare: !isPooledUrl(url), onnotice: () => {} })
await migrate(drizzle(client), { migrationsFolder: './drizzle' })
await client.end()
console.log('Database is up to date.')
