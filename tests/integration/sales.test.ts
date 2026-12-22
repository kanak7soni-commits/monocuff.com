import { execFileSync } from 'node:child_process'
import { and, asc, desc, eq, gt } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { changeProductsAction, clearSaleDatesAction, endSaleAction, setSaleAction, type BulkResult } from '@/app/actions/admin/bulk'
import { updatePriceAction } from '@/app/actions/admin/products'
import { istDateTimeValue } from '@/lib/admin-orders'
import { EMPTY_QUERY } from '@/lib/listing'
import { signInStaff } from '@/server/admin/auth'
import { duplicateProduct, getOfficeProduct } from '@/server/admin/products'
import { listSales, saleCandidates } from '@/server/admin/sales'
import { addToBag, getCart } from '@/server/cart'
import { getProduct } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, notifyRequests, productPrices, products, rateLimitHits, staff, staffActions, variants } from '@/server/db/schema'
import { getCollection, getListingPage } from '@/server/listing'
import { lifeUntil, settleSales } from '@/server/sale-dates'

/*
 * One change to several products (Catalogue, Products) and the sales set on them, against a real
 * database: each product changed or refused by its own rules, every sale price through the one
 * record of prices, and a sale that starts and ends by itself at the moment set, for the shop, the
 * bag and the office alike.
 */

const cache = vi.hoisted(() => ({ lives: [] as unknown[] }))
vi.mock('next/cache', () => ({
  cacheLife: (life: unknown) => void cache.lives.push(life),
  cacheTag: () => {},
  updateTag: () => {},
  revalidateTag: () => {},
  refresh: () => {},
}))

const OXFORD = 'the-oxford-shirt'
const LINEN = 'the-linen-shirt'
let owner: Browser
let assistant: Browser

/** The starting catalogue again, with the staff signed in to it. */
async function start() {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  const signIn = async (email: string) => {
    const browser = newBrowser()
    if (!(await asBrowser(browser, () => signInStaff(email, 'stitchford-office-2026'))).ok) throw new Error(`could not sign in ${email}`)
    return browser
  }
  owner = await signIn('priya@stitchford.com')
  assistant = await signIn('neha@stitchford.com')
}

beforeAll(start, 180_000)

beforeEach(() => {
  cache.lives = []
})

function act(action: (previous: null, form: FormData) => Promise<BulkResult>, fields: Record<string, string>, browser = owner): Promise<BulkResult> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return asBrowser(browser, () => action(null, form))
}

const row = async (slug: string) => (await db.select().from(products).where(eq(products.slug, slug)))[0]!
const record = async (slug: string) => db.select().from(productPrices).where(eq(productPrices.productId, (await row(slug)).id)).orderBy(asc(productPrices.startsAt), asc(productPrices.id))
const onSale = async () => (await getListingPage((await getCollection('men', 'sale'))!, EMPTY_QUERY)).matches.map((item) => item.slug)
/** A start or an end in the form's own fields. */
const at = (name: 'start' | 'end', moment: Date) => {
  const [date, time] = istDateTimeValue(moment).split('T') as [string, string]
  return { [`${name}Date`]: date, [`${name}Time`]: time }
}
const hours = (n: number) => new Date(Math.floor(Date.now() / 60_000) * 60_000 + n * 3_600_000)

