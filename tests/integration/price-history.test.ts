/**
 * The record of the prices each shirt was offered at and the "was" price worked out from it
 * (STITCHFORD.md §5; src/server/price-history.ts, src/lib/prior-price.ts), against a real database:
 * every way a price or a shirt's place in the shop changes writes the record with it, the shop shows
 * a "was" price and a place in Sale only when the rule allows one, and migrations 0013 and 0015 bring
 * an older database along.
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { getOfficeProduct, setProductStatus, updateProductPrice } from '@/server/admin/products'
import { getProduct, listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, contentPages, productPrices, products, siteDocuments, staff, staffActions } from '@/server/db/schema'
import { getListingItems } from '@/server/listing'
import { getSettings } from '@/server/site'
import { productJsonLd } from '@/lib/structured-data'

const DAY = 86_400_000
const SLUG = 'the-poplin-shirt'

let manager: { id: string; role: 'manager' }

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  const [row] = await db.select({ id: staff.id }).from(staff).where(eq(staff.email, 'arjun@stitchford.com'))
  manager = { id: row!.id, role: 'manager' }
}, 120_000)

async function shirt(slug = SLUG) {
  const [row] = await db.select().from(products).where(eq(products.slug, slug))
  return row!
}

async function record(slug = SLUG) {
  const rows = await db
    .select({ price: productPrices.price, was: productPrices.priorPrice, from: productPrices.startsAt, until: productPrices.endsAt })
    .from(productPrices)
    .innerJoin(products, eq(products.id, productPrices.productId))
    .where(eq(products.slug, slug))
    .orderBy(asc(productPrices.startsAt), asc(productPrices.id))
  return rows
}

/** Puts a shirt in the shop at a regular price, with a record of its own: [price, from, until] in days before now. */
async function offeredAt(price: number, periods: [price: number, from: number, until: number | null][], slug = SLUG) {
  const { id } = await shirt(slug)
  const now = Date.now()
  await db.update(products).set({ price, compareAtPrice: null, priorPrice: null, reducedSince: null, status: 'active' }).where(eq(products.id, id))
  await db.delete(productPrices).where(eq(productPrices.productId, id))
  await db.insert(productPrices).values(periods.map(([p, from, until]) => ({ productId: id, price: p, startsAt: new Date(now - from * DAY), endsAt: until == null ? null : new Date(now - until * DAY) })))
}

const change = (price: number, salePrice: number | null, slug = SLUG) => updateProductPrice(manager, slug, { price, salePrice })
/** The prices the page's structured data gives: each amount, and whether it is the struck-through one. */
async function structuredPrices() {
  const node = productJsonLd((await getProduct(SLUG))!, await getSettings()) as unknown as { offers: { priceSpecification: { price: string; priceType?: string }[] } }
  return node.offers.priceSpecification.map((s) => [s.price, s.priceType])
}
const inSale = async () => (await listProducts({ side: 'men', onSale: true })).map((p) => p.slug)

/** The shop and its record agree: a shirt in the shop has one open period, at its price and its "was"; one out of it, or in a hidden category, has none. */
async function expectRecorded() {
  const rows = await db
    .select({ slug: products.slug, status: products.status, hidden: categories.hidden, price: products.price, was: products.priorPrice, open: sql<number>`count(${productPrices.id})::int`, at: sql<number | null>`min(${productPrices.price})`, shown: sql<number | null>`min(${productPrices.priorPrice})` })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(productPrices, and(eq(productPrices.productId, products.id), sql`${productPrices.endsAt} is null`))
    .groupBy(products.id, categories.id)
  for (const row of rows) {
    const expected = row.status === 'active' && !row.hidden ? { open: 1, at: row.price, shown: row.was } : { open: 0, at: null, shown: null }
    expect({ slug: row.slug, open: row.open, at: row.at, shown: row.shown }).toEqual({ slug: row.slug, ...expected })
  }
  // No two periods of a shirt overlap.
  const overlaps = await db.execute(sql`select a.id from product_prices a join product_prices b on a.product_id = b.product_id and a.id < b.id
    where a.starts_at < coalesce(b.ends_at, 'infinity') and b.starts_at < coalesce(a.ends_at, 'infinity') and a.starts_at is distinct from a.ends_at and b.starts_at is distinct from b.ends_at`)
  expect(overlaps).toHaveLength(0)
}

