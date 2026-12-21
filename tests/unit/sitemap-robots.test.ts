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
  // The fabrics shown (getFabrics leaves out one hidden with a side).
  getFabrics: vi.fn(async () => [{ slug: 'oxford-cotton' }, { slug: 'cotton-linen' }]),
}))
vi.mock('@/server/catalog', () => catalog)

// The written pages and stories as published (src/server/site): the starting content.
const site = vi.hoisted(() => ({ listPages: vi.fn(), listStories: vi.fn(), getSettings: vi.fn() }))
vi.mock('@/server/site', () => site)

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
})
afterEach(() => vi.unstubAllEnvs())

const BASE = 'https://www.stitchford.com'

describe('sitemap', () => {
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
    // Each cloth's page (STITCHFORD.md §4.3) as well as the list of them.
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
  it('keeps private and transactional pages out of crawling and points at the sitemap', () => {
    const r = robots()
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules
    expect(rule.userAgent).toBe('*')
    expect(rule.allow).toBe('/')
    for (const path of ['/account', '/checkout', '/bag', '/pay', '/api/', '/styleguide']) expect(rule.disallow).toContain(path)
    expect(r.sitemap).toBe(`${BASE}/sitemap.xml`)
  })
})
