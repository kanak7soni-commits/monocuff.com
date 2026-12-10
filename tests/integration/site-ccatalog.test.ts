import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq, inArray, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { GET as exportSubscribersRoute } from '@/app/(admin)/admin/(office)/newsletter/export/route'
import { removeSubscriberAction } from '@/app/actions/admin/newsletter'
import { addCategoryAction, moveCategoryAction, removeCategoryAction, setCategoryHiddenAction, updateCategoryAction } from '@/app/actions/admin/site/categories'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { addFabricAction, moveFabricAction, removeFabricAction, updateFabricAction } from '@/app/actions/admin/site/fabrics'
import { removePhotographAction } from '@/app/actions/admin/site/photographs'
import { pathsChangedAt } from '@/lib/catalogue-changes'
import { productCrumbs } from '@/lib/product-page'
import { dyeBookFrom } from '@/lib/site/appearance'
import { appearanceSettingsSchema, type AppearanceSettings } from '@/lib/site/settings'
import type { SizeCharts } from '@/lib/site/size-charts'
import { signInStaff } from '@/server/admin/auth'
import { listActions } from '@/server/admin/audit'
import { listSubscribers, subscriberCounts } from '@/server/admin/newsletter'
import { can, permissionForPath, type StaffRole } from '@/server/admin/permissions'
import { listOfficeCategories } from '@/server/admin/site/categories'
import type { SiteResult } from '@/server/admin/site/engine'
import { documentHistory, readDocument } from '@/server/admin/site/documents'
import { listOfficeFabrics } from '@/server/admin/site/fabrics'
import { listLibrary, uploadPhotograph } from '@/server/admin/site/media'
import { productFormOptions } from '@/server/admin/products'
import { getCategories, getCategory, getFabrics, getProduct } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, contentRevisions, fabrics, newsletterSubscribers, products, rateLimitHits, siteDocuments, staff, staffActions } from '@/server/db/schema'
import { readEditorialPaths, readEditorialPathsWithSides } from '@/server/editorial-paths'
import { readCollectionSlugs } from '@/server/listing-paths'
import { getCollection } from '@/server/listing'
import { getSettings, getSizeCharts } from '@/server/site'
import { getDyeBook } from '@/server/site/dye-book'
import { loadStartingContent } from '@/server/site/load'
import { sizeCharts as startingCharts } from '@/content/size-charts'

/*
 * Catalogue: Categories, Fabrics, Size guide; Settings, Appearance; Shop, Newsletter, against a
 * real database: who may open and change each screen, every rule of the catalogue lists (an
 * address checked and fixed, a category hidden from the shop at once with its products still on
 * sale, the order, removal refused while products use it), a fabric's swatch counted by the
 * photographs library, the size charts' checks and restore, the appearance's contrast refusal on
 * saving and on restoring and its four typefaces, the newsletter list (search, counts, export as a
 * safe CSV file, removal), and the audit entries and cache tags each change leaves.
 */

/** What the office asked of next/cache, recorded per test. */
const cache = vi.hoisted(() => ({ tags: [] as unknown[][], refreshed: 0 }))
vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag: (tag: string) => void cache.tags.push([tag, 'update']),
  revalidateTag: (...args: unknown[]) => void cache.tags.push(args),
  refresh: () => void cache.refreshed++,
}))

const PASSWORD = 'monocuff-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com', assistant: 'neha@monocuff.com' }
const ROLES = ['owner', 'manager', 'assistant'] as const
const uploads = mkdtempSync(join(tmpdir(), 'monocuff-ccatalog-uploads-'))
const office: Partial<Record<StaffRole, Browser>> = {}

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  process.env.UPLOAD_DIR = uploads
  await db.delete(rateLimitHits)
  for (const role of ROLES) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 180_000)

afterAll(() => {
  rmSync(uploads, { recursive: true, force: true })
})

beforeEach(() => {
  cache.tags = []
  cache.refreshed = 0
})

function as<T>(role: StaffRole, run: () => Promise<T>): Promise<T> {
  return asBrowser(office[role]!, run)
}

async function actor(role: StaffRole) {
  const [row] = await db.select({ id: staff.id, role: staff.role, name: staff.name }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.append(name, value)
  return data
}

/** The problems a refusal names by field (none for a success). */
const errorsOf = (result: SiteResult<object>): Record<string, string> => (result.ok ? {} : (result.fieldErrors ?? {}))

const tagsExpired = () => cache.tags.filter((t) => typeof t[1] === 'object').map((t) => t[0])

async function category(side: 'women' | 'men' | 'unisex', slug: string) {
  const [row] = await db.select().from(categories).where(and(eq(categories.side, side), eq(categories.slug, slug)))
  return row ?? null
}

async function audit(entity: 'category' | 'fabric' | 'subscriber' | 'document', entityId: string | number) {
  return (await db.select({ action: staffActions.action, detail: staffActions.detail }).from(staffActions).where(and(eq(staffActions.entity, entity), eq(staffActions.entityId, String(entityId))))).map(
    (row) => row.action,
  )
}

async function jpeg(width = 1600, height = 1200): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r: 120, g: 110, b: 90 } } }).jpeg().toBuffer())
}

/* ───────────────────────── Who may do what ───────────────────────── */