describe('the record the shop starts with', () => {
  it('has every shirt on offer at its price, and the shirt on sale at its regular price before the cut', async () => {
    await expectRecorded()
    expect((await record('the-chambray-shirt')).map((p) => [p.price, p.was])).toEqual([
      [1_049_00, null],
      [899_00, 1_049_00],
    ])
    expect(await getProduct('the-chambray-shirt')).toMatchObject({ price: 899_00, priorPrice: 1_049_00, mrp: 1_049_00 })
    expect(await inSale()).toEqual(['the-chambray-shirt'])
  })
})

describe('a price changed in the office', () => {
  beforeEach(() => offeredAt(849_00, [[849_00, 90, null]]))

  it('shows the price it was cut from, puts the shirt in Sale and records both prices', async () => {
    const before = Date.now()
    expect(await change(849_00, 749_00)).toEqual({ ok: true, message: 'Price saved. The Poplin Shirt is now ₹749, was ₹849, and appears in Sale.' })
    const row = await shirt()
    expect(row).toMatchObject({ price: 749_00, compareAtPrice: 849_00, priorPrice: 849_00 })
    expect(row.reducedSince!.getTime()).toBeGreaterThanOrEqual(before)
    const periods = await record()
    expect(periods.map((p) => [p.price, p.was])).toEqual([
      [849_00, null],
      [749_00, 849_00],
    ])
    expect(periods[0]!.until).toEqual(periods[1]!.from)
    expect(periods[1]!.until).toBeNull()
    await expectRecorded()

    // The shop: the card, the product page, the Sale filter's items and the structured data.
    expect(await inSale()).toContain(SLUG)
    expect(await getProduct(SLUG)).toMatchObject({ price: 749_00, priorPrice: 849_00, mrp: 849_00 })
    expect((await getListingItems('men', 'sale', 'sale')).find((i) => i.slug === SLUG)).toMatchObject({ price: 749_00, priorPrice: 849_00 })
    expect(await structuredPrices()).toEqual([
      ['749.00', undefined],
      ['849.00', 'https://schema.org/StrikethroughPrice'],
    ])

    // The audit log keeps what was typed and the "was" price shown.
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.entityId, SLUG), eq(staffActions.action, 'product.price_changed'))).orderBy(desc(staffActions.id)).limit(1)
    expect(entry!.detail).toMatchObject({ from: { price: 849_00, salePrice: null, priorPrice: null }, to: { price: 849_00, salePrice: 749_00, priorPrice: 849_00 } })
  })

  it('shows no "was" price after the regular price is raised to make a cut look bigger', async () => {
    expect(await change(1_199_00, 849_00)).toEqual({ ok: true, message: 'Price saved. The Poplin Shirt is now ₹849, with no “was” price.' })
    expect(await shirt()).toMatchObject({ price: 849_00, compareAtPrice: 1_199_00, priorPrice: null, reducedSince: null })
    expect(await inSale()).not.toContain(SLUG)
    // The MRP is still declared on the page; it is not a "was" price.
    expect(await getProduct(SLUG)).toMatchObject({ price: 849_00, priorPrice: null, mrp: 1_199_00 })
    expect(await structuredPrices()).toEqual([['849.00', undefined]])
    // The price customers pay did not change, so neither did the record.
    expect((await record()).map((p) => [p.price, p.was])).toEqual([[849_00, null]])

    // Raised for real and then cut: the lowest of the 30 days is what it was before the raise.
    await change(1_199_00, null)
    expect(await change(1_199_00, 799_00)).toMatchObject({ message: 'Price saved. The Poplin Shirt is now ₹799, was ₹849, and appears in Sale.' })
    await expectRecorded()
  })

  it('takes a second cut from the first sale price, and a raised sale price shows none', async () => {
    await change(849_00, 799_00)
    expect(await change(849_00, 749_00)).toMatchObject({ message: 'Price saved. The Poplin Shirt is now ₹749, was ₹799, and appears in Sale.' })
    expect(await change(849_00, 779_00)).toMatchObject({ message: 'Price saved. The Poplin Shirt is now ₹779, with no “was” price.' })
    expect((await record()).map((p) => [p.price, p.was])).toEqual([
      [849_00, null],
      [799_00, 849_00],
      [749_00, 799_00],
      [779_00, null],
    ])
    await expectRecorded()
  })

  it('keeps the "was" price while only the regular price changes, and drops it when the sale ends', async () => {
    await change(849_00, 749_00)
    const { reducedSince } = await shirt()
    expect(await change(899_00, 749_00)).toMatchObject({ message: 'Price saved. The Poplin Shirt is now ₹749, was ₹849, and appears in Sale.' })
    expect(await shirt()).toMatchObject({ compareAtPrice: 899_00, priorPrice: 849_00, reducedSince })
    expect(await record()).toHaveLength(2)
    expect(await change(849_00, null)).toEqual({ ok: true, message: 'Price saved. The Poplin Shirt is now ₹849.' })
    expect(await shirt()).toMatchObject({ price: 849_00, compareAtPrice: null, priorPrice: null, reducedSince: null })
    expect(await inSale()).not.toContain(SLUG)
    expect((await record()).map((p) => [p.price, p.was]).at(-1)).toEqual([849_00, null])
    await expectRecorded()
  })

  it('counts a sale that ended ten days ago, and not one that ended 31 days ago', async () => {
    await offeredAt(849_00, [
      [849_00, 90, 20],
      [699_00, 20, 10],
      [849_00, 10, null],
    ])
    expect((await getOfficeProduct(SLUG))!.lowestRecentPrice).toBe(699_00)
    expect(await change(849_00, 749_00)).toMatchObject({ message: 'Price saved. The Poplin Shirt is now ₹749, with no “was” price.' })
    expect(await change(849_00, 649_00)).toMatchObject({ message: 'Price saved. The Poplin Shirt is now ₹649, was ₹699, and appears in Sale.' })

    await offeredAt(849_00, [
      [849_00, 90, 45],
      [699_00, 45, 31],
      [849_00, 31, null],
    ])
    expect(await change(849_00, 749_00)).toMatchObject({ message: 'Price saved. The Poplin Shirt is now ₹749, was ₹849, and appears in Sale.' })
  })

  it('records two changes made at the same moment one after the other', async () => {
    const results = await Promise.all([change(849_00, 799_00), change(849_00, 749_00), change(899_00, null)])
    expect(results.every((r) => r.ok)).toBe(true)
    expect(await record()).toHaveLength(4)
    await expectRecorded()
  })

  it('keeps the record in order when this server’s clock is behind the one that wrote it', async () => {
    const { id } = await shirt()
    const ahead = new Date(Date.now() + 60_000)
    await db.delete(productPrices).where(eq(productPrices.productId, id))
    await db.insert(productPrices).values({ productId: id, price: 849_00, startsAt: ahead })
    expect(await change(849_00, 749_00)).toMatchObject({ ok: true })
    expect((await record()).map((p) => p.from.getTime())).toEqual([ahead.getTime(), ahead.getTime()])
    await expectRecorded()
  })

  it('writes nothing when the price is unchanged or refused', async () => {
    const before = await record()
    expect(await change(849_00, null)).toEqual({ ok: true, message: 'No changes to save.' })
    expect(await change(849_00, 899_00)).toMatchObject({ ok: false })
    expect(await record()).toEqual(before)
  })
})