describe('a sale on several products', () => {
  it('sets a percentage on each, refuses the ones it cannot, and lists them in Sale', async () => {
    const [oxford, linen] = [await row(OXFORD), await row(LINEN)]
    expect(oxford.compareAtPrice).toBeNull()
    expect(await act(setSaleAction, { products: OXFORD, kind: 'percent', percent: '0' })).toMatchObject({ ok: false, fieldErrors: { percent: expect.any(String) } })
    const set = await act(setSaleAction, { products: `${OXFORD},${LINEN}`, kind: 'percent', percent: '20' })
    expect(set).toMatchObject({ ok: true, message: '2 products now on sale.', outcomes: [{ slug: OXFORD, ok: true }, { slug: LINEN, ok: true }] })
    const sale = await row(OXFORD)
    expect(sale).toMatchObject({ price: Math.round((oxford.price * 0.8) / 100) * 100, compareAtPrice: oxford.price, priorPrice: oxford.price })
    expect((await record(OXFORD)).at(-1)).toMatchObject({ price: sale.price, priorPrice: oxford.price, endsAt: null })
    expect(await onSale()).toEqual(expect.arrayContaining([OXFORD, LINEN]))

    // One price no lower than a product's own is refused for it.
    const mixed = await act(setSaleAction, { products: `${OXFORD},${LINEN}`, kind: 'price', price: String(Math.min(oxford.price, linen.price) / 100) })
    expect(mixed.ok && mixed.outcomes!.filter((outcome) => !outcome.ok).length).toBeGreaterThan(0)

    expect(await act(endSaleAction, { products: `${OXFORD},${LINEN}` })).toMatchObject({ ok: true, message: '2 products no longer on sale.' })
    expect(await row(OXFORD)).toMatchObject({ price: oxford.price, compareAtPrice: null, priorPrice: null, saleEndsAt: null })
    expect(await onSale()).not.toContain(OXFORD)
    expect(await act(setSaleAction, { products: OXFORD, kind: 'percent', percent: '20' }, assistant)).toMatchObject({ ok: false })
  })

  it('starts and ends by itself at the moments set, in the shop, the bag and the record of prices', async () => {
    await start()
    const { price, id } = await row(OXFORD)
    const [starts, ends] = [hours(2), hours(5)]
    expect(await act(setSaleAction, { products: OXFORD, kind: 'price', price: String((price - 200_00) / 100), ...at('start', starts), ...at('end', ends) })).toMatchObject({ ok: true, message: expect.stringContaining('The Oxford Shirt') })
    expect(await row(OXFORD)).toMatchObject({ price, nextSalePrice: price - 200_00, saleStartsAt: starts, saleEndsAt: ends })
    expect(await onSale()).not.toContain(OXFORD)
    expect(await listSales()).toEqual(expect.arrayContaining([expect.objectContaining({ slug: OXFORD, salePrice: null, next: { price: price - 200_00, startsAt: starts, endsAt: ends } })]))
    // Nothing the shop keeps outlives the start (the shortest life of what a page reads is the page's).
    cache.lives.length = 0
    await getProduct(OXFORD)
    // The product's own life; the settings it reads keep theirs.
    expect(cache.lives).toContainEqual(expect.objectContaining({ expire: expect.toSatisfy((seconds: number) => seconds > 3_600 && seconds <= 7_200) }))

    expect(await settleSales(new Date(starts.getTime() + 1_000))).toEqual(ends)
    expect(await row(OXFORD)).toMatchObject({ price: price - 200_00, compareAtPrice: price, priorPrice: price, nextSalePrice: null, saleStartsAt: null, saleEndsAt: ends })
    expect((await record(OXFORD)).at(-1)).toMatchObject({ price: price - 200_00, startsAt: starts, endsAt: null })
    expect((await getProduct(OXFORD))!.price).toBe(price - 200_00)
    expect(await onSale()).toContain(OXFORD)

    expect(await settleSales(ends)).toBeNull()
    expect(await row(OXFORD)).toMatchObject({ price, compareAtPrice: null, priorPrice: null, saleEndsAt: null })
    expect((await record(OXFORD)).slice(-2)).toMatchObject([{ price: price - 200_00, startsAt: starts, endsAt: ends }, { price, startsAt: ends, endsAt: null }])

    // A bag read after both moments have passed settles them itself.
    const [variant] = await db.select().from(variants).where(eq(variants.productId, id)).limit(1)
    await db.update(variants).set({ stock: 5 }).where(eq(variants.id, variant!.id))
    const shopper = newBrowser()
    await asBrowser(shopper, () => addToBag(variant!.id))
    await db.update(products).set({ nextSalePrice: price - 300_00, saleStartsAt: new Date(ends.getTime() - 60_000) }).where(eq(products.id, id))
    vi.useFakeTimers({ now: new Date(ends.getTime() + 60_000), toFake: ['Date'] })
    try {
      expect((await asBrowser(shopper, getCart)).lines[0]!.unitPrice).toBe(price - 300_00)
    } finally {
      vi.useRealTimers()
    }
    await act(endSaleAction, { products: OXFORD })
  })

  it('keeps one sale to come for each product, cancelled on its own, and never copies it', async () => {
    await start()
    const { price } = await row(OXFORD)
    const starts = hours(24)
    const schedule = { products: OXFORD, kind: 'percent', percent: '30', ...at('start', starts) }
    await act(setSaleAction, schedule)
    // The regular price stays above the sale to come.
    const lower = new FormData()
    lower.set('product', OXFORD)
    lower.set('price', '100')
    expect(await asBrowser(owner, () => updatePriceAction(null, lower))).toMatchObject({ ok: false, fieldErrors: { price: expect.stringContaining('set to start') } })
    const [actor] = await db.select().from(staff).where(eq(staff.email, 'priya@stitchford.com'))
    await duplicateProduct(actor!, OXFORD, { name: 'The Copy', slug: 'the-copy', styleCode: '', photographs: false })
    expect(await row('the-copy')).toMatchObject({ price, nextSalePrice: null, saleStartsAt: null, saleEndsAt: null })
    expect((await getOfficeProduct(OXFORD))!.nextSale).toMatchObject({ startsAt: starts, endsAt: null })
    expect(await act(clearSaleDatesAction, { products: OXFORD })).toMatchObject({ ok: true, message: 'The scheduled sale of The Oxford Shirt is cancelled.' })
    expect(await row(OXFORD)).toMatchObject({ price, nextSalePrice: null, saleStartsAt: null })

    // On sale until a set time: a sale to come would replace that end, so it is refused.
    await act(setSaleAction, { products: OXFORD, kind: 'percent', percent: '10', ...at('end', hours(3)) })
    expect(await act(setSaleAction, schedule)).toMatchObject({ outcomes: [{ ok: false, message: expect.stringContaining('End that sale first') }] })
    // Clearing the sale price by hand leaves nothing to end.
    const cleared = new FormData()
    cleared.set('product', OXFORD)
    cleared.set('price', String(price / 100))
    expect(await asBrowser(owner, () => updatePriceAction(null, cleared))).toMatchObject({ ok: true })
    expect(await row(OXFORD)).toMatchObject({ compareAtPrice: null, saleEndsAt: null })
  })

  it('writes no record for a draft: its sale price is judged when it is published', async () => {
    await db.update(products).set({ nextSalePrice: 500_00, saleStartsAt: new Date(Date.now() - 1_000) }).where(eq(products.slug, 'the-copy'))
    await settleSales()
    expect(await row('the-copy')).toMatchObject({ price: 500_00, priorPrice: null, saleStartsAt: null })
    expect(await record('the-copy')).toEqual([])
    expect((await saleCandidates(['the-copy', 'missing'])).map((p) => p.slug)).toEqual(['the-copy'])
  })

  it('never keeps a page for less than it can be held, or past the next start or end', () => {
    const now = new Date('2026-12-01T00:00:00Z')
    const later = (seconds: number) => new Date(now.getTime() + seconds * 1_000)
    expect(lifeUntil('hours', null, now)).toEqual({ stale: 300, revalidate: 3_600, expire: 86_400 })
    expect(lifeUntil('hours', later(1_000), now)).toEqual({ stale: 300, revalidate: 999, expire: 1_000 })
    expect(lifeUntil('minutes', later(10), now)).toEqual({ stale: 300, revalidate: 60, expire: 300 })
  })
})

