import { beforeEach, describe, expect, it, vi } from 'vitest'
import { contentPages, journalStories } from '@/content'
import { scopeForState, type ShopScope } from '@/lib/sides'
import { startingSettings } from '@/lib/site/starting-settings'

/*
 * /sitemap.xml and /robots.txt with one side off (spec/SIDES.md §17.1, §17.4): only the side open,
 * the products on sale and the stories shown; a side turned on again dated the moment it came back;
 * robots unchanged (closed addresses are not disallowed, so crawlers see their 404 and drop them).
 * The shop sells men only (STITCHFORD.md §3): its home page is the bare address, and the women's
 * rows below are made up, to show they stay out.
 */

const PRODUCTS = [
  { slug: 'the-wrap-blouse', side: 'women' },
  { slug: 'the-oxford-shirt', side: 'men' },
  { slug: 'the-linen-shirt', side: 'men' },
  { slug: 'the-pocket-square', side: 'unisex' },
] as const

const CATEGORIES = {
  women: [{ slug: 'blouses', name: 'Blouses', count: 1 }],
  men: [
    { slug: 'oxford-shirts', name: 'Oxford shirts', count: 1 },
    { slug: 'formal-shirts', name: 'Formal shirts', count: 0 },
  ],
}

const state = vi.hoisted(() => ({ scope: null as unknown as ShopScope, turnedOnAt: { women: null as Date | null, men: null as Date | null } }))

// Next's own wait for the request, which there is none of here (the sitemap).
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
// New in and Sale shown, All products off until the owner shows it (src/server/standing-collections.ts).
vi.mock('@/server/standing-collections', () => ({
  getStandingCollections: async () => [
    { slug: 'new-in', name: 'New in', hidden: false, ownOrder: false },
    { slug: 'sale', name: 'Sale', hidden: false, ownOrder: false },
    { slug: 'all', name: 'All products', hidden: true, ownOrder: false },
  ],
}))
vi.mock('@/server/catalog', () => ({
  getCategories: vi.fn(async (side: 'women' | 'men', scope: ShopScope) => (scope.open.includes(side) ? CATEGORIES[side] : [])),
  getProductSlugs: vi.fn(async (scope: ShopScope) => PRODUCTS.filter((p) => p.side === 'unisex' || scope.open.includes(p.side)).map((p) => p.slug)),
  // The fabric pages follow the sides through getFabrics (catalog.ts), which these tests do not vary.
  getFabrics: vi.fn(async () => [{ slug: 'oxford-cotton' }]),
}))
vi.mock('@/server/site', () => ({
  listPages: vi.fn(async () => contentPages),
  listStories: vi.fn(async () => journalStories.filter((s) => s.side === 'both' || state.scope.open.includes(s.side))),
  getSettings: vi.fn(async () => startingSettings),
  getDocument: vi.fn(async () => ({ shown: true })),
}))
vi.mock('@/server/listing', () => ({ getListingItems: vi.fn(async () => [{ id: 1 }]) }))
vi.mock('@/server/site/sides', () => ({
  getShopScope: vi.fn(async () => state.scope),
  getSidesChanges: vi.fn(async () => ({ changedAt: state.turnedOnAt.men ?? state.turnedOnAt.women, turnedOnAt: state.turnedOnAt })),
}))

import robots from '@/app/robots'
import sitemap from '@/app/sitemap'

const BASE = 'https://www.stitchford.com'
const paths = async () => (await sitemap()).map((e) => e.url.slice(BASE.length))

beforeEach(() => {
  vi.stubEnv('SITE_URL', BASE)
  state.scope = scopeForState('both')
  state.turnedOnAt = { women: null, men: null }
})

describe('the sitemap by state (§17.4)', () => {
  it('lists both sides while both are open', async () => {
    state.scope = scopeForState('both')
    const urls = await paths()
    expect(urls).toEqual(expect.arrayContaining(['/women', '/men', '/women/blouses', '/men/oxford-shirts', '/products/the-oxford-shirt', '/products/the-wrap-blouse', '/journal/how-a-shirt-should-fit']))
  })

  it('lists only the side open, its products on sale and the stories shown, with Women only', async () => {
    state.scope = scopeForState('women')
    const urls = await paths()
    expect(urls.filter((u) => u === '/men' || u.startsWith('/men/'))).toEqual([])
    expect(urls).not.toContain('/products/the-oxford-shirt')
    expect(urls).not.toContain('/journal/how-a-shirt-should-fit')
    // The women's menu starts empty (STITCHFORD.md §3), so its New in and Sale are not listed.
    expect(urls).toEqual(expect.arrayContaining(['/', '/women/blouses', '/products/the-wrap-blouse', '/products/the-pocket-square', '/fabrics', '/journal']))
    // Written pages stay, whatever the sides.
    for (const page of contentPages) expect(urls).toContain(page.href)
  })

  it('lists the home page at the bare address and only the men’s side with Men only, the shop’s state', async () => {
    state.scope = scopeForState('men')
    const urls = await paths()
    expect(urls.filter((u) => u === '/women' || u.startsWith('/women/'))).toEqual([])
    // /men answers 308 to the home page, so it is not listed itself.
    expect(urls).not.toContain('/men')
    expect(urls).not.toContain('/products/the-wrap-blouse')
    expect(urls).toEqual(expect.arrayContaining(['/', '/men/new-in', '/men/sale', '/men/oxford-shirts', '/products/the-oxford-shirt', '/products/the-linen-shirt', '/products/the-pocket-square', '/journal/how-a-shirt-should-fit']))
    // An empty category stays out, as always.
    expect(urls).not.toContain('/men/formal-shirts')
    // Written pages stay.
    for (const page of contentPages) expect(urls).toContain(page.href)
  })

  it('dates a side turned on again the moment it came back, so crawlers visit it soon', async () => {
    const back = new Date('2026-11-02T09:00:00Z')
    state.scope = scopeForState('both')
    state.turnedOnAt = { women: null, men: back }
    const entries = await sitemap()
    const at = (path: string) => entries.find((e) => e.url === `${BASE}${path}`)?.lastModified
    expect(at('/men')).toEqual(back)
    expect(at('/men/oxford-shirts')).toEqual(back)
    expect(at('/men/new-in')).toEqual(back)
    expect(at('/women')).toBeUndefined()
  })
})

describe('robots.txt (§17.1)', () => {
  it('is the same whatever the sides: closed addresses are never disallowed', async () => {
    const both = robots()
    state.scope = scopeForState('women')
    const women = robots()
    expect(women).toEqual(both)
    expect(JSON.stringify(women)).not.toMatch(/\/men|\/women/)
  })
})
