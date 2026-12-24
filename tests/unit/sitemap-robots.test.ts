import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const categories = {
  women: [],
  men: [
    { slug: 'oxford-shirts', name: 'Oxford shirts', count: 5 },
    { slug: 'linen-shirts', name: 'Linen shirts', count: 2 },
    { slug: 'formal-shirts', name: 'Formal shirts', count: 0 },
  ],
}

const catalog = vi.hoisted(() => ({
  getCategories: vi.fn(),
  getProductSlugs: vi.fn(async () => ['the-oxford-shirt', 'the-linen-shirt']),
  // The fabrics shown (getFabrics leaves out a hidden one, and every one while their section is hidden).
  getFabrics: vi.fn(async () => [{ slug: 'oxford-cotton' }, { slug: 'cotton-linen' }]),
}))
// Next's own wait for the request, which there is none of here.
const { connection } = vi.hoisted(() => ({ connection: vi.fn(async () => {}) }))
vi.mock('next/server', () => ({ connection }))
vi.mock('@/server/catalog', () => catalog)
// New in and Sale shown, All products off until the owner shows it (src/server/standing-collections.ts).
vi.mock('@/server/standing-collections', () => ({
  getStandingCollections: async () => [
    { slug: 'new-in', name: 'New in', hidden: false, ownOrder: false },
    { slug: 'sale', name: 'Sale', hidden: false, ownOrder: false },
    { slug: 'all', name: 'All products', hidden: true, ownOrder: false },
  ],
}))

// The written pages and stories as published (src/server/site): the starting content.
const site = vi.hoisted(() => ({ listPages: vi.fn(), listStories: vi.fn(), getSettings: vi.fn(), getDocument: vi.fn(async () => ({ shown: true })) }))
vi.mock('@/server/site', () => site)
// What New in and Sale hold.
const listing = vi.hoisted(() => ({ getListingItems: vi.fn<(side: string, kind: string, slug: string) => Promise<{ id: number }[]>>(async () => [{ id: 1 }]) }))
vi.mock('@/server/listing', () => listing)

// Men only, the shop's state (STITCHFORD.md §3), never changed (src/server/site/sides.ts reads the database).
const sides = vi.hoisted(() => ({
  getShopScope: vi.fn(async () => ({ state: 'men', open: ['men'], only: 'men', closed: 'women' })),
  getSidesChanges: vi.fn(async () => ({ changedAt: null, turnedOnAt: { women: null, men: null } })),
}))
vi.mock('@/server/site/sides', () => sides)

import robots from '@/app/robots'
import sitemap from '@/app/sitemap'
import { contentPages, journalStories } from '@/content'
import { startingSettings } from '@/lib/site/starting-settings'

beforeEach(() => {
  vi.stubEnv('SITE_URL', 'https://www.stitchford.com')
  catalog.getCategories.mockImplementation(async (side: 'women' | 'men') => categories[side])
  site.listPages.mockImplementation(async () => contentPages)
  site.listStories.mockImplementation(async () => journalStories)
  // The menus as edited in the office: the starting ones (New in and Sale come from them).
  site.getSettings.mockImplementation(async () => startingSettings)
  site.getDocument.mockImplementation(async () => ({ shown: true }))
})
afterEach(() => vi.unstubAllEnvs())

const BASE = 'https://www.stitchford.com'

