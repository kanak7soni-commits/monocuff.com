import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq, inArray, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { GET as exportSubscribersRoute } from '@/app/(admin)/admin/(office)/newsletter/export/route'
import { StoryArticle } from '@/app/(shop)/journal/StoryArticle'
import { addSubscriberAction, recordLeaversAction, removeSubscriberAction } from '@/app/actions/admin/newsletter'
import { addCategoryAction, moveCategoryAction, removeCategoryAction, setCategoryHiddenAction, updateCategoryAction } from '@/app/actions/admin/site/categories'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { addFabricAction, moveFabricAction, removeFabricAction, updateFabricAction } from '@/app/actions/admin/site/fabrics'
import { removePhotographAction } from '@/app/actions/admin/site/photographs'
import { subscribeAction, unsubscribeAction } from '@/app/actions/subscriptions'
import { subscribe, unsubscribeEmail, unsubscribeUrl } from '@/server/newsletter'
import { pathsChangedAt } from '@/lib/catalogue-changes'
import { swatchFor } from '@/lib/colours'
import { productCrumbs } from '@/lib/product-page'
import { MEN_ONLY, withHidden } from '@/lib/sides'
import { dyeBookFrom, paletteOf } from '@/lib/site/appearance'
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
import { changeMenus } from '@/server/admin/site/menu-links'
import { productFormOptions } from '@/server/admin/products'
import { saleCandidates } from '@/server/admin/sales'
import { getCategories, getCategory, getFabrics, getProduct } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, contentRevisions, fabrics, newsletterSubscribers, products, rateLimitHits, siteDocuments, staff, staffActions, users } from '@/server/db/schema'
import { readEditorialPaths, readEditorialPathsWithSides } from '@/server/editorial-paths'
import { readCollectionSlugs } from '@/server/listing-paths'
import { getCollection } from '@/server/listing'
import { getSettings, getSizeCharts, getStory } from '@/server/site'
import { getDyeBook, getStoryGroundsLeftOut } from '@/server/site/dye-book'
import { loadStartingContent } from '@/server/site/load'
import { sizeCharts as startingCharts } from '@/content/size-charts'

/*
 * Catalogue: Categories, Fabrics, Size guide; Settings, Appearance; Shop, Newsletter, against a
 * real database: who may open and change each screen, every rule of the catalogue lists (an
 * address checked and fixed, a category hidden from the shop at once with its products off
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
  io: async () => {},
}))

const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const ROLES = ['owner', 'manager', 'assistant'] as const
const uploads = mkdtempSync(join(tmpdir(), 'stitchford-ccatalog-uploads-'))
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

async function category(side: 'women' | 'men', slug: string) {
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
    const oxford = (await category('men', 'oxford-shirts'))!
    const oxfordCotton = (await listOfficeFabrics()).find((f) => f.slug === 'oxford-cotton')!
    const refusals = [
      await neha(() => addCategoryAction(null, form({ side: 'men', name: 'Resort shirts', slug: 'resort-shirts', description: '', shown: 'on' }))),
      await neha(() => updateCategoryAction(null, form({ id: String(oxford.id), version: String(oxford.version), name: 'Oxfords', description: '' }))),
      await neha(() => setCategoryHiddenAction(null, form({ id: String(oxford.id), hidden: 'true' }))),
      await neha(() => moveCategoryAction(null, form({ id: String(oxford.id), direction: 'down' }))),
      await neha(() => removeCategoryAction(null, form({ id: String(oxford.id), version: String(oxford.version) }))),
      await neha(() => moveFabricAction(null, form({ id: String(oxfordCotton.id), direction: 'down' }))),
      await neha(() => removeFabricAction(null, form({ id: String(oxfordCotton.id), version: String(oxfordCotton.version) }))),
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
    expect((await category('men', 'oxford-shirts'))!).toMatchObject({ name: 'Oxford shirts', hidden: false })
  })
})

/* ───────────────────────── Categories ───────────────────────── */

