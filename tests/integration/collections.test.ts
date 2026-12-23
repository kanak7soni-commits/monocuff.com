import { execFileSync } from 'node:child_process'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { salesSeen } from './sale-form'
import { asBrowser, newBrowser, type Browser } from './setup'
import { moveProductAction, renameCollectionAction, restoreAutomaticOrderAction, setCollectionHiddenAction } from '@/app/actions/admin/site/collections'
import { addCategoryAction, addCategoryLinkAction, setCategoryHiddenAction } from '@/app/actions/admin/site/categories'
import { setSaleAction } from '@/app/actions/admin/bulk'
import { setStatusAction } from '@/app/actions/admin/products'
import sitemap from '@/app/sitemap'
import { collectionTitle } from '@/content/collections'
import type { AdminResult } from '@/lib/admin-result'
import { EMPTY_QUERY } from '@/lib/listing'
import { MEN_ONLY, withHidden } from '@/lib/sides'
import { menusWithout } from '@/lib/site/catalogue'
import type { SiteNavItem } from '@/lib/site/settings'
import { signInStaff } from '@/server/admin/auth'
import { duplicateProduct } from '@/server/admin/products'
import type { StaffRole } from '@/server/admin/permissions'
import { collectionOrder, listStandingCollections } from '@/server/admin/site/collections'
import { discardDocumentDraft, readDocument, saveDocument } from '@/server/admin/site/documents'
import { addMenuLink, changeMenus, linksSentence, menuLinksTo } from '@/server/admin/site/menu-links'
import { listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, collections, products, rateLimitHits, staff, staffActions } from '@/server/db/schema'
import { getCollection, getListingPage } from '@/server/listing'
import { readCollectionSlugs } from '@/server/listing-paths'
import { getDocument, getSettings } from '@/server/site'
import { homePicks } from '@/server/site/home'
import { shownAddresses } from '@/server/site/shown'
import { shopLink } from '@/server/standing-collections'

/*
 * The collections as the owner sets them (Site, Collections; Catalogue, Categories), against a real
 * database: the order of each collection's products (moved first, up and down; a new product first;
 * New in and Sale automatic until they are ordered), and New in, Sale and All products renamed,
 * shown and hidden everywhere.
 */

const cache = vi.hoisted(() => ({ tags: [] as unknown[][] }))
// Next's own wait for the request, which there is none of here (the sitemap).
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag: () => {},
  revalidateTag: (...args: unknown[]) => void cache.tags.push(args),
  refresh: () => {},
  io: async () => {},
}))

const EMAIL = { owner: 'priya@stitchford.com', assistant: 'neha@stitchford.com' } as const
const office: Partial<Record<StaffRole, Browser>> = {}

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'assistant'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], 'stitchford-office-2026'))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 180_000)

beforeEach(() => {
  cache.tags = []
})

function act<T>(action: (previous: null, form: FormData) => Promise<T>, fields: Record<string, string>, role: 'owner' | 'assistant' = 'owner'): Promise<T> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return asBrowser(office[role]!, () => action(null, form))
}

const move = (slug: string, product: string, direction: string) => act(moveProductAction, { slug, product, direction })
const order = async (slug: string) => (await collectionOrder(slug)).slugs
/** The products as customers see the collection. */
async function onShop(slug: string) {
  const collection = await getCollection('men', slug)
  return collection && (await getListingPage(collection, EMPTY_QUERY)).matches.map((item) => item.slug)
}
const show = (slug: string, hidden: boolean) => act(setCollectionHiddenAction, { slug, hidden: String(hidden) })
const owner = async () => (await db.select({ id: staff.id, role: staff.role, name: staff.name }).from(staff).where(eq(staff.email, EMAIL.owner)))[0]!

