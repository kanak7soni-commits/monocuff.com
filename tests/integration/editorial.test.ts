import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { lookStockAction } from '@/app/actions/editorial'
import { stockLine } from '@/lib/product-display'
import { getProduct, getStock } from '@/server/catalog'
import { PRODUCTS } from '@/server/data/catalogue'
import { db } from '@/server/db/client'
import { fabrics, products, variants } from '@/server/db/schema'
import { countNewArrivals, getCardStock, getLookPieces, getVariantStock, MAX_PRODUCTS_PER_READ } from '@/server/editorial'
import { readEditorialPaths } from '@/server/editorial-paths'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

async function productId(slug: string): Promise<number> {
  const [row] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug))
  if (!row) throw new Error(`No product ${slug}`)
  return row.id
}

/** Stock for each size of a seeded product, added up across its colours. */
function seededSizeStock(slug: string) {
  const seed = PRODUCTS.find((p) => p.slug === slug)!
  return seed.sizes.map((size, i) => ({ size, stock: seed.colours.reduce((sum, c) => sum + (c.stock[i] ?? 0), 0) }))
}

describe('getCardStock', () => {
  it('adds up each size across colours, in size order', async () => {
    const ink = await productId('the-ink-coat')
    const reading = await productId('the-reading-coat')
    const stock = await getCardStock([ink, reading])
    expect(stock[ink]).toEqual(seededSizeStock('the-ink-coat'))
    expect(stock[reading]).toEqual(seededSizeStock('the-reading-coat'))
  })

  it('gives the stock line a card shows when a product runs low', async () => {
    const ink = await productId('the-ink-coat')
    await db.update(variants).set({ stock: 0 }).where(eq(variants.productId, ink))
    const [first] = await db.select({ id: variants.id }).from(variants).where(eq(variants.productId, ink)).limit(1)
    await db.update(variants).set({ stock: 1 }).where(eq(variants.id, first!.id))
    const stock = await getCardStock([ink])
    const line = stockLine(stock[ink]!)
    expect(line).toMatch(/^Only 1 left in (XS|S|M|L|XL)$/)
    execSync('npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  })

  it('ignores ids that are not products and returns nothing for none', async () => {
    expect(await getCardStock([])).toEqual({})
    expect(await getCardStock([-1, 0, 1.5, 999_999])).toEqual({})
  })
})

describe('getVariantStock', () => {
  it('reads live stock for every variant of the products asked for', async () => {
    const ink = await productId('the-ink-coat')
    const gloves = await productId('the-driving-gloves')
    const stock = await getVariantStock([ink, gloves])
    const expected = { ...(await getStock(ink)), ...(await getStock(gloves)) }
    expect(stock).toEqual(expected)
    expect(Object.keys(stock)).toHaveLength(Object.keys(expected).length)
  })

  it('never reports negative stock', async () => {
    const ink = await productId('the-ink-coat')
    const [first] = await db.select({ id: variants.id }).from(variants).where(eq(variants.productId, ink)).limit(1)
    await db.update(variants).set({ stock: -2 }).where(eq(variants.id, first!.id))
    const stock = await getVariantStock([ink])
    expect(stock[first!.id]).toBe(0)
    execSync('npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  })

  it('reads at most the products a look can hold', async () => {
    const ink = await productId('the-ink-coat')
    const filler = Array.from({ length: MAX_PRODUCTS_PER_READ }, (_, i) => 900_000 + i)
    expect(await getVariantStock([...filler, ink])).toEqual({})
    expect(Object.keys(await getVariantStock([ink, ...filler])).length).toBeGreaterThan(0)
  })
})

describe('getLookPieces', () => {
  it('keeps the order given, with colours, sizes by colour and the main photograph', async () => {
    const pieces = await getLookPieces(['the-reading-coat', 'the-moss-crew', 'the-driving-gloves'])
    expect(pieces.map((p) => p.slug)).toEqual(['the-reading-coat', 'the-moss-crew', 'the-driving-gloves'])
    const coat = pieces[0]!
    const product = (await getProduct('the-reading-coat'))!
    expect(coat).toMatchObject({
      id: product.id,
      href: '/products/the-reading-coat',
      name: 'The Reading Coat',
      fabricLine: 'in loden wool',
      price: product.price,
      sizeSystem: 'men-chest',
      swatchImage: product.fabric?.swatchImage,
    })
    expect(coat.colours.map((c) => c.name)).toEqual(product.colours.map((c) => c.name))
    expect(coat.variants).toHaveLength(product.variants.length)
    expect(coat.image.src).toBe(product.images.find((i) => i.role === 'main')!.src)
    expect(coat.image.alt.length).toBeGreaterThan(10)
  })

  it('leaves out products that are missing or no longer sold, and repeats', async () => {
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-moss-crew'))
    try {
      const pieces = await getLookPieces(['the-ink-coat', 'no-such-coat', 'the-moss-crew', 'the-ink-coat'])
      expect(pieces.map((p) => p.slug)).toEqual(['the-ink-coat'])
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-moss-crew'))
    }
  })
})

describe('countNewArrivals', () => {
  it('counts every active new arrival of a side, unisex pieces included, beyond the cards the home page shows', async () => {
    for (const side of ['women', 'men'] as const) {
      const expected = PRODUCTS.filter((p) => p.isNew && (p.side === side || p.side === 'unisex')).length
      expect(await countNewArrivals(side)).toBe(expected)
    }
    const field = await productId('the-field-trench')
    await db.update(products).set({ status: 'archived' }).where(eq(products.id, field))
    try {
      const expected = PRODUCTS.filter((p) => p.isNew && p.slug !== 'the-field-trench' && (p.side === 'women' || p.side === 'unisex')).length
      expect(await countNewArrivals('women')).toBe(expected)
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.id, field))
    }
  })
})

describe('readEditorialPaths', () => {
  it('lists the journal, every fabric and every written page, for the proxy to answer the rest with a 404', async () => {
    const paths = await readEditorialPaths()
    for (const path of [
      '/journal',
      '/journal/making-the-reading-coat',
      '/fabrics',
      '/help/faqs',
      '/legal/terms',
      '/about',
      '/about/atelier',
      '/services/fittings',
      '/gift-cards',
      '/credits',
    ]) {
      expect(paths).toContain(path)
    }
    const rows = await db.select({ slug: fabrics.slug }).from(fabrics)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(paths).toContain(`/fabrics/${row.slug}`)
    for (const missing of ['/help', '/legal', '/services', '/journal/', '/about/']) expect(paths).not.toContain(missing)
    expect(new Set(paths).size).toBe(paths.length)
  })
})

describe('lookStockAction', () => {
  it('returns live stock for the pieces of a look', async () => {
    const ink = await productId('the-ink-coat')
    const result = await lookStockAction([ink])
    expect(result).toEqual({ ok: true, stock: await getStock(ink) })
  })

  it('refuses requests no page would make', async () => {
    for (const bad of [[], [1.5], [-3], Array.from({ length: MAX_PRODUCTS_PER_READ + 1 }, (_, i) => i + 1)]) {
      const result = await lookStockAction(bad)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.message).toMatch(/sizes/)
    }
    // @ts-expect-error a forged call from outside the page
    expect((await lookStockAction('1')).ok).toBe(false)
  })
})