describe('the screens per role', () => {
  it('lets everyone on staff read the catalogue lists and the appearance, managers and owners change the lists, owners alone the appearance, and keeps the newsletter from assistants', () => {
    const screens: [string, string][] = [
      ['/admin/categories', 'content.view'],
      ['/admin/categories/4', 'content.view'],
      ['/admin/fabrics', 'content.view'],
      ['/admin/fabrics/new', 'content.view'],
      ['/admin/size-guide', 'content.view'],
      ['/admin/settings/appearance', 'content.view'],
      ['/admin/newsletter', 'newsletter.manage'],
      ['/admin/newsletter/export', 'newsletter.manage'],
    ]
    for (const [path, permission] of screens) expect(permissionForPath(path), path).toBe(permission)
    const may = (permission: Parameters<typeof can>[1]) => ROLES.filter((role) => can(role, permission))
    expect(may('content.view')).toEqual(['owner', 'manager', 'assistant'])
    expect(may('content.edit')).toEqual(['owner', 'manager'])
    expect(may('settings.edit')).toEqual(['owner'])
    expect(may('newsletter.manage')).toEqual(['owner', 'manager'])
  })

  it('refuses every change to an assistant, by the action, and the appearance to a manager', async () => {
    const neha = (run: () => Promise<{ ok: boolean; message?: string }>) => as('assistant', run)
    const knitwear = (await category('women', 'knitwear'))!
    const loden = (await listOfficeFabrics()).find((f) => f.slug === 'loden')!
    const refusals = [
      await neha(() => addCategoryAction(null, form({ side: 'women', name: 'Evening wear', slug: 'evening-wear', description: '', shown: 'on' }))),
      await neha(() => updateCategoryAction(null, form({ id: String(knitwear.id), version: String(knitwear.version), name: 'Knits', description: '' }))),
      await neha(() => setCategoryHiddenAction(null, form({ id: String(knitwear.id), hidden: 'true' }))),
      await neha(() => moveCategoryAction(null, form({ id: String(knitwear.id), direction: 'up' }))),
      await neha(() => removeCategoryAction(null, form({ id: String(knitwear.id), version: String(knitwear.version) }))),
      await neha(() => moveFabricAction(null, form({ id: String(loden.id), direction: 'down' }))),
      await neha(() => removeFabricAction(null, form({ id: String(loden.id), version: String(loden.version) }))),
      await neha(() => saveDocumentAction(null, form({ key: 'size-charts', version: '1', value: JSON.stringify(startingCharts) }))),
      await neha(() => removeSubscriberAction(null, form({ email: 'someone@example.in' }))),
    ]
    for (const result of refusals) {
      expect(result.ok).toBe(false)
      expect(result.message).toMatch(/managers and owners|Only owners|You do not have|cannot/i)
    }
    const appearance = await readDocument('settings.appearance')
    const manager = await as('manager', () => saveDocumentAction(null, form({ key: 'settings.appearance', version: String(appearance.info.version), value: JSON.stringify({ ...appearance.value, houseFace: 'castoro' }) })))
    expect(manager.ok).toBe(false)
    expect((await readDocument('settings.appearance')).info.version).toBe(appearance.info.version)
    expect((await category('women', 'knitwear'))!).toMatchObject({ name: 'Knitwear', hidden: false })
  })
})

/* ───────────────────────── Categories ───────────────────────── */

