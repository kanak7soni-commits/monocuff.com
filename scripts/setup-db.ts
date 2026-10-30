/**
 * Prepares the database before a build on a host (`npm run vercel-build`): applies the migrations
 * and, when the catalogue is empty, loads the stand-in catalogue and sample customers so the first
 * deployment shows a working shop. The build prerenders catalogue pages, so this has to run first.
 * Set SEED_SAMPLE_DATA=false to keep an empty catalogue instead. Then the site's starting content
 * (src/server/site/load.ts) goes into any content table still empty, independently of the catalogue.
 *
 * The first owner of the office (/admin): while there are no staff accounts, ADMIN_EMAIL and
 * ADMIN_PASSWORD (and ADMIN_NAME) create one. The password works once: the owner chooses their own
 * at the first sign-in, so remove ADMIN_PASSWORD from the host's settings afterwards.
 */

import { execFileSync } from 'node:child_process'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { databaseVariableNames, directDatabaseUrl, MISSING_DATABASE_URL } from '../src/lib/hosting'
import { hashPassword } from '../src/lib/password'
import { staffEmailSchema, staffNameSchema, staffPasswordSchema } from '../src/lib/staff-account'
import * as s from '../src/server/db/schema'
import { loadStartingContent } from '../src/server/site/load'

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
  // Sample customers and the catalogue, but never the sample staff: their password is public.
  execFileSync('npx', ['tsx', 'scripts/seed.ts'], { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url, SEED_SAMPLE_STAFF: 'false' } })
}

// The site's starting content (settings, menus, written pages, journal, home pages, size charts),
// into empty content tables only, whatever the catalogue holds: a live site whose database already
// has products gets its pages on its next deployment, and nothing staff have changed is touched.
{
  const contentClient = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  try {
    const loaded = await loadStartingContent(drizzle(contentClient, { schema: s, casing: 'snake_case' }), { reset: false })
    console.log(
      loaded.documents + loaded.pages + loaded.stories
        ? `Loaded the starting content: ${loaded.documents} settings and documents, ${loaded.pages} pages and ${loaded.stories} journal stories.`
        : 'The site’s content is already loaded; nothing to add.',
    )
  } finally {
    await contentClient.end()
  }
}

// The first owner, from the host's settings, while the office has no staff accounts.
const adminEmail = process.env.ADMIN_EMAIL?.trim()
if (adminEmail) {
  const staffClient = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  const db = drizzle(staffClient, { schema: s, casing: 'snake_case' })
  try {
    const [{ count } = { count: 0 }] = await staffClient<{ count: number }[]>`select count(*)::int as count from staff`
    if (count > 0) {
      console.log('The office already has staff accounts; ADMIN_EMAIL is ignored.')
    } else {
      const email = staffEmailSchema.safeParse(adminEmail)
      const password = staffPasswordSchema.safeParse(process.env.ADMIN_PASSWORD ?? '')
      const name = staffNameSchema.safeParse(process.env.ADMIN_NAME?.trim() || 'Owner')
      if (!email.success) throw new Error(`ADMIN_EMAIL: ${email.error.issues[0]!.message}`)
      if (!password.success) throw new Error(`ADMIN_PASSWORD: ${password.error.issues[0]!.message}`)
      if (!name.success) throw new Error(`ADMIN_NAME: ${name.error.issues[0]!.message}`)
      await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(s.staff)
          .values({ email: email.data, name: name.data, role: 'owner', passwordHash: await hashPassword(password.data), mustChangePassword: true })
          .returning({ id: s.staff.id })
        await tx.insert(s.staffActions).values({ staffId: created!.id, action: 'staff.created', entity: 'staff', entityId: created!.id, detail: { via: 'ADMIN_EMAIL', role: 'owner' } })
      })
      console.log(`Created the office owner ${email.data}. Sign in at /admin, choose a new password, then remove ADMIN_PASSWORD from the host's settings.`)
    }
  } finally {
    await staffClient.end()
  }
}
