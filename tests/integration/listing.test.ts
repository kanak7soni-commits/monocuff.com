/**
 * Collection pages and the search count against the real database: which collections exist,
 * what each one holds, filtering by stock, the Sale collection, and that the count of a search
 * agrees with the products it lists.
 */
import { execSync } from 'node:child_process'
import { and, eq, inArray } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { EMPTY_QUERY, PAGE_SIZE, type ListingQuery } from '@/lib/listing'
import { searchAction } from '@/app/actions/search'
import { getCategories, searchProducts } from '@/server/catalog'
import { PRODUCTS } from '@/server/data/catalogue'
import { db } from '@/server/db/client'
import { productColours, products, variants } from '@/server/db/schema'
import {
  collectionTitle,
  countSearchResults,
  getCollection,
  getCollectionParams,
  getListingItems,
  getListingPage,
} from '@/server/listing'
import { readCollectionSlugs } from '@/server/listing-paths'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

const q = (over: Partial<ListingQuery> = {}): ListingQuery => ({ ...EMPTY_QUERY, ...over })
const slugsOf = (pick: (p: (typeof PRODUCTS)[number]) => boolean) => PRODUCTS.filter(pick).map((p) => p.slug)

describe('collections', () => {
  it('lists every category on both sides, with New in and Sale, for the static pages', async () => {
    const params = await getCollectionParams()
    for (const side of ['women', 'men'] as const) {
      const categories = await getCategories(side)
      const mine = params.filter((p) => p.side === side).map((p) => p.category)
      expect(mine).toEqual([...categories.map((c) => c.slug), 'new-in', 'sale'])
    }
  })

  it('knows each collection, and nothing else', async () => {
    expect(await getCollection('women', 'coats-jackets')).toMatchObject({
      side: 'women',
      kind: 'category',
      name: 'Coats & jackets',
      path: '/women/coats-jackets',
    })
    expect(await getCollection('men', 'new-in')).toMatchObject({ kind: 'new-in', name: 'New in', path: '/men/new-in' })
    expect(await getCollection('women', 'sale')).toMatchObject({ kind: 'sale', name: 'Sale' })
    expect(await getCollection('women', 'kids')).toBeNull()
    expect(await getCollection('women', 'tailoring')).toBeNull() // a men's category
    expect(await getCollection('kids', 'coats-jackets')).toBeNull()
    expect(await getCollection('women', '../etc')).toBeNull()
  })

  it('gives the proxy the same addresses, so any other collection is a 404 before rendering', async () => {
    const params = await getCollectionParams()
    const slugs = await readCollectionSlugs()
    for (const side of ['women', 'men'] as const) {
      expect([...slugs[side]].sort()).toEqual(params.filter((p) => p.side === side).map((p) => p.category).sort())
    }
    expect(slugs.women).not.toContain('kids')
    expect(slugs.women).not.toContain('tailoring')
  })

  it('titles each collection for the browser and search results', async () => {
    expect(collectionTitle((await getCollection('women', 'coats-jackets'))!)).toBe('Women’s coats & jackets')
    expect(collectionTitle((await getCollection('men', 'new-in'))!)).toBe('New in for men')
    expect(collectionTitle((await getCollection('women', 'sale'))!)).toBe('Women’s sale')
  })

  it('holds a category’s products, unisex pieces on both sides, in the merchandiser’s order', async () => {
    const coats = await getListingItems('women', 'category', 'coats-jackets')
    expect(coats.map((i) => i.slug)).toEqual(slugsOf((p) => p.side === 'women' && p.category === 'coats-jackets'))
    const ink = coats.find((i) => i.slug === 'the-ink-coat')!
    expect(ink.fabric).toEqual({ slug: 'double-faced-wool', name: 'Double-faced wool' })
    expect(ink.colours.map((c) => c.slug)).toEqual(['ink', 'loden', 'tobacco'])
    expect(ink.variants).toContainEqual({ colour: 'ink', size: 'L', stock: 0 })
    // No fabric in the library: filed under the fabric its name gives.
    expect(coats.find((i) => i.slug === 'the-field-trench')!.fabric).toEqual({ slug: 'waxed-cotton', name: 'Waxed cotton' })

    for (const side of ['women', 'men'] as const) {
      const accessories = await getListingItems(side, 'category', 'accessories')
      expect(accessories.map((i) => i.slug)).toContain('the-driving-gloves')
    }
    const newIn = await getListingItems('men', 'new-in', 'new-in')
    expect(newIn.map((i) => i.slug)).toEqual(slugsOf((p) => Boolean(p.isNew) && p.side !== 'women'))
  })
})