describe('categories', () => {
  it('are added with an address checked for its form, New in and Sale and the side’s own, with a link in the side’s menu, and open at once', async () => {
    const before = pathsChangedAt('collections')
    const reserved = await as('manager', () => addCategoryAction(null, form({ side: 'women', name: 'New in', slug: 'new-in', description: '', shown: 'on' })))
    expect(reserved).toMatchObject({ ok: false, fieldErrors: { slug: '/women/new-in is the address of New in, which every side has. Choose another address.' } })
    const taken = await as('manager', () => addCategoryAction(null, form({ side: 'women', name: 'Knits', slug: 'knitwear', description: '', shown: 'on' })))
    expect(errorsOf(taken).slug).toBe('Women already has a category at /women/knitwear.')
    const badForm = await as('manager', () => addCategoryAction(null, form({ side: 'women', name: 'Evening wear', slug: 'evening wear!', description: '', shown: 'on' })))
    expect(errorsOf(badForm).slug).toMatch(/^Write the address in lower-case letters/)
    const amount = await as('manager', () => addCategoryAction(null, form({ side: 'women', name: 'Under ₹10,000', slug: 'under-ten', description: '', shown: 'on' })))
    expect(errorsOf(amount).name).toBeTruthy()
    expect(await category('women', 'under-ten')).toBeNull()

    const added = await as('manager', () =>
      addCategoryAction(null, form({ side: 'women', name: 'Evening wear', slug: 'evening-wear', description: 'Long dresses and wraps for the wedding season.', shown: 'on', addToMenu: 'on' })),
    )
    expect(added).toMatchObject({ ok: true, path: '/women/evening-wear' })
    expect(added.message).toBe('Evening wear added. Its page is on the shop at /women/evening-wear. It is in the Women menu.')
    expect(cache.refreshed).toBe(1)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['catalog', 'site:categories', 'site:settings', 'site:doc:settings.menus']))
    expect(pathsChangedAt('collections')).toBeGreaterThanOrEqual(before)

    // The shop: the proxy's list, the collection, Shop by category, the menu; the office: the product form.
    expect((await readCollectionSlugs()).women).toContain('evening-wear')
    expect(await getCollection('women', 'evening-wear')).toMatchObject({ name: 'Evening wear', description: 'Long dresses and wraps for the wedding season.' })
    expect((await getCategories('women')).map((c) => c.slug).at(-1)).toBe('evening-wear')
    const women = (await getSettings()).menus.nav.women.map((item) => item.href)
    expect(women.indexOf('/women/evening-wear')).toBe(women.indexOf('/women/accessories') + 1)
    expect((await productFormOptions()).categories.map((c) => c.slug)).toContain('evening-wear')
    const id = added.ok ? added.id! : 0
    expect(await audit('category', id)).toEqual(['category.created'])
    expect((await listActions({ entity: 'document', entityId: 'settings.menus' }, { limit: 1 }))[0]?.action).toBe('document.saved')

    // The same address on the other side is a different collection.
    const men = await as('owner', () => addCategoryAction(null, form({ side: 'men', name: 'Evening wear', slug: 'evening-wear', description: '', shown: 'on' })))
    expect(men).toMatchObject({ ok: true, path: '/men/evening-wear' })
    expect((await getSettings()).menus.nav.men.map((item) => item.href)).not.toContain('/men/evening-wear')
    const hiddenFromStart = await as('owner', () => addCategoryAction(null, form({ side: 'men', name: 'Waistcoats', slug: 'waistcoats', description: '' })))
    expect(hiddenFromStart.message).toBe('Waistcoats added, hidden from the shop until you show it.')
    expect((await readCollectionSlugs()).men).not.toContain('waistcoats')
    expect(await getCategory('men', 'waistcoats')).toBeNull()
  })

  it('are renamed and described, the menu link that read the old name following, and a stale form refused', async () => {
    const row = (await category('women', 'evening-wear'))!
    const renamed = await as('manager', () => updateCategoryAction(null, form({ id: String(row.id), version: String(row.version), name: 'Occasion wear', description: 'For weddings and evenings.' })))
    expect(renamed).toMatchObject({ ok: true, version: row.version + 1 })
    expect(renamed.message).toBe('Occasion wear saved. The shop shows it now. The Women menu’s link reads “Occasion wear” too.')
    expect((await getSettings()).menus.nav.women.find((item) => item.href === '/women/evening-wear')?.label).toBe('Occasion wear')
    expect(await getCollection('women', 'evening-wear')).toMatchObject({ name: 'Occasion wear', description: 'For weddings and evenings.' })

    const stale = await as('owner', () => updateCategoryAction(null, form({ id: String(row.id), version: String(row.version), name: 'Evening', description: '' })))
    expect(stale).toMatchObject({ ok: false, conflict: true })
    expect(stale.message).toMatch(/^Arjun .* saved this at .*\. Open the latest version to see their changes\.$/)
    const long = await as('manager', () => updateCategoryAction(null, form({ id: String(row.id), version: String(row.version + 1), name: 'x'.repeat(33), description: '' })))
    expect(errorsOf(long).name).toBeTruthy()
    expect(await audit('category', row.id)).toEqual(['category.created', 'category.updated'])
  })

  it('are hidden from the shop at once, leaving the menus, Shop by category and the proxy’s list, their products still on sale, and shown again', async () => {
    const linen = (await category('men', 'linen-shirts'))!
    const linenShirt = (await db.select({ status: products.status }).from(products).where(eq(products.slug, 'the-linen-shirt')))[0]
    expect(linenShirt?.status).toBe('active')
    const hidden = await as('manager', () => setCategoryHiddenAction(null, form({ id: String(linen.id), hidden: 'true' })))
    expect(hidden).toMatchObject({ ok: true, message: 'Linen shirts is hidden. Its page and menu links are off the shop; its products are still on sale.' })
    expect(tagsExpired()).toEqual(['catalog', 'site:categories'])
    expect((await readCollectionSlugs()).men).not.toContain('linen-shirts')
    expect((await readCollectionSlugs()).men).toContain('oxford-shirts')
    expect(await getCollection('men', 'linen-shirts')).toBeNull()
    expect((await getCategories('men')).map((c) => c.slug)).not.toContain('linen-shirts')
    expect((await getSettings()).menus.nav.men.map((item) => item.href)).not.toContain('/men/linen-shirts')
    // The stored menus keep the link for when it is shown again.
    expect((await readDocument('settings.menus')).value.nav.men.map((item) => item.href)).toContain('/men/linen-shirts')
    // Its products stay on sale: their own pages and New in. A product page's breadcrumb leaves the
    // hidden collection out rather than leading to "not found"; another category's page keeps its own.
    expect((await getCollection('men', 'new-in'))?.kind).toBe('new-in')
    expect((await db.select({ status: products.status }).from(products).where(eq(products.slug, 'the-linen-shirt')))[0]?.status).toBe('active')
    const linenPage = (await getProduct('the-linen-shirt'))!
    expect(linenPage.category).toMatchObject({ slug: 'linen-shirts', shown: false })
    expect(productCrumbs(linenPage).map((crumb) => crumb.label)).toEqual(['Home', linenPage.name])
    expect((await getProduct('the-oxford-shirt'))!.category).toMatchObject({ slug: 'oxford-shirts', shown: true })
    // The office still reads it, marked, and the product editor's category list says it is hidden.
    expect((await listOfficeCategories()).find((c) => c.id === linen.id)).toMatchObject({ hidden: true, path: '/men/linen-shirts' })
    const choices = (await productFormOptions()).categories
    expect(choices.find((c) => c.id === linen.id)).toMatchObject({ name: 'Linen shirts', hidden: true })
    expect(choices.find((c) => c.slug === 'oxford-shirts')).toMatchObject({ hidden: false })

    const again = await as('manager', () => setCategoryHiddenAction(null, form({ id: String(linen.id), hidden: 'true' })))
    expect(again).toMatchObject({ ok: true, message: 'Linen shirts is already hidden.' })
    const shown = await as('owner', () => setCategoryHiddenAction(null, form({ id: String(linen.id), hidden: 'false' })))
    expect(shown.message).toBe('Linen shirts is on the shop again at /men/linen-shirts, with its menu links.')
    expect((await getSettings()).menus.nav.men.map((item) => item.href)).toContain('/men/linen-shirts')
    expect((await readCollectionSlugs()).men).toContain('linen-shirts')
    expect((await getProduct('the-linen-shirt'))!.category.shown).toBe(true)
    expect(await audit('category', linen.id)).toEqual(['category.hidden', 'category.shown'])
  })

  it('are reordered within their side, the shop’s lists following', async () => {
    const order = async () => (await getCategories('men')).map((c) => c.slug)
    const start = await order()
    const tailoring = (await category('men', 'tailoring'))!
    const moved = await as('manager', () => moveCategoryAction(null, form({ id: String(tailoring.id), direction: 'down' })))
    expect(moved).toMatchObject({ ok: true, message: `Tailoring moved to position 3 of ${(await listOfficeCategories()).filter((c) => c.side === 'men').length}.` })
    const after = await order()
    expect(after.indexOf('tailoring')).toBe(start.indexOf('tailoring') + 1)
    // Women's order is untouched.
    expect((await getCategories('women')).map((c) => c.slug).slice(0, 2)).toEqual(['coats-jackets', 'knitwear'])
    const first = (await category('men', 'coats-jackets'))!
    expect((await as('manager', () => moveCategoryAction(null, form({ id: String(first.id), direction: 'up' })))).message).toBe('Coats & jackets is already first.')
    await as('manager', () => moveCategoryAction(null, form({ id: String(tailoring.id), direction: 'up' })))
    expect(await order()).toEqual(start)
    expect(await audit('category', tailoring.id)).toEqual(['category.moved', 'category.moved'])
  })

  it('are removed only when no product is in them, saying how many are, and their menu links go with them', async () => {
    const coats = (await category('women', 'coats-jackets'))!
    const [{ used } = { used: 0 }] = await db.select({ used: sql<number>`count(*)::int` }).from(products).where(eq(products.categoryId, coats.id))
    const refused = await as('manager', () => removeCategoryAction(null, form({ id: String(coats.id), version: String(coats.version) })))
    expect(refused).toMatchObject({ ok: false, message: `Coats & jackets cannot be removed: ${used} products are in it. Move them to another category first, or hide the category instead.` })
    expect(await category('women', 'coats-jackets')).not.toBeNull()

    const evening = (await category('women', 'evening-wear'))!
    const removed = await as('manager', () => removeCategoryAction(null, form({ id: String(evening.id), version: String(evening.version) })))
    expect(removed).toMatchObject({ ok: true, message: 'Occasion wear removed. Its menu links have gone with it.' })
    expect(await category('women', 'evening-wear')).toBeNull()
    expect((await readDocument('settings.menus')).value.nav.women.map((item) => item.href)).not.toContain('/women/evening-wear')
    expect((await readCollectionSlugs()).women).not.toContain('evening-wear')
    expect(await audit('category', evening.id)).toEqual(['category.created', 'category.updated', 'category.removed'])

    for (const slug of ['evening-wear', 'waistcoats']) {
      const row = (await category('men', slug))!
      expect((await as('owner', () => removeCategoryAction(null, form({ id: String(row.id), version: String(row.version) })))).ok).toBe(true)
    }
  })
})

