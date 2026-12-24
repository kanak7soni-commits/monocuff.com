import { execFileSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { createElement, type ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { emptyDatabase } from './empty-database'
import ProductsPage from '@/app/(admin)/admin/(office)/products/page'
import NewProductPage from '@/app/(admin)/admin/(office)/products/new/page'
import StockPage from '@/app/(admin)/admin/(office)/stock/page'
import FabricsPage, { generateMetadata as fabricsMetadata } from '@/app/(shop)/fabrics/page'
import JournalPage, { generateMetadata as journalMetadata } from '@/app/(shop)/journal/page'
import SearchPage from '@/app/(shop)/search/page'
import { createProductAction } from '@/app/actions/admin/products'
import { addCategoryAction } from '@/app/actions/admin/site/categories'
import sitemap from '@/app/sitemap'
import { collectionIntroduction } from '@/content/collections'
import { STARTING_AUTHOR } from '@/content/journal'
import { plainText } from '@/content/text'
import { signInStaff } from '@/server/admin/auth'
import { openingList } from '@/server/admin/before-opening'
import { duplicateProduct } from '@/server/admin/products'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import { loadDocumentEditor } from '@/server/admin/site/editor'
import { listOfficeStories, publishStory, readStory, saveStory, unpublishStory } from '@/server/admin/site/stories'
import { db } from '@/server/db/client'
import { categories, products, staff } from '@/server/db/schema'
import { getDocument } from '@/server/site'
import { shopLink } from '@/server/standing-collections'
import { publishEverything } from './site-everything'

/*
 * A shop that starts with an empty catalogue (SEED_SAMPLE_DATA=false, the README's "Putting it online"):
 * what its owner reads before there is a product, what customers are shown until then, that the words it
 * starts with can be changed though they link to products it never had, and the first products.
 */

// The pages are drawn without a browser, so nothing is mounted for a link or a button to move.
// Next's own wait for the request, which there is none of here (the sitemap).
vi.mock('next/server', async (original) => ({ ...(await original<object>()), connection: async () => {} }))
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }) }))

const OWNER = { ADMIN_EMAIL: 'owner@example.in', ADMIN_PASSWORD: 'a-long-first-password-2026', ADMIN_NAME: 'Asha Rao' }
let owner: Browser

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts'], { env: process.env, stdio: 'pipe' })
  await emptyDatabase()
  execFileSync('npx', ['tsx', 'scripts/setup-db.ts'], { env: { ...process.env, VERCEL: '', SEED_SAMPLE_DATA: 'false', ...OWNER }, stdio: 'pipe' })
  await db.update(staff).set({ mustChangePassword: false })
  owner = newBrowser()
  expect(await asBrowser(owner, () => signInStaff(OWNER.ADMIN_EMAIL, OWNER.ADMIN_PASSWORD))).toMatchObject({ ok: true })
}, 120_000)

