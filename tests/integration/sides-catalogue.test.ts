import { execFileSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { beforeAll, describe, expect, it } from 'vitest'
import { addOlderWomenRows } from './older-rows'
import { getAllProductSlugs, getCategories, getFabrics, getProduct, getProductForOrder, getProductSlugs, listFabrics, listProducts, searchProducts } from '@/server/catalog'
import { SHOWN_PRODUCTS } from '../shown-products'
import { db } from '@/server/db/client'
import { products } from '@/server/db/schema'
import { readEditorialPathsWithSides } from '@/server/editorial-paths'
import { countSearchResults, getCollection, getCollectionParams, getListingItems, searchesThatFind } from '@/server/listing'
import { readProductPaths } from '@/server/product-paths'
import { getCompleteTheLook, getYouMayAlsoLike } from '@/server/related'
import { listStories } from '@/server/site'
import { shownAddresses, shownProductSlugs, shownStories } from '@/server/site/shown'
import { getShopScope } from '@/server/site/sides'
import { readShopSides } from '@/server/sides-paths'

/*
 * The men-only shop at the lowest layer (design/STITCHFORD.md §3), against the seeded shirts and the
 * rows a database from the two-sided shop may still hold (tests/integration/older-rows.ts: a
 * women's category, fabric, product and story): the catalogue reads, search with the side words, the
 * rails, the editors' picks, the proxy's lists with their sides and the static-params reads. The
 * women's rows stay readable for after-sales and stored content, and are never listed, sold,
 * searched, linked or offered.
 */

const SHIRTS = SHOWN_PRODUCTS.map((p) => p.slug).sort()
const DRESS = 'the-wrap-dress'
const STORY = 'packing-for-a-city-break'

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await addOlderWomenRows()
}, 180_000)

describe('the scope', () => {
  it('is men only, for the shop and for the proxy', async () => {
    expect(await getShopScope()).toMatchObject({ state: 'men', only: 'men', closed: 'women', open: ['men'] })
    expect(await readShopSides()).toEqual({ women: false, men: true })
  })
})

describe('the catalogue reads', () => {
  it('list, find and count men’s clothing only; a women’s product kept in the database is never sold', async () => {
    expect((await listProducts({ limit: 50 })).map((p) => p.slug).sort()).toEqual(SHIRTS)
    expect(await listProducts({ side: 'women' })).toEqual([])
    expect(await searchProducts('dress')).toEqual([])
    expect(await searchProducts('silk')).toEqual([])
    expect(await countSearchResults('wrap dress')).toBe(0)
    expect((await getProductSlugs()).sort()).toEqual(SHIRTS)
  })

  it('answer the women’s piece with nothing, and keep the after-sales read', async () => {
    expect(await getProduct(DRESS)).toBeNull()
    expect((await getProduct('the-oxford-shirt'))?.slug).toBe('the-oxford-shirt')
    const dress = await getProductForOrder(DRESS)
    expect(dress?.name).toBe('The Wrap Dress')
    expect(dress?.variants.length).toBe(3)
  })

  it('give women no categories or collections, and men the five shirt types', async () => {
    expect(await getCategories('women')).toEqual([])
    expect(await getCollection('women', 'dresses')).toBeNull()
    expect(await getCollection('women', 'new-in')).toBeNull()
    expect(await getListingItems('women', 'category', 'dresses')).toEqual([])
    expect((await getCategories('men')).map((c) => [c.slug, c.count])).toEqual([
      ['oxford-shirts', 2],
      ['linen-shirts', 2],
      ['cuban-collar-shirts', 2],
      ['formal-shirts', 2],
      ['denim-shirts', 2],
    ])
    expect((await getCollection('men', 'new-in'))?.kind).toBe('new-in')
    // New in holds the new shirts, never the newer women's piece.
    const newIn = (await getListingItems('men', 'new-in', 'new-in')).map((i) => i.slug)
    expect(newIn.sort()).toEqual(['the-band-collar-linen', 'the-linen-shirt', 'the-striped-cuban'])
  })

  it('hide a fabric only the women’s piece is made in, and one only a hidden category’s products are', async () => {
    expect((await getFabrics()).map((f) => f.name)).toEqual(['Oxford cotton', 'Cotton poplin', 'Cotton-linen', 'Denim', 'Chambray'])
    expect((await listFabrics()).filter((f) => f.hidden).map((f) => f.slug)).toEqual(['cotton-jersey', 'washed-silk'])
  })

  it('leave a women’s story off the journal, and keep it for the static params', async () => {
    expect((await listStories()).map((s) => s.slug)).not.toContain(STORY)
    expect((await listStories({ everySide: true })).map((s) => s.slug)).toContain(STORY)
    expect((await shownStories()).map((s) => s.slug)).not.toContain(STORY)
  })

  it('keep what the editors’ picks may show to men', async () => {
    const shown = await shownAddresses()
    expect([...shown.collections!].some((c) => c.startsWith('/women'))).toBe(false)
    expect(shown.sides).toEqual(['men'])
    expect((await shownProductSlugs()).sort()).toEqual(SHIRTS)
  })
})