describe('a shirt taken out of the shop and put back', () => {
  beforeEach(() => offeredAt(849_00, [[849_00, 90, null]]))

  it('ends its period, and carries its reduction on when it comes back at the same price', async () => {
    await change(849_00, 749_00)
    const { reducedSince } = await shirt()
    expect(await setProductStatus(manager, SLUG, 'archived')).toMatchObject({ ok: true })
    expect((await record()).at(-1)!.until).not.toBeNull()
    await expectRecorded()
    expect(await getOfficeProduct(SLUG)).toMatchObject({ status: 'archived', priorPrice: 849_00, lowestRecentPrice: 749_00 })
    expect(await setProductStatus(manager, SLUG, 'active')).toMatchObject({ ok: true })
    expect(await shirt()).toMatchObject({ priorPrice: 849_00, reducedSince })
    expect((await record()).map((p) => [p.price, p.was])).toEqual([
      [849_00, null],
      [749_00, 849_00],
      [749_00, 849_00],
    ])
    await expectRecorded()
  })

  it('records nothing for a price changed while it is out, and judges it when it goes back in', async () => {
    await setProductStatus(manager, SLUG, 'draft')
    expect(await change(849_00, 699_00)).toEqual({ ok: true, message: 'Price saved. The Poplin Shirt is now ₹699. Its “was” price is calculated when it is published.' })
    expect(await record()).toHaveLength(1)
    expect(await shirt()).toMatchObject({ price: 699_00, compareAtPrice: 849_00, priorPrice: null })
    // The office says what publishing it will show.
    expect(await getOfficeProduct(SLUG)).toMatchObject({ salePrice: 699_00, priorPrice: 849_00 })
    await setProductStatus(manager, SLUG, 'active')
    expect(await shirt()).toMatchObject({ price: 699_00, priorPrice: 849_00 })
    await expectRecorded()
  })

  it('shows no "was" price after more than 30 days away, nor for a shirt never offered before', async () => {
    const { id } = await shirt()
    await db.update(products).set({ status: 'archived', price: 699_00, compareAtPrice: 849_00, priorPrice: 849_00, reducedSince: new Date(Date.now() - 60 * DAY) }).where(eq(products.id, id))
    await db.update(productPrices).set({ price: 699_00, priorPrice: 849_00, endsAt: new Date(Date.now() - 40 * DAY) }).where(eq(productPrices.productId, id))
    expect(await getOfficeProduct(SLUG)).toMatchObject({ priorPrice: null, lowestRecentPrice: null })
    await setProductStatus(manager, SLUG, 'active')
    expect(await shirt()).toMatchObject({ price: 699_00, compareAtPrice: 849_00, priorPrice: null, reducedSince: null })

    await setProductStatus(manager, SLUG, 'draft')
    await db.delete(productPrices).where(eq(productPrices.productId, id))
    await setProductStatus(manager, SLUG, 'active')
    expect(await shirt()).toMatchObject({ priorPrice: null })
    expect((await record()).map((p) => [p.price, p.was])).toEqual([[699_00, null]])
    expect(await inSale()).not.toContain(SLUG)
    await expectRecorded()
  })
})

