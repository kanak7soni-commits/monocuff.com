/**
 * Collection pages and the search count against the real database: which collections exist,
 * what each one holds, filtering by stock, the Sale collection, and that the count of a search
 * agrees with the products it lists.
 */
import { execSync } from 'node:child_process'
import { and, asc, eq, gt, inArray } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { collectionTitle } from '@/content/collections'
import { EMPTY_QUERY, PAGE_SIZE, type ListingQuery } from '@/lib/listing'
import { searchAction } from '@/app/actions/search'
import { getCategories, searchProducts } from '@/server/catalog'
import { SHOWN_PRODUCTS } from '../shown-products'
import { db } from '@/server/db/client'
import { productColours, productPrices, products, variants } from '@/server/db/schema'
import {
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
const slugsOf = (pick: (p: (typeof SHOWN_PRODUCTS)[number]) => boolean) => SHOWN_PRODUCTS.filter(pick).map((p) => p.slug)

describe('collections', () => {
  it('lists every shirt type, with New in and Sale, for the static pages, and nothing for women', async () => {
    const params = await getCollectionParams()
    const categories = await getCategories('men')
    expect(params.filter((p) => p.side === 'men').map((p) => p.category)).toEqual([...categories.map((c) => c.slug), 'new-in', 'sale'])
    // The shop sells men only (STITCHFORD.md §3).
    expect(params.filter((p) => p.side === 'women')).toEqual([])
    expect(await getCollectionParams({ everySide: true })).toEqual(params)
  })

  it('knows each collection, and nothing else', async () => {
    expect(await getCollection('men', 'oxford-shirts')).toMatchObject({
      side: 'men',
      kind: 'category',
      name: 'Oxford shirts',
      path: '/men/oxford-shirts',
    })
    expect(await getCollection('men', 'new-in')).toMatchObject({ kind: 'new-in', name: 'New in', path: '/men/new-in' })
    expect(await getCollection('men', 'sale')).toMatchObject({ kind: 'sale', name: 'Sale' })
    expect(await getCollection('men', 'kids')).toBeNull()
    expect(await getCollection('women', 'oxford-shirts')).toBeNull()
    expect(await getCollection('women', 'new-in')).toBeNull()
    expect(await getCollection('kids', 'oxford-shirts')).toBeNull()
    expect(await getCollection('men', '../etc')).toBeNull()
  })

  it('gives the proxy the same addresses, so any other collection is a 404 before rendering', async () => {
    const params = await getCollectionParams()
    const slugs = await readCollectionSlugs()
    expect([...slugs.men].sort()).toEqual(params.filter((p) => p.side === 'men').map((p) => p.category).sort())
    expect(slugs.men).not.toContain('kids')
    expect(slugs.men).not.toContain('coats-jackets')
  })

  it('titles each collection for the browser and search results, keeping a place’s capital', async () => {
    expect(collectionTitle((await getCollection('men', 'oxford-shirts'))!)).toBe('Men’s Oxford shirts')
    expect(collectionTitle((await getCollection('men', 'linen-shirts'))!)).toBe('Men’s linen shirts')
    expect(collectionTitle((await getCollection('men', 'cuban-collar-shirts'))!)).toBe('Men’s Cuban collar shirts')
    expect(collectionTitle((await getCollection('men', 'new-in'))!)).toBe('Men’s new arrivals')
    expect(collectionTitle((await getCollection('men', 'sale'))!)).toBe('Men’s sale')
  })

  it('holds a category’s products in the merchandiser’s order, each colour with its sizes', async () => {
    const oxford = await getListingItems('men', 'category', 'oxford-shirts')
    expect(oxford.map((i) => i.slug)).toEqual(slugsOf((p) => p.category === 'oxford-shirts'))
    const shirt = oxford.find((i) => i.slug === 'the-oxford-shirt')!
    expect(shirt.fabric).toEqual({ slug: 'oxford-cotton', name: 'Oxford cotton' })
    expect(shirt.colours.map((c) => c.slug)).toEqual(['white', 'sky', 'pink', 'sage'])
    const [white, sky] = shirt.shades
    expect(shirt.variants).toContainEqual({ colour: 'white', shade: white!.id, size: '3XL', stock: 0 })
    expect(shirt.variants).toContainEqual({ colour: 'sky', shade: sky!.id, size: 'L', stock: 2 })

    const newIn = await getListingItems('men', 'new-in', 'new-in')
    expect(newIn.map((i) => i.slug).sort()).toEqual(slugsOf((p) => Boolean(p.isNew)).sort())
  })

  it('opens New in newest first, by the day each product was first offered, whatever its place in the catalogue', async () => {
    const arrivals = { side: 'men' as const, kind: 'new-in' as const, slug: 'new-in' }
    const order = async () => (await getListingPage(arrivals, EMPTY_QUERY)).matches.map((m) => m.slug)
    const start = await order()
    expect(start).toEqual(slugsOf((p) => Boolean(p.isNew)))
    const [last] = await db.select({ id: products.id }).from(products).where(eq(products.slug, start.at(-1)!))
    const [price] = await db.select().from(productPrices).where(eq(productPrices.productId, last!.id))
    await db.update(productPrices).set({ startsAt: new Date() }).where(eq(productPrices.id, price!.id))
    expect(await order()).toEqual([start.at(-1), ...start.slice(0, -1)])
    await db.update(productPrices).set({ startsAt: price!.startsAt }).where(eq(productPrices.id, price!.id))
  })
})

describe('a view of a collection', () => {
  const oxford = { side: 'men' as const, kind: 'category' as const, slug: 'oxford-shirts' }

  it('shows the cards, the counts and the stock lines', async () => {
    const view = await getListingPage(oxford, EMPTY_QUERY)
    expect(view.total).toBe(view.collectionTotal)
    expect(view.cards.map((c) => c.product.slug)).toEqual(view.matches.map((m) => m.slug).slice(0, PAGE_SIZE))
    expect(view.cards[0]!.product).toMatchObject({ name: 'The Oxford Shirt', href: '/products/the-oxford-shirt' })
  })

  it('filters by a size only while it is in stock, and counts the other filters accordingly', async () => {
    // The Oxford Shirt is sold out in 3XL in white, and has 3XL in sky.
    const white3xl = await getListingPage(oxford, q({ sizes: ['3XL'], colours: ['white'] }))
    expect(white3xl.cards.map((c) => c.product.slug)).not.toContain('the-oxford-shirt')
    const sky3xl = await getListingPage(oxford, q({ sizes: ['3XL'], colours: ['sky'] }))
    expect(sky3xl.cards.map((c) => c.product.slug)).toContain('the-oxford-shirt')

    const skyL = await getListingPage(oxford, q({ sizes: ['L'], colours: ['sky'] }))
    expect(skyL.cards.find((c) => c.product.slug === 'the-oxford-shirt')?.stockLine).toBe('Only 2 left in L')
    // Every count in the Colour filter is what the grid would show with that colour.
    const l = await getListingPage(oxford, q({ sizes: ['L'] }))
    for (const option of l.facets.colours) {
      const withColour = await getListingPage(oxford, q({ sizes: ['L'], colours: [option.value] }))
      expect(withColour.total, option.label).toBe(option.count)
    }
    // Sizes are offered in the shirt chart's order.
    expect(l.facets.sizes.map((o) => o.value)).toEqual(['S', 'M', 'L', 'XL', 'XXL', '3XL'])
  })

  it('shows each shirt in the colour asked for, and links to it in that colour', async () => {
    const card = async (query: Partial<ListingQuery>, slug = 'the-oxford-shirt') => (await getListingPage(oxford, q(query))).cards.find((c) => c.product.slug === slug)!.product
    const picture = (name: string, colour: string) => `/images/products/${name}/${colour}-front.jpg`
    const nameOf = async ({ colourId }: { colourId: number }) => (await db.select({ name: productColours.name }).from(productColours).where(eq(productColours.id, colourId)))[0]?.name

    // As ever where no colour or size is asked for: its first colour, at its plain address.
    const plain = await card({})
    expect(plain).toMatchObject({ href: '/products/the-oxford-shirt', image: { src: picture('the-oxford-shirt', 'white') } })
    expect(await nameOf(plain)).toBe('White')

    const pink = await card({ colours: ['pink'] })
    expect(pink).toMatchObject({ href: '/products/the-oxford-shirt?colour=pink', image: { src: picture('the-oxford-shirt', 'pink') } })
    expect(pink.hoverImage?.src).toContain('/pink-')
    expect(pink.colours.map((c) => c.name)).toEqual(['Pink', 'White', 'Sky', 'Sage'])
    expect(await nameOf(pink)).toBe('Pink')

    // White has no 3XL left: in 3XL the shirt is shown in a colour that has one.
    const [inStock] = await db
      .select({ name: productColours.name })
      .from(variants)
      .innerJoin(productColours, eq(variants.colourId, productColours.id))
      .where(and(eq(productColours.productId, plain.id), eq(variants.size, '3XL'), gt(variants.stock, 0)))
      .orderBy(asc(productColours.sort))
      .limit(1)
    expect(inStock!.name).not.toBe('White')
    expect((await card({ sizes: ['3XL'] })).colours[0]!.name).toBe(inStock!.name)
    expect((await card({ sizes: ['M'] })).colours[0]!.name).toBe('White')
  })

  it('shows a shirt filed under a colour family in the shade asked for', async () => {
    const [sky] = await db.select().from(productColours).innerJoin(products, eq(productColours.productId, products.id)).where(and(eq(products.slug, 'the-oxford-shirt'), eq(productColours.name, 'Sky')))
    await db.update(productColours).set({ family: 'Blue' }).where(eq(productColours.id, sky!.product_colours.id))
    try {
      const view = await getListingPage(oxford, q({ colours: ['blue'] }))
      expect(view.cards.map((c) => [c.product.slug, c.product.href])).toEqual([['the-oxford-shirt', '/products/the-oxford-shirt?colour=sky']])
      // A search for the family finds it too, in the same colour, and counts what it lists.
      const found = await searchProducts('blue oxford', 100)
      expect(found.find((p) => p.slug === 'the-oxford-shirt')).toMatchObject({ href: '/products/the-oxford-shirt?colour=sky', colourId: sky!.product_colours.id })
      expect(await countSearchResults('blue oxford')).toBe(found.length)
    } finally {
      await db.update(productColours).set({ family: null }).where(eq(productColours.id, sky!.product_colours.id))
    }
    expect((await searchProducts('blue oxford', 100)).map((p) => p.slug)).not.toContain('the-oxford-shirt')
  })

  it('sorts by price', async () => {
    const view = await getListingPage({ side: 'men', kind: 'new-in', slug: 'new-in' }, q({ sort: 'price-asc' }))
    const prices = view.cards.map((c) => c.product.price)
    expect(prices.length).toBeGreaterThan(1)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
  })

  it('follows stock as it changes', async () => {
    const [striped] = await db.select({ id: products.id }).from(products).where(eq(products.slug, 'the-striped-oxford'))
    const original = await db.select().from(variants).where(eq(variants.productId, striped!.id))
    try {
      await db.update(variants).set({ stock: 0 }).where(and(eq(variants.productId, striped!.id), eq(variants.size, 'XL')))
      const xl = await getListingPage(oxford, q({ sizes: ['XL'] }))
      expect(xl.cards.map((c) => c.product.slug)).not.toContain('the-striped-oxford')
      expect(xl.cards.map((c) => c.product.slug)).toContain('the-oxford-shirt')
    } finally {
      for (const v of original) await db.update(variants).set({ stock: v.stock }).where(eq(variants.id, v.id))
    }
  })

  it('fills the Sale collection with reduced pieces only', async () => {
    // The Chambray Shirt is reduced in the starting catalogue.
    const sale = { side: 'men' as const, kind: 'sale' as const, slug: 'sale' }
    expect((await getListingPage(sale, EMPTY_QUERY)).cards.map((c) => c.product.slug)).toEqual(['the-chambray-shirt'])
    const reduced = ['the-denim-shirt', 'the-poplin-shirt']
    try {
      await db.update(products).set({ compareAtPrice: 1_299_00, priorPrice: 1_249_00, reducedSince: new Date() }).where(inArray(products.slug, reduced))
      const view = await getListingPage(sale, EMPTY_QUERY)
      expect(view.cards.map((c) => c.product.slug).sort()).toEqual(['the-chambray-shirt', 'the-denim-shirt', 'the-poplin-shirt'])
      expect(view.cards.every((c) => c.product.priorPrice! > c.product.price)).toBe(true)
      expect(view.facets.sale).toBeNull()

      // Every denim shirt is reduced, so a Sale filter would leave nothing out: there is none, and an old link to it opens the collection.
      const denim = await getListingPage({ side: 'men', kind: 'category', slug: 'denim-shirts' }, q({ sale: true }))
      expect(denim.facets.sale).toBeNull()
      expect(denim.cards.map((c) => c.product.slug).sort()).toEqual(['the-chambray-shirt', 'the-denim-shirt'])
      // Where some are reduced, the filter appears and narrows the view.
      const formal = await getListingPage({ side: 'men', kind: 'category', slug: 'formal-shirts' }, q({ sale: true }))
      expect(formal.facets.sale).toEqual({ count: 1, selected: true })
      expect(formal.cards.map((c) => c.product.slug)).toEqual(['the-poplin-shirt'])
    } finally {
      await db.update(products).set({ compareAtPrice: null, priorPrice: null, reducedSince: null }).where(inArray(products.slug, reduced))
    }
    // A sale price that shows no "was" price (src/lib/prior-price.ts) is not in Sale, nor under its filter.
    try {
      await db.update(products).set({ compareAtPrice: 1_299_00 }).where(inArray(products.slug, reduced))
      expect((await getListingPage(sale, EMPTY_QUERY)).cards.map((c) => c.product.slug)).toEqual(['the-chambray-shirt'])
      const formal = await getListingPage({ side: 'men', kind: 'category', slug: 'formal-shirts' }, EMPTY_QUERY)
      expect(formal.facets.sale).toBeNull()
      expect(formal.cards.find((c) => c.product.slug === 'the-poplin-shirt')!.product).toMatchObject({ price: 849_00, priorPrice: null, label: null })
    } finally {
      await db.update(products).set({ compareAtPrice: null }).where(inArray(products.slug, reduced))
    }
    expect((await getListingItems('men', 'sale', 'sale')).map((i) => i.slug)).toEqual(['the-chambray-shirt'])
    expect(await getListingItems('women', 'sale', 'sale')).toEqual([])
  })

  it('keeps colours apart by name across products', async () => {
    const colours = await db.select({ name: productColours.name }).from(productColours)
    const view = await getListingPage({ side: 'men', kind: 'category', slug: 'linen-shirts' }, EMPTY_QUERY)
    expect(view.facets.colours.length).toBeGreaterThan(1)
    for (const option of view.facets.colours) expect(colours.map((c) => c.name)).toContain(option.label)
  })
})

describe('search counts', () => {
  it('agree with the products a search lists', async () => {
    for (const query of ['oxford', 'linen', 'cuban', 'poplin', 'denim', 'rust', 'linen shirt', 'parka', 'x']) {
      const listed = await searchProducts(query, 100)
      expect(await countSearchResults(query), query).toBe(listed.length)
    }
    expect(await countSearchResults('cuban')).toBe(2)
  })

  /** The addresses a search lists, in their order; its count is theirs. */
  const found = async (query: string) => {
    const listed = await searchProducts(query, 100)
    expect(await countSearchResults(query), query).toBe(listed.length)
    return listed.map((p) => p.href)
  }

  it('take %, _ and \\ as they are typed', async () => {
    for (const query of ['%%', '__', '%_', '\\\\', 'l%n', 'ox_ord']) expect(await found(query), query).toEqual([])
    const oxford = eq(products.slug, 'the-oxford-shirt')
    const [before] = await db.select({ searchWords: products.searchWords }).from(products).where(oxford)
    await db.update(products).set({ searchWords: '100% cotton, OX_01\\A' }).where(oxford)
    try {
      for (const query of ['0%', 'x_0', '1\\']) expect(await found(query), query).toEqual(['/products/the-oxford-shirt'])
    } finally {
      await db.update(products).set(before!).where(oxford)
    }
  })

  it('find a word with its accents or without them, however the shop writes it', async () => {
    const ecru = await found('ecru')
    expect([...ecru].sort()).toEqual(['/products/the-band-collar-linen', '/products/the-cuban-collar-shirt?colour=ecru'])
    expect(await found('écru')).toEqual(ecru)
    expect(await found('Écru linen')).toEqual(await found('ecru linen'))

    const oxford = eq(products.slug, 'the-oxford-shirt')
    const [before] = await db.select({ name: products.name, summary: products.summary, searchWords: products.searchWords }).from(products).where(oxford)
    await db.update(productColours).set({ name: 'Écru' }).where(eq(productColours.name, 'Ecru'))
    await db.update(products).set({ name: 'The Piqué Shirt', summary: 'A shirt sewn with crème thread.', searchWords: 'façonné' }).where(oxford)
    try {
      for (const query of ['ecru', 'écru', 'ÉCRU', 'e\u0301cru']) expect(await found(query), query).toEqual(ecru)
      // Together with other words, in the plural and in part, as every word is found.
      for (const query of ['pique shirts', 'piqué shirts', 'piqu', 'creme thread', 'crème pique', 'faconne']) expect(await found(query), query).toEqual(['/products/the-oxford-shirt'])
    } finally {
      await db.update(productColours).set({ name: 'Ecru' }).where(eq(productColours.name, 'Écru'))
      await db.update(products).set(before!).where(oxford)
    }
  })

  it('show what is found in the colour searched for', async () => {
    const [rust] = await searchProducts('rust')
    expect(rust).toMatchObject({ slug: 'the-cuban-collar-shirt', href: '/products/the-cuban-collar-shirt?colour=rust', image: { src: '/images/products/the-cuban-collar-shirt/rust-front.jpg' } })
    // Named by its first colour, or by none: its plain address.
    const oxford = async (query: string) => (await searchProducts(query, 100)).find((p) => p.slug === 'the-oxford-shirt')!
    expect(await oxford('white oxford')).toMatchObject({ href: '/products/the-oxford-shirt', image: { src: '/images/products/the-oxford-shirt/white-front.jpg' } })
    expect(await oxford('oxford')).toMatchObject({ href: '/products/the-oxford-shirt', colourId: (await oxford('white oxford')).colourId })
  })

  it('come back with the search dialog’s quick results', async () => {
    const found = await searchAction('shirt')
    expect(found.products.length).toBeLessThanOrEqual(6)
    expect(found.total).toBe((await searchProducts('shirt', 100)).length)
    expect(found.total).toBeGreaterThan(6)
    expect(await searchAction(' a ')).toEqual({ query: 'a', products: [], total: 0 })
  })
})
