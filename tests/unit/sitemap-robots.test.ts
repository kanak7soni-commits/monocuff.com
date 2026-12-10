import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const categories = {
  women: [
    { slug: 'coats-jackets', name: 'Coats & jackets', count: 5 },
    { slug: 'dresses', name: 'Dresses', count: 1 },
    { slug: 'trousers-skirts', name: 'Trousers & skirts', count: 0 },
  ],
  men: [
    { slug: 'coats-jackets', name: 'Coats & jackets', count: 2 },
    { slug: 'tailoring', name: 'Tailoring', count: 0 },
  ],
}

const catalog = vi.hoisted(() => ({
  getCategories: vi.fn(),
  getProductSlugs: vi.fn(async () => ['the-reading-coat', 'the-ink-coat']),
}))
vi.mock('@/server/catalog', () => catalog)

// The written pages and stories as published (src/server/site): the starting content.
const site = vi.hoisted(() => ({ listPages: vi.fn(), listStories: vi.fn(), getSettings: vi.fn() }))
vi.mock('@/server/site', () => site)

// Both sides open, never changed (src/server/site/sides.ts reads the database).
const sides = vi.hoisted(() => ({
  getShopScope: vi.fn(async () => ({ state: 'both', open: ['women', 'men'], only: null, closed: null })),
  getSidesChanges: vi.fn(async () => ({ changedAt: null, turnedOnAt: { women: null, men: null } })),
}))
vi.mock('@/server/site/sides', () => sides)

import robots from '@/app/robots'
import sitemap from '@/app/sitemap'
import { contentPages, journalStories } from '@/content'
import { startingSettings } from '@/lib/site/starting-settings'

beforeEach(() => {
  vi.stubEnv('SITE_URL', 'https://www.monocuff.com')
  catalog.getCategories.mockImplementation(async (side: 'women' | 'men') => categories[side])
  site.listPages.mockImplementation(async () => contentPages)
  site.listStories.mockImplementation(async () => journalStories)
  // The menus as edited in the office: the starting ones (New in and Sale come from them).
  site.getSettings.mockImplementation(async () => startingSettings)
})
afterEach(() => vi.unstubAllEnvs())

const BASE = 'https://www.monocuff.com'

describe('sitemap', () => {
  it('lists the shop, products, fabrics, journal and written pages with absolute URLs', async () => {
    const entries = await sitemap()
    const urls = entries.map((e) => e.url)
    for (const path of ['/women', '/men', '/women/new-in', '/men/new-in', '/women/sale', '/men/sale', '/fabrics', '/journal']) {
      expect(urls).toContain(`${BASE}${path}`)
    }
    expect(urls).toContain(`${BASE}/women/coats-jackets`)
    expect(urls).toContain(`${BASE}/women/dresses`)
    expect(urls).toContain(`${BASE}/men/coats-jackets`)
    expect(urls).toContain(`${BASE}/products/the-ink-coat`)
    expect(urls).toContain(`${BASE}/products/the-reading-coat`)
    for (const page of contentPages) expect(urls).toContain(`${BASE}${page.href}`)
    for (const story of journalStories) expect(urls).toContain(`${BASE}${story.href}`)
    expect(urls.every((u) => u.startsWith(`${BASE}/`))).toBe(true)
  })
  it('leaves out empty categories, private pages and duplicates', async () => {
    const urls = (await sitemap()).map((e) => e.url)
    expect(urls).not.toContain(`${BASE}/women/trousers-skirts`)
    expect(urls).not.toContain(`${BASE}/men/tailoring`)
    expect(urls.some((u) => /\/(account|bag|checkout|pay|search|styleguide|api)(\/|$)/.test(u))).toBe(false)
    expect(new Set(urls).size).toBe(urls.length)
  })
  it('falls back to the navigation when the categories cannot be read', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    catalog.getCategories.mockImplementation(async (side: 'women' | 'men') => {
      if (side === 'men') throw new Error('database unavailable')
      return categories.women
    })
    const urls = (await sitemap()).map((e) => e.url)
    expect(urls).toContain(`${BASE}/men/tailoring`)
    expect(urls).toContain(`${BASE}/men/shirts`)
    expect(urls).not.toContain(`${BASE}/women/trousers-skirts`)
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