/* ───────────────────────── Fabrics ───────────────────────── */

const harris = {
  slug: 'harris-tweed',
  name: 'Harris tweed',
  origin: 'Outer Hebrides, Scotland',
  weight: '480 g per metre',
  description: 'A hard-wearing wool tweed, hand-woven by islanders in their own homes and finished at the mill.',
  usedFor: 'Jackets',
  swatch: { src: '/images/fabrics/loden.jpg', width: null, height: null, alt: 'Harris tweed, close up' },
  oneSide: { usedFor: { men: 'Jackets and caps' } },
}

describe('fabrics', () => {
  it('are added at an address checked for its form and use, and /fabrics and their page follow at once', async () => {
    const before = await getFabrics()
    const taken = await as('manager', () => addFabricAction(null, form({ value: JSON.stringify({ ...harris, slug: 'loden' }) })))
    expect(taken).toMatchObject({ ok: false, fieldErrors: { slug: 'There is already a fabric at /fabrics/loden.' } })
    const missing = await as('manager', () => addFabricAction(null, form({ value: JSON.stringify({ ...harris, description: 'Wool.', swatch: { src: '', alt: '' } }) })))
    expect(missing.ok).toBe(false)
    expect(Object.keys(errorsOf(missing))).toEqual(expect.arrayContaining(['description', 'swatch.src', 'swatch.alt']))
    const outside = await as('manager', () => addFabricAction(null, form({ value: JSON.stringify({ ...harris, swatch: { ...harris.swatch, src: 'https://example.com/tweed.jpg' } }) })))
    expect(errorsOf(outside)['swatch.src']).toBeTruthy()

    const added = await as('manager', () => addFabricAction(null, form({ value: JSON.stringify(harris) })))
    expect(added).toMatchObject({ ok: true, path: '/fabrics/harris-tweed', message: 'Harris tweed added. Its page is on the shop at /fabrics/harris-tweed.' })
    expect(tagsExpired()).toEqual(['catalog'])
    expect(await readEditorialPaths()).toContain('/fabrics/harris-tweed')
    const shop = await getFabrics()
    expect(shop).toHaveLength(before.length + 1)
    expect(shop.at(-1)).toMatchObject({ slug: 'harris-tweed', name: 'Harris tweed', usedFor: 'Jackets', count: 0, swatchAlt: 'Harris tweed, close up' })
    expect((await productFormOptions()).fabrics.map((f) => f.name)).toContain('Harris tweed')
    expect(await audit('fabric', 'harris-tweed')).toEqual(['fabric.created'])
  })

  it('are edited with their wording for one side, a stale form refused, and reordered', async () => {
    const fabric = (await listOfficeFabrics()).find((f) => f.slug === 'harris-tweed')!
    expect(fabric.oneSide).toEqual({ usedFor: { men: 'Jackets and caps' } })
    const value = { ...harris, origin: 'Isle of Harris, Scotland', oneSide: { usedFor: { men: 'Jackets and caps' }, description: { women: 'A hard-wearing wool tweed, woven by hand on the islands, for jackets and skirts.' } } }
    const saved = await as('manager', () => updateFabricAction(null, form({ id: String(fabric.id), version: String(fabric.version), value: JSON.stringify(value) })))
    expect(saved).toMatchObject({ ok: true, version: fabric.version + 1, message: 'Harris tweed saved. The shop shows it now.' })
    expect((await getFabrics()).find((f) => f.slug === 'harris-tweed')).toMatchObject({ origin: 'Isle of Harris, Scotland', description: harris.description })
    const stale = await as('owner', () => updateFabricAction(null, form({ id: String(fabric.id), version: String(fabric.version), value: JSON.stringify(harris) })))
    expect(stale).toMatchObject({ ok: false, conflict: true })

    const order = async () => (await getFabrics()).map((f) => f.slug)
    const start = await order()
    const moved = await as('manager', () => moveFabricAction(null, form({ id: String(fabric.id), direction: 'up' })))
    expect(moved.message).toBe(`Harris tweed moved to position ${start.length - 1} of ${start.length}.`)
    expect((await order()).indexOf('harris-tweed')).toBe(start.length - 2)
    await as('manager', () => moveFabricAction(null, form({ id: String(fabric.id), direction: 'down' })))
    expect(await order()).toEqual(start)
    const entries = await listActions({ entity: 'fabric', entityId: 'harris-tweed' }, { limit: 10 })
    expect(entries.map((e) => e.action).sort()).toEqual(['fabric.created', 'fabric.moved', 'fabric.moved', 'fabric.updated'])
  })

  it('carry the side of their products for the proxy (SIDES.md §9): Loden men’s, Irish linen none', async () => {
    const sides = new Map((await readEditorialPathsWithSides()).map((entry) => [entry.path, entry.side]))
    expect(sides.get('/fabrics/loden')).toBe('men')
    expect(sides.get('/fabrics/double-faced-wool')).toBe('women')
    expect(sides.get('/fabrics/irish-linen')).toBeNull()
    expect(sides.get('/fabrics/harris-tweed')).toBeNull()
    expect(sides.get('/fabrics')).toBeNull()
  })

  it('keep their swatch in the library’s use: a swatch in use cannot be removed from the library', async () => {
    const owner = await actor('owner')
    const uploaded = await uploadPhotograph(owner, await jpeg(2400, 1600), { name: 'Tweed swatch', alt: 'Harris tweed in brown and moss, close up.', credit: null })
    expect(uploaded.ok).toBe(true)
    if (!uploaded.ok) return
    const fabric = (await listOfficeFabrics()).find((f) => f.slug === 'harris-tweed')!
    const swatch = { src: uploaded.photo.src, width: uploaded.photo.width, height: uploaded.photo.height, alt: 'Harris tweed in brown and moss, close up.' }
    const saved = await as('manager', () => updateFabricAction(null, form({ id: String(fabric.id), version: String(fabric.version), value: JSON.stringify({ ...harris, swatch }) })))
    expect(saved.ok).toBe(true)
    expect((await getFabrics()).find((f) => f.slug === 'harris-tweed')).toMatchObject({ swatchImage: uploaded.photo.src, swatchWidth: 2000, swatchHeight: swatch.height, swatchAlt: swatch.alt })

    const inLibrary = (await listLibrary({ kind: 'uploaded' })).find((p) => p.src === uploaded.photo.src)!
    expect(inLibrary.usedIn).toEqual([{ label: 'Harris tweed (fabric swatch)', officeHref: `/admin/fabrics/${fabric.id}` }])
    const builtIn = (await listLibrary({ kind: 'built-in' })).find((p) => p.src === '/images/fabrics/loden.jpg')!
    expect(builtIn.usedIn.map((p) => p.label)).toEqual(expect.arrayContaining(['Loden (fabric swatch)']))
    const refused = await as('manager', () => removePhotographAction(null, form({ id: String(uploaded.photo.id) })))
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/Harris tweed \(fabric swatch\)/)
  })

  it('are removed only when no product is made in them, naming the products; their page answers 404 at once', async () => {
    const loden = (await listOfficeFabrics()).find((f) => f.slug === 'loden')!
    const refused = await as('manager', () => removeFabricAction(null, form({ id: String(loden.id), version: String(loden.version) })))
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/^Loden cannot be removed while (a product is|\d+ products are) made in it: The Reading Coat.*Choose another fabric for (it|them) in Products first\.$/)

    const tweed = (await listOfficeFabrics()).find((f) => f.slug === 'harris-tweed')!
    const removed = await as('manager', () => removeFabricAction(null, form({ id: String(tweed.id), version: String(tweed.version) })))
    expect(removed).toMatchObject({ ok: true, message: 'Harris tweed removed. Its page at /fabrics/harris-tweed is off the shop.' })
    expect(await readEditorialPaths()).not.toContain('/fabrics/harris-tweed')
    expect((await getFabrics()).map((f) => f.slug)).not.toContain('harris-tweed')
    expect(await db.select().from(fabrics).where(eq(fabrics.slug, 'harris-tweed'))).toEqual([])
    expect((await audit('fabric', 'harris-tweed')).at(-1)).toBe('fabric.removed')
  })

  it('start with Irish linen’s wording for Men only, as SIDES.md §9 gives it', async () => {
    const linen = (await listOfficeFabrics()).find((f) => f.slug === 'irish-linen')!
    expect(linen).toMatchObject({ usedFor: 'Shirts and dresses', oneSide: { usedFor: { men: 'Shirts' } }, onSale: 0 })
    // With both sides open the shop reads it as stored.
    expect((await getFabrics()).find((f) => f.slug === 'irish-linen')?.usedFor).toBe('Shirts and dresses')
  })
})