describe('categories', () => {
  it('are added with an address checked for its form, New in and Sale reserved, with a link in the menu, and open at once', async () => {
    const before = pathsChangedAt('collections')
    const reserved = await as('manager', () => addCategoryAction(null, form({ side: 'men', name: 'New in', slug: 'new-in', description: '', shown: 'on' })))
    expect(reserved).toMatchObject({ ok: false, fieldErrors: { slug: '/men/new-in is reserved for New in. Choose another web address.' } })
    const taken = await as('manager', () => addCategoryAction(null, form({ side: 'men', name: 'Linen', slug: 'linen-shirts', description: '', shown: 'on' })))
    expect(errorsOf(taken).slug).toBe('There is already a page at /men/linen-shirts. Choose another web address.')
    const badForm = await as('manager', () => addCategoryAction(null, form({ side: 'men', name: 'Resort shirts', slug: 'resort shirts!', description: '', shown: 'on' })))
    expect(errorsOf(badForm).slug).toMatch(/^Use lower-case letters/)
    // An amount may be written in any words (src/ui/Typeset); a curly bracket may not.
    const bracket = await as('manager', () => addCategoryAction(null, form({ side: 'men', name: 'Under {price}', slug: 'under-a-thousand', description: '', shown: 'on' })))
    expect(errorsOf(bracket).name).toBeTruthy()
    expect(await category('men', 'under-a-thousand')).toBeNull()

    const added = await as('manager', () =>
      addCategoryAction(null, form({ side: 'men', name: 'Resort shirts', slug: 'resort-shirts', description: 'Light half-sleeved shirts for the holidays.', shown: 'on', addToMenu: 'on' })),
    )
    expect(added).toMatchObject({ ok: true, path: '/men/resort-shirts' })
    expect(added.message).toBe('Resort shirts added. Its page is now visible at /men/resort-shirts. It has been added to the menu.')
    expect(cache.refreshed).toBe(1)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['catalog', 'site:categories', 'site:settings', 'site:doc:settings.menus']))
    expect(pathsChangedAt('collections')).toBeGreaterThanOrEqual(before)

    // The shop: the proxy's list, the collection, Shop by category, the menu; the office: the product form.
    expect((await readCollectionSlugs()).men).toContain('resort-shirts')
    expect(await getCollection('men', 'resort-shirts')).toMatchObject({ name: 'Resort shirts', description: 'Light half-sleeved shirts for the holidays.' })
    expect((await getCategories('men')).map((c) => c.slug).at(-1)).toBe('resort-shirts')
    const menu = (await getSettings()).menus.nav.men.map((item) => item.href)
    expect(menu.indexOf('/men/resort-shirts')).toBe(menu.indexOf('/men/denim-shirts') + 1)
    expect((await productFormOptions()).categories.map((c) => c.slug)).toContain('resort-shirts')
    const id = added.ok ? added.id! : 0
    expect(await audit('category', id)).toEqual(['category.created'])
    expect((await listActions({ entity: 'document', entityId: 'settings.menus' }, { limit: 1 }))[0]?.action).toBe('document.published')

    // Added hidden, and without a menu link: off the shop until it is shown.
    const hiddenFromStart = await as('owner', () => addCategoryAction(null, form({ side: 'men', name: 'Overshirts', slug: 'overshirts', description: '' })))
    expect(hiddenFromStart.message).toBe('Overshirts added. The category is hidden until you show it.')
    expect((await readCollectionSlugs()).men).not.toContain('overshirts')
    expect(await getCategory('men', 'overshirts')).toBeNull()
    expect((await getSettings()).menus.nav.men.map((item) => item.href)).not.toContain('/men/overshirts')
    const overshirts = (await category('men', 'overshirts'))!
    const show = (hidden: boolean) => as('owner', () => setCategoryHiddenAction(null, form({ id: String(overshirts.id), hidden: String(hidden) })))
    expect((await show(false)).message).toBe('Overshirts shown in the shop at /men/overshirts. It has no menu link of its own yet. To add one, open Site, Menus and footer.')
    await show(true)
  })

  it('are renamed and described, the menu link that read the old name following, and a stale form refused', async () => {
    const row = (await category('men', 'resort-shirts'))!
    const renamed = await as('manager', () => updateCategoryAction(null, form({ id: String(row.id), version: String(row.version), name: 'Holiday shirts', description: 'For beaches and weddings.' })))
    expect(renamed).toMatchObject({ ok: true, version: row.version + 1 })
    expect(renamed.message).toBe('Holiday shirts saved. Links named “Resort shirts” were also renamed in Menus and footer.')
    expect((await getSettings()).menus.nav.men.find((item) => item.href === '/men/resort-shirts')?.label).toBe('Holiday shirts')
    expect(await getCollection('men', 'resort-shirts')).toMatchObject({ name: 'Holiday shirts', description: 'For beaches and weddings.' })

    const stale = await as('owner', () => updateCategoryAction(null, form({ id: String(row.id), version: String(row.version), name: 'Holiday', description: '' })))
    expect(stale).toMatchObject({ ok: false, conflict: true })
    expect(stale.message).toMatch(/^Arjun .* saved this at .*\. Open the latest version to see their changes\.$/)
    const long = await as('manager', () => updateCategoryAction(null, form({ id: String(row.id), version: String(row.version + 1), name: 'x'.repeat(33), description: '' })))
    expect(errorsOf(long).name).toBeTruthy()
    expect(await audit('category', row.id)).toEqual(['category.created', 'category.updated'])
  })

  it('are hidden from the shop at once, leaving the menus, Shop by category and the proxy’s list, their products with them, and shown again', async () => {
    const linen = (await category('men', 'linen-shirts'))!
    const linenShirt = (await db.select({ status: products.status }).from(products).where(eq(products.slug, 'the-linen-shirt')))[0]
    expect(linenShirt?.status).toBe('active')
    const hidden = await as('manager', () => setCategoryHiddenAction(null, form({ id: String(linen.id), hidden: 'true' })))
    expect(hidden).toMatchObject({ ok: true, message: 'Linen shirts hidden from the shop. Its page, its 2 products and its links are no longer visible to customers.' })
    expect(tagsExpired()).toEqual(['catalog', 'site:categories'])
    expect((await readCollectionSlugs()).men).not.toContain('linen-shirts')
    expect((await readCollectionSlugs()).men).toContain('oxford-shirts')
    expect(await getCollection('men', 'linen-shirts')).toBeNull()
    expect((await getCategories('men')).map((c) => c.slug)).not.toContain('linen-shirts')
    expect((await getSettings()).menus.nav.men.map((item) => item.href)).not.toContain('/men/linen-shirts')
    // The stored menus keep the link for when it is shown again.
    expect((await readDocument('settings.menus')).value.nav.men.map((item) => item.href)).toContain('/men/linen-shirts')
    // Its products leave the shop with it (STITCHFORD.md §4.6), still published, and New in stays. The
    // office's previews still draw them, their breadcrumb leaving the hidden collection out rather
    // than leading to "not found"; another category's page keeps its own.
    expect(await getProduct('the-linen-shirt')).toBeNull()
    expect((await getCollection('men', 'new-in'))?.kind).toBe('new-in')
    expect((await db.select({ status: products.status }).from(products).where(eq(products.slug, 'the-linen-shirt')))[0]?.status).toBe('active')
    const linenPage = (await getProduct('the-linen-shirt', withHidden(MEN_ONLY)))!
    expect(linenPage.category).toMatchObject({ slug: 'linen-shirts', shown: false })
    expect(productCrumbs(linenPage).map((crumb) => crumb.label)).toEqual(['Home', linenPage.name])
    expect((await getProduct('the-oxford-shirt'))!.category).toMatchObject({ slug: 'oxford-shirts', shown: true })
    // The office still reads it, marked, and the product editor's category list says it is hidden.
    expect((await listOfficeCategories()).find((c) => c.id === linen.id)).toMatchObject({ hidden: true, path: '/men/linen-shirts' })
    const { categories: choices, swatches } = await productFormOptions()
    expect(choices.find((c) => c.id === linen.id)).toMatchObject({ name: 'Linen shirts', hidden: true })
    // A price of a product in it is changed for the day it is shown again.
    expect((await saleCandidates(['the-linen-shirt', 'the-oxford-shirt'])).map((p) => [p.slug, p.categoryHidden])).toEqual([['the-linen-shirt', true], ['the-oxford-shirt', false]])
    // The swatches of the colours the shop has start a new colour of the same name.
    expect(swatchFor('Navy pinstripe', swatches)).toBe('#22304D')
    expect(swatchFor('light wash', swatches)).toBe('#7F9BBD')
    expect(choices.find((c) => c.slug === 'oxford-shirts')).toMatchObject({ hidden: false })

    const again = await as('manager', () => setCategoryHiddenAction(null, form({ id: String(linen.id), hidden: 'true' })))
    expect(again).toMatchObject({ ok: true, message: 'Linen shirts is already hidden.' })
    const shown = await as('owner', () => setCategoryHiddenAction(null, form({ id: String(linen.id), hidden: 'false' })))
    expect(shown.message).toBe('Linen shirts shown in the shop at /men/linen-shirts, with its 2 products and its menu links.')
    expect((await getSettings()).menus.nav.men.map((item) => item.href)).toContain('/men/linen-shirts')
    expect((await readCollectionSlugs()).men).toContain('linen-shirts')
    expect((await getProduct('the-linen-shirt'))!.category.shown).toBe(true)
    expect(await audit('category', linen.id)).toEqual(['category.hidden', 'category.shown'])

    // Its link kept hidden in Menus and footer (Hide this link): customers do not find it, and the message says so.
    const show = async (hidden: boolean) => (await as('manager', () => setCategoryHiddenAction(null, form({ id: String(linen.id), hidden: String(hidden) })))).message
    const link = async (show: 'hidden' | 'all') =>
      expect(await changeMenus(await actor('manager'), (menus) => ({ ...menus, nav: { ...menus.nav, men: menus.nav.men.map((item) => (item.href === '/men/linen-shirts' ? { ...item, show } : item)) } }))).toMatchObject({ ok: true, changed: true })
    await link('hidden')
    await show(true)
    expect(await show(false)).toBe('Linen shirts shown in the shop at /men/linen-shirts, with its 2 products. Its menu link is hidden. To show it, open Site, Menus and footer.')
    await link('all')
  })

  it('are reordered, the shop’s lists following', async () => {
    const order = async () => (await getCategories('men')).map((c) => c.slug)
    const start = await order()
    const cuban = (await category('men', 'cuban-collar-shirts'))!
    const moved = await as('manager', () => moveCategoryAction(null, form({ id: String(cuban.id), direction: 'down' })))
    expect(moved).toMatchObject({ ok: true, message: `Cuban collar shirts moved to position 4 of ${(await listOfficeCategories()).filter((c) => c.side === 'men').length}.` })
    const after = await order()
    expect(after.indexOf('cuban-collar-shirts')).toBe(start.indexOf('cuban-collar-shirts') + 1)
    const first = (await category('men', 'oxford-shirts'))!
    expect((await as('manager', () => moveCategoryAction(null, form({ id: String(first.id), direction: 'up' })))).message).toBe('Oxford shirts is already first.')
    await as('manager', () => moveCategoryAction(null, form({ id: String(cuban.id), direction: 'up' })))
    expect(await order()).toEqual(start)
    expect(await audit('category', cuban.id)).toEqual(['category.moved', 'category.moved'])
  })

  it('are removed only when no product is in them, saying how many are, and their menu links go with them', async () => {
    const oxford = (await category('men', 'oxford-shirts'))!
    const [{ used } = { used: 0 }] = await db.select({ used: sql<number>`count(*)::int` }).from(products).where(eq(products.categoryId, oxford.id))
    const refused = await as('manager', () => removeCategoryAction(null, form({ id: String(oxford.id), version: String(oxford.version) })))
    expect(refused).toMatchObject({ ok: false, message: `Oxford shirts cannot be removed: ${used} products are in it. Move them to another category first, or hide the category instead.` })
    expect(await category('men', 'oxford-shirts')).not.toBeNull()

    const holiday = (await category('men', 'resort-shirts'))!
    const removed = await as('manager', () => removeCategoryAction(null, form({ id: String(holiday.id), version: String(holiday.version) })))
    expect(removed).toMatchObject({ ok: true, message: 'Holiday shirts removed. Its menu links were also removed.' })
    expect(await category('men', 'resort-shirts')).toBeNull()
    expect((await readDocument('settings.menus')).value.nav.men.map((item) => item.href)).not.toContain('/men/resort-shirts')
    expect((await readCollectionSlugs()).men).not.toContain('resort-shirts')
    expect(await audit('category', holiday.id)).toEqual(['category.created', 'category.updated', 'category.removed'])

    const overshirts = (await category('men', 'overshirts'))!
    expect((await as('owner', () => removeCategoryAction(null, form({ id: String(overshirts.id), version: String(overshirts.version) })))).ok).toBe(true)
  })
})