describe('one change to several products', () => {
  it('publishes, moves to draft and archives, saying what each refused product needs', async () => {
    await db.insert(products).values({ slug: 'unready', name: 'The Unready Shirt', fabricLine: '', side: 'men', categoryId: (await row(OXFORD)).categoryId, price: 0, summary: '', details: { styleCode: 'UR-1', description: [], composition: '', countryOfOrigin: '' } as never, gstRule: (await row(OXFORD)).gstRule, hsn: '', sizeSystem: 'shirt', status: 'draft', sort: -50 } as never)
    expect(await act(changeProductsAction, { change: 'draft', products: `${OXFORD},${LINEN}` })).toMatchObject({ ok: true, message: '2 products moved to draft.' })
    expect((await row(LINEN)).status).toBe('draft')
    const published = await act(changeProductsAction, { change: 'publish', products: `${OXFORD},${LINEN},unready` })
    expect(published).toMatchObject({ ok: true, message: '2 products published.', outcomes: [{ ok: true }, { ok: true }, { slug: 'unready', ok: false, message: expect.stringContaining('The Unready Shirt') }] })
    expect(await act(changeProductsAction, { change: 'archive', products: 'unready' })).toMatchObject({ ok: true, message: expect.stringContaining('archived') })
    expect(await act(changeProductsAction, { change: 'archive', products: OXFORD }, assistant)).toMatchObject({ ok: false })
    expect(await act(changeProductsAction, { change: 'archive', products: '' })).toMatchObject({ ok: false })
  })

  it('changes the category, and takes the products of a hidden one off the shop', async () => {
    const [hidden] = await db.insert(categories).values({ side: 'men', slug: 'spring', name: 'Spring', hidden: true, sort: 90 }).returning()
    const before = await row(LINEN)
    const moved = await act(changeProductsAction, { change: 'category', categoryId: String(hidden!.id), products: `${LINEN},${OXFORD}` })
    expect(moved).toMatchObject({ ok: true, message: '2 products moved.', outcomes: [{ message: expect.stringContaining('hidden from the shop') }, {}] })
    expect(await row(LINEN)).toMatchObject({ categoryId: hidden!.id, version: before.version + 1 })
    expect((await record(LINEN)).at(-1)!.endsAt).not.toBeNull()
    expect(await getProduct(LINEN)).toBeNull()
    await act(changeProductsAction, { change: 'category', categoryId: String(before.categoryId), products: LINEN })
    expect(await getProduct(LINEN)).not.toBeNull()
  })

  it('tells the customers waiting for a size when it moves out of a hidden category', async () => {
    const TEE = 'the-crew-neck-t-shirt'
    const before = await row(TEE)
    const idOf = async (slug: string) => String((await db.select().from(categories).where(eq(categories.slug, slug)))[0]!.id)
    const [size] = await db.select().from(variants).where(and(eq(variants.productId, before.id), gt(variants.stock, 0)))
    await db.insert(notifyRequests).values({ variantId: size!.id, contact: 'waiting@example.in' })
    const waiting = async () => (await db.select().from(notifyRequests).where(eq(notifyRequests.contact, 'waiting@example.in')))[0]!.notifiedAt
    expect(await act(changeProductsAction, { change: 'category', categoryId: await idOf('oxford-shirts'), products: TEE })).toMatchObject({ ok: true, message: 'The Crew Neck T-Shirt moved to Oxford shirts. 1 message has been queued for a customer to say it is in stock.' })
    expect(await waiting()).not.toBeNull()
    const [entry] = await db.select().from(staffActions).where(eq(staffActions.entityId, TEE)).orderBy(desc(staffActions.id)).limit(1)
    expect(entry).toMatchObject({ action: 'product.updated', detail: { changed: ['categoryId'], notified: 1 } })

    // Still nobody to tell while its new category is hidden, or when it was in the shop already.
    await db.update(notifyRequests).set({ notifiedAt: null }).where(eq(notifyRequests.contact, 'waiting@example.in'))
    expect(await act(changeProductsAction, { change: 'category', categoryId: await idOf('linen-shirts'), products: TEE })).toMatchObject({ ok: true, message: 'The Crew Neck T-Shirt moved to Linen shirts.' })
    expect(await act(changeProductsAction, { change: 'category', categoryId: String(before.categoryId), products: TEE })).toMatchObject({ ok: true, message: expect.stringMatching(/hidden from the shop, and the product with it\.$/) })
    expect(await waiting()).toBeNull()
  })

  it('adds products to New in and takes them out', async () => {
    const slugs = `${LINEN},the-chambray-shirt`
    await act(changeProductsAction, { change: 'new-in', products: slugs })
    expect((await row('the-chambray-shirt')).isNew).toBe(true)
    expect(await act(changeProductsAction, { change: 'not-new-in', products: slugs })).toMatchObject({ ok: true, message: '2 products removed from New in.' })
    expect((await row(LINEN)).isNew).toBe(false)
  })
})
