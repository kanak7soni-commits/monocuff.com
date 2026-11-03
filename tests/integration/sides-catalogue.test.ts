import { execFileSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { SidesSettings } from '@/lib/site/settings'
import { BOTH_OPEN, scopeForState } from '@/lib/sides'
import { getAllProductSlugs, getCategories, getFabrics, getProduct, getProductForOrder, getProductSlugs, listFabrics, listProducts, searchProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { siteDocuments } from '@/server/db/schema'
import { readEditorialPathsWithSides } from '@/server/editorial-paths'
import { countSearchResults, getCollection, getCollectionParams, getListingItems, searchesThatFind } from '@/server/listing'
import { readProductPaths } from '@/server/product-paths'
import { getCompleteTheLook, getYouMayAlsoLike } from '@/server/related'
import { listStories } from '@/server/site'
import { shownAddresses, shownProductSlugs, shownStories } from '@/server/site/shown'
import { getShopScope } from '@/server/site/sides'
import { readShopSides } from '@/server/sides-paths'

/*
 * The sellable rule at the lowest layer (spec/SIDES.md §2.4, §2.5, §23.2), against the seeded
 * catalogue (7 women's products, 3 men's, the unisex Driving Gloves; 5 stories; 5 fabrics), in each
 * state: the catalogue reads, search with the side words (§8.1), the rails (§7), the proxy's lists
 * with their sides (§18.2) and the unfiltered static-params reads (§18.3). The setting is written
 * straight to the database here; tests/integration/sides-office.test.ts turns it through the office.
 */

const WOMEN = ['the-ink-coat', 'the-field-trench', 'the-check-overcoat', 'the-bias-slip', 'the-ecru-trench', 'the-swing-trench', 'the-roll-neck']
const MEN = ['the-reading-coat', 'the-moss-crew', 'the-merino-crew']
const GLOVES = 'the-driving-gloves'

async function setSides(sides: SidesSettings) {
  await db.update(siteDocuments).set({ published: sides }).where(eq(siteDocuments.key, 'settings.sides'))
}
const womenOnly = () => setSides({ women: true, men: false })
const menOnly = () => setSides({ women: false, men: true })
const bothOpen = () => setSides({ women: true, men: true })

beforeAll(() => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
}, 180_000)
beforeEach(bothOpen)
afterAll(bothOpen)

describe('the scope', () => {
  it('reads the stored setting, for the shop and for the proxy', async () => {
    expect((await getShopScope()).state).toBe('both')
    await womenOnly()
    expect(await getShopScope()).toMatchObject({ state: 'women', only: 'women', closed: 'men' })
    expect(await readShopSides()).toEqual({ women: true, men: false })
    await menOnly()
    expect((await getShopScope()).closed).toBe('women')
  })
})

describe('the catalogue reads with Men off', () => {
  it('lists, finds and counts only what is on sale; the gloves stay', async () => {
    const before = (await listProducts({ limit: 50 })).map((p) => p.slug).sort()
    expect(before).toEqual([...WOMEN, ...MEN, GLOVES].sort())
    await womenOnly()
    const listed = (await listProducts({ limit: 50 })).map((p) => p.slug).sort()
    expect(listed).toEqual([...WOMEN, GLOVES].sort())
    expect(await listProducts({ side: 'men' })).toEqual([])
    expect((await searchProducts('coat')).map((p) => p.slug)).not.toContain('the-reading-coat')
    expect((await searchProducts('crew')).map((p) => p.slug)).toEqual([])
    expect(await countSearchResults('crew')).toBe(0)
    expect((await getProductSlugs()).sort()).toEqual([...WOMEN, GLOVES].sort())
  })

  it('answers a men’s product with nothing, and keeps the after-sales read', async () => {
    await womenOnly()
    expect(await getProduct('the-reading-coat')).toBeNull()
    expect((await getProduct('the-ink-coat'))?.slug).toBe('the-ink-coat')
    const gloves = await getProduct(GLOVES)
    expect(gloves?.slug).toBe(GLOVES)
    const reading = await getProductForOrder('the-reading-coat')
    expect(reading?.name).toBe('The Reading Coat')
    expect(reading?.variants.length).toBeGreaterThan(0)
  })

  it('gives the closed side no categories or collections, and counts the unisex pieces on the open side', async () => {
    const womenAccessories = (await getCategories('women')).find((c) => c.slug === 'accessories')
    await womenOnly()
    expect(await getCategories('men')).toEqual([])
    expect(await getCollection('men', 'coats-jackets')).toBeNull()
    expect(await getCollection('men', 'new-in')).toBeNull()
    expect(await getListingItems('men', 'category', 'coats-jackets')).toEqual([])
    expect((await getCollection('women', 'coats-jackets'))?.name).toBe('Coats & jackets')
    expect((await getCategories('women')).find((c) => c.slug === 'accessories')?.count).toBe(womenAccessories?.count)
    await menOnly()
    const menAccessories = await getListingItems('men', 'category', 'accessories')
    expect(menAccessories.map((i) => i.slug)).toEqual([GLOVES])
    expect((await getCategories('men')).find((c) => c.slug === 'accessories')?.count).toBe(1)
  })

  it('hides the fabrics only the closed side uses, and keeps Irish linen', async () => {
    const names = async () => (await getFabrics()).map((f) => f.name)
    expect(await names()).toEqual(['Double-faced wool', 'Loden', 'Lambswool', 'Irish linen', 'Washed silk'])
    await womenOnly()
    expect(await names()).toEqual(['Double-faced wool', 'Irish linen', 'Washed silk'])
    expect((await listFabrics()).filter((f) => f.hidden).map((f) => f.slug)).toEqual(['loden', 'lambswool'])
    await menOnly()
    expect(await names()).toEqual(['Loden', 'Lambswool', 'Irish linen'])
    // Irish linen's "Used for" in its one-side wording; its count line counts sellable items.
    const linen = (await getFabrics()).find((f) => f.slug === 'irish-linen')!
    expect(linen.usedFor).toBe('Shirts')
    expect(linen.count).toBe(0)
  })

  it('leaves the closed side’s stories off the journal, and keeps them for the static params', async () => {
    await womenOnly()
    const slugs = (await listStories()).map((s) => s.slug)
    expect(slugs).not.toContain('making-the-reading-coat')
    expect(slugs).toContain('packing-for-a-winter-city-break')
    expect((await listStories({ everySide: true })).map((s) => s.slug)).toContain('making-the-reading-coat')
    expect((await shownStories()).map((s) => s.slug)).not.toContain('making-the-reading-coat')
  })

  it('narrows what the editors’ picks may show to the side open', async () => {
    await womenOnly()
    const shown = await shownAddresses()
    expect([...shown.collections!].some((c) => c.startsWith('/men'))).toBe(false)
    expect(shown.sides).toEqual(['women'])
    expect((await shownProductSlugs()).sort()).toEqual([...WOMEN, GLOVES].sort())
    // The office's preview reads another scope without touching the shop's.
    expect((await shownProductSlugs(BOTH_OPEN)).sort()).toEqual([...WOMEN, ...MEN, GLOVES].sort())
  })
})

describe('the static params and the proxy’s lists (§18.2, §18.3)', () => {
  it('still list the closed side’s addresses, while the sitemap’s read does not', async () => {
    await womenOnly()
    expect((await getAllProductSlugs()).sort()).toEqual([...WOMEN, ...MEN, GLOVES].sort())
    const params = await getCollectionParams({ everySide: true })
    expect(params).toContainEqual({ side: 'men', category: 'coats-jackets' })
    expect(params).toContainEqual({ side: 'men', category: 'new-in' })
    expect((await getCollectionParams()).some((p) => p.side === 'men')).toBe(false)
    expect(await getProductSlugs()).not.toContain('the-reading-coat')
    expect((await listFabrics(BOTH_OPEN)).map((f) => f.slug)).toContain('loden')
  })

  it('carry each address’s side, so a closed address is told from an unknown one', async () => {
    await womenOnly()
    const products = new Map((await readProductPaths()).map((p) => [p.slug, p.side]))
    expect(products.get('the-reading-coat')).toBe('men')
    expect(products.get('the-ink-coat')).toBe('women')
    expect(products.get(GLOVES)).toBe('unisex')
    expect(products.has('the-unknown-coat')).toBe(false)
    const editorial = new Map((await readEditorialPathsWithSides()).map((p) => [p.path, p.side]))
    expect(editorial.get('/journal/making-the-reading-coat')).toBe('men')
    expect(editorial.get('/journal/packing-for-a-winter-city-break')).toBe('women')
    expect(editorial.get('/journal/wool-that-lasts')).toBeNull()
    expect(editorial.get('/fabrics/loden')).toBe('men')
    expect(editorial.get('/fabrics/double-faced-wool')).toBe('women')
    expect(editorial.get('/fabrics/irish-linen')).toBeNull()
    expect(editorial.get('/help/size-guide')).toBeNull()
  })
})

describe('search with the side words (§8.1)', () => {
  it('finds the women’s coats for “women’s coats” with Women only, and as today with both open', async () => {
    const today = (await searchProducts("women's coats")).map((p) => p.slug)
    await womenOnly()
    const found = (await searchProducts("women's coats")).map((p) => p.slug)
    const coats = ['the-check-overcoat', 'the-ecru-trench', 'the-field-trench', 'the-ink-coat', 'the-swing-trench']
    expect(found).toEqual(expect.arrayContaining(coats))
    expect(found.some((slug) => MEN.includes(slug))).toBe(false)
    // The same as “coats”, which a women's shop now also answers with its coats & jackets.
    expect(found).toEqual((await searchProducts('coats')).map((p) => p.slug))
    expect(await countSearchResults('Women’s coats')).toBe(found.length)
    await bothOpen()
    expect((await searchProducts("women's coats")).map((p) => p.slug)).toEqual(today)
  })

  it('keeps the closed side’s words, so they find nothing', async () => {
    await womenOnly()
    expect(await searchProducts("men's coats")).toEqual([])
    expect(await countSearchResults("men's coats")).toBe(0)
  })

  it('lists every piece on sale for a query of the open side’s words alone', async () => {
    await menOnly()
    expect((await searchProducts('men')).map((p) => p.slug).sort()).toEqual([...MEN, GLOVES].sort())
    expect(await countSearchResults('mens')).toBe(4)
  })

  it('offers only the popular searches that find something', async () => {
    const popular = [{ query: 'Trench coat' }, { query: 'Wool coat' }, { query: 'Loden' }, { query: 'Silk slip' }, { query: 'Merino knitwear' }]
    // With both open, search is as built: “Trench coat” and “Merino knitwear” find no piece by its
    // own words (the shop's search dialog keeps offering them while both sides are open).
    expect((await searchesThatFind(popular)).map((s) => s.query)).toEqual(['Wool coat', 'Loden', 'Silk slip'])
    await womenOnly()
    // Loden finds the Ink Coat and the Field Trench in the colour Loden, so it stays (decision 14).
    expect((await searchesThatFind(popular)).map((s) => s.query)).toEqual(['Trench coat', 'Wool coat', 'Loden', 'Silk slip', 'Merino knitwear'])
    await menOnly()
    expect((await searchesThatFind(popular)).map((s) => s.query)).toEqual(['Wool coat', 'Loden', 'Merino knitwear'])
  })
})

describe('the product rails in each state (§7, decisions 18 and 29)', () => {
  const rails = async (slug: string) => {
    const [look, also] = await Promise.all([getCompleteTheLook(slug), getYouMayAlsoLike(slug)])
    return { look: look.map((c) => c.slug), also: also.items.map((c) => c.slug), link: also.category?.label ?? null }
  }

  it('are exactly as built with both sides open', async () => {
    // The Merino Crew's rail shows one card today; nothing is topped up with both open.
    expect((await rails('the-merino-crew')).also).toEqual(['the-moss-crew'])
    expect((await rails('the-driving-gloves')).link).toBe('All accessories (1)')
  })

  it('follow the checklist with Women only', async () => {
    await womenOnly()
    for (const slug of ['the-ink-coat', 'the-field-trench', 'the-check-overcoat', 'the-ecru-trench', 'the-swing-trench']) {
      const r = await rails(slug)
      expect([r.look.length, r.also.length], slug).toEqual([3, 4])
    }
    for (const slug of ['the-bias-slip', 'the-roll-neck']) {
      const r = await rails(slug)
      expect([r.look.length, r.also.length], slug).toEqual([3, 4])
      expect(r.also).not.toContain(slug)
      for (const piece of r.look) expect(r.also, slug).not.toContain(piece)
    }
    const gloves = await rails(GLOVES)
    // The look keeps only the Ink Coat, so it moves to You may also like and leads it.
    expect(gloves.look).toEqual([])
    expect(gloves.also[0]).toBe('the-ink-coat')
    expect(gloves.also).toHaveLength(4)
    expect(gloves.also.some((s) => MEN.includes(s))).toBe(false)
    // "All accessories (1)" would lead to the page's own piece.
    expect(gloves.link).toBeNull()
  })

  it('follow the checklist with Men only', async () => {
    await menOnly()
    expect(await rails(GLOVES)).toEqual({ look: ['the-reading-coat', 'the-moss-crew'], also: ['the-merino-crew'], link: null })
    const reading = await rails('the-reading-coat')
    expect([reading.look.length, reading.also.length]).toEqual([3, 0])
    for (const slug of ['the-moss-crew', 'the-merino-crew']) {
      const r = await rails(slug)
      expect(r.look.sort(), slug).toEqual(['the-driving-gloves', 'the-reading-coat'])
      expect(r.also, slug).toEqual([slug === 'the-moss-crew' ? 'the-merino-crew' : 'the-moss-crew'])
      expect(r.link, slug).toBe('All knitwear (2)')
    }
  })

  it('never offer a hidden piece', async () => {
    for (const [open, closed] of [[womenOnly, MEN], [menOnly, WOMEN]] as const) {
      await open()
      for (const slug of [...WOMEN, ...MEN, GLOVES]) {
        const r = await rails(slug)
        for (const piece of [...r.look, ...r.also]) expect(closed, `${slug} offers ${piece}`).not.toContain(piece)
      }
    }
  })
})

describe('turning the side back on (§19)', () => {
  it('restores every read exactly as it was', async () => {
    const snapshot = async () => ({
      products: (await listProducts({ limit: 50 })).map((p) => p.slug),
      fabrics: (await getFabrics()).map((f) => [f.slug, f.count, f.usedFor]),
      men: await getCategories('men'),
      women: await getCategories('women'),
      stories: (await listStories()).map((s) => s.slug),
      gloves: await getYouMayAlsoLike(GLOVES),
      search: (await searchProducts('coat')).map((p) => p.slug),
      sitemap: (await getProductSlugs()).sort(),
      scope: await getShopScope(),
    })
    const before = await snapshot()
    await menOnly()
    expect((await snapshot()).products).not.toEqual(before.products)
    await bothOpen()
    expect(await snapshot()).toEqual(before)
    expect(before.scope).toEqual(scopeForState('both'))
  })
})