/* ───────────────────────── Fabrics ───────────────────────── */

const seersucker = {
  slug: 'seersucker',
  name: 'Seersucker',
  origin: 'Erode, Tamil Nadu',
  weight: '120 g per square metre',
  description: 'A cotton woven with puckered stripes, so it stands away from the skin and dries quickly in the heat.',
  usedFor: 'Summer shirts',
  swatch: { src: '/images/fabrics/cotton-poplin.jpg', width: null, height: null, alt: 'Seersucker, close up' },
}

describe('fabrics', () => {
  it('are added at an address checked for its form and use, and /fabrics and their page follow at once', async () => {
    const before = await getFabrics()
    const taken = await as('manager', () => addFabricAction(null, form({ value: JSON.stringify({ ...seersucker, slug: 'oxford-cotton' }) })))
    expect(taken).toMatchObject({ ok: false, fieldErrors: { slug: 'There is already a fabric at /fabrics/oxford-cotton.' } })
    const missing = await as('manager', () => addFabricAction(null, form({ value: JSON.stringify({ ...seersucker, description: 'Cotton.', swatch: { src: '', alt: '' } }) })))
    expect(missing.ok).toBe(false)
    expect(Object.keys(errorsOf(missing))).toEqual(expect.arrayContaining(['description', 'swatch.src', 'swatch.alt']))
    const outside = await as('manager', () => addFabricAction(null, form({ value: JSON.stringify({ ...seersucker, swatch: { ...seersucker.swatch, src: 'https://example.com/seersucker.jpg' } }) })))
    expect(errorsOf(outside)['swatch.src']).toBeTruthy()

    const added = await as('manager', () => addFabricAction(null, form({ value: JSON.stringify(seersucker) })))
    expect(added).toMatchObject({ ok: true, path: '/fabrics/seersucker', message: 'Seersucker added. Its page is now visible at /fabrics/seersucker.' })
    expect(tagsExpired()).toEqual(['catalog'])
    expect(await readEditorialPaths()).toContain('/fabrics/seersucker')
    const shop = await getFabrics()
    expect(shop).toHaveLength(before.length + 1)
    expect(shop.at(-1)).toMatchObject({ slug: 'seersucker', name: 'Seersucker', usedFor: 'Summer shirts', count: 0, swatchAlt: 'Seersucker, close up' })
    expect((await productFormOptions()).fabrics.map((f) => f.name)).toContain('Seersucker')
    expect(await audit('fabric', 'seersucker')).toEqual(['fabric.created'])
  })

  it('are edited, a stale form refused, and reordered; wording kept for men from an older database is what the shop shows', async () => {
    const fabric = (await listOfficeFabrics()).find((f) => f.slug === 'seersucker')!
    expect(fabric.oneSide).toEqual({})
    const value = { ...seersucker, origin: 'Coimbatore, Tamil Nadu', oneSide: { usedFor: { men: 'Shirts for the summer' } } }
    const saved = await as('manager', () => updateFabricAction(null, form({ id: String(fabric.id), version: String(fabric.version), value: JSON.stringify(value) })))
    expect(saved).toMatchObject({ ok: true, version: fabric.version + 1, message: 'Seersucker saved.' })
    expect((await getFabrics()).find((f) => f.slug === 'seersucker')).toMatchObject({ origin: 'Coimbatore, Tamil Nadu', description: seersucker.description, usedFor: 'Shirts for the summer' })
    const stale = await as('owner', () => updateFabricAction(null, form({ id: String(fabric.id), version: String(fabric.version), value: JSON.stringify(seersucker) })))
    expect(stale).toMatchObject({ ok: false, conflict: true })
    // One stored without a weight opens with none, and saves as it is.
    expect(await as('manager', () => updateFabricAction(null, form({ id: String(fabric.id), version: String(fabric.version + 1), value: JSON.stringify({ ...value, weight: null }) })))).toMatchObject({ ok: true, version: fabric.version + 2 })
    expect((await getFabrics()).find((f) => f.slug === 'seersucker')!.weight).toBeNull()

    const order = async () => (await listOfficeFabrics()).map((f) => f.slug)
    const start = await order()
    const moved = await as('manager', () => moveFabricAction(null, form({ id: String(fabric.id), direction: 'up' })))
    expect(moved.message).toBe(`Seersucker moved to position ${start.length - 1} of ${start.length}.`)
    expect((await order()).indexOf('seersucker')).toBe(start.length - 2)
    await as('manager', () => moveFabricAction(null, form({ id: String(fabric.id), direction: 'down' })))
    expect(await order()).toEqual(start)
    const entries = await listActions({ entity: 'fabric', entityId: 'seersucker' }, { limit: 10 })
    expect(entries.map((e) => e.action).sort()).toEqual(['fabric.created', 'fabric.moved', 'fabric.moved', 'fabric.updated', 'fabric.updated'])
  })

  it('carry the side of their products for the proxy: men’s for every fabric on sale, none for one with nothing on sale', async () => {
    const sides = new Map((await readEditorialPathsWithSides()).map((entry) => [entry.path, entry.side]))
    for (const slug of ['oxford-cotton', 'cotton-poplin', 'cotton-linen', 'denim', 'chambray']) expect(sides.get(`/fabrics/${slug}`), slug).toBe('men')
    expect(sides.get('/fabrics/seersucker')).toBeNull()
    expect(sides.get('/fabrics')).toBeNull()
  })

  it('keep their swatch in the library’s use: a swatch in use cannot be removed from the library', async () => {
    const owner = await actor('owner')
    const uploaded = await uploadPhotograph(owner, await jpeg(2400, 1600), { name: 'Seersucker swatch', alt: 'Seersucker in blue and white stripes, close up.', credit: null })
    expect(uploaded.ok).toBe(true)
    if (!uploaded.ok) return
    const fabric = (await listOfficeFabrics()).find((f) => f.slug === 'seersucker')!
    const swatch = { src: uploaded.photo.src, width: uploaded.photo.width, height: uploaded.photo.height, alt: 'Seersucker in blue and white stripes, close up.' }
    const saved = await as('manager', () => updateFabricAction(null, form({ id: String(fabric.id), version: String(fabric.version), value: JSON.stringify({ ...seersucker, swatch }) })))
    expect(saved.ok).toBe(true)
    expect((await getFabrics()).find((f) => f.slug === 'seersucker')).toMatchObject({ swatchImage: uploaded.photo.src, swatchWidth: 2000, swatchHeight: swatch.height, swatchAlt: swatch.alt })

    const inLibrary = (await listLibrary({ kind: 'uploaded' })).find((p) => p.src === uploaded.photo.src)!
    expect(inLibrary.usedIn).toEqual([{ label: 'Seersucker (fabric swatch)', officeHref: `/admin/fabrics/${fabric.id}` }])
    const builtIn = (await listLibrary({ kind: 'built-in' })).find((p) => p.src === '/images/fabrics/oxford-cotton.jpg')!
    expect(builtIn.usedIn.map((p) => p.label)).toEqual(expect.arrayContaining(['Oxford cotton (fabric swatch)']))
    const refused = await as('manager', () => removePhotographAction(null, form({ id: String(uploaded.photo.id) })))
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/Seersucker \(fabric swatch\)/)
  })

  it('are removed only when no product is made in them, naming the products; their page answers 404 at once', async () => {
    const oxfordCotton = (await listOfficeFabrics()).find((f) => f.slug === 'oxford-cotton')!
    const refused = await as('manager', () => removeFabricAction(null, form({ id: String(oxfordCotton.id), version: String(oxfordCotton.version) })))
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/^Oxford cotton cannot be removed while 2 products use it: The Oxford Shirt, The Striped Oxford\. Choose another fabric for them in Products first\.$/)

    const added = (await listOfficeFabrics()).find((f) => f.slug === 'seersucker')!
    // Nor while a category gives it to its new products.
    const [linen] = await db.select({ id: categories.id, start: categories.newProduct }).from(categories).where(eq(categories.slug, 'linen-shirts'))
    await db.update(categories).set({ newProduct: { fabricId: added.id } }).where(eq(categories.id, linen!.id))
    expect(await as('manager', () => removeFabricAction(null, form({ id: String(added.id), version: String(added.version) })))).toMatchObject({
      ok: false,
      message: 'Seersucker cannot be removed while new products in Linen shirts start with it. Choose another fabric under New products in that category first.',
    })
    await db.update(categories).set({ newProduct: linen!.start }).where(eq(categories.id, linen!.id))
    const removed = await as('manager', () => removeFabricAction(null, form({ id: String(added.id), version: String(added.version) })))
    expect(removed).toMatchObject({ ok: true, message: 'Seersucker removed. Its page at /fabrics/seersucker is no longer available.' })
    expect(await readEditorialPaths()).not.toContain('/fabrics/seersucker')
    expect((await getFabrics()).map((f) => f.slug)).not.toContain('seersucker')
    expect(await db.select().from(fabrics).where(eq(fabrics.slug, 'seersucker'))).toEqual([])
    expect((await audit('fabric', 'seersucker')).at(-1)).toBe('fabric.removed')
  })

  it('start with the five shirt fabrics and the T-shirts’ jersey, each with its swatch and how many products made in it are on sale, and no wording kept for one side', async () => {
    const office = await listOfficeFabrics()
    expect(office.map((f) => [f.slug, f.onSale])).toEqual([
      ['oxford-cotton', 2],
      ['cotton-poplin', 4],
      ['cotton-linen', 2],
      ['denim', 1],
      ['chambray', 1],
      // Off the shop with the T-shirts (STITCHFORD.md §4.6).
      ['cotton-jersey', 0],
    ])
    for (const fabric of office) expect(fabric.oneSide, fabric.slug).toEqual({})
    for (const fabric of await getFabrics()) expect(fabric.swatchImage).toBe(`/images/fabrics/${fabric.slug}.jpg`)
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
      'shirts.1.fitsChestCm.1': 'For size M, “Fits chest to” must be larger than “Fits chest from”.',
      'shirts.3.chestCm': 'The shirt’s chest for size XL must be larger than the largest chest it fits.',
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
    // The buttons are the ink until they have a colour of their own, so none is stored for them.
    expect({ ...value.colours, button: book.colours.ink }).toEqual(book.colours)
    expect((await getSettings()).appearance).toEqual(value)
  })

  it('refuses a palette whose text would be too faint, naming the pair beside the colour, and saves nothing', async () => {
    const before = await readDocument('settings.appearance')
    const faint = { ...before.value, colours: { ...before.value.colours, graphite: '#9aa0b0' } }
    const result = await save(faint)
    expect(result.ok).toBe(false)
    expect(errorsOf(result)['colours.graphite']).toMatch(/^Secondary text on the page background is too faint to read\. Contrast: \d(\.\d)? to 1 \(minimum 4\.5 to 1\)\.$/)
    expect(result.message).toMatch(/too faint to read.*Your changes have not been saved\.$/)
    expect((await readDocument('settings.appearance')).info.version).toBe(before.info.version)
  })

  it('limits the heading font to the five faces, and the wordmark’s spacing to a sensible range', async () => {
    const before = await readDocument('settings.appearance')
    const face = await save({ ...before.value, houseFace: 'comic-sans' as never })
    expect(face).toMatchObject({ ok: false, fieldErrors: { houseFace: 'Choose a heading font.' } })
    const spacing = await save({ ...before.value, wordmarkTracking: 2 })
    expect(errorsOf(spacing).wordmarkTracking).toBe('Choose a letter spacing of 0.6 at most.')
  })

  it('saves a palette that passes, live on the shop at once, and audited', async () => {
    const before = await readDocument('settings.appearance')
    const value = { ...before.value, colours: { ...before.value.colours, 'bengal-red': '#8a2b22' }, houseFace: 'brygada-1918' as const }
    const saved = await save(value)
    expect(saved).toMatchObject({ ok: true, version: before.info.version + 1 })
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:settings']))
    expect((await getSettings()).appearance).toMatchObject({ houseFace: 'brygada-1918', colours: expect.objectContaining({ 'bengal-red': '#8a2b22' }) })
    const [entry] = await listActions({ entity: 'document', entityId: 'settings.appearance' }, { limit: 1 })
    expect(entry).toMatchObject({ action: 'document.saved' })
  })

  it('shows a journal story without its background colour while text could not be read on it', async () => {
    const story = { ...(await getStory('how-a-shirt-should-fit'))!, theme: 'slate' as const }
    const ground = async () => (await StoryArticle({ story, next: null })).props.style?.['--story-ground']
    expect(await ground()).toBe('var(--c-slate-ground)')

    const before = await readDocument('settings.appearance')
    const dark = { ink: '#f2f4f3', oxford: '#14181a', 'oxford-deep': '#101314', poplin: '#1c2123', sky: '#26323c', graphite: '#b8c0bc', rule: '#3a4340', pencil: '#8a948f', 'madras-green': '#86c8a6', 'bengal-red': '#ff8a80', 'marker-paper': '#1c2123' }
    expect(await save({ ...before.value, colours: { ...before.value.colours, ...dark } })).toMatchObject({ ok: true })
    expect(await getStoryGroundsLeftOut()).toEqual(['slate', 'sage', 'rust'])
    expect(await ground()).toBeUndefined()
    expect(await save(before.value)).toMatchObject({ ok: true })
    expect(await ground()).toBe('var(--c-slate-ground)')
  })

  it('refuses to restore a version that fails the check, and restores one that passes', async () => {
    const document = await readDocument('settings.appearance')
    // A version kept before the check existed, or saved by another means: its muted text is too faint.
    const faint = appearanceSettingsSchema.parse({ ...document.value, colours: { ...document.value.colours, graphite: '#a9aebb' } })
    const owner = await actor('owner')
    const [revision] = await db
      .insert(contentRevisions)
      .values({ kind: 'document', ref: 'settings.appearance', version: 0, snapshot: faint, state: 'published', staffId: owner.id, note: null })
      .returning({ id: contentRevisions.id })
    const refused = await as('owner', () => restoreDocumentAction(null, form({ key: 'settings.appearance', version: String(document.info.version), revision: String(revision!.id) })))
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/^This version cannot be restored\. Secondary text on the page background is too faint to read\. .* The shop has not changed\.$/)
    expect((await readDocument('settings.appearance')).info.version).toBe(document.info.version)

    const manager = await as('manager', () => restoreDocumentAction(null, form({ key: 'settings.appearance', version: String(document.info.version), revision: String(revision!.id) })))
    expect(manager.ok).toBe(false)

    const start = (await documentHistory('settings.appearance')).find((row) => row.version === 1)!
    const restored = await as('owner', () => restoreDocumentAction(null, form({ key: 'settings.appearance', version: String(document.info.version), revision: String(start.id) })))
    expect(restored.ok).toBe(true)
    expect((await getSettings()).appearance.houseFace).toBe('albert-sans')
    expect(paletteOf((await getSettings()).appearance, book)).toEqual(book.colours)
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
    // Each row ends with the address the mailing service puts in its emails, which opens that subscriber's page only.
    const link = (email: string) => unsubscribeUrl(email)
    expect(text.split('\r\n')).toEqual([
      'Email address,Signed up,Source,Unsubscribed,Unsubscribe link',
      `meera.iyer@example.in,2026-10-30,Footer,,${link('meera.iyer@example.in')}`,
      `rohan.mehta@example.in,2026-10-12,Checkout,,${link('rohan.mehta@example.in')}`,
      `'=hyperlink@example.in,2026-09-02,Account,,${link('=hyperlink@example.in')}`,
      '',
    ])
    const left = await (await download('owner', '?state=left')).text()
    expect(left).toContain('left.early@example.in,2026-08-02,Footer,2026-09-01')
    const [entry] = await listActions({ entity: 'subscriber', entityId: 'list' }, { limit: 1 })
    expect(entry).toMatchObject({ action: 'subscriber.exported', staff: { name: expect.stringMatching(/^Priya/) } })

    expect((await download('assistant')).status).toBe(403)
    expect((await download(null)).status).toBe(401)
  })

  it('are added with how they agreed, and marked as unsubscribed with the date kept', async () => {
    const add = (fields: Record<string, string>) => as('manager', () => addSubscriberAction(null, form(fields)))
    expect(await add({ email: 'nita@example.in', agreed: '' })).toMatchObject({ ok: false, fieldErrors: { agreed: 'Select how the person agreed.' } })
    expect(await add({ email: 'Nita@Example.in', agreed: 'phone' })).toMatchObject({ ok: true })
    expect(await add({ email: 'nita@example.in', agreed: 'email' })).toMatchObject({ ok: false, fieldErrors: { email: 'This address already receives the newsletter.' } })
    const read = async () => (await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, 'nita@example.in')))[0]!
    expect(await read()).toMatchObject({ source: 'phone', unsubscribedAt: null })

    const leave = (emails: string) => as('manager', () => recordLeaversAction(null, form({ emails })))
    expect(await leave('nita@example.in, not-an-address')).toMatchObject({ ok: false, fieldErrors: { emails: 'not-an-address is not an email address.' } })
    expect(await leave('NITA@example.in\nnobody@example.in')).toMatchObject({ ok: true, message: '1 address marked as unsubscribed. 1 was not subscribed.' })
    expect((await read()).unsubscribedAt).toBeInstanceOf(Date)
    expect(await leave('nita@example.in')).toMatchObject({ ok: false })
    // Added again at their own request, they receive it from now.
    expect(await add({ email: 'nita@example.in', agreed: 'email' })).toMatchObject({ ok: true })
    expect(await read()).toMatchObject({ source: 'email', unsubscribedAt: null })
    // On the list only because an account typed it, so its owner has not asked before.
    const typed = { email: 'kiran@example.in', consentAt: people[1]!.consentAt }
    const [account] = await db.insert(users).values({ mobile: '+919820000172', email: typed.email, marketingEmailConsentAt: typed.consentAt }).returning()
    await db.insert(newsletterSubscribers).values({ ...typed, source: 'account' })
    expect(await add({ email: typed.email, agreed: 'phone' })).toMatchObject({ ok: true })
    const [added] = await db.delete(newsletterSubscribers).where(eq(newsletterSubscribers.email, typed.email)).returning()
    expect(added).toMatchObject({ source: 'phone', unsubscribedAt: null })
    expect(added!.consentAt.getTime()).toBeGreaterThan(typed.consentAt.getTime())
    expect(await db.delete(users).where(eq(users.id, account!.id)).returning()).toMatchObject([{ marketingEmailConsentAt: typed.consentAt }])
  })

  it('are answered alike by the form in the footer, which leaves an address that has unsubscribed as it is', async () => {
    const type = (email: string) => asBrowser(newBrowser(), () => subscribeAction(email))
    const read = async (email: string) => (await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email)))[0]
    const [left, subscribed] = [await read('left.early@example.in'), await read('meera.iyer@example.in')]
    const answers = [await type('usha.nair@example.in'), await type('Meera.Iyer@example.in'), await type('left.early@example.in')]
    expect(answers).toEqual([{ ok: true }, { ok: true }, { ok: true }])
    expect(await read('usha.nair@example.in')).toMatchObject({ source: 'footer', unsubscribedAt: null })
    expect(await read('meera.iyer@example.in')).toEqual(subscribed)
    expect(await read('left.early@example.in')).toEqual(left)
    await db.delete(newsletterSubscribers).where(eq(newsletterSubscribers.email, 'usha.nair@example.in'))
  })

  it('leave by the signed link in an email, for their own address only', async () => {
    await subscribe(db, 'tara@example.in', 'footer')
    const link = unsubscribeUrl('Tara@example.in').split('/unsubscribe/')[1]!
    expect(unsubscribeEmail(link)).toBe('tara@example.in')
    const [name, signed] = link.split('.')
    for (const forged of ['', name!, `${name}.`, `${Buffer.from('meera.iyer@example.in').toString('base64url')}.${signed}`]) {
      expect(await unsubscribeAction(null, form({ link: forged }))).toMatchObject({ ok: false })
    }
    expect(await unsubscribeAction(null, form({ link }))).toMatchObject({ ok: true })
    expect(await unsubscribeAction(null, form({ link }))).toMatchObject({ ok: true })
    const [row] = await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, 'tara@example.in'))
    expect(row!.unsubscribedAt).toBeInstanceOf(Date)
    await db.delete(newsletterSubscribers).where(inArray(newsletterSubscribers.email, ['tara@example.in', 'nita@example.in']))
  })

  it('are removed one at a time when asked, audited with the address masked', async () => {
    const [rohan] = await db.insert(users).values({ mobile: '+919820000171', email: 'Rohan.Mehta@example.in', marketingEmailConsentAt: people[1]!.consentAt }).returning()
    const removed = await as('manager', () => removeSubscriberAction(null, form({ email: 'Rohan.Mehta@example.in' })))
    expect(removed).toMatchObject({ ok: true, message: 'rohan.mehta@example.in removed from the newsletter list.' })
    // The account that joined with the address keeps no consent of it either.
    expect(await db.delete(users).where(eq(users.id, rohan!.id)).returning()).toMatchObject([{ marketingEmailConsentAt: null }])
    expect(cache.refreshed).toBe(1)
    expect(await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, 'rohan.mehta@example.in'))).toEqual([])
    const entries = await db.select().from(staffActions).where(and(eq(staffActions.entity, 'subscriber'), eq(staffActions.action, 'subscriber.removed')))
    expect(entries.map((e) => e.entityId)).toContain('ro•••@example.in')
    expect(JSON.stringify(entries)).not.toContain('rohan.mehta')
    const again = await as('owner', () => removeSubscriberAction(null, form({ email: 'rohan.mehta@example.in' })))
    expect(again).toMatchObject({ ok: false, message: 'This address is no longer on the list. It may already have been removed.' })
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
    expect(rows.filter((r) => r.hidden)).toEqual([{ side: 'men', slug: 't-shirts', hidden: true }])
    expect(await db.select({ key: siteDocuments.key }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.appearance'))).toHaveLength(1)
  })
})
