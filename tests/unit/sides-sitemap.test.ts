import { beforeEach, describe, expect, it, vi } from 'vitest'
import { contentPages, journalStories } from '@/content'
import { scopeForState, type ShopScope } from '@/lib/sides'
import { startingSettings } from '@/lib/site/starting-settings'

/*
 * /sitemap.xml and /robots.txt with one side off (spec/SIDES.md §17.1, §17.4): only the side open,
 * the products on sale and the stories shown; a side turned on again dated the moment it came back;
 * robots unchanged (closed addresses are not disallowed, so crawlers see their 404 and drop them).
 */

const PRODUCTS = [
  { slug: 'the-ink-coat', side: 'women' },
  { slug: 'the-bias-slip', side: 'women' },
  { slug: 'the-reading-coat', side: 'men' },
  { slug: 'the-driving-gloves', side: 'unisex' },
] as const

const CATEGORIES = {
  women: [{ slug: 'coats-jackets', name: 'Coats & jackets', count: 5 }],
  men: [
    { slug: 'coats-jackets', name: 'Coats & jackets', count: 1 },
    { slug: 'tailoring', name: 'Tailoring', count: 0 },
  ],
}

const state = vi.hoisted(() => ({ scope: null as unknown as ShopScope, turnedOnAt: { women: null as Date | null, men: null as Date | null } }))

vi.mock('@/server/catalog', () => ({
  getCategories: vi.fn(async (side: 'women' | 'men', scope: ShopScope) => (scope.open.includes(side) ? CATEGORIES[side] : [])),
  getProductSlugs: vi.fn(async (scope: ShopScope) => PRODUCTS.filter((p) => p.side === 'unisex' || scope.open.includes(p.side)).map((p) => p.slug)),
}))
vi.mock('@/server/site', () => ({
  listPages: vi.fn(async () => contentPages),
  listStories: vi.fn(async () => journalStories.filter((s) => s.side === 'both' || state.scope.open.includes(s.side))),
  getSettings: vi.fn(async () => startingSettings),
}))
vi.mock('@/server/site/sides', () => ({
  getShopScope: vi.fn(async () => state.scope),
  getSidesChanges: vi.fn(async () => ({ changedAt: state.turnedOnAt.men ?? state.turnedOnAt.women, turnedOnAt: state.turnedOnAt })),
}))

import robots from '@/app/robots'
import sitemap from '@/app/sitemap'

const BASE = 'https://www.monocuff.com'
const paths = async () => (await sitemap()).map((e) => e.url.slice(BASE.length))

beforeEach(() => {
  vi.stubEnv('SITE_URL', BASE)
  state.scope = scopeForState('both')
  state.turnedOnAt = { women: null, men: null }
})

describe('the sitemap by state (§17.4)', () => {
  it('lists both sides while both are open', async () => {
    const urls = await paths()
    expect(urls).toEqual(expect.arrayContaining(['/women', '/men', '/women/coats-jackets', '/men/coats-jackets', '/products/the-reading-coat', '/products/the-ink-coat', '/journal/making-the-reading-coat']))
  })

  it('lists only the side open, its products on sale and the stories shown, with Women only', async () => {
    state.scope = scopeForState('women')
    const urls = await paths()
    expect(urls.filter((u) => u === '/men' || u.startsWith('/men/'))).toEqual([])
    expect(urls).not.toContain('/products/the-reading-coat')
    expect(urls).not.toContain('/journal/making-the-reading-coat')
    expect(urls).toEqual(expect.arrayContaining(['/women', '/women/new-in', '/women/sale', '/women/coats-jackets', '/products/the-ink-coat', '/products/the-driving-gloves', '/fabrics', '/journal']))
    // Written pages stay, whatever the sides.
    for (const page of contentPages) expect(urls).toContain(page.href)
  })

  it('lists only the men’s side with Men only', async () => {
    state.scope = scopeForState('men')
    const urls = await paths()
    expect(urls.filter((u) => u === '/women' || u.startsWith('/women/'))).toEqual([])
    expect(urls).not.toContain('/products/the-ink-coat')
    expect(urls).not.toContain('/journal/packing-for-a-winter-city-break')
    expect(urls).toEqual(expect.arrayContaining(['/men', '/men/coats-jackets', '/products/the-reading-coat', '/products/the-driving-gloves']))
    // An empty category stays out, as always.
    expect(urls).not.toContain('/men/tailoring')
  })

  it('dates a side turned on again the moment it came back, so crawlers visit it soon', async () => {
    const back = new Date('2026-11-02T09:00:00Z')
    state.turnedOnAt = { women: null, men: back }
    const entries = await sitemap()
    const at = (path: string) => entries.find((e) => e.url === `${BASE}${path}`)?.lastModified
    expect(at('/men')).toEqual(back)
    expect(at('/men/coats-jackets')).toEqual(back)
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