describe('the static params and the proxy’s lists', () => {
  it('prerender the men’s collections only, and keep the women’s piece out of the sitemap’s read', async () => {
    expect(await getAllProductSlugs()).toContain(DRESS)
    const params = await getCollectionParams({ everySide: true })
    expect(params.every((p) => p.side === 'men')).toBe(true)
    expect(params).toContainEqual({ side: 'men', category: 'oxford-shirts' })
    expect(params).toContainEqual({ side: 'men', category: 'new-in' })
    expect(params).toContainEqual({ side: 'men', category: 'sale' })
    expect(await getCollectionParams()).toEqual(params)
    expect(await getProductSlugs()).not.toContain(DRESS)
  })

  it('carry each address’s side, so the proxy answers a women’s address with the ordinary 404', async () => {
    const paths = new Map((await readProductPaths()).map((p) => [p.slug, p.side]))
    expect(paths.get(DRESS)).toBe('women')
    expect(paths.get('the-oxford-shirt')).toBe('men')
    expect(paths.has('the-unknown-shirt')).toBe(false)
    const editorial = new Map((await readEditorialPathsWithSides()).map((p) => [p.path, p.side]))
    expect(editorial.get(`/journal/${STORY}`)).toBe('women')
    expect(editorial.get('/journal/caring-for-cotton-and-linen')).toBeNull()
    expect(editorial.get('/fabrics/washed-silk')).toBe('women')
    expect(editorial.get('/fabrics/oxford-cotton')).toBe('men')
    expect(editorial.get('/help/size-guide')).toBeNull()

    const { proxy } = await import('@/proxy')
    const visit = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`))
    for (const path of [`/products/${DRESS}`, `/journal/${STORY}`, '/fabrics/washed-silk', '/women', '/women/dresses', '/products/the-unknown-shirt']) {
      const answer = await visit(path)
      expect(answer.headers.get('x-middleware-rewrite'), path).toContain('/_not-found')
      expect(answer.headers.get('x-shop-closed-side'), path).toBeNull()
    }
    expect((await visit('/products/the-oxford-shirt')).headers.get('x-middleware-next')).toBe('1')
  })
})

describe('search with the side words', () => {
  it('drops the shop’s own side words, and keeps the other side’s, so they find nothing', async () => {
    const shirts = (await searchProducts('shirts')).map((p) => p.slug)
    expect(shirts.length).toBeGreaterThan(0)
    expect((await searchProducts("men's shirts")).map((p) => p.slug)).toEqual(shirts)
    expect(await countSearchResults('Men’s shirts')).toBe(shirts.length)
    expect(await searchProducts("women's dresses")).toEqual([])
    expect(await countSearchResults("women's shirts")).toBe(0)
  })

  it('lists every shirt for a query of the shop’s side words alone', async () => {
    expect((await searchProducts('men')).map((p) => p.slug).sort()).toEqual(SHIRTS)
    expect(await countSearchResults('mens')).toBe(SHIRTS.length)
  })

  it('offers only the popular searches that find something', async () => {
    const popular = [{ query: 'Oxford shirt' }, { query: 'Linen shirt' }, { query: 'Wrap dress' }, { query: 'Silk' }]
    expect((await searchesThatFind(popular)).map((s) => s.query)).toEqual(['Oxford shirt', 'Linen shirt'])
  })
})

describe('the product rails', () => {
  const rails = async (slug: string) => {
    const [look, also] = await Promise.all([getCompleteTheLook(slug), getYouMayAlsoLike(slug)])
    return [...look, ...also.items].map((c) => c.slug)
  }

  it('never offer the women’s piece, even where staff chose it to wear with a shirt', async () => {
    const [oxford] = await db.select({ details: products.details }).from(products).where(eq(products.slug, 'the-oxford-shirt'))
    await db
      .update(products)
      .set({ details: { ...oxford!.details, completeTheLook: [DRESS, 'the-denim-shirt', 'the-chambray-shirt'] } })
      .where(eq(products.slug, 'the-oxford-shirt'))
    try {
      expect((await getCompleteTheLook('the-oxford-shirt')).map((c) => c.slug)).toEqual(['the-denim-shirt', 'the-chambray-shirt'])
      for (const slug of SHIRTS) expect(await rails(slug), slug).not.toContain(DRESS)
    } finally {
      await db.update(products).set({ details: oxford!.details }).where(eq(products.slug, 'the-oxford-shirt'))
    }
  })
})
