import { execFileSync, spawnSync } from 'node:child_process'
import { and, count, eq, isNull, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sellerSnapshot } from '@/lib/invoice'
import { startingSettings } from '@/lib/site/starting-settings'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'
import { saveDocument } from '@/server/admin/site/documents'
import { db } from '@/server/db/client'
import { categories, contentPages, contentRevisions, fabrics, journalStories, orders, productImages, products, refunds, returns, siteDocuments, staff, staffActions, users } from '@/server/db/schema'
import { startingPages, startingStories } from '@/server/site/starting-content'
import { readStoredSettings } from '@/server/site/stored'
import { emptyDatabase } from './empty-database'

/*
 * scripts/setup-db.ts, as every deployment runs it, against a real database: sample data only ever
 * goes into a brand-new, empty database, so no deployment deletes anything (a shop that started with
 * an empty catalogue keeps its owner and its content); what nobody has changed in the office takes
 * the words of the version deployed, and nothing else does; orders placed before each order kept its
 * seller and return window are given the starting content's, once; and the destructive seed refuses
 * to run on a host.
 */

const OWNER = { ADMIN_EMAIL: 'owner@example.in', ADMIN_PASSWORD: 'a-long-first-password-2026', ADMIN_NAME: 'Asha Rao' }

/** Runs the deployment's database setup with these variables (and none of the ADMIN_ / SEED_ ones otherwise). */
function setup(variables: Record<string, string> = {}): string {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const name of ['ADMIN_EMAIL', 'ADMIN_PASSWORD', 'ADMIN_NAME', 'SEED_SAMPLE_DATA', 'VERCEL']) delete env[name]
  return execFileSync('npx', ['tsx', 'scripts/setup-db.ts'], { env: { ...env, ...variables }, encoding: 'utf8' })
}

const countOf = async (table: typeof products | typeof staff | typeof users | typeof staffActions) => (await db.select({ n: count() }).from(table))[0]!.n

beforeAll(() => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts'], { env: process.env, stdio: 'pipe' })
}, 60_000)