/* ───────────────────────── Size charts ───────────────────────── */

describe('the size charts', () => {
  async function save(role: StaffRole, value: unknown, version?: number) {
    const document = await readDocument('size-charts')
    return as(role, () => saveDocumentAction(null, form({ key: 'size-charts', version: String(version ?? document.info.version), value: JSON.stringify(value) })))
  }

  it('refuse a chart out of order in plain words, beside the cell, and save nothing', async () => {
    const before = await readDocument('size-charts')
    const charts = structuredClone(before.value) as SizeCharts
    charts.shirts[2]!.chestIn = 40
    charts.shirts[1]!.fitsChestCm = [102, 97]
    charts.shirts[3]!.chestCm = 110
    const result = await save('manager', charts)
    expect(result.ok).toBe(false)
    expect(errorsOf(result)).toMatchObject({
      'shirts.2.chestIn': 'The Indian size for size L must be larger than for size M.',
      'shirts.1.fitsChestCm.1': 'The chest for size M must run from the smaller measurement to the larger.',
      'shirts.3.chestCm': 'The shirt’s chest for size XL must be larger than the largest chest it fits, or it will not button.',
    })
    expect((await readDocument('size-charts')).info.version).toBe(before.info.version)
  })

  it('take a measurement of the shop’s own, checked by name and number, and drop it again', async () => {
    const before = await readDocument('size-charts')
    const base = structuredClone(before.value) as SizeCharts
    const nameless = await save('manager', { ...base, extra: { shirts: [{ label: 'Chest', unit: 'cm' }] }, shirts: base.shirts.map((row) => ({ ...row, more: [60] })) })
    expect(errorsOf(nameless)['extra.shirts.0.label']).toBe('Chest is already a column of this chart. Choose another name.')
    const missing = await save('manager', { ...base, extra: { shirts: [{ label: 'Collar', unit: 'cm' }] } })
    expect(errorsOf(missing)['shirts.0.more.0']).toBe('Enter collar for size S.')

    const collar = { ...base, extra: { shirts: [{ label: 'Collar', unit: 'cm' as const }] }, shirts: base.shirts.map((row, i) => ({ ...row, more: [38 + i] })) }
    expect((await save('manager', collar)).ok).toBe(true)
    const live = await getSizeCharts()
    expect(live.extra).toEqual({ shirts: [{ label: 'Collar', unit: 'cm' }] })
    expect(live.shirts[0]!.more).toEqual([38])
    expect((await save('manager', base)).ok).toBe(true)
    expect((await getSizeCharts()).extra).toBeUndefined()
  })

  it('save at once for the size guide page and the drawer, with a version that can be restored', async () => {
    const before = await readDocument('size-charts')
    const charts = structuredClone(before.value) as SizeCharts
    charts.shirts[1] = { ...charts.shirts[1]!, lengthCm: 75, sleeveCm: 64 }
    charts.shirts.push({ size: '4XL', chestIn: 50, fitsChestCm: [127, 132], chestCm: 133, lengthCm: 81, shoulderCm: 52, sleeveCm: 67 })
    const saved = await save('manager', charts)
    expect(saved).toMatchObject({ ok: true, version: before.info.version + 1 })
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:doc:size-charts']))
    const live = await getSizeCharts()
    expect(live.shirts[1]).toMatchObject({ size: 'M', lengthCm: 75, sleeveCm: 64 })
    expect(live.shirts.at(-1)).toMatchObject({ size: '4XL', chestIn: 50 })

    const stale = await save('owner', startingCharts, before.info.version)
    expect(stale).toMatchObject({ ok: false, conflict: true })

    const history = await documentHistory('size-charts')
    const first = history.find((row) => row.version === before.info.version)!
    const restored = await as('manager', () => restoreDocumentAction(null, form({ key: 'size-charts', version: String(before.info.version + 1), revision: String(first.id) })))
    expect(restored).toMatchObject({ ok: true, version: before.info.version + 2 })
    expect(await getSizeCharts()).toEqual(startingCharts)
    expect((await listActions({ entity: 'document', entityId: 'size-charts' }, { limit: 5 })).map((e) => e.action).slice(0, 2)).toEqual(['document.restored', 'document.saved'])
  })
})