describe('a database loaded before the record was kept', () => {
  /** A migration's statements, as scripts/migrate.ts runs them. */
  const statements = (file: string) => readFileSync(`drizzle/${file}`, 'utf8').split('--> statement-breakpoint')

  it('starts the record at each shirt’s current price, with no "was" price until the next cut (0013)', async () => {
    const data = statements('0013_prior_price.sql').filter((s) => /^\s*(--[^\n]*\n\s*)*(UPDATE|INSERT)/.test(s))
    expect(data).toHaveLength(2)
    class Undo extends Error {}
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`alter table products drop constraint products_sale_below_regular`)
        await tx.delete(productPrices)
        await tx.update(products).set({ priorPrice: null, reducedSince: null })
        // On sale, a "sale" price above the regular price, and a shirt not in the shop.
        await tx.update(products).set({ price: 899_00, compareAtPrice: 1_049_00 }).where(eq(products.slug, 'the-chambray-shirt'))
        await tx.update(products).set({ price: 999_00, compareAtPrice: 949_00 }).where(eq(products.slug, 'the-oxford-shirt'))
        await tx.update(products).set({ status: 'draft' }).where(eq(products.slug, 'the-denim-shirt'))
        for (const statement of data) await tx.execute(sql.raw(statement))
        const rows = await tx
          .select({ slug: products.slug, regular: products.compareAtPrice, price: productPrices.price, was: productPrices.priorPrice, from: productPrices.startsAt, created: products.createdAt, until: productPrices.endsAt })
          .from(products)
          .leftJoin(productPrices, eq(productPrices.productId, products.id))
        const of = (slug: string) => rows.filter((r) => r.slug === slug)
        expect(of('the-chambray-shirt')).toEqual([expect.objectContaining({ regular: 1_049_00, price: 899_00, was: null, until: null })])
        expect(of('the-chambray-shirt')[0]!.from).toEqual(of('the-chambray-shirt')[0]!.created)
        expect(of('the-oxford-shirt')).toEqual([expect.objectContaining({ regular: null, price: 999_00, was: null })])
        expect(of('the-denim-shirt')).toEqual([expect.objectContaining({ price: null })])
        throw new Undo()
      }),
    ).rejects.toThrow(Undo)
    await expectRecorded()
  })

  it('takes the new words on sale prices where they were never changed, and today’s date (0015)', async () => {
    const terms = async () => (await db.select().from(contentPages).where(eq(contentPages.href, '/legal/terms')))[0]!
    const collections = async () => (await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'collections')))[0]!
    const now = { terms: (await terms()).published, collections: (await collections()).published }
    // The two sentences as an earlier database holds them, and as the migration leaves them.
    const MRP = 'The maximum retail price is on the label, and it is the price you pay'
    const page = (updated: string, sentence: string) => ({ ...(now.terms as object), updated, blocks: [{ type: 'p', text: sentence }] }) as never
    const wasTerms = page('2026-12-18', `${MRP}; a sale price shows the MRP it is reduced from.`)
    const isTerms = page('2026-12-22', `${MRP} unless the shirt has a sale price. The “was” price beside a sale price is the lowest price we offered the shirt at in the 30 days before the reduction; the MRP stays under Product details.`)
    const sale = (was: string) => ({ ...(now.collections as object), note: `Shirts from this and earlier seasons at sale prices.${was} A sale shirt can be returned.` }) as never
    await db.update(contentPages).set({ published: wasTerms, draft: { ...(wasTerms as object), title: 'Terms, being edited' } as never }).where(eq(contentPages.href, '/legal/terms'))
    await db.update(siteDocuments).set({ published: sale('') }).where(eq(siteDocuments.key, 'collections'))
    for (const run of [1, 2]) {
      await db.transaction(async (tx) => {
        for (const statement of statements('0015_was_price_words.sql')) await tx.execute(sql.raw(statement))
      })
      const stored = await terms()
      expect(stored.published, `run ${run}`).toEqual(isTerms)
      expect(stored.draft).toEqual({ ...(isTerms as object), title: 'Terms, being edited' })
      expect((await collections()).published).toEqual(sale(' The “was” price beside each is the lowest we offered it at in the 30 days before the reduction.'))
      expect((await collections()).draft).toBeNull()
    }
    await db.update(siteDocuments).set({ published: now.collections }).where(eq(siteDocuments.key, 'collections'))
    await db.update(contentPages).set({ published: now.terms }).where(eq(contentPages.href, '/legal/terms'))
    await db.update(contentPages).set({ draft: null }).where(eq(contentPages.href, '/legal/terms'))
  })
})
