import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { and, eq, sql } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { lookStockAction } from '@/app/actions/editorial'
import { stockLine } from '@/lib/product-display'
import { getProduct, getStock } from '@/server/catalog'
import { PRODUCTS } from '@/server/data/catalogue'
import { db } from '@/server/db/client'
import { contentPages, contentRevisions, fabrics, products, siteDocuments, variants } from '@/server/db/schema'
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
    const oxford = await productId('the-oxford-shirt')
    const linen = await productId('the-linen-shirt')
    const stock = await getCardStock([oxford, linen])
    expect(stock[oxford]).toEqual(seededSizeStock('the-oxford-shirt'))
    expect(stock[linen]).toEqual(seededSizeStock('the-linen-shirt'))
    expect(stock[oxford]!.map((s) => s.size)).toEqual(['S', 'M', 'L', 'XL', 'XXL', '3XL'])
  })

  it('gives the stock line a card shows when a product runs low', async () => {
    const oxford = await productId('the-oxford-shirt')
    await db.update(variants).set({ stock: 0 }).where(eq(variants.productId, oxford))
    const [first] = await db.select({ id: variants.id }).from(variants).where(eq(variants.productId, oxford)).limit(1)
    await db.update(variants).set({ stock: 1 }).where(eq(variants.id, first!.id))
    const stock = await getCardStock([oxford])
    const line = stockLine(stock[oxford]!)
    expect(line).toMatch(/^Only 1 left in (S|M|L|XL|XXL|3XL)$/)
    execSync('npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  })

  it('ignores ids that are not products and returns nothing for none', async () => {
    expect(await getCardStock([])).toEqual({})
    expect(await getCardStock([-1, 0, 1.5, 999_999])).toEqual({})
  })
})

describe('getVariantStock', () => {
  it('reads live stock for every variant of the products asked for', async () => {
    const oxford = await productId('the-oxford-shirt')
    const denim = await productId('the-denim-shirt')
    const stock = await getVariantStock([oxford, denim])
    const expected = { ...(await getStock(oxford)), ...(await getStock(denim)) }
    expect(stock).toEqual(expected)
    expect(Object.keys(stock)).toHaveLength(Object.keys(expected).length)
  })

  it('never reports negative stock', async () => {
    const oxford = await productId('the-oxford-shirt')
    const [first] = await db.select({ id: variants.id }).from(variants).where(eq(variants.productId, oxford)).limit(1)
    await db.update(variants).set({ stock: -2 }).where(eq(variants.id, first!.id))
    const stock = await getVariantStock([oxford])
    expect(stock[first!.id]).toBe(0)
    execSync('npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  })

  it('reads at most the products a look can hold', async () => {
    const oxford = await productId('the-oxford-shirt')
    const filler = Array.from({ length: MAX_PRODUCTS_PER_READ }, (_, i) => 900_000 + i)
    expect(await getVariantStock([...filler, oxford])).toEqual({})
    expect(Object.keys(await getVariantStock([oxford, ...filler])).length).toBeGreaterThan(0)
  })
})

describe('getLookPieces', () => {
  it('keeps the order given, with colours, sizes by colour and the main photograph', async () => {
    const pieces = await getLookPieces(['the-denim-shirt', 'the-chambray-shirt', 'the-oxford-shirt'])
    expect(pieces.map((p) => p.slug)).toEqual(['the-denim-shirt', 'the-chambray-shirt', 'the-oxford-shirt'])
    const shirt = pieces[0]!
    const product = (await getProduct('the-denim-shirt'))!
    expect(shirt).toMatchObject({
      id: product.id,
      href: '/products/the-denim-shirt',
      name: 'The Denim Shirt',
      fabricLine: 'in denim',
      price: product.price,
      sizeSystem: 'shirt',
      swatchImage: product.fabric?.swatchImage,
    })
    expect(shirt.colours.map((c) => c.name)).toEqual(product.colours.map((c) => c.name))
    expect(shirt.variants).toHaveLength(product.variants.length)
    // The main photograph is the first colour's front.
    expect(shirt.image.src).toBe(product.images.find((i) => i.role === 'main')!.src)
    expect(shirt.image.alt.length).toBeGreaterThan(10)
  })

  it('leaves out products that are missing or no longer sold, and repeats', async () => {
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-chambray-shirt'))
    try {
      const pieces = await getLookPieces(['the-denim-shirt', 'no-such-shirt', 'the-chambray-shirt', 'the-denim-shirt'])
      expect(pieces.map((p) => p.slug)).toEqual(['the-denim-shirt'])
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-chambray-shirt'))
    }
  })
})

describe('countNewArrivals', () => {
  it('counts every active new arrival, beyond the cards the home page shows, and none for women', async () => {
    const expected = PRODUCTS.filter((p) => p.isNew).length
    expect(expected).toBeGreaterThan(0)
    expect(await countNewArrivals('men')).toBe(expected)
    // The shop sells men only (MONOCUFF.md §3).
    expect(await countNewArrivals('women')).toBe(0)
    const linen = await productId('the-linen-shirt')
    await db.update(products).set({ status: 'archived' }).where(eq(products.id, linen))
    try {
      expect(await countNewArrivals('men')).toBe(PRODUCTS.filter((p) => p.isNew && p.slug !== 'the-linen-shirt').length)
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.id, linen))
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
      '/credits',
    ]) {
      expect(paths).toContain(path)
    }
    // Gift cards are not offered (MONOCUFF.md §5): no page for them.
    expect(paths).not.toContain('/gift-cards')
    const rows = await db.select({ slug: fabrics.slug }).from(fabrics)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(paths).toContain(`/fabrics/${row.slug}`)
    for (const missing of ['/help', '/legal', '/services', '/journal/', '/about/']) expect(paths).not.toContain(missing)
    expect(new Set(paths).size).toBe(paths.length)
  })
})

describe('a database loaded before gift cards were taken out (MONOCUFF.md §5)', () => {
  it('loses the fixed /gift-cards page, its versions and the menus’ links to it with migration 0010', async () => {
    type Menus = { menuLinks: { label: string; href: string }[]; footer: { columns: { title: string; links: { label: string; href: string }[] }[] } }
    // As the earlier starting content stored them: a fixed page with a version, and links to it in the phone menu and the footer.
    const [credits] = await db.select().from(contentPages).where(eq(contentPages.href, '/credits'))
    const [page] = await db
      .insert(contentPages)
      .values({ href: '/gift-cards', section: 'house', slug: 'gift-cards', fixed: true, sort: 99, published: credits!.published, status: 'published' })
      .returning({ id: contentPages.id })
    await db.insert(contentRevisions).values({ kind: 'page', ref: String(page!.id), version: 1, snapshot: credits!.published, state: 'published', note: 'Starting content' })
    const menus = async () => (await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.menus')))[0]!.published as Menus
    const before = await menus()
    const link = { label: 'Gift cards', href: '/gift-cards' }
    const older: Menus = {
      ...before,
      menuLinks: [before.menuLinks[0]!, link, ...before.menuLinks.slice(1)],
      footer: { ...before.footer, columns: before.footer.columns.map((c, i) => (i === 0 ? { ...c, links: [...c.links.slice(0, 2), link, ...c.links.slice(2)] } : c)) },
    }
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'settings.menus'))
    expect(await readEditorialPaths()).toContain('/gift-cards')

    // The migration's statements, as scripts/migrate.ts runs them; a second run changes nothing.
    const statements = readFileSync('drizzle/0010_remove_gift_cards_page.sql', 'utf8').split('--> statement-breakpoint')
    for (const run of [1, 2]) {
      for (const statement of statements) await db.execute(sql.raw(statement))
      expect(await db.select().from(contentPages).where(eq(contentPages.href, '/gift-cards')), `run ${run}`).toEqual([])
      expect(await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'page'), eq(contentRevisions.ref, String(page!.id))))).toEqual([])
      // Every other link stays where it was.
      expect(await menus()).toEqual(before)
    }
    expect(await readEditorialPaths()).not.toContain('/gift-cards')
    expect(await db.select().from(contentPages).where(eq(contentPages.href, '/credits'))).toHaveLength(1)
  })
})

describe('lookStockAction', () => {
  it('returns live stock for the pieces of a look', async () => {
    const oxford = await productId('the-oxford-shirt')
    const result = await lookStockAction([oxford])
    expect(result).toEqual({ ok: true, stock: await getStock(oxford) })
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