/* ───────────────────────── Appearance ───────────────────────── */

describe('the appearance', () => {
  const book = getDyeBook()!

  async function save(value: AppearanceSettings, role: StaffRole = 'owner') {
    const document = await readDocument('settings.appearance')
    return as(role, () => saveDocumentAction(null, form({ key: 'settings.appearance', version: String(document.info.version), value: JSON.stringify(value) })))
  }

  it('starts as tokens.css draws it, so the shop sets nothing on the page', async () => {
    expect(book).toEqual(dyeBookFrom(readFileSync(join(process.cwd(), 'src', 'theme', 'tokens.css'), 'utf8')))
    const { value } = await readDocument('settings.appearance')
    expect(value.colours).toEqual(book.colours)
    expect((await getSettings()).appearance).toEqual(value)
  })

  it('refuses a palette whose text would be too faint, naming the pair beside the colour, and saves nothing', async () => {
    const before = await readDocument('settings.appearance')
    const faint = { ...before.value, colours: { ...before.value.colours, 'washed-indigo': '#9aa0b0' } }
    const result = await save(faint)
    expect(result.ok).toBe(false)
    expect(errorsOf(result)['colours.washed-indigo']).toMatch(/^Muted text on the page background is too faint to read: \d(\.\d)? to 1, it needs 4\.5 to 1\.$/)
    expect(result.message).toMatch(/too faint to read.*Nothing has been saved yet\.$/)
    expect((await readDocument('settings.appearance')).info.version).toBe(before.info.version)
  })

  it('limits the house typeface to the four faces, and the wordmark’s spacing to a sensible range', async () => {
    const before = await readDocument('settings.appearance')
    const face = await save({ ...before.value, houseFace: 'comic-sans' as never })
    expect(face).toMatchObject({ ok: false, fieldErrors: { houseFace: 'Choose one of the house typefaces.' } })
    const spacing = await save({ ...before.value, wordmarkTracking: 2 })
    expect(errorsOf(spacing).wordmarkTracking).toBe('Choose a letter spacing of 0.6 at most.')
  })

  it('saves a palette that passes, live on the shop at once, and audited', async () => {
    const before = await readDocument('settings.appearance')
    const value = { ...before.value, colours: { ...before.value.colours, madder: '#8a2b22' }, houseFace: 'brygada-1918' as const }
    const saved = await save(value)
    expect(saved).toMatchObject({ ok: true, version: before.info.version + 1 })
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:settings']))
    expect((await getSettings()).appearance).toMatchObject({ houseFace: 'brygada-1918', colours: expect.objectContaining({ madder: '#8a2b22' }) })
    const [entry] = await listActions({ entity: 'document', entityId: 'settings.appearance' }, { limit: 1 })
    expect(entry).toMatchObject({ action: 'document.saved' })
  })

  it('refuses to restore a version that fails the check, and restores one that passes', async () => {
    const document = await readDocument('settings.appearance')
    // A version kept before the check existed, or saved by another means: its muted text is too faint.
    const faint = appearanceSettingsSchema.parse({ ...document.value, colours: { ...document.value.colours, 'washed-indigo': '#a9aebb' } })
    const owner = await actor('owner')
    const [revision] = await db
      .insert(contentRevisions)
      .values({ kind: 'document', ref: 'settings.appearance', version: 0, snapshot: faint, state: 'published', staffId: owner.id, note: null })
      .returning({ id: contentRevisions.id })
    const refused = await as('owner', () => restoreDocumentAction(null, form({ key: 'settings.appearance', version: String(document.info.version), revision: String(revision!.id) })))
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/^That version cannot be restored: Muted text on the page background is too faint to read: .* Nothing has changed on the shop\.$/)
    expect((await readDocument('settings.appearance')).info.version).toBe(document.info.version)

    const manager = await as('manager', () => restoreDocumentAction(null, form({ key: 'settings.appearance', version: String(document.info.version), revision: String(revision!.id) })))
    expect(manager.ok).toBe(false)

    const start = (await documentHistory('settings.appearance')).find((row) => row.version === 1)!
    const restored = await as('owner', () => restoreDocumentAction(null, form({ key: 'settings.appearance', version: String(document.info.version), revision: String(start.id) })))
    expect(restored.ok).toBe(true)
    expect((await getSettings()).appearance.houseFace).toBe('baskervville')
    expect((await getSettings()).appearance.colours).toEqual(book.colours)
    await db.delete(contentRevisions).where(eq(contentRevisions.id, revision!.id))
  })
})