// Leave the sample data for the next file, as every file expects.
afterAll(() => {
  execFileSync('npx', ['tsx', 'scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
}, 60_000)

type Page = (props: { searchParams: Promise<Record<string, string>> }) => ReactNode

/** The words of a page, as the owner reads them. */
async function words(page: Page, params: Record<string, string> = {}): Promise<string> {
  return asBrowser(owner, async () => {
    let failed: unknown
    const { prelude } = await prerender(createElement(() => page({ searchParams: Promise.resolve(params) })), { onError: (error) => void (failed ??= error) })
    const html = await new Response(prelude).text()
    if (failed) throw failed
    return html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  })
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const firstProduct = async () => (await openingList())?.find((line) => line.key === 'first-product')
const add = (name: string, category: number) =>
  asBrowser(owner, () => createProductAction(null, form({ name, slug: name.toLowerCase().replaceAll(' ', '-'), categoryId: String(category), price: '', salePrice: '' })))
const styleCode = async (slug: string) => (await db.select({ details: products.details }).from(products).where(eq(products.slug, slug)))[0]!.details.styleCode

describe('before the first product', () => {
  it('the office says what to add, and calls nothing a filter’s doing until something is filtered', async () => {
    const list = await words(ProductsPage)
    expect(list).toContain('No products yet. Add your first product')
    expect(list).not.toContain('match these filters')
    expect(await words(ProductsPage, { q: 'linen' })).toContain('No products match these filters. Clear filters')

    const stock = await words(StockPage)
    expect(stock).toContain('No sizes yet. The sizes of each product in the shop are listed here.')
    expect(await words(StockPage, { q: 'linen' })).toContain('No sizes match these filters. Clear filters')

    const adding = await words(NewProductPage as Page)
    expect(adding).toContain('Add a category first')
    expect(adding).toContain('Add category')
    expect(adding).not.toContain('Save draft')
    expect(await firstProduct()).toMatchObject({ title: 'First product', state: 'Not added', done: false })
  })

  it('search offers customers no list of categories without one in it', async () => {
    for (const params of [{}, { q: 'linen' }] as Record<string, string>[]) {
      const page = await words(SearchPage as Page, params)
      expect(page).toContain('Need help finding an item?')
      expect(page).not.toContain('Shop by category')
    }
  })

  it('the Fabrics page says there are none, introduces nothing and leads on; no search engine is sent to it', async () => {
    const { intro, closing } = await getDocument('fabrics.index')
    const page = await words(FabricsPage as Page)
    expect(page).toContain('No fabrics available There are currently no fabrics available. Please check back soon, or explore our collections.')
    expect(page).toContain((await shopLink('men')).label)
    for (const said of [intro, plainText(closing!)]) expect(page).not.toContain(said)
    expect(await fabricsMetadata()).toMatchObject({ robots: { index: false } })
    const urls = (await sitemap()).map((entry) => new URL(entry.url).pathname)
    expect(urls).toEqual(expect.arrayContaining(['/', '/journal', '/help/delivery']))
    expect(urls.filter((path) => /^\/(fabrics|men)/.test(path))).toEqual([])
  })
})

describe('the words it starts with', () => {
  const actor = async () => (await db.select({ id: staff.id, role: staff.role }).from(staff))[0]!

  it('can each be published as they are, whatever they link to that is not in the shop', async () => {
    expect(await publishEverything(await actor())).toEqual([])
  })

  it('take the owner’s changes: the home page, a collection’s introduction and the journal’s author', async () => {
    const home = await readDocument('home.men')
    expect(await saveDocument(await actor(), 'home.men', { ...home.value, intro: 'Khadi shirts, woven by hand.' }, home.info.version, { publish: true })).toMatchObject({
      ok: true,
      message: 'Home page published.',
      notes: [{ path: 'categoryFeature.slug', message: 'The linen shirt is not in the catalogue, so the newest product in the first category is shown. Choose another product.' }],
    })
    const words = await readDocument('collections')
    expect(await saveDocument(await actor(), 'collections', { ...words.value, introductions: { ...words.value.introductions, 'men/new-in': 'New khadi shirts.' } }, words.info.version, { publish: true })).toMatchObject({ ok: true })

    const signed = async () => (await openingList())?.find((line) => line.key === 'journal-author')
    expect(await signed()).toMatchObject({ done: false })
    for (const { id } of await listOfficeStories()) {
      const story = (await readStory(id))!
      expect(story.value.author).toBe(STARTING_AUTHOR)
      expect(await saveStory(await actor(), id, { ...story.value, author: 'Asha Rao' }, story.info.version, { publish: true })).toMatchObject({ ok: true, message: 'Story published.' })
    }
    expect(await signed()).toMatchObject({ done: true })
  })

  it('tell the second of two people who saved first, not that a link they never touched is wrong', async () => {
    const first = await actor()
    // The menus: the first person removes a link to a category the shop does not have, the second changes a word.
    const menus = await readDocument('settings.menus')
    const opened = menus.info.version
    const nav = menus.value.nav.men.filter((link) => link.href !== '/men/cuban-collar-shirts')
    expect(nav.length).toBe(menus.value.nav.men.length - 1)
    const without = { ...menus.value, nav: { ...menus.value.nav, men: nav } }
    expect(await saveDocument(first, 'settings.menus', without, opened, { publish: true })).toMatchObject({ ok: true })
    const saidFirst = { ok: false, conflict: true, message: expect.stringMatching(/^You saved this at .+ Open the latest version to see your changes\.$/) }
    expect(await saveDocument(first, 'settings.menus', { ...menus.value, popularSearches: ['khadi'] }, opened, { publish: true })).toMatchObject(saidFirst)

    // A story: the first person takes a product out that the shop does not have.
    const [row] = await listOfficeStories()
    const story = (await readStory(row!.id))!
    expect(story.value.productSlugs.length).toBeGreaterThan(0)
    const before = new Date()
    expect(await saveStory(first, row!.id, { ...story.value, productSlugs: [] }, story.info.version, { publish: true })).toMatchObject({ ok: true })
    expect(await saveStory(first, row!.id, { ...story.value, title: 'Khadi in summer' }, story.info.version, { publish: true })).toMatchObject(saidFirst)
    expect(await publishStory(first, row!.id, story.info.version)).toMatchObject(saidFirst)
    // Its line names the latest publication, not the day it was first in the journal.
    const { info } = (await readStory(row!.id))!
    expect(info.publishedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime())
    expect(info.publishedBy).toBe('Asha Rao')
  })

  it('still refuse a link typed wrong, and show the others as links without a page', async () => {
    const { document, context } = await loadDocumentEditor('settings.menus')
    const menus = document.value
    const typed = { ...menus, menuLinks: [...menus.menuLinks, { label: 'Kurtas', href: '/men/kurtas' }] }
    expect(await saveDocument(await actor(), 'settings.menus', typed, document.info.version, { publish: true })).toMatchObject({
      ok: false,
      fieldErrors: { [`menuLinks.${menus.menuLinks.length}.href`]: 'There is no page at /men/kurtas. Check the address, or choose a page from the list.' },
    })
    expect(context.linkChoices.filter((choice) => choice.off === 'missing').map((choice) => choice.href)).toContain('/men/linen-shirts')
  })
})

describe('a category added under the name of a starting one', () => {
  it('shows the owner’s description, not the introduction it would have started with, and what its items are called', async () => {
    const introduction = async (slug: string) => {
      const { published } = await readDocument('collections')
      const [row] = await db.select({ description: categories.description }).from(categories).where(eq(categories.slug, slug))
      return { own: published.introductions[`men/${slug}`], shown: collectionIntroduction('men', slug, row!.description, published) }
    }
    expect((await readDocument('collections')).published.introductions['men/denim-shirts']).toBeTruthy()
    const added = await asBrowser(owner, () => addCategoryAction(null, form({ name: 'Denim shirts', slug: 'denim-shirts', description: 'Hand-spun denim from Karur.', itemName: 'overshirt', shown: 'on' })))
    expect(added).toMatchObject({ ok: true, message: 'Denim shirts added. Its page is now visible at /men/denim-shirts.' })
    expect(await introduction('denim-shirts')).toEqual({ own: undefined, shown: 'Hand-spun denim from Karur.' })
    expect((await db.select({ itemName: categories.itemName }).from(categories).where(eq(categories.slug, 'denim-shirts')))[0]).toEqual({ itemName: 'Overshirt' })
    // The introductions of the others stay.
    expect((await readDocument('collections')).published.introductions['men/linen-shirts']).toBeTruthy()
    await db.delete(categories).where(eq(categories.slug, 'denim-shirts'))
  })
})

describe('the first products', () => {
  it('are numbered from 1 in their style codes, and leave the list once customers can buy one', async () => {
    const added = await asBrowser(owner, () => addCategoryAction(null, form({ name: 'Khadi shirts', slug: 'khadi-shirts', description: '', addToMenu: 'on' })))
    if (!added.ok) throw new Error(added.message)
    expect(added.message).toMatch(/menu/)
    expect((await readDocument('settings.menus')).published.nav.men.map((link) => link.label)).toContain('Khadi shirts')
    expect(await words(NewProductPage as Page)).toContain('Save draft')

    expect(await add('The Oxford Shirt', added.id!)).toMatchObject({ ok: true })
    expect(await add('The Linen Shirt', added.id!)).toMatchObject({ ok: true })
    expect(await styleCode('the-oxford-shirt')).toBe('OS-1')
    expect(await styleCode('the-linen-shirt')).toBe('LS-2')
    const [actor] = await db.select({ id: staff.id, role: staff.role }).from(staff)
    expect(await duplicateProduct(actor!, 'the-oxford-shirt', { name: 'The Oxford Shirt', slug: 'the-oxford-shirt-2', styleCode: '', photographs: false })).toMatchObject({ ok: true })
    expect(await styleCode('the-oxford-shirt-2')).toBe('OS-3')

    // Drafts are not in the shop, nor is a published product while its category is hidden.
    expect(await firstProduct()).toMatchObject({ state: 'Not published', done: false })
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-oxford-shirt'))
    await db.update(categories).set({ hidden: true })
    expect(await firstProduct()).toMatchObject({ state: 'Hidden', href: '/admin/categories', done: false })
    await db.update(categories).set({ hidden: false })
    expect(await firstProduct()).toBeUndefined()
    expect(await words(SearchPage as Page)).toContain('Shop by category')
  })
})

describe('the journal once every story is unpublished', () => {
  it('says there are none, introduces nothing and leads on; no search engine is sent to it until a story is back', async () => {
    const journalPath = async () => (await sitemap()).map((entry) => new URL(entry.url).pathname).filter((path) => path.startsWith('/journal'))
    const [actor] = await db.select({ id: staff.id, role: staff.role }).from(staff)
    const rows = await listOfficeStories()
    expect(await words(JournalPage as Page)).not.toContain('No stories available')
    expect(await journalPath()).toHaveLength(rows.length + 1)
    for (const { id } of rows) expect(await unpublishStory(actor!, id, (await readStory(id))!.info.version)).toMatchObject({ ok: true })

    const { title, intro } = await getDocument('journal.index')
    const page = await words(JournalPage as Page)
    expect(page).toContain(`${title} No stories available There are currently no stories in the journal. Please check back soon, or explore our collections. ${(await shopLink('men')).label}`)
    expect(page).not.toContain(intro)
    expect(await journalMetadata()).toMatchObject({ robots: { index: false } })
    expect(await journalPath()).toEqual([])

    const { id } = rows[0]!
    expect(await publishStory(actor!, id, (await readStory(id))!.info.version)).toMatchObject({ ok: true })
    expect(await words(JournalPage as Page)).toContain(intro)
    expect((await journalMetadata()).robots).toBeUndefined()
    expect(await journalPath()).toHaveLength(2)
  })
})
