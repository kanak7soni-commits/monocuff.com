import { execFileSync } from 'node:child_process'
import { and, asc, desc, eq, gt } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { salesSeen } from './sale-form'
import { asBrowser, newBrowser, type Browser } from './setup'
import { changePricesAction, changeProductsAction, clearSaleDatesAction, endSaleAction, setSaleAction, type BulkResult } from '@/app/actions/admin/bulk'
import { updatePriceAction } from '@/app/actions/admin/products'
import { istDateTimeValue } from '@/lib/admin-orders'
import { asSeen, officePrices } from '@/lib/admin-products'
import { EMPTY_QUERY } from '@/lib/listing'
import { formatINR } from '@/lib/money'
import { productHistoryDetail } from '@/lib/product-history'
import { saleProblem } from '@/lib/sale'
import { signInStaff } from '@/server/admin/auth'
import { duplicateProduct, getOfficeProduct, productHistory } from '@/server/admin/products'
import { listSales, saleCandidates } from '@/server/admin/sales'
import { addToBag, getCart } from '@/server/cart'
import { getProduct } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, collectionProducts, collections, notifyRequests, productPrices, products, rateLimitHits, staff, staffActions, variants } from '@/server/db/schema'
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
  io: async () => {},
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

const ABOUT_A_SALE: readonly unknown[] = [setSaleAction, endSaleAction, clearSaleDatesAction]
/** Sends a form of the office: one about a sale with the prices and sales its page shows now, unless a test opened the page earlier (`seen`). */
async function act(action: (previous: null, form: FormData) => Promise<BulkResult>, fields: Record<string, string>, browser = owner): Promise<BulkResult> {
  const form = new FormData()
  if (ABOUT_A_SALE.includes(action)) form.set('seen', await salesSeen(fields.products!.split(',')))
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return asBrowser(browser, () => action(null, form))
}