describe('the order of a collection’s products', () => {
  it('moves a product first, up and down, for its category and everywhere the shop follows its order', async () => {
    const start = await order('oxford-shirts')
    expect(start.length).toBeGreaterThan(1)
    expect(await onShop('oxford-shirts')).toEqual(start)
    const others = await db.select({ slug: products.slug, sort: products.sort }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(sql`${categories.slug} <> 'oxford-shirts'`).orderBy(asc(products.sort))

    const last = start.at(-1)!
    expect(await move('oxford-shirts', last, 'first')).toMatchObject({ ok: true, message: expect.stringMatching(`moved to position 1 of ${start.length}.`) })
    expect(await onShop('oxford-shirts')).toEqual([last, ...start.slice(0, -1)])
    // The menu's picture for the category is its first product.
    expect((await listProducts({ side: 'men', category: 'oxford-shirts', limit: 1 }))[0]!.slug).toBe(last)
    expect(cache.tags).toContainEqual(['catalog', { expire: 0 }])

    expect(await move('oxford-shirts', last, 'down')).toMatchObject({ ok: true })
    expect((await order('oxford-shirts')).indexOf(last)).toBe(1)
    expect(await move('oxford-shirts', last, 'up')).toMatchObject({ ok: true })
    expect(await move('oxford-shirts', last, 'up')).toMatchObject({ ok: true, message: expect.stringContaining('already first') })
    // Every other category keeps its own order.
    expect((await db.select({ slug: products.slug, sort: products.sort }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(sql`${categories.slug} <> 'oxford-shirts'`).orderBy(asc(products.sort))).map((p) => p.slug)).toEqual(others.map((p) => p.slug))
    expect(await db.select().from(staffActions).where(eq(staffActions.action, 'category.products_reordered'))).toHaveLength(3)
  })

  it('moves a product straight to a position, counted from 1 and held within the list', async () => {
    const start = await order('all')
    const to = (product: string, position: string) => act(moveProductAction, { slug: 'all', product, direction: 'to', position })
    expect(await to(start[8]!, '3')).toMatchObject({ ok: true, message: expect.stringContaining(`moved to position 3 of ${start.length}.`) })
    expect(await order('all')).toEqual([...start.slice(0, 2), start[8], ...start.slice(2, 8), ...start.slice(9)])
    expect(await to(start[8]!, '3')).toMatchObject({ ok: true, message: expect.stringContaining(`is already in position 3 of ${start.length}.`) })
    expect(await to(start[8]!, '9')).toMatchObject({ ok: true })
    expect(await order('all')).toEqual(start)
    // Others left the collection since the page was opened: the last position there is.
    expect(await to(start[0]!, '500')).toMatchObject({ ok: true, message: expect.stringContaining(`moved to position ${start.length} of ${start.length}.`) })
    expect(await to(start[0]!, '1')).toMatchObject({ ok: true })
    for (const position of ['0', '-1', '1.5', 'first', '']) expect(await to(start[1]!, position)).toMatchObject({ ok: false })
    expect(await order('all')).toEqual(start)
  })

  it('refuses a product of another collection, and anyone who may not change the shop', async () => {
    expect(await move('oxford-shirts', 'the-linen-shirt', 'first')).toMatchObject({ ok: false })
    expect(await act(moveProductAction, { slug: 'oxford-shirts', product: 'the-oxford-shirt', direction: 'first' }, 'assistant')).toMatchObject({ ok: false })
  })

  it('puts a new product first, in the shop’s order', async () => {
    const copy = await duplicateProduct(await owner(), 'the-oxford-shirt', { name: 'The Copied Shirt', slug: 'the-copied-shirt', styleCode: '', photographs: false })
    expect(copy).toMatchObject({ ok: true })
    const [first] = await db.select({ slug: products.slug }).from(products).orderBy(asc(products.sort)).limit(1)
    expect(first!.slug).toBe('the-copied-shirt')
    await db.delete(products).where(eq(products.slug, 'the-copied-shirt'))
  })

  it('keeps New in newest first until it is ordered, puts later arrivals first, and returns to the automatic order', async () => {
    const automatic = await order('new-in')
    expect(automatic.length).toBeGreaterThan(2)
    const shopOrder = await db.select({ slug: products.slug }).from(products).orderBy(asc(products.sort), asc(products.id))
    expect(await move('new-in', automatic[2]!, 'first')).toMatchObject({ ok: true })
    const own = [automatic[2]!, automatic[0]!, automatic[1]!, ...automatic.slice(3)]
    expect(await onShop('new-in')).toEqual(own)
    expect((await getCollection('men', 'new-in'))!.ownOrder).toBe(true)
    // Its own order leaves the shop's alone.
    expect(await db.select({ slug: products.slug }).from(products).orderBy(asc(products.sort), asc(products.id))).toEqual(shopOrder)

    const [arrival] = await db.select({ slug: products.slug }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(and(eq(products.isNew, false), eq(products.status, 'active'), eq(categories.hidden, false))).limit(1)
    await db.update(products).set({ isNew: true }).where(eq(products.slug, arrival!.slug))
    expect(await order('new-in')).toEqual([arrival!.slug, ...own])
    await db.update(products).set({ isNew: false }).where(eq(products.slug, arrival!.slug))

    expect(await act(restoreAutomaticOrderAction, { slug: 'new-in' })).toMatchObject({ ok: true })
    expect(await onShop('new-in')).toEqual(automatic)
  })

  describe('while some of them are not shown', () => {
    const TEES = ['the-crew-neck-t-shirt', 'the-heavyweight-t-shirt', 'the-striped-t-shirt']
    const showTees = async (shown: boolean) => {
      const [{ id } = { id: 0 }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 't-shirts'))
      expect(await act(setCategoryHiddenAction, { id: String(id), hidden: String(!shown) })).toMatchObject({ ok: true })
    }
    const shirtsOf = (slugs: readonly string[]) => slugs.filter((slug) => !TEES.includes(slug))
    /** Puts New in or Sale in this order. */
    const arrange = async (slug: string, products: readonly string[]) => {
      for (const product of [...products].reverse()) expect(await move(slug, product, 'first')).toMatchObject({ ok: true })
      expect(await onShop(slug)).toEqual(products)
    }

    it('puts products shown for the first time first, whatever was moved before', async () => {
      const [first, second] = await order('new-in')
      expect(await move('new-in', second!, 'up')).toMatchObject({ ok: true })
      await showTees(true)
      expect((await onShop('new-in'))!.slice(0, 5)).toEqual([...TEES, second, first])
    })

    it('keeps the places of a hidden category’s products in New in, which come back to them', async () => {
      const [a, b, c, ...rest] = shirtsOf(await order('new-in'))
      const own = [a!, b!, ...TEES, c!, ...rest]
      await arrange('new-in', own)
      await showTees(false)
      expect(await onShop('new-in')).toEqual([a, b, c, ...rest])
      expect(await move('new-in', c!, 'up')).toMatchObject({ ok: true, message: expect.stringMatching(`moved to position 2 of ${own.length - TEES.length}.`) })
      expect(await move('new-in', a!, 'down')).toMatchObject({ ok: true })
      expect(await onShop('new-in')).toEqual([c, a, b, ...rest])
      await showTees(true)
      expect(await onShop('new-in')).toEqual([c, a, ...TEES, b, ...rest])
    })

    it('keeps the place of an unpublished product, and lets go of one taken out of New in', async () => {
      const own = await order('new-in')
      const [a, b, c, ...rest] = own
      const status = (product: string, to: string) => act(setStatusAction, { product, status: to })
      expect(await status(b!, 'draft')).toMatchObject({ ok: true })
      expect(await move('new-in', c!, 'first')).toMatchObject({ ok: true })
      expect(await status(b!, 'active')).toMatchObject({ ok: true })
      expect(await onShop('new-in')).toEqual([c, b, a, ...rest])

      // Taken out and put in again it is a later arrival, which starts first.
      await db.update(products).set({ isNew: false }).where(eq(products.slug, a!))
      expect(await move('new-in', b!, 'first')).toMatchObject({ ok: true })
      await db.update(products).set({ isNew: true }).where(eq(products.slug, a!))
      expect(await onShop('new-in')).toEqual([a, b, c, ...rest])
    })

    it('keeps the place they had in the automatic order when the first product is moved', async () => {
      expect(await act(restoreAutomaticOrderAction, { slug: 'new-in' })).toMatchObject({ ok: true })
      // Shown again last, the T-shirts are the newest: one shirt arrives after them.
      const shirts = shirtsOf(await order('new-in'))
      expect(await order('new-in')).toEqual([...TEES, ...shirts])
      await db.execute(sql`update product_prices set starts_at = now() where id = (select min(id) from product_prices where product_id = (select id from products where slug = ${shirts[0]!}))`)
      expect(await order('new-in')).toEqual([shirts[0], ...TEES, ...shirts.slice(1)])
      await showTees(false)
      expect(await move('new-in', shirts[1]!, 'first')).toMatchObject({ ok: true })
      await showTees(true)
      expect(await onShop('new-in')).toEqual([shirts[1], ...TEES, shirts[0], ...shirts.slice(2)])
      expect(await act(restoreAutomaticOrderAction, { slug: 'new-in' })).toMatchObject({ ok: true })
    })

    it('keeps them in Sale too', async () => {
      const reduced = ['the-oxford-shirt', 'the-linen-shirt', TEES[0]!]
      expect(await act(setSaleAction, { products: reduced.join(','), kind: 'percent', percent: '20', seen: await salesSeen(reduced) })).toMatchObject({ ok: true })
      const [a, b, ...rest] = shirtsOf(await order('sale'))
      const own = [a!, TEES[0]!, b!, ...rest]
      await arrange('sale', own)
      await showTees(false)
      expect(await move('sale', b!, 'first')).toMatchObject({ ok: true })
      await showTees(true)
      expect(await onShop('sale')).toEqual([b, TEES[0], a, ...rest])
      await showTees(false)
    })
  })
})

describe('New in, Sale and All products', () => {
  const nav = async () => (await getSettings()).menus.nav.men.map((link) => link.label)

  it('starts with New in and Sale on the shop and All products off it', async () => {
    expect((await listStandingCollections()).map(({ slug, name, hidden }) => ({ slug, name, hidden }))).toEqual([
      { slug: 'new-in', name: 'New in', hidden: false },
      { slug: 'sale', name: 'Sale', hidden: false },
      { slug: 'all', name: 'All products', hidden: true },
    ])
    expect(await getCollection('men', 'all')).toBeNull()
    expect((await readCollectionSlugs()).men).not.toContain('all')
  })

  it('renames New in with the menu links that read its old name', async () => {
    const version = (await listStandingCollections())[0]!.version
    expect(await act(renameCollectionAction, { slug: 'new-in', name: '', version: String(version) })).toMatchObject({ ok: false, fieldErrors: { name: expect.any(String) } })
    const saved = await act(renameCollectionAction, { slug: 'new-in', name: 'Just arrived', version: String(version) })
    expect(saved).toMatchObject({ ok: true, message: 'Just arrived saved. Links named “New in” were also renamed in Menus and footer.' })
    expect(await getCollection('men', 'new-in')).toMatchObject({ kind: 'new-in', name: 'Just arrived' })
    expect(collectionTitle((await getCollection('men', 'new-in'))!)).toBe('Men’s just arrived')
    expect(await nav()).toContain('Just arrived')
    expect(await nav()).not.toContain('New in')
    // A form opened before this change is refused.
    expect(await act(renameCollectionAction, { slug: 'new-in', name: 'New in', version: String(version) })).toMatchObject({ ok: false, conflict: true } as Partial<AdminResult>)
    expect(await act(renameCollectionAction, { slug: 'new-in', name: 'New in', version: String((saved as { version: number }).version) })).toMatchObject({ ok: true })
  })

  it('takes a hidden New in off everywhere, and brings it back', async () => {
    const home = await getDocument('home.men')
    expect((await homePicks('men', home, MEN_ONLY)).newIn.length).toBeGreaterThan(0)
    expect(await show('new-in', true)).toMatchObject({ ok: true })
    expect(await getCollection('men', 'new-in')).toBeNull()
    // The office previews it all the same.
    expect(await getCollection('men', 'new-in', withHidden(MEN_ONLY))).toMatchObject({ kind: 'new-in', hidden: true })
    expect((await readCollectionSlugs()).men).not.toContain('new-in')
    const { menus } = await getSettings()
    const links = [...menus.nav.men, ...menus.menuLinks, ...menus.footer.columns.flatMap((column) => column.links)]
    expect(links.filter((link) => link.href.includes('/men/new-in'))).toEqual([])
    expect((await sitemap()).filter((entry) => entry.url.endsWith('/men/new-in'))).toEqual([])
    expect((await shownAddresses()).collections!.has('/men/new-in')).toBe(false)
    const picks = await homePicks('men', { ...home, primary: { label: 'Shop new arrivals', href: '/men/new-in' } }, MEN_ONLY)
    expect(picks.newIn).toEqual([])
    expect(picks.primary).toMatchObject({ standIn: true, label: 'Shop Oxford shirts', href: '/men/oxford-shirts' })
    // The products stay, in their categories.
    expect((await onShop('oxford-shirts'))!.length).toBeGreaterThan(0)
    expect(await show('new-in', true)).toMatchObject({ ok: true, message: 'New in is already hidden.' })

    expect(await show('new-in', false)).toMatchObject({ ok: true })
    expect(await nav()).toContain('New in')
    expect(await shopLink('men')).toEqual({ label: 'Shop new arrivals', href: '/men/new-in' })
  })

  it('sends nobody to a New in with no items', async () => {
    const home = { ...(await getDocument('home.men')), primary: { label: 'Shop new arrivals', href: '/men/new-in' }, secondary: { label: 'See what is new', href: '/men/new-in' }, secondaryOneSide: undefined }
    const picked = await db.select({ id: products.id }).from(products).where(eq(products.isNew, true))
    expect(await homePicks('men', home, MEN_ONLY)).toMatchObject({ primary: { ...home.primary, standIn: false }, secondary: home.secondary })
    await db.update(products).set({ isNew: false })
    try {
      const oxford = { label: 'Shop Oxford shirts', href: '/men/oxford-shirts' }
      expect(await shopLink('men')).toEqual(oxford)
      expect(await homePicks('men', home, MEN_ONLY)).toMatchObject({ newIn: [], primary: { ...oxford, standIn: true }, secondary: null })
      await show('all', false)
      expect(await shopLink('men')).toEqual({ label: 'Shop all products', href: '/men/all' })
    } finally {
      await show('all', true)
      await db.update(products).set({ isNew: true }).where(inArray(products.id, picked.map((row) => row.id)))
    }
    expect(await shopLink('men')).toEqual({ label: 'Shop new arrivals', href: '/men/new-in' })
  })

  it('shows All products once the owner turns it on, every category in the shop’s order with a Category filter', async () => {
    expect(await show('all', false)).toMatchObject({ ok: true, message: expect.stringContaining('/men/all') })
    const all = (await getCollection('men', 'all'))!
    expect(collectionTitle(all)).toBe('All products for men')
    const view = await getListingPage(all, EMPTY_QUERY)
    const expected = await db.select({ slug: products.slug }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(and(eq(products.status, 'active'), eq(categories.hidden, false))).orderBy(asc(products.sort), asc(products.id))
    expect(view.matches.map((item) => item.slug)).toEqual(expected.map((p) => p.slug))
    expect(view.facets.categories.map((option) => option.label)).toContain('Linen shirts')
    const linen = await getListingPage(all, { ...EMPTY_QUERY, categories: ['linen-shirts'] })
    expect(linen.total).toBe(view.facets.categories.find((option) => option.value === 'linen-shirts')!.count)
    expect((await sitemap()).some((entry) => entry.url.endsWith('/men/all'))).toBe(true)
    // With New in hidden, an empty bag leads to it.
    await show('new-in', true)
    expect(await shopLink('men')).toEqual({ label: 'Shop all products', href: '/men/all' })
    await show('new-in', false)
    await show('all', true)
    expect(await onShop('all')).toBeNull()
  })

  it('names the links customers find when a collection is shown, and where to add one while no menu links to it', async () => {
    const MISSING = 'It has no menu link of its own yet. To add one, open Site, Menus and footer.'
    const shown = async (slug: string) => {
      await show(slug, true)
      return (await show(slug, false)).message
    }
    const add = async (place: 'menu' | 'footer') => expect(await addMenuLink(await owner(), { label: 'All products', href: '/men/all' }, place)).toEqual({ ok: true, changed: true })
    /** Changes the menu's own links. */
    const menu = async (change: (item: SiteNavItem) => SiteNavItem) =>
      expect(await changeMenus(await owner(), (menus) => ({ ...menus, nav: { ...menus.nav, men: menus.nav.men.map(change) } }))).toEqual({ ok: true, changed: true })

    /** The same on its screen in the office (Site, Collections). */
    const screen = async (waiting = false) => linksSentence(await menuLinksTo('/men/all'), waiting)

    expect(await shown('new-in')).toBe('New in shown in the shop at /men/new-in, with its menu links.')
    expect(await shown('sale')).toBe('Sale shown in the shop at /men/sale, with its menu links.')
    // Nothing leads to All products until the owner adds a link.
    expect(await shown('all')).toBe(`All products shown in the shop at /men/all. ${MISSING}`)
    expect(await menuLinksTo('/men/all')).toEqual({ lists: [], shown: [] })
    expect(await screen()).toEqual({ says: 'It is not linked from the menus.', to: 'To add a link' })
    await add('footer')
    expect(await shown('all')).toBe(`All products shown in the shop at /men/all, with its footer link. ${MISSING}`)
    await add('menu')
    expect(await shown('all')).toBe('All products shown in the shop at /men/all, with its menu links.')
    expect(await menuLinksTo('/men/all')).toEqual({ lists: ['the menu', 'the footer'], shown: ['the menu', 'the footer'] })
    expect(await screen()).toEqual({ says: 'Linked from the menu and the footer.' })
    expect(await screen(true)).toEqual({ says: 'Linked from the menu and the footer once it is shown.' })

    // Customers do not find a link kept hidden (Hide this link), nor one under a link that is off the shop itself.
    await menu((item) => (item.href === '/men/all' ? { ...item, show: 'hidden' } : item))
    expect(await shown('all')).toBe('All products shown in the shop at /men/all, with its footer link. Its menu link is hidden. To show it, open Site, Menus and footer.')
    expect(await menuLinksTo('/men/all')).toEqual({ lists: ['the menu', 'the footer'], shown: ['the footer'] })
    expect(await screen()).toEqual({ says: 'Linked from the footer.' })
    expect(await changeMenus(await owner(), (menus) => ({ ...menus, footer: { ...menus.footer, columns: menus.footer.columns.map((column) => ({ ...column, links: column.links.map((link) => (link.href === '/men/all' ? { ...link, show: 'hidden' } : link)) })) } }))).toMatchObject({ ok: true })
    expect(await screen()).toEqual({ says: 'Its links in the menu and the footer are hidden.', to: 'To show the links' })
    expect(await changeMenus(await owner(), (menus) => menusWithout(menus, '/men/all'))).toMatchObject({ ok: true })
    const photograph = { src: '/images/fabrics/cotton-poplin.jpg', alt: 'White cotton poplin, close up' }
    await menu((item) => (item.href === '/men/sale' ? { ...item, panel: { kind: 'photo', photo: photograph, text: 'Every shirt', link: { label: 'Shop all products', href: '/men/all' } } } : item))
    expect(await shown('all')).toBe('All products shown in the shop at /men/all, with its menu links.')
    await show('sale', true)
    expect(await shown('all')).toBe('All products shown in the shop at /men/all. Its menu link is hidden. To show it, open Site, Menus and footer.')
    expect(await screen()).toEqual({ says: 'Its link in the menu is hidden.', to: 'To show the link' })

    await show('sale', false)
    expect(await changeMenus(await owner(), (menus) => menusWithout(menus, '/men/all'))).toMatchObject({ ok: true })
    await show('all', true)
  })

  it('adds a link to the menus on the shop, and not to a waiting draft of them that has no room for it', async () => {
    const { value: menus, info } = await readDocument('settings.menus')
    const full = Array.from({ length: 12 }, (_, index) => ({ label: `New arrivals ${index + 1}`, href: '/men/new-in' }))
    expect(await saveDocument(await owner(), 'settings.menus', { ...menus, nav: { ...menus.nav, men: full } }, info.version, { publish: false })).toMatchObject({ ok: true })
    expect(await addMenuLink(await owner(), { label: 'All products', href: '/men/all' }, 'menu')).toEqual({ ok: true, changed: true })
    const after = await readDocument('settings.menus')
    expect(after.published.nav.men.map((link) => link.href)).toContain('/men/all')
    expect(after.value.nav.men).toHaveLength(12)
    expect(await discardDocumentDraft(await owner(), 'settings.menus', after.info.version)).toMatchObject({ ok: true })
    expect(await changeMenus(await owner(), (now) => menusWithout(now, '/men/all'))).toMatchObject({ ok: true })
  })

  it('keeps its address: no category may take it, and one that had it first holds it back', async () => {
    const refusal = await act(addCategoryAction, { name: 'Everything', slug: 'all', shown: 'on' })
    expect(refusal).toMatchObject({ ok: false, fieldErrors: { slug: '/men/all is reserved for All products. Choose another web address.' } })
    await db.insert(categories).values({ side: 'men', slug: 'all', name: 'Everything', sort: 99 })
    expect(await getCollection('men', 'all')).toMatchObject({ kind: 'category', name: 'Everything' })
    expect(await show('all', false)).toMatchObject({ ok: false, message: expect.stringContaining('Everything') })
    await db.delete(categories).where(eq(categories.slug, 'all'))
    expect(await db.select().from(collections).where(eq(collections.slug, 'all'))).toHaveLength(1)
  })
})

describe('getting a category ready for the shop', () => {
  it('adds it to the menu and to the footer from its page, once each', async () => {
    const added = await act(addCategoryAction, { name: 'Overshirts', slug: 'overshirts', description: '', shown: 'on' })
    if (!added.ok) throw new Error(added.message)
    const id = String(added.id)
    const links = async () => {
      const { menus } = await getSettings()
      const has = (list: { href: string }[]) => list.filter((link) => link.href === '/men/overshirts').length
      return { menu: has(menus.nav.men), footer: has(menus.footer.columns.flatMap((column) => column.links)) }
    }
    expect(await links()).toEqual({ menu: 0, footer: 0 })
    expect(await act(addCategoryLinkAction, { id, where: 'menu' })).toMatchObject({ ok: true, message: 'Overshirts added to the menu.' })
    expect(await act(addCategoryLinkAction, { id, where: 'footer' })).toMatchObject({ ok: true, message: 'Overshirts added to the footer.' })
    expect(await links()).toEqual({ menu: 1, footer: 1 })
    expect(await act(addCategoryLinkAction, { id, where: 'menu' })).toMatchObject({ ok: true, message: 'Overshirts is already in the menu.' })
    expect(await links()).toEqual({ menu: 1, footer: 1 })
    const actions = await db.select({ action: staffActions.action }).from(staffActions).where(and(eq(staffActions.entity, 'category'), eq(staffActions.entityId, id)))
    expect(actions.map((a) => a.action)).toEqual(expect.arrayContaining(['category.added_to_menu', 'category.added_to_footer']))
    expect(await act(addCategoryLinkAction, { id, where: 'header' })).toMatchObject({ ok: false })
    expect(await act(addCategoryLinkAction, { id, where: 'menu' }, 'assistant')).toMatchObject({ ok: false })
  })
})