describe('sitemap', () => {
  it('leaves out Sale while nothing is on sale, the Fabrics page while no fabric is shown, and any filtered view', async () => {
    listing.getListingItems.mockImplementation(async (_side, _kind, slug) => (slug === 'sale' ? [] : [{ id: 1 }]))
    catalog.getFabrics.mockResolvedValueOnce([])
    const urls = (await sitemap()).map((e) => e.url)
    expect(urls).toContain(`${BASE}/men/new-in`)
    expect(urls).not.toContain(`${BASE}/men/sale`)
    expect(urls.some((url) => url.includes('/fabrics'))).toBe(false)
    listing.getListingItems.mockImplementation(async () => [{ id: 1 }])

    // The menu stands in for categories that cannot be read: its links to filtered views do not.
    catalog.getCategories.mockRejectedValue(new Error('no database'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { menus } = startingSettings
    site.getSettings.mockResolvedValue({ ...startingSettings, menus: { ...menus, nav: { ...menus.nav, men: [...menus.nav.men, { label: 'White linen', href: '/men/linen-shirts?colour=white' }] } } })
    expect((await sitemap()).filter((e) => e.url.includes('?'))).toEqual([])
    vi.mocked(console.error).mockRestore()
  })

  it('lists the shop, products, fabrics, journal and written pages with absolute URLs', async () => {
    const entries = await sitemap()
    const urls = entries.map((e) => e.url)
    // The home page is the bare address; /men answers 308 to it, and /women is an unknown address.
    for (const path of ['/', '/men/new-in', '/men/sale', '/fabrics', '/journal']) {
      expect(urls).toContain(`${BASE}${path}`)
    }
    expect(urls).not.toContain(`${BASE}/men`)
    expect(urls.some((u) => u.startsWith(`${BASE}/women`))).toBe(false)
    expect(urls).toContain(`${BASE}/men/oxford-shirts`)
    expect(urls).toContain(`${BASE}/men/linen-shirts`)
    expect(urls).toContain(`${BASE}/products/the-oxford-shirt`)
    expect(urls).toContain(`${BASE}/products/the-linen-shirt`)
    // Each fabric's page (STITCHFORD.md §4.3) as well as the list of them.
    expect(urls).toContain(`${BASE}/fabrics/oxford-cotton`)
    expect(urls).toContain(`${BASE}/fabrics/cotton-linen`)
    for (const page of contentPages) expect(urls).toContain(`${BASE}${page.href}`)
    for (const story of journalStories) expect(urls).toContain(`${BASE}${story.href}`)
    expect(urls.every((u) => u.startsWith(`${BASE}/`))).toBe(true)
  })
  it('leaves out empty categories, private pages and duplicates', async () => {
    const urls = (await sitemap()).map((e) => e.url)
    expect(urls).not.toContain(`${BASE}/men/formal-shirts`)
    expect(urls.some((u) => /\/(account|bag|checkout|pay|search|styleguide|api)(\/|$)/.test(u))).toBe(false)
    expect(new Set(urls).size).toBe(urls.length)
  })
  it('leaves the journal out while the owner hides it', async () => {
    site.getDocument.mockImplementation(async () => ({ shown: false }))
    site.listStories.mockImplementation(async () => [])
    expect((await sitemap()).filter((entry) => entry.url.includes('/journal'))).toEqual([])
  })

  it('leaves the journal’s page out while no story is published: it has nothing to find yet', async () => {
    site.listStories.mockResolvedValueOnce([])
    const urls = (await sitemap()).map((entry) => entry.url)
    expect(urls.filter((url) => url.includes('/journal'))).toEqual([])
    expect(urls).toContain(`${BASE}/fabrics`)
  })

  it('falls back to the navigation when the categories cannot be read', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    catalog.getCategories.mockImplementation(async () => {
      throw new Error('database unavailable')
    })
    const urls = (await sitemap()).map((e) => e.url)
    // Every shirt type in the menu, empty or not, and New in and Sale.
    for (const path of ['/men/oxford-shirts', '/men/formal-shirts', '/men/denim-shirts', '/men/new-in', '/men/sale']) expect(urls).toContain(`${BASE}${path}`)
    expect(quiet).toHaveBeenCalledOnce()
    quiet.mockRestore()
  })
  it('dates journal stories and legal pages', async () => {
    const entries = await sitemap()
    const story = journalStories[0]!
    expect(entries.find((e) => e.url === `${BASE}${story.href}`)?.lastModified).toBe(story.date)
    const dated = contentPages.find((p) => p.updated)
    if (dated) expect(entries.find((e) => e.url === `${BASE}${dated.href}`)?.lastModified).toBe(dated.updated)
  })
})

describe('robots', () => {
  it('keeps private and transactional pages out of crawling and points at the sitemap', async () => {
    const r = await robots()
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules
    expect(rule.userAgent).toBe('*')
    expect(rule.allow).toBe('/')
    for (const path of ['/account', '/checkout', '/bag', '/pay', '/api/', '/styleguide']) expect(rule.disallow).toContain(path)
    expect(r.sitemap).toBe(`${BASE}/sitemap.xml`)
  })
  it('gives the address the running shop has, like the sitemap', async () => {
    connection.mockClear()
    vi.stubEnv('SITE_URL', 'https://shop.example.com')
    expect((await robots()).sitemap).toBe('https://shop.example.com/sitemap.xml')
    expect((await sitemap())[0]!.url.startsWith('https://shop.example.com/')).toBe(true)
    // Both wait for the request: without it Next would answer with what the build wrote.
    expect(connection).toHaveBeenCalledTimes(2)
  })
})
