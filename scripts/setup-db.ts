/**
 * Prepares the database before a build on a host (`npm run vercel-build`): applies the migrations
 * and, when the catalogue is empty, loads the stand-in catalogue and sample customers so the first
 * deployment shows a working shop. The build prerenders catalogue pages, so this has to run first.
 * Set SEED_SAMPLE_DATA=false to keep an empty catalogue instead.
 */

import { execFileSync } from 'node:child_process'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { databaseVariableNames, directDatabaseUrl, MISSING_DATABASE_URL } from '../src/lib/hosting'

const url = directDatabaseUrl()
if (!url) {
  console.error(`Database settings found in this environment: ${databaseVariableNames()}.`)
  if (process.env.VERCEL_ENV) {
    console.error(
      `This is a ${process.env.VERCEL_ENV} build. In Vercel, open Storage, choose the database, then Connect Project, and tick ${process.env.VERCEL_ENV === 'production' ? 'Production' : 'Preview'}; then deploy the latest commit again.`,
    )
  }
  throw new Error(MISSING_DATABASE_URL)
}
console.log(`Database settings found: ${databaseVariableNames()}.`)

const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
await migrate(drizzle(client), { migrationsFolder: './drizzle' })
const [row] = await client<{ count: number }[]>`select count(*)::int as count from products`
await client.end()
console.log('Database is up to date.')

if ((row?.count ?? 0) > 0) {
  console.log(`The catalogue has ${row!.count} products; nothing to load.`)
} else if (process.env.SEED_SAMPLE_DATA === 'false') {
  console.log('The catalogue is empty; SEED_SAMPLE_DATA=false, so no sample data is loaded.')
} else {
  console.log('The catalogue is empty: loading the sample catalogue and customers.')
  execFileSync('npx', ['tsx', 'scripts/seed.ts'], { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } })
}