/* ───────────────────────── Newsletter ───────────────────────── */

describe('the newsletter subscribers', () => {
  const people = [
    { email: 'meera.iyer@example.in', source: 'footer', consentAt: new Date('2026-10-30T06:00:00Z'), unsubscribedAt: null },
    { email: 'rohan.mehta@example.in', source: 'checkout', consentAt: new Date('2026-10-12T06:00:00Z'), unsubscribedAt: null },
    { email: '=hyperlink@example.in', source: 'account', consentAt: new Date('2026-09-02T06:00:00Z'), unsubscribedAt: null },
    { email: 'left.early@example.in', source: 'footer', consentAt: new Date('2026-08-02T06:00:00Z'), unsubscribedAt: new Date('2026-09-01T06:00:00Z') },
  ]

  beforeAll(async () => {
    await db.delete(newsletterSubscribers)
    await db.insert(newsletterSubscribers).values(people)
  })

  async function download(role: StaffRole | null, query = '') {
    const run = () => exportSubscribersRoute(new Request(`http://localhost:3000/admin/newsletter/export${query}`))
    return role ? as(role, run) : asBrowser(newBrowser(), run)
  }

  it('are found by email address and the day they signed up, with counts', async () => {
    expect((await listSubscribers()).rows.map((r) => r.email)).toEqual(['meera.iyer@example.in', 'rohan.mehta@example.in', '=hyperlink@example.in'])
    expect((await listSubscribers({ q: 'MEHTA' })).rows.map((r) => r.email)).toEqual(['rohan.mehta@example.in'])
    expect((await listSubscribers({ q: '%' })).total).toBe(0)
    expect((await listSubscribers({ from: '2026-10-01', to: '2026-10-31' })).rows.map((r) => r.email)).toEqual(['meera.iyer@example.in', 'rohan.mehta@example.in'])
    expect((await listSubscribers({ state: 'left' })).rows.map((r) => r.email)).toEqual(['left.early@example.in'])
    expect((await listSubscribers({ state: 'all' })).total).toBe(4)
    expect(await subscriberCounts(new Date('2026-11-02T06:00:00Z'))).toEqual({ subscribed: 3, left: 1, recent: 2 })
  })

  it('are downloaded as a CSV file by managers and owners, formulas made safe, the download audited', async () => {
    const response = await download('manager', '?q=example.in')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename="newsletter-subscribers-\d{4}-\d{2}-\d{2}\.csv"$/)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const text = (await response.text()).replace(/^﻿/, '')
    expect(text.split('\r\n')).toEqual(['Email address,Signed up,Where,Left', 'meera.iyer@example.in,2026-10-30,The footer,', 'rohan.mehta@example.in,2026-10-12,At checkout,', "'=hyperlink@example.in,2026-09-02,Their account,", ''])
    const left = await (await download('owner', '?state=left')).text()
    expect(left).toContain('left.early@example.in,2026-08-02,The footer,2026-09-01')
    const [entry] = await listActions({ entity: 'subscriber', entityId: 'list' }, { limit: 1 })
    expect(entry).toMatchObject({ action: 'subscriber.exported', staff: { name: expect.stringMatching(/^Priya/) } })

    expect((await download('assistant')).status).toBe(403)
    expect((await download(null)).status).toBe(401)
  })

  it('are removed one at a time when asked, audited with the address masked', async () => {
    const removed = await as('manager', () => removeSubscriberAction(null, form({ email: 'Rohan.Mehta@example.in' })))
    expect(removed).toMatchObject({ ok: true, message: 'rohan.mehta@example.in removed from the newsletter list.' })
    expect(cache.refreshed).toBe(1)
    expect(await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, 'rohan.mehta@example.in'))).toEqual([])
    const entries = await db.select().from(staffActions).where(and(eq(staffActions.entity, 'subscriber'), eq(staffActions.action, 'subscriber.removed')))
    expect(entries.map((e) => e.entityId)).toContain('ro•••@example.in')
    expect(JSON.stringify(entries)).not.toContain('rohan.mehta')
    const again = await as('owner', () => removeSubscriberAction(null, form({ email: 'rohan.mehta@example.in' })))
    expect(again).toMatchObject({ ok: false, message: 'That address is no longer on the list. Someone may have removed it already.' })
    const odd = await as('owner', () => removeSubscriberAction(null, form({ email: 'not an address' })))
    expect(odd.ok).toBe(false)
  })

  it('show the empty state’s numbers when no one has signed up', async () => {
    await db.delete(newsletterSubscribers)
    expect(await listSubscribers()).toEqual({ rows: [], total: 0 })
    expect(await subscriberCounts()).toEqual({ subscribed: 0, left: 0, recent: 0 })
  })
})

/* ───────────────────────── Back to the starting content ───────────────────────── */

describe('the starting content', () => {
  it('reloads the documents this file changed, leaving every category and fabric as the seed loaded them', async () => {
    await loadStartingContent(db, { reset: true })
    expect((await readDocument('size-charts')).value).toEqual(startingCharts)
    const rows = await db.select({ side: categories.side, slug: categories.slug, hidden: categories.hidden }).from(categories).where(inArray(categories.side, ['women', 'men']))
    expect(rows.filter((r) => r.hidden)).toEqual([])
    expect(await db.select({ key: siteDocuments.key }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.appearance'))).toHaveLength(1)
  })
})
