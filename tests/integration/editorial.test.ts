import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { and, eq, sql } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { lookStockAction } from '@/app/actions/editorial'
import { STARTING_LOW_STOCK, stockLine } from '@/lib/product-display'
import { getProduct, getStock } from '@/server/catalog'
import { PRODUCTS } from '@/server/data/catalogue'
import { db } from '@/server/db/client'
import { contentPages, contentRevisions, fabrics, journalStories, products, siteDocuments, variants } from '@/server/db/schema'
import { SHOWN_PRODUCTS } from '../shown-products'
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
    const line = stockLine(stock[oxford]!, STARTING_LOW_STOCK)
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
    const expected = SHOWN_PRODUCTS.filter((p) => p.isNew).length
    expect(expected).toBeGreaterThan(0)
    expect(await countNewArrivals('men')).toBe(expected)
    // The shop sells men only (STITCHFORD.md §3).
    expect(await countNewArrivals('women')).toBe(0)
    const linen = await productId('the-linen-shirt')
    await db.update(products).set({ status: 'archived' }).where(eq(products.id, linen))
    try {
      expect(await countNewArrivals('men')).toBe(SHOWN_PRODUCTS.filter((p) => p.isNew && p.slug !== 'the-linen-shirt').length)
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.id, linen))
    }
  })
})

describe('readEditorialPaths', () => {
  it('lists the journal, every fabric on the shop and every written page, for the proxy to answer the rest with a 404', async () => {
    const paths = await readEditorialPaths()
    for (const path of [
      '/journal',
      '/journal/how-a-shirt-should-fit',
      '/fabrics',
      '/help/faqs',
      '/legal/terms',
      '/about',
      '/credits',
    ]) {
      expect(paths).toContain(path)
    }
    // Gift cards are not offered (STITCHFORD.md §5), nor fittings, the atelier or careers (§8): no page for them.
    for (const path of ['/gift-cards', '/services/fittings', '/about/atelier', '/about/careers', '/journal/what-happens-at-a-fitting']) expect(paths).not.toContain(path)
    const rows = await db.select({ slug: fabrics.slug }).from(fabrics)
    expect(rows.length).toBeGreaterThan(0)
    // Cotton jersey is off the shop with the T-shirts, its only products (STITCHFORD.md §4.6).
    expect(paths.filter((path) => path.startsWith('/fabrics/')).sort()).toEqual(rows.flatMap((row) => (row.slug === 'cotton-jersey' ? [] : [`/fabrics/${row.slug}`])).sort())
    for (const missing of ['/help', '/legal', '/services', '/journal/', '/about/']) expect(paths).not.toContain(missing)
    expect(new Set(paths).size).toBe(paths.length)
  })
})