const row = async (slug: string) => (await db.select().from(products).where(eq(products.slug, slug)))[0]!
const record = async (slug: string) => db.select().from(productPrices).where(eq(productPrices.productId, (await row(slug)).id)).orderBy(asc(productPrices.startsAt), asc(productPrices.id))
const onSale = async () => (await getListingPage((await getCollection('men', 'sale'))!, EMPTY_QUERY)).matches.map((item) => item.slug)
/** The last line of a product's History, as the office shows it. */
const lastEntry = async (slug: string) => {
  const [entry] = await productHistory((await row(slug)).id)
  return `${entry!.label}: ${productHistoryDetail(entry!)}`
}
/** What Change price sends: the prices as the page showed them. */
async function newPrices(slugs: string[], fields: Record<string, string>, browser = owner): Promise<BulkResult> {
  const seen: Record<string, string> = {}
  for (const slug of slugs) {
    const { price, salePrice } = officePrices(await row(slug))
    seen[slug] = asSeen(price, salePrice)
  }
  return act(changePricesAction, { products: slugs.join(), seen: JSON.stringify(seen), direction: 'raise', kind: 'percent', ending: 'rupee', ...fields }, browser)
}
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

  it('is set only over the price and the sale the page showed', async () => {
    await start()
    const { price } = await row(OXFORD)
    const sale = { products: `${OXFORD},${LINEN}`, kind: 'percent', percent: '30', seen: await salesSeen([OXFORD, LINEN]) }
    // A colleague puts one of the two on sale meanwhile.
    expect(await act(setSaleAction, { products: OXFORD, kind: 'price', price: String((price - 100_00) / 100) })).toMatchObject({ ok: true })
    const theirs = await row(OXFORD)
    expect(await act(setSaleAction, sale)).toMatchObject({
      ok: true,
      message: '1 product now on sale.',
      outcomes: [{ slug: OXFORD, ok: false, message: 'Its price or sale has changed since you opened this page. Check the prices below, then set the sale again.' }, { slug: LINEN, ok: true }],
    })
    expect(await row(OXFORD)).toMatchObject({ price: theirs.price, compareAtPrice: price, priorPrice: price })
    // Sent twice, the second changes nothing: the sale's own price would be the lowest of the 30 days before, and the "was" price would go.
    const linen = await row(LINEN)
    expect(linen.priorPrice).not.toBeNull()
    expect(await act(setSaleAction, { ...sale, products: LINEN })).toMatchObject({ outcomes: [{ slug: LINEN, ok: false }] })
    expect(await row(LINEN)).toMatchObject({ price: linen.price, priorPrice: linen.priorPrice })
    expect(await act(setSaleAction, { ...sale, seen: 'none' })).toEqual({ ok: false, message: 'Please reload the page.' })
  })

  it('is ended or cancelled only as the page showed it', async () => {
    await start()
    const { price } = await row(OXFORD)
    const changed = 'The price or sale of The Oxford Shirt has changed since you opened this page.'
    const [starts, ends] = [hours(1), hours(30)]
    await act(setSaleAction, { products: OXFORD, kind: 'price', price: String((price - 200_00) / 100), ...at('start', starts), ...at('end', ends) })
    const planned = await salesSeen([OXFORD])
    // "Cancel the scheduled sale", pressed once it has begun, would take its end away and leave it on.
    await settleSales(new Date(starts.getTime() + 1_000))
    expect(await act(clearSaleDatesAction, { products: OXFORD, seen: planned })).toEqual({ ok: false, conflict: true, message: changed })
    expect(await row(OXFORD)).toMatchObject({ price: price - 200_00, saleEndsAt: ends })

    // "End every sale", when a colleague has set another on one of the products since: theirs goes on.
    await act(setSaleAction, { products: LINEN, kind: 'percent', percent: '20' })
    const running = await salesSeen([OXFORD, LINEN])
    await act(setSaleAction, { products: OXFORD, kind: 'price', price: String((price - 300_00) / 100), ...at('end', hours(50)) })
    expect(await act(endSaleAction, { products: `${OXFORD},${LINEN}`, seen: running })).toMatchObject({ ok: true, message: `1 product no longer on sale. ${changed}` })
    expect(await row(OXFORD)).toMatchObject({ price: price - 300_00, compareAtPrice: price })
    expect((await row(LINEN)).compareAtPrice).toBeNull()
    // With nothing changed, the button itself says why.
    expect(await act(endSaleAction, { products: OXFORD, seen: running })).toEqual({ ok: false, conflict: true, message: changed })
    expect(await act(endSaleAction, { products: OXFORD })).toMatchObject({ ok: true })
    expect((await row(OXFORD)).price).toBe(price)
  })

  it('is not said to have been changed by a person when it began or ended by itself while the price form was open', async () => {
    await start()
    const arjun = newBrowser()
    expect(await asBrowser(arjun, () => signInStaff('arjun@stitchford.com', 'stitchford-office-2026'))).toMatchObject({ ok: true })
    const { price } = await row(OXFORD)
    const rupees = (paise: number) => String(paise / 100)
    /** The price form of a page opened while the product was sold at `salePrice` until `until`, or was to go on sale then. */
    const save = (seen: { salePrice: number | null; until: Date }, salePrice: number | null) => {
      const form = new FormData()
      const fields = { product: OXFORD, price: rupees(price), salePrice: salePrice === null ? '' : rupees(salePrice), seen: asSeen(price, seen.salePrice), seenUntil: seen.until.toISOString() }
      for (const [name, value] of Object.entries(fields)) form.set(name, value)
      return asBrowser(owner, () => updatePriceAction(null, form))
    }
    const setSale = (off: number, browser = owner) => act(setSaleAction, { products: OXFORD, kind: 'price', price: rupees(price - off), ...at('end', hours(30)) }, browser)
    const aMomentAgo = new Date(Date.now() - 1_000)
    /** Moves what was set for the next days to a moment ago, and what staff did to an hour before. */
    const passes = async (change: Partial<typeof products.$inferInsert>) => {
      await db.update(products).set(change).where(eq(products.slug, OXFORD))
      await db.update(staffActions).set({ createdAt: new Date(Date.now() - 3_600_000) })
    }

    await setSale(200_00)
    await passes({ saleEndsAt: aMomentAgo })
    const during = { salePrice: price - 200_00, until: aMomentAgo }
    expect(await save(during, price - 250_00)).toEqual({ ok: false, conflict: true, message: `The sale ended as scheduled after you opened this page, so the price is now ${formatINR(price)}. Open the latest version to change it.` })
    expect(await row(OXFORD)).toMatchObject({ price, compareAtPrice: null, saleEndsAt: null })
    // A colleague has set another one since: theirs is told of as theirs.
    await setSale(300_00, arjun)
    expect(await save(during, price - 250_00)).toEqual({ ok: false, conflict: true, message: expect.stringMatching(/^Arjun Shah saved this at .+\. Open the latest version to see their changes\.$/) })
    expect((await row(OXFORD)).price).toBe(price - 300_00)
    await act(endSaleAction, { products: OXFORD })

    await passes({ nextSalePrice: price - 150_00, saleStartsAt: aMomentAgo, saleEndsAt: null })
    expect(await save({ salePrice: null, until: aMomentAgo }, price - 100_00)).toEqual({ ok: false, conflict: true, message: `The sale began as scheduled after you opened this page, so the sale price is now ${formatINR(price - 150_00)}. Open the latest version to change it.` })
    expect(await row(OXFORD)).toMatchObject({ price: price - 150_00, compareAtPrice: price })
    // Ended by a colleague before its time.
    await act(endSaleAction, { products: OXFORD }, arjun)
    expect(await save({ salePrice: price - 150_00, until: hours(20) }, price - 100_00)).toMatchObject({ ok: false, message: expect.stringMatching(/^Arjun Shah saved this /) })
  })

  it('replaces the sale to come of a product on sale without an end, as the page says it will', async () => {
    await start()
    const { price } = await row(OXFORD)
    await act(setSaleAction, { products: OXFORD, kind: 'price', price: String((price - 100_00) / 100) })
    const [starts, ends] = [hours(24), hours(48)]
    const schedule = (off: number) => act(setSaleAction, { products: OXFORD, kind: 'price', price: String((price - off) / 100), ...at('start', starts), ...at('end', ends) })
    expect(await schedule(200_00)).toMatchObject({ outcomes: [{ ok: true }] })

    // The end kept is the sale to come's: the sale it is in has none, for the page and for the change alike.
    const [candidate] = await saleCandidates([OXFORD])
    expect(candidate).toMatchObject({ onSale: true, endsAt: null, next: { price: price - 200_00, startsAt: starts } })
    expect(saleProblem(candidate!, price - 250_00, starts)).toBeNull()
    expect(await schedule(250_00)).toMatchObject({ outcomes: [{ ok: true }] })
    expect(await row(OXFORD)).toMatchObject({ price: price - 100_00, compareAtPrice: price, nextSalePrice: price - 250_00, saleStartsAt: starts, saleEndsAt: ends })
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
    const [before, oxford] = [await row(LINEN), await row(OXFORD)]
    const moved = await act(changeProductsAction, { change: 'category', categoryId: String(hidden!.id), products: `${LINEN},${OXFORD}` })
    expect(moved).toMatchObject({ ok: true, message: '2 products moved.', outcomes: [{ message: expect.stringContaining('hidden from the shop') }, {}] })
    expect(await row(LINEN)).toMatchObject({ categoryId: hidden!.id, version: before.version + 1 })
    expect((await record(LINEN)).at(-1)!.endsAt).not.toBeNull()
    expect(await getProduct(LINEN)).toBeNull()
    await act(changeProductsAction, { change: 'category', categoryId: String(before.categoryId), products: LINEN })
    expect(await getProduct(LINEN)).not.toBeNull()
    await act(changeProductsAction, { change: 'category', categoryId: String(oxford.categoryId), products: OXFORD })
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

  it('adds products to New in and takes them out, with the badge that said so when asked', async () => {
    const CHAMBRAY = 'the-chambray-shirt'
    const slugs = `${LINEN},${CHAMBRAY}`
    await db.update(products).set({ isNew: false, label: null }).where(eq(products.slug, CHAMBRAY))
    await db.update(products).set({ isNew: true, label: 'New season' }).where(eq(products.slug, LINEN))
    expect(await act(changeProductsAction, { change: 'new-in', products: slugs })).toMatchObject({ ok: true, message: '1 product added to New in. 1 was in New in already.' })
    expect((await row(CHAMBRAY)).isNew).toBe(true)
    // Left unticked, the badge stays.
    expect(await act(changeProductsAction, { change: 'not-new-in', products: slugs })).toMatchObject({ ok: true, message: '2 products removed from New in.' })
    expect(await row(LINEN)).toMatchObject({ isNew: false, label: 'New season' })
    await act(changeProductsAction, { change: 'new-in', products: LINEN })
    expect(await act(changeProductsAction, { change: 'not-new-in', products: LINEN, removeBadge: 'on' })).toMatchObject({ ok: true, message: 'The Linen Shirt removed from New in. Its badge “New season” has also been removed.' })
    expect(await row(LINEN)).toMatchObject({ isNew: false, label: null })
    expect(await lastEntry(LINEN)).toBe('Details changed: Removed from New in and badge “New season” removed')
    // A product that was not in New in keeps its badge.
    await db.update(products).set({ label: 'Bestseller' }).where(eq(products.slug, CHAMBRAY))
    expect(await act(changeProductsAction, { change: 'not-new-in', products: CHAMBRAY, removeBadge: 'on' })).toMatchObject({ ok: true, message: 'The Chambray Shirt is not in New in.' })
    expect((await row(CHAMBRAY)).label).toBe('Bestseller')
  })

  it('sets and removes a badge, refusing the ones the shop adds by itself', async () => {
    await db.update(products).set({ label: null }).where(eq(products.slug, OXFORD))
    await db.update(products).set({ label: 'Festive edit' }).where(eq(products.slug, LINEN))
    const { version } = await row(OXFORD)
    expect(await act(changeProductsAction, { change: 'badge', products: `${OXFORD},${LINEN}`, label: ' festive edit ' })).toMatchObject({ ok: true, message: '1 product given the badge “Festive edit”. 1 was marked with it already.' })
    expect(await row(OXFORD)).toMatchObject({ label: 'Festive edit', version: version + 1 })
    expect(await lastEntry(OXFORD)).toBe('Details changed: Badge “Festive edit” added')
    for (const label of ['Sale', 'sold out', 'A badge far too long for a card']) expect(await act(changeProductsAction, { change: 'badge', products: OXFORD, label }), label).toMatchObject({ ok: false, fieldErrors: { label: expect.any(String) } })
    expect(await act(changeProductsAction, { change: 'badge', products: `${OXFORD},${LINEN}`, label: '' })).toMatchObject({ ok: true, message: '2 products now without a badge.' })
    expect((await row(LINEN)).label).toBeNull()
    expect(await act(changeProductsAction, { change: 'badge', products: OXFORD, label: 'Festive edit' }, assistant)).toMatchObject({ ok: false })
  })

  it('changes how products are returned, as Edit details keeps it', async () => {
    const { details } = await row(OXFORD)
    const change = (returns: string, slugs = `${OXFORD},${LINEN}`) => act(changeProductsAction, { change: 'returns', products: slugs, returns })
    expect(await change('exchange')).toMatchObject({ ok: true, message: '2 products now for exchange only.' })
    expect((await row(OXFORD)).details).toEqual({ ...details, exchangeOnly: true })
    expect(await getProduct(OXFORD)).toMatchObject({ details: { exchangeOnly: true } })
    expect(await change('none', OXFORD)).toMatchObject({ ok: true, message: 'The Oxford Shirt is now not returnable.' })
    expect((await row(OXFORD)).details).toEqual({ ...details, noReturns: true })
    expect(await lastEntry(OXFORD)).toBe('Details changed: Returns changed from exchange only to not returnable')
    expect(await change('exchange')).toMatchObject({ ok: true, message: '1 product now for exchange only. 1 was for exchange only already.' })
    expect(await change('policy')).toMatchObject({ ok: true, message: '2 products now under the standard returns policy.' })
    expect((await row(OXFORD)).details).toEqual(details)
    expect(await change('never')).toMatchObject({ ok: false, fieldErrors: { returns: expect.any(String) } })
  })

  it('adds products to a hand-picked collection, says which were in it, and stops at the most it holds', async () => {
    const [edit] = await db.insert(collections).values({ side: 'men', slug: 'diwali-edit', name: 'The Diwali Edit', picked: true, hidden: false, sort: 90 }).returning()
    const held = async () => (await db.select({ slug: products.slug }).from(collectionProducts).innerJoin(products, eq(products.id, collectionProducts.productId)).where(eq(collectionProducts.collectionId, edit!.id)).orderBy(asc(collectionProducts.sort))).map((p) => p.slug)
    const add = (slugs: string, browser = owner) => act(changeProductsAction, { change: 'collection', products: slugs, collection: 'diwali-edit' }, browser)
    expect(await add(LINEN)).toMatchObject({ ok: true, message: 'The Linen Shirt added to The Diwali Edit.' })
    expect(await add(`${OXFORD},${LINEN},the-denim-shirt`)).toMatchObject({ ok: true, message: '2 products added to The Diwali Edit. 1 was in it already.', outcomes: [{ ok: true }, { already: true, message: 'The Linen Shirt is already in The Diwali Edit.' }, { ok: true }] })
    expect(await held()).toEqual([LINEN, OXFORD, 'the-denim-shirt'])
    expect(await lastEntry(OXFORD)).toBe('Added to a collection: The Diwali Edit')
    const [entry] = await db.select().from(staffActions).where(eq(staffActions.action, 'collection.products_changed')).orderBy(desc(staffActions.id)).limit(1)
    expect(entry).toMatchObject({ entityId: '/men/diwali-edit', detail: { added: [OXFORD, 'the-denim-shirt'], products: 3 } })
    expect((await getListingPage((await getCollection('men', 'diwali-edit'))!, EMPTY_QUERY)).matches.map((item) => item.slug)).toEqual([LINEN, OXFORD, 'the-denim-shirt'])

    // 199 in it: one more is added, and the next refused by name.
    const copy = { ...(await row(OXFORD)), id: undefined }
    const filler = await db.insert(products).values(Array.from({ length: 196 }, (_, i) => ({ ...copy, slug: `filler-${i}`, name: `Filler ${i}`, status: 'draft' as const }))).returning({ id: products.id })
    await db.insert(collectionProducts).values(filler.map(({ id }, i) => ({ collectionId: edit!.id, productId: id, sort: 10 + i })))
    expect(await add('the-chambray-shirt,the-poplin-shirt')).toMatchObject({ ok: true, message: '1 product added to The Diwali Edit.', outcomes: [{ ok: true }, { ok: false, message: 'The Diwali Edit already has 200 products, the maximum for a collection. Remove a product first.' }] })
    expect((await held()).at(-1)).toBe('the-chambray-shirt')

    expect(await add(OXFORD, assistant)).toMatchObject({ ok: false })
    expect(await act(changeProductsAction, { change: 'collection', products: OXFORD, collection: 'new-in' })).toMatchObject({ ok: false })
    expect(await act(changeProductsAction, { change: 'collection', products: OXFORD, collection: '' })).toMatchObject({ ok: false, fieldErrors: { collection: expect.any(String) } })
    await db.delete(collections).where(eq(collections.id, edit!.id))
    for (const { id } of filler) await db.delete(products).where(eq(products.id, id))
  })
})