describe('a view of a collection', () => {
  const women = { side: 'women' as const, kind: 'category' as const, slug: 'coats-jackets' }

  it('shows the cards, the counts and the stock lines', async () => {
    const view = await getListingPage(women, EMPTY_QUERY)
    expect(view.total).toBe(view.collectionTotal)
    expect(view.cards.map((c) => c.product.slug)).toEqual(view.matches.map((m) => m.slug).slice(0, PAGE_SIZE))
    expect(view.cards[0]!.product).toMatchObject({ name: 'The Ink Coat', href: '/products/the-ink-coat' })
  })

  it('filters by a size only while it is in stock, and counts the other filters accordingly', async () => {
    // The Ink Coat is sold out in L in Ink, and in XL in Loden.
    const inkL = await getListingPage(women, q({ sizes: ['L'], colours: ['ink'] }))
    expect(inkL.cards.map((c) => c.product.slug)).not.toContain('the-ink-coat')
    const lodenL = await getListingPage(women, q({ sizes: ['L'], colours: ['loden'] }))
    expect(lodenL.cards.map((c) => c.product.slug)).toContain('the-ink-coat')

    const s = await getListingPage(women, q({ sizes: ['S'] }))
    const swing = s.cards.find((c) => c.product.slug === 'the-swing-trench')
    expect(swing?.stockLine).toBe('Only 1 left in S')
    // Every count in the Colour filter is what the grid would show with that colour.
    for (const option of s.facets.colours) {
      const withColour = await getListingPage(women, q({ sizes: ['S'], colours: [option.value] }))
      expect(withColour.total, option.label).toBe(option.count)
    }
  })

  it('sorts by price', async () => {
    const view = await getListingPage(women, q({ sort: 'price-asc' }))
    const prices = view.cards.map((c) => c.product.price)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
  })

  it('follows stock as it changes', async () => {
    const [field] = await db.select({ id: products.id }).from(products).where(eq(products.slug, 'the-field-trench'))
    const original = await db.select().from(variants).where(eq(variants.productId, field!.id))
    try {
      await db.update(variants).set({ stock: 0 }).where(and(eq(variants.productId, field!.id), eq(variants.size, 'XL')))
      const xl = await getListingPage(women, q({ sizes: ['XL'] }))
      expect(xl.cards.map((c) => c.product.slug)).not.toContain('the-field-trench')
    } finally {
      for (const v of original) await db.update(variants).set({ stock: v.stock }).where(eq(variants.id, v.id))
    }
  })

  it('fills the Sale collection with reduced pieces only, on the right side', async () => {
    const reduced = ['the-swing-trench', 'the-moss-crew', 'the-driving-gloves']
    try {
      await db
        .update(products)
        .set({ compareAtPrice: 99_000_00 })
        .where(inArray(products.slug, reduced))
      const women = await getListingPage({ side: 'women', kind: 'sale', slug: 'sale' }, EMPTY_QUERY)
      expect(women.cards.map((c) => c.product.slug).sort()).toEqual(['the-driving-gloves', 'the-swing-trench'])
      expect(women.cards.every((c) => c.product.compareAtPrice! > c.product.price)).toBe(true)
      expect(women.facets.sale).toBeNull()
      const men = await getListingPage({ side: 'men', kind: 'sale', slug: 'sale' }, EMPTY_QUERY)
      expect(men.cards.map((c) => c.product.slug).sort()).toEqual(['the-driving-gloves', 'the-moss-crew'])

      // In a category, the Sale filter appears and narrows the view.
      const coats = await getListingPage({ side: 'women', kind: 'category', slug: 'coats-jackets' }, q({ sale: true }))
      expect(coats.facets.sale).toEqual({ count: 1, selected: true })
      expect(coats.cards.map((c) => c.product.slug)).toEqual(['the-swing-trench'])
    } finally {
      await db.update(products).set({ compareAtPrice: null }).where(inArray(products.slug, reduced))
    }
    expect(await getListingItems('women', 'sale', 'sale')).toEqual([])
  })

  it('keeps colours apart by name across products', async () => {
    const colours = await db.select({ name: productColours.name }).from(productColours)
    const view = await getListingPage({ side: 'women', kind: 'category', slug: 'coats-jackets' }, EMPTY_QUERY)
    for (const option of view.facets.colours) expect(colours.map((c) => c.name)).toContain(option.label)
  })
})

describe('search counts', () => {
  it('agree with the products a search lists', async () => {
    for (const query of ['trench', 'coat', 'loden', 'ink', 'merino', 'chestnut', 'wool coat', 'parka', 'x']) {
      const listed = await searchProducts(query, 100)
      expect(await countSearchResults(query), query).toBe(listed.length)
    }
    expect(await countSearchResults('trench')).toBe(3)
  })

  it('come back with the search dialog’s quick results', async () => {
    const found = await searchAction('loden')
    expect(found.products.length).toBeLessThanOrEqual(6)
    expect(found.total).toBe((await searchProducts('loden', 100)).length)
    expect(await searchAction(' a ')).toEqual({ query: 'a', products: [], total: 0 })
  })
})