// Leave the sample data for the next file, as every file expects.
afterAll(() => {
  execFileSync('npx', ['tsx', 'scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
}, 60_000)

describe('every deployment’s database setup', () => {
  it('stops before it touches the database while a setting is missing, so that a new shop can still start empty', async () => {
    await emptyDatabase()
    const env: NodeJS.ProcessEnv = { ...process.env, SESSION_SECRET: '', VERCEL_ENV: 'production' }
    const stopped = spawnSync('npx', ['tsx', 'scripts/setup-db.ts'], { env, encoding: 'utf8' })
    expect(stopped.status).not.toBe(0)
    expect(stopped.stderr).toContain('Nothing has been changed in the database. These settings are missing or wrong:')
    expect(stopped.stderr).toContain('SESSION_SECRET must be at least 32 characters')
    expect(stopped.stderr).toContain('add the settings of the README’s “On Vercel”, step 3, for Production')
    expect(await countOf(products)).toBe(0)
    // Loaded as asked by the first deployment that can succeed.
    expect(setup({ SEED_SAMPLE_DATA: 'false' })).toContain('This database is new; SEED_SAMPLE_DATA=false, so it starts with an empty catalogue.')
  }, 120_000)

  it('goes on without a first owner once ADMIN_PASSWORD is removed, and says how to create one', async () => {
    await emptyDatabase()
    const preview = setup({ ADMIN_EMAIL: OWNER.ADMIN_EMAIL, VERCEL_ENV: 'preview', SEED_SAMPLE_DATA: 'false' })
    expect(preview).toContain('The office has no staff accounts, and none was created: set ADMIN_PASSWORD beside ADMIN_EMAIL and deploy again, or run npm run admin:create.')
    expect(await countOf(staff)).toBe(0)
  }, 120_000)

  it('never loads sample data over a shop that started with an empty catalogue', async () => {
    await emptyDatabase()
    const first = setup({ SEED_SAMPLE_DATA: 'false', ...OWNER })
    expect(first).toContain('This database is new; SEED_SAMPLE_DATA=false, so it starts with an empty catalogue.')
    expect(first).toMatch(/Created the office owner owner@example\.in\./)
    expect(await countOf(products)).toBe(0)
    expect(await countOf(staff)).toBe(1)

    // The owner changes the season in the office.
    const [owner] = await db.select({ id: staff.id, role: staff.role }).from(staff)
    const saved = await saveDocument(owner!, 'settings.store', { ...startingSettings.store, season: 'Spring 2027' }, 1, { publish: true })
    expect(saved.ok).toBe(true)
    const actions = await countOf(staffActions)

    // The next deployment, with SEED_SAMPLE_DATA gone and ADMIN_PASSWORD removed as the README says.
    const second = setup({ ADMIN_EMAIL: OWNER.ADMIN_EMAIL })
    expect(second).toContain('The catalogue is empty, but the database already holds the shop’s data, so no sample data is loaded.')
    expect(second).toContain('The office already has staff accounts; ADMIN_EMAIL is ignored.')
    expect(await countOf(products)).toBe(0)
    expect(await countOf(staff)).toBe(1)
    expect(await countOf(staffActions)).toBe(actions)
    expect((await readStoredSettings()).store.season).toBe('Spring 2027')
  }, 120_000)

  it('loads the sample catalogue and customers into a brand-new database only, without the sample staff', async () => {
    await emptyDatabase()
    const first = setup()
    expect(first).toContain('This database is new: loading the sample catalogue and customers.')
    expect(await countOf(products)).toBeGreaterThan(0)
    expect(await countOf(users)).toBeGreaterThan(0)
    expect(await countOf(staff)).toBe(0)
    // With no staff to have refunded it, the sample return waits for its refund, and nothing is
    // recorded as refunded on its order.
    const [sample] = await db.select({ status: returns.status, refundedAt: returns.refundedAt }).from(returns).where(eq(returns.number, 'RT-0119'))
    expect(sample).toEqual({ status: 'received', refundedAt: null })
    expect((await db.select({ n: count() }).from(refunds))[0]!.n).toBe(0)
    const [sf0371] = await db.select({ paymentStatus: orders.paymentStatus }).from(orders).where(eq(orders.number, 'SF-0371'))
    expect(sf0371).toEqual({ paymentStatus: 'paid' })

    const before = await countOf(users)
    const second = setup()
    expect(second).toMatch(/The catalogue has \d+ products; nothing to load\./)
    expect(await countOf(users)).toBe(before)
  }, 120_000)

  it('gives what nobody has changed in the office the words of this version, and leaves everything else', async () => {
    // A shop loaded by an earlier version, whose owner has since worked on a few things.
    const [owner] = await db
      .insert(staff)
      .values({ email: 'owner@example.in', name: 'Asha Rao', role: 'owner', passwordHash: 'x', mustChangePassword: false })
      .returning({ id: staff.id, role: staff.role })
    const saved = await saveDocument(owner!, 'settings.store', { ...startingSettings.store, season: 'Spring 2027' }, 1, { publish: true })
    expect(saved.ok).toBe(true)
    const earlier = 'Words of an earlier version'
    const heading = JSON.stringify(earlier)
    await db.execute(sql`update site_documents set published = jsonb_set(published, '{heroTitle}', ${heading}::jsonb) where key = 'home.men'`)
    await db.execute(sql`update content_pages set published = jsonb_set(published, '{title}', ${heading}::jsonb) where href in ('/about', '/help/returns')`)
    await db.execute(sql`update content_pages set draft = published where href = '/help/returns'`)
    await db.execute(sql`update journal_stories set published = jsonb_set(published, '{title}', ${heading}::jsonb)`)
    await db.update(categories).set({ description: earlier })
    await db.update(categories).set({ version: 2, updatedBy: owner!.id, hidden: true }).where(eq(categories.slug, 'linen-shirts'))
    await db.update(categories).set({ hidden: true }).where(eq(categories.slug, 'denim-shirts'))
    await db.update(fabrics).set({ description: earlier })
    await db.update(fabrics).set({ version: 2, updatedBy: owner!.id }).where(eq(fabrics.slug, 'chambray'))
    await db.update(products).set({ summary: earlier, price: 77700 })
    await db.update(productImages).set({ alt: earlier })
    const [oxford] = await db.select().from(products).where(eq(products.slug, 'the-oxford-shirt'))
    const [linen] = await db.select().from(products).where(eq(products.slug, 'the-linen-shirt'))
    const [poplin] = await db.select().from(products).where(eq(products.slug, 'the-poplin-shirt'))
    const [denim] = await db.select().from(products).where(eq(products.slug, 'the-denim-shirt'))
    const [chambray] = await db.select().from(products).where(eq(products.slug, 'the-chambray-shirt'))
    await db.insert(staffActions).values([
      { staffId: owner!.id, action: 'product.updated', entity: 'product', entityId: oxford!.slug, detail: { productId: oxford!.id } },
      { staffId: owner!.id, action: 'product.price_changed', entity: 'product', entityId: linen!.slug, detail: { productId: linen!.id } },
      { staffId: owner!.id, action: 'variant.updated', entity: 'product', entityId: poplin!.slug, detail: { productId: poplin!.id, size: { from: 'XL', to: 'Extra large' } } },
      { staffId: owner!.id, action: 'product.part_deleted', entity: 'product', entityId: denim!.slug, detail: { productId: denim!.id, part: 'Size XXL' } },
      { staffId: owner!.id, action: 'variant.updated', entity: 'product', entityId: chambray!.slug, detail: { productId: chambray!.id, sku: { from: 'CH-1', to: 'CH-2' } } },
    ])

    expect(setup()).toMatch(/Brought to this version’s words, as nobody has changed them in the office: \d+ settings, pages and stories, and \d+ categories, fabrics and products\./)

    // Untouched: this version's words, in the history's first version too.
    const [home] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'home.men'))
    expect(JSON.stringify(home!.published)).not.toContain(earlier)
    expect(home!.version).toBe(1)
    const [first] = await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'home.men')))
    expect(first!.snapshot).toEqual(home!.published)
    const page = async (href: string) => (await db.select().from(contentPages).where(eq(contentPages.href, href)))[0]!
    expect((await page('/about')).published).toEqual(JSON.parse(JSON.stringify(startingPages().find((p) => p.href === '/about')!.document)))
    for (const story of await db.select().from(journalStories)) expect(story.published).toEqual(JSON.parse(JSON.stringify(startingStories().find((s) => s.slug === story.slug)!.document)))
    const category = async (slug: string) => (await db.select().from(categories).where(eq(categories.slug, slug)))[0]!
    expect((await category('oxford-shirts')).description).toBe(CATEGORIES.find((c) => c.slug === 'oxford-shirts')!.description)
    // Whether a category is shown is never the code's to say.
    expect(await category('denim-shirts')).toMatchObject({ hidden: true, description: CATEGORIES.find((c) => c.slug === 'denim-shirts')!.description })
    const fabric = async (slug: string) => (await db.select().from(fabrics).where(eq(fabrics.slug, slug)))[0]!
    expect((await fabric('oxford-cotton')).description).toBe(FABRICS.find((f) => f.slug === 'oxford-cotton')!.description)
    const product = async (slug: string) => (await db.select().from(products).where(eq(products.slug, slug)))[0]!
    // A new price is not a change of the words, and stays.
    expect(await product('the-linen-shirt')).toMatchObject({ summary: PRODUCTS.find((p) => p.slug === 'the-linen-shirt')!.summary, price: 77700 })
    const alts = async (id: number) => (await db.select({ alt: productImages.alt }).from(productImages).where(eq(productImages.productId, id))).map((i) => i.alt)
    expect(await alts(linen!.id)).not.toContain(earlier)

    // Changed by staff, or waiting as a draft: as they were left.
    expect((await readStoredSettings()).store.season).toBe('Spring 2027')
    expect((await page('/help/returns')).published).toMatchObject({ title: earlier })
    expect(await category('linen-shirts')).toMatchObject({ hidden: true, description: earlier })
    expect((await fabric('chambray')).description).toBe(earlier)
    expect((await product('the-oxford-shirt')).summary).toBe(earlier)
    expect(new Set(await alts(oxford!.id))).toEqual(new Set([earlier]))
    // A size renamed or deleted changes the details, which name each size; a new SKU does not.
    expect((await product('the-poplin-shirt')).summary).toBe(earlier)
    expect((await product('the-denim-shirt')).summary).toBe(earlier)
    expect((await product('the-chambray-shirt')).summary).toBe(PRODUCTS.find((p) => p.slug === 'the-chambray-shirt')!.summary)

    // Once is enough; and a version older than the database leaves its words alone.
    expect(setup()).not.toContain('Brought to this version’s words')
    await db.execute(sql`update site_documents set published = jsonb_set(published, '{heroTitle}', ${heading}::jsonb) where key = 'home.men'`)
    await db.execute(sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('from-a-newer-version', 4102444800000)`)
    expect(setup()).toContain('A newer version has prepared this database, so its words are left as they are.')
    await db.execute(sql`delete from drizzle.__drizzle_migrations where hash = 'from-a-newer-version'`)
    expect(JSON.stringify((await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'home.men')))[0]!.published)).toContain(earlier)
  }, 120_000)

  it('keeps the starting seller and return window with orders placed before orders kept them, once', async () => {
    const all = await db.select({ id: orders.id }).from(orders)
    expect(all.length).toBeGreaterThan(1)
    const [kept, ...earlier] = all
    const own = { ...sellerSnapshot(startingSettings.contact), legalName: 'Another Seller Private Limited' }
    await db.update(orders).set({ seller: own, returnDays: 15 }).where(eq(orders.id, kept!.id))
    for (const order of earlier) await db.update(orders).set({ seller: null, returnDays: null }).where(eq(orders.id, order.id))

    expect(setup()).toContain(`Kept the seller and return window with ${earlier.length} earlier orders.`)
    expect(await db.select({ id: orders.id }).from(orders).where(isNull(orders.seller))).toHaveLength(0)
    expect(await db.select({ id: orders.id }).from(orders).where(isNull(orders.returnDays))).toHaveLength(0)
    const [filled] = await db.select().from(orders).where(eq(orders.id, earlier[0]!.id))
    expect(filled!.seller).toEqual(sellerSnapshot(startingSettings.contact))
    expect(filled!.returnDays).toBe(startingSettings.policies.returnDays)
    // An order that kept its own is never touched.
    const [same] = await db.select().from(orders).where(eq(orders.id, kept!.id))
    expect(same!.seller).toEqual(own)
    expect(same!.returnDays).toBe(15)

    expect(setup()).not.toContain('Kept the seller and return window')
  }, 120_000)
})

describe('the sample data seed', () => {
  it('refuses to run on a host, where it would empty a live database, unless forced', async () => {
    const before = await countOf(users)
    expect(before).toBeGreaterThan(0)
    for (const host of [{ NODE_ENV: 'production' }, { VERCEL: '1' }] as NodeJS.ProcessEnv[]) {
      const run = spawnSync('npx', ['tsx', 'scripts/seed.ts'], { env: { ...process.env, ...host }, encoding: 'utf8' })
      expect(run.status).toBe(1)
      expect(run.stderr).toContain('so it does not run in production (NODE_ENV=production or VERCEL is set). Pass --force to run it anyway.')
    }
    expect(await countOf(users)).toBe(before)
  }, 60_000)
})
