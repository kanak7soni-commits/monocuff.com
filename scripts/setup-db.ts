/**
 * Prepares the database before a build on a host (`npm run vercel-build`): applies the migrations
 * and, only into a brand-new database (no product, staff account, customer, order, newsletter
 * subscriber or site content at all), loads the stand-in catalogue and sample customers so the
 * first deployment shows a working shop. The build prerenders catalogue pages, so this has to run
 * first. Set SEED_SAMPLE_DATA=false on the first deployment to start with an empty catalogue
 * instead; once a database holds anything, sample data is never loaded again and the variable has
 * no effect, so no deployment ever deletes anything. Then the site's starting content
 * (src/server/site/load.ts) goes into any content table still empty, whatever nobody has changed in
 * the office takes this version's words (src/server/site/follow.ts), and orders placed before
 * orders kept their seller and return window are given the starting content's (src/theme/store.ts),
 * which they were sold under, so no later change can move an issued invoice or an open return window.
 *
 * The first owner of the office (/admin): while there are no staff accounts, ADMIN_EMAIL and
 * ADMIN_PASSWORD (and ADMIN_NAME) create one. The password works once: the owner chooses their own
 * at the first sign-in, so remove ADMIN_PASSWORD from the host's settings afterwards.
 *
 * Every setting the shop needs is checked before the database is touched. A build that could only fail
 * later must not have loaded anything: a new database can start empty only once.
 */

import { execFileSync } from 'node:child_process'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import migrationJournal from '../drizzle/meta/_journal.json'
import { readHostSettings } from '../src/lib/host-settings'
import { databaseVariableNames, directDatabaseUrl, driverUrl } from '../src/lib/hosting'
import { hashPassword } from '../src/lib/password'
import { staffEmailSchema, staffNameSchema, staffPasswordSchema } from '../src/lib/staff-account'
import * as s from '../src/server/db/schema'
import { followStartingContent } from '../src/server/site/follow'
import { backfillOrderSellers, loadStartingContent } from '../src/server/site/load'

const settings = readHostSettings()
if (!settings.ok) {
  console.error(`Database settings found in this environment: ${databaseVariableNames()}.`)
  if (process.env.VERCEL_ENV) {
    const environment = process.env.VERCEL_ENV === 'production' ? 'Production' : 'Preview'
    console.error(
      `This is a ${process.env.VERCEL_ENV} build. In Vercel, connect the database (Storage, choose the database, Connect Project, tick ${environment}) and add the settings of the README’s “On Vercel”, step 3, for ${environment}; then deploy the latest commit again. The first deployment of a new project stops here, as it has neither yet.`,
    )
  }
  throw new Error(`Nothing has been changed in the database. These settings are missing or wrong:\n${settings.problems.join('\n')}`)
}
const url = driverUrl(directDatabaseUrl()!)
console.log(`Database settings found: ${databaseVariableNames()}.`)

const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
await migrate(drizzle(client), { migrationsFolder: './drizzle' })
// What the database holds. Sample data goes only into one that holds nothing at all: a first
// deployment that started empty (SEED_SAMPLE_DATA=false) still leaves its site content and its
// owner, so a later deployment never takes the empty catalogue for a new database.
const [held] = await client<{ products: number; anything: boolean }[]>`
  select (select count(*) from products)::int as products,
    exists (select 1 from products) or exists (select 1 from staff) or exists (select 1 from users)
      or exists (select 1 from orders) or exists (select 1 from newsletter_subscribers)
      or exists (select 1 from site_documents) or exists (select 1 from content_pages)
      or exists (select 1 from media) as anything`
await client.end()
console.log('Database is up to date.')

if (held!.anything) {
  console.log(
    held!.products > 0
      ? `The catalogue has ${held!.products} products; nothing to load.`
      : 'The catalogue is empty, but the database already holds the shop’s data, so no sample data is loaded.',
  )
} else if (process.env.SEED_SAMPLE_DATA === 'false') {
  console.log('This database is new; SEED_SAMPLE_DATA=false, so it starts with an empty catalogue.')
} else {
  console.log('This database is new: loading the sample catalogue and customers.')
  // Sample customers and the catalogue, but never the sample staff: their password is public.
  // --force: the seed refuses to run on a host otherwise, since it empties the database first.
  execFileSync('npx', ['tsx', 'scripts/seed.ts', '--force'], { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url, SEED_SAMPLE_STAFF: 'false' } })
}

// Orders placed before each order kept its seller and return window (drizzle/0006_order_seller.sql),
// or by the previous build while this deployment was under way, were sold under the starting
// content: store them with the order, once, so invoices and return windows never follow a later
// change to src/theme/store.ts. Only empty values are filled; nothing else is touched.
{
  const orderClient = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  try {
    const filled = await backfillOrderSellers(drizzle(orderClient, { schema: s, casing: 'snake_case' }))
    if (filled) console.log(`Kept the seller and return window with ${filled} earlier ${filled === 1 ? 'order' : 'orders'}.`)
  } finally {
    await orderClient.end()
  }
}

// The site's starting content (settings, menus, written pages, journal, home pages, size charts),
// into empty content tables only, whatever the catalogue holds: a live site whose database already
// has products gets its pages on its next deployment, and nothing staff have changed is touched. What
// nobody has changed then takes the words of this version, unless a newer version has prepared the
// database since (an older branch or commit deployed again).
{
  const contentClient = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  const contentDb = drizzle(contentClient, { schema: s, casing: 'snake_case' })
  try {
    const loaded = await loadStartingContent(contentDb, { reset: false })
    console.log(
      loaded.documents + loaded.pages + loaded.stories
        ? `Loaded the starting content: ${loaded.documents} settings and documents, ${loaded.pages} pages and ${loaded.stories} journal stories.`
        : 'The site’s content is already loaded; nothing to add.',
    )
    const [latest] = await contentClient<{ at: string | null }[]>`select max(created_at)::text as at from drizzle.__drizzle_migrations`
    const known = Math.max(...migrationJournal.entries.map((entry) => entry.when))
    if (Number(latest?.at ?? 0) > known) {
      console.log('A newer version has prepared this database, so its words are left as they are.')
    } else {
      const followed = await followStartingContent(contentDb)
      if (followed.content + followed.catalogue) {
        console.log(`Brought to this version’s words, as nobody has changed them in the office: ${followed.content} settings, pages and stories, and ${followed.catalogue} categories, fabrics and products.`)
      }
    }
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
    } else if (!process.env.ADMIN_PASSWORD?.trim()) {
      // Removed after the first sign-in, as it should be: a preview with a database of its own still builds.
      console.log('The office has no staff accounts, and none was created: set ADMIN_PASSWORD beside ADMIN_EMAIL and deploy again, or run npm run admin:create.')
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