describe('one change to several prices', () => {
  it('raises and lowers them, to the rupee or to a price ending in 9, in the shop and the record', async () => {
    await start()
    const [oxford, linen] = [await row(OXFORD), await row(LINEN)]
    expect(await newPrices([OXFORD, LINEN], { percent: '' })).toMatchObject({ ok: false, fieldErrors: { percent: expect.any(String) } })
    expect(await newPrices([OXFORD, LINEN], { percent: '7.5' })).toMatchObject({ ok: true, message: '2 products given a new price.' })
    expect((await row(OXFORD)).price).toBe(Math.round((oxford.price * 1.075) / 100) * 100)
    expect((await getProduct(OXFORD))!.price).toBe((await row(OXFORD)).price)
    expect((await record(OXFORD)).at(-1)).toMatchObject({ price: (await row(OXFORD)).price, endsAt: null })
    expect(await lastEntry(OXFORD)).toMatch(/^Price changed: ₹[\d,]+ to ₹[\d,]+$/)

    await db.update(products).set({ price: 1_320_00 }).where(eq(products.slug, OXFORD))
    expect(await newPrices([OXFORD], { direction: 'lower', kind: 'amount', amount: '100', ending: 'nine' })).toMatchObject({ ok: true, message: 'The Oxford Shirt: Now ₹1,219.' })
    expect((await row(LINEN)).price).toBeGreaterThan(linen.price)
    expect(await newPrices([OXFORD], { percent: '10' }, assistant)).toMatchObject({ ok: false })
  })

  it('refuses each product its own page would refuse, and leaves a sale as it is', async () => {
    await start()
    const { price } = await row(OXFORD)
    const linen = (await row(LINEN)).price
    const starts = hours(24)
    await act(setSaleAction, { products: OXFORD, kind: 'price', price: String(price / 100 - 100) })
    await act(setSaleAction, { products: LINEN, kind: 'price', price: String(linen / 100 - 100), ...at('start', starts) })
    const sale = await row(OXFORD)
    // ₹200 lower would bring each to its sale price or below it.
    expect(await newPrices([OXFORD, LINEN], { direction: 'lower', kind: 'amount', amount: '100' })).toMatchObject({
      ok: true,
      outcomes: [{ ok: false, message: expect.stringContaining('It is on sale at') }, { ok: false, message: expect.stringContaining('is set to start') }],
    })
    // Raised, both keep their sale: the price customers pay, the "was" price and the sale to come.
    expect(await newPrices([OXFORD, LINEN], { kind: 'amount', amount: '200' })).toMatchObject({ ok: true, message: '2 products given a new price.' })
    expect(await row(OXFORD)).toMatchObject({ price: sale.price, compareAtPrice: price + 200_00, priorPrice: sale.priorPrice })
    expect((await record(OXFORD)).at(-1)).toMatchObject({ price: sale.price, priorPrice: sale.priorPrice, endsAt: null })
    expect(await row(LINEN)).toMatchObject({ price: linen + 200_00, nextSalePrice: linen - 100_00, saleStartsAt: starts })
    // The sale starts against what customers were asked before: never the raised price.
    await settleSales(new Date(starts.getTime() + 1_000))
    expect(await row(LINEN)).toMatchObject({ price: linen - 100_00, compareAtPrice: linen + 200_00, priorPrice: linen })
    await act(endSaleAction, { products: `${OXFORD},${LINEN}` })
    expect((await row(OXFORD)).price).toBe(price + 200_00)
  })

  it('never changes a price twice, nor over a colleague’s change', async () => {
    const { price } = await row(OXFORD)
    const form = { products: OXFORD, seen: JSON.stringify({ [OXFORD]: asSeen(price, null) }), direction: 'raise', kind: 'amount', amount: '50', ending: 'rupee' }
    expect(await act(changePricesAction, form)).toMatchObject({ ok: true, message: expect.stringContaining('Now') })
    expect(await act(changePricesAction, form)).toMatchObject({ ok: true, outcomes: [{ ok: false, message: expect.stringContaining('has changed since') }] })
    expect((await row(OXFORD)).price).toBe(price + 50_00)
    expect(await act(changePricesAction, { ...form, seen: 'none' })).toMatchObject({ ok: false })
  })
})