describe('a database loaded before gift cards were taken out (STITCHFORD.md §5)', () => {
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

describe('a database loaded before fittings, the atelier and careers were taken out (STITCHFORD.md §8)', () => {
  it('loses those pages, the fitting story, their versions and the menus’ links to them with migration 0012, and names Customer care', async () => {
    type Link = { label: string; href: string }
    type Menus = { nav: { men: Link[] }; services?: Link[]; menuLinks: Link[]; footer: { newsletter: { title: string; text: string }; columns: { title: string; links: Link[] }[] } }
    // As the earlier starting content stored them: the fixed fittings page, the atelier and careers
    // pages, the fitting story, each with a version, and the links to them.
    const [credits] = await db.select().from(contentPages).where(eq(contentPages.href, '/credits'))
    const pages = await db
      .insert(contentPages)
      .values([
        { href: '/services/fittings', section: 'house', slug: 'fittings', fixed: true, sort: 97, published: credits!.published, status: 'published' },
        { href: '/about/atelier', section: 'house', slug: 'atelier', sort: 98, published: credits!.published, status: 'published' },
        { href: '/about/careers', section: 'house', slug: 'careers', sort: 99, published: credits!.published, status: 'published' },
      ])
      .returning({ id: contentPages.id })
    const [care] = await db.select().from(journalStories).where(eq(journalStories.slug, 'caring-for-cotton-and-linen'))
    const [story] = await db
      .insert(journalStories)
      .values({ slug: 'what-happens-at-a-fitting', published: care!.published, status: 'published', storyDate: '2026-10-02', publishedAt: new Date() })
      .returning({ id: journalStories.id })
    await db.insert(contentRevisions).values([
      ...pages.map((page) => ({ kind: 'page' as const, ref: String(page.id), version: 1, snapshot: credits!.published, state: 'published' as const, note: 'Starting content' })),
      { kind: 'story' as const, ref: String(story!.id), version: 1, snapshot: care!.published, state: 'published' as const, note: 'Starting content' },
    ])
    const menus = async () => (await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.menus')))[0]!.published as Menus
    const before = await menus()
    const atelier = { label: 'The atelier', href: '/about/atelier' }
    const fittings = { label: 'Fittings & repairs', href: '/services/fittings' }
    const careers = { label: 'Careers', href: '/about/careers' }
    const book = { label: 'Book a fitting', href: '/services/fittings#book' }
    const older: Menus = {
      ...before,
      nav: { ...before.nav, men: [...before.nav.men, book] },
      services: [{ label: 'Free sleeve and hem alterations', href: '/services/fittings#alterations' }, book],
      menuLinks: [before.menuLinks[0]!, book, ...before.menuLinks.slice(1)],
      footer: {
        ...before.footer,
        newsletter: { title: 'Letters from the atelier', text: 'A monthly letter about fabric, making and new arrivals.' },
        columns: [
          ...before.footer.columns.map((c, i) => (i === 0 ? { ...c, title: 'Client services' } : i === 1 ? { ...c, links: [c.links[0]!, atelier, ...c.links.slice(1), fittings, careers] } : c)),
          // A column of nothing but removed pages goes with them.
          { title: 'Visit us', links: [atelier, fittings] },
        ],
      },
    }
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'settings.menus'))
    expect(await readEditorialPaths()).toEqual(expect.arrayContaining(['/services/fittings', '/about/atelier', '/about/careers', '/journal/what-happens-at-a-fitting']))

    // The migration's statements, as scripts/migrate.ts runs them; a second run changes nothing.
    const statements = readFileSync('drizzle/0012_remove_fittings_atelier_careers.sql', 'utf8').split('--> statement-breakpoint')
    for (const run of [1, 2]) {
      for (const statement of statements) await db.execute(sql.raw(statement))
      for (const href of ['/services/fittings', '/about/atelier', '/about/careers']) {
        expect(await db.select().from(contentPages).where(eq(contentPages.href, href)), `${href}, run ${run}`).toEqual([])
      }
      expect(await db.select().from(journalStories).where(eq(journalStories.slug, 'what-happens-at-a-fitting'))).toEqual([])
      for (const page of pages) expect(await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'page'), eq(contentRevisions.ref, String(page.id))))).toEqual([])
      expect(await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'story'), eq(contentRevisions.ref, String(story!.id))))).toEqual([])
      // Every other link stays where it was; the column is Customer care and the newsletter has the words of the time.
      const newsletter = { title: 'New shirts, once a month', text: 'One email when new shirts and colours arrive, and nothing in between.' }
      expect(await menus(), `run ${run}`).toEqual({ ...before, footer: { ...before.footer, newsletter } })
    }
    await db.update(siteDocuments).set({ published: before }).where(eq(siteDocuments.key, 'settings.menus'))
    const paths = await readEditorialPaths()
    for (const path of ['/services/fittings', '/about/atelier', '/about/careers', '/journal/what-happens-at-a-fitting']) expect(paths).not.toContain(path)
    expect(await db.select().from(contentPages).where(eq(contentPages.href, '/credits'))).toHaveLength(1)
    expect(await db.select().from(journalStories).where(eq(journalStories.slug, 'caring-for-cotton-and-linen'))).toHaveLength(1)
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
