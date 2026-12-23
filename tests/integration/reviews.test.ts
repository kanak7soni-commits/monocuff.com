import { execSync } from 'node:child_process'
import { and, asc, eq, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { publishReviewAction, rejectReviewAction } from '@/app/actions/admin/reviews'
import { saveSettingsAction } from '@/app/actions/admin/site/settings'
import { moreReviewsAction, removeReviewAction, submitReviewAction } from '@/app/actions/reviews'
import { productJsonLd } from '@/lib/structured-data'
import { policiesToForm } from '@/lib/site/settings-forms'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { getReviewDetail, listReviews, reviewsWaiting } from '@/server/admin/reviews'
import { readDocument } from '@/server/admin/site/documents'
import { getProduct, listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { orderLines, orders, products, rateLimitHits, reviews, staff, staffActions, users } from '@/server/db/schema'
import { getProductReviews, getReviewForm, moreReviews, reviewableLines } from '@/server/reviews'
import { signInAs } from '@/server/session'
import { getPage, getSettings } from '@/server/site'

/*
 * Customer reviews (STITCHFORD.md §7) against a real database: who may review what, one review for
 * a product and customer, staff publishing what they have read, the product's average following,
 * and a customer changing or removing their own words.
 */

const cache = vi.hoisted(() => ({ tags: [] as unknown[] }))
vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag: () => {},
  revalidateTag: (tag: unknown) => void cache.tags.push(tag),
  refresh: () => {},
  io: async () => {},
}))

const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const office = {} as Record<StaffRole, Browser>
const as = <T,>(role: StaffRole, fn: () => Promise<T>) => asBrowser(office[role], fn)

/** The customers who bought The Linen Shirt here, each with a browser of their own and a delivered line of it. */
interface Buyer {
  id: string
  browser: Browser
  order: string
  line: number
}
const SLUG = 'the-linen-shirt'
let productId = 0
let ananya = ''
let nextNumber = 9_001

/** A customer with one order of The Linen Shirt, copied from a sample order, `status` as it stands. */
async function buyer(name: string, status: 'delivered' | 'shipped' = 'delivered'): Promise<Buyer> {
  const number = `SF-${nextNumber++}`
  const [user] = await db
    .insert(users)
    .values({ mobile: `+91990030${nextNumber}`, name })
    .returning()
  const [sample] = await db.select().from(orders).where(eq(orders.number, 'SF-0322'))
  const [like] = await db.select().from(orderLines).where(eq(orderLines.orderId, sample!.id)).orderBy(asc(orderLines.id))
  const [placed] = await db
    .insert(orders)
    .values({ ...sample!, id: undefined, number, invoiceNumber: null, userId: user!.id, status, shippingAddress: { ...sample!.shippingAddress, fullName: name, city: 'Bengaluru' } })
    .returning()
  const [bought] = await db
    .insert(orderLines)
    .values({ ...like!, id: undefined, orderId: placed!.id, productId, productSlug: SLUG, name: 'The Linen Shirt' })
    .returning()
  const browser = newBrowser()
  await asBrowser(browser, () => signInAs(user!.id))
  return { id: user!.id, browser, order: number, line: bought!.id }
}

const WORDS = { rating: 4, title: 'Light and well made', body: 'Light, breathes well and dries quickly. The seams are neat.', fit: 'true' }
const write = (who: Buyer, words: Record<string, unknown> = {}) => asBrowser(who.browser, () => submitReviewAction(who.order, who.line, { ...WORDS, ...words }))

const formOf = (fields: Record<string, unknown>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, String(value))
  return data
}
const reviewOf = async (who: Buyer) => (await db.select().from(reviews).where(and(eq(reviews.userId, who.id), eq(reviews.productId, productId))))[0]
const publish = async (who: Buyer, role: StaffRole = 'manager') => {
  const row = await reviewOf(who)
  return as(role, () => publishReviewAction(null, formOf({ id: row!.id, version: row!.version, status: row!.status })))
}
const average = async () => (await db.select({ rating: products.rating, count: products.reviewCount }).from(products).where(eq(products.id, productId)))[0]

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    office[role] = newBrowser()
    const signed = await as(role, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
  }
  productId = (await db.select({ id: products.id }).from(products).where(eq(products.slug, SLUG)))[0]!.id
  ananya = (await db.select({ id: users.id }).from(users).where(eq(users.name, 'Ananya Rao')))[0]!.id
}, 120_000)

beforeEach(async () => {
  jar.clear()
  cache.tags = []
  await db.delete(rateLimitHits)
})

describe('the sample reviews', () => {
  it('are by a sample customer, on her own delivered items: two published and one to check', async () => {
    const { rows, total } = await listReviews()
    expect(total).toBe(3)
    expect(rows.map((r) => [r.status, r.productName, r.rating, r.name, r.orderNumber])).toEqual([
      ['pending', 'The Cuban Collar Shirt', 3, 'Ananya R.', 'SF-0287'],
      ['published', 'The Poplin Shirt', 4, 'Ananya R.', 'SF-0322'],
      ['published', 'The Oxford Shirt', 5, 'Ananya R.', 'SF-0322'],
    ])
    expect(await reviewsWaiting()).toBe(1)
    const cards = await listProducts({ slugs: ['the-oxford-shirt', 'the-cuban-collar-shirt', SLUG] })
    expect(cards.map((c) => [c.slug, c.rating, c.reviewCount])).toEqual([
      ['the-oxford-shirt', 50, 1],
      ['the-cuban-collar-shirt', null, 0],
      [SLUG, null, 0],
    ])
  })
})

describe('who may review', () => {
  it('is offered for each product of a delivered order, with what became of it', async () => {
    const lines = await reviewableLines(ananya, 'SF-0322')
    expect(lines.map((l) => [l.name, l.review?.status])).toEqual([
      ['The Oxford Shirt', 'published'],
      ['The Poplin Shirt', 'published'],
    ])
    // Two shirts no longer in the catalogue, and an order still on its way: nothing to review.
    expect(await reviewableLines(ananya, 'SF-0371')).toEqual([])
    expect(await reviewableLines(ananya, 'SF-0396')).toEqual([])
    // Another customer's order.
    const [kabir] = await db.select({ id: users.id }).from(users).where(eq(users.name, 'Kabir Mehta'))
    expect(await reviewableLines(kabir!.id, 'SF-0322')).toEqual([])
  })

  it('is refused for a visitor, another customer, an order not delivered and an address made up', async () => {
    const [meera, rohan, waiting] = [await buyer('Meera Iyer'), await buyer('Rohan Das'), await buyer('Zoya Khan', 'shipped')]
    expect(await submitReviewAction(meera.order, meera.line, WORDS)).toEqual({ ok: false, message: 'Please sign in to write a review.' })
    const refused = { ok: false, message: 'This item can no longer be reviewed.' }
    expect(await asBrowser(rohan.browser, () => submitReviewAction(meera.order, meera.line, WORDS))).toEqual(refused)
    expect(await asBrowser(rohan.browser, () => submitReviewAction(rohan.order, meera.line, WORDS))).toEqual(refused)
    expect(await write(waiting)).toEqual(refused)
    for (const [order, line] of [[null, 1], ['SF-0322', 'x'], [rohan.order, -1], [rohan.order, 2 ** 40], [{}, []]] as const) {
      expect(await asBrowser(rohan.browser, () => submitReviewAction(order, line, WORDS))).toEqual(refused)
    }
    expect(await asBrowser(rohan.browser, () => getReviewForm(meera.order, meera.line))).toBeNull()
    expect(await reviewOf(meera)).toBeUndefined()
  })
})

describe('a review', () => {
  let meera: Buyer

  it('is signed with a first name, an initial and the city, and waits for staff', async () => {
    meera = await buyer('Meera Iyer')
    expect(await write(meera, { rating: 0 })).toMatchObject({ ok: false, fieldErrors: { rating: 'Please choose a rating.' } })
    expect(await write(meera, { body: 'Nice.' })).toMatchObject({ ok: false, fieldErrors: { body: 'Please write at least 20 characters.' } })
    expect(await write(meera, null as never)).toMatchObject({ ok: true })
    expect(await reviewOf(meera)).toMatchObject({ status: 'pending', name: 'Meera I.', city: 'Bengaluru', rating: 4, sizeLabel: 'Size L (42)', version: 1 })
    expect(await average()).toEqual({ rating: null, count: 0 })
    expect(await getProductReviews(productId)).toEqual({ reviews: [], more: false, fit: null })
    // Nothing on the shop has changed, so nothing is drawn again.
    expect(cache.tags).toEqual([])
    const form = await asBrowser(meera.browser, () => getReviewForm(meera.order, meera.line))
    expect(form).toMatchObject({ signed: 'Meera I.', sized: true, existing: { rating: 4, status: 'pending', told: null } })
  })

  it('is one for each product and customer, however often it is sent', async () => {
    const twice = await buyer('Aditi Rao')
    await Promise.all([write(twice), write(twice)])
    const rows = await db.select().from(reviews).where(eq(reviews.userId, twice.id))
    expect(rows).toHaveLength(1)
    // Sent again as it is: it keeps its place in the queue.
    await write(twice)
    expect(await reviewOf(twice)).toMatchObject({ version: rows[0]!.version, writtenAt: rows[0]!.writtenAt })
    await db.delete(reviews).where(eq(reviews.userId, twice.id))
  })

  it('is published by a manager, never by an assistant, and the average follows at once', async () => {
    expect(await publish(meera, 'assistant')).toEqual({ ok: false, message: 'Only managers and owners can do this.' })
    expect((await reviewOf(meera))!.status).toBe('pending')
    expect(await publish(meera)).toMatchObject({ ok: true, message: 'Review published.' })
    expect(await average()).toEqual({ rating: 40, count: 1 })
    expect(cache.tags).toEqual(expect.arrayContaining(['reviews', 'catalog']))
    const page = await getProductReviews(productId)
    expect(page.reviews).toEqual([expect.objectContaining({ name: 'Meera I.', city: 'Bengaluru', title: WORDS.title, body: WORDS.body, fit: 'true' })])
    // Never the customer's whole name, order or account.
    expect(JSON.stringify(page)).not.toMatch(/Iyer|SF-|99003/)
    expect(await getProduct(SLUG)).toMatchObject({ rating: 40, reviewCount: 1 })
    const detail = await getReviewDetail((await reviewOf(meera))!.id)
    expect(detail).toMatchObject({ status: 'published', orderNumber: meera.order, decided: { by: 'Arjun Shah' } })
    expect(detail!.history.map((h) => [h.label, h.staff.name])).toEqual([['Published', 'Arjun Shah']])
  })

  it('averages every published review, and a second press changes nothing', async () => {
    const rohan = await buyer('Rohan Das')
    await write(rohan, { rating: 5, title: '', body: 'Exactly the shirt I wanted for the summer.' })
    await publish(rohan)
    expect(await average()).toEqual({ rating: 45, count: 2 })
    const entries = await db.$count(staffActions, eq(staffActions.entity, 'review'))
    expect(await publish(rohan)).toMatchObject({ ok: true, message: 'No changes to save.' })
    expect(await db.$count(staffActions, eq(staffActions.entity, 'review'))).toBe(entries)
    expect((await getProductReviews(productId)).reviews.map((r) => r.name)).toEqual(['Rohan D.', 'Meera I.'])
  })

  it('goes back to staff when its customer changes it, and leaves the shop until they have read it', async () => {
    const before = (await reviewOf(meera))!
    cache.tags = []
    expect(await write(meera, { rating: 2, body: 'After two months the collar has frayed at the points.' })).toMatchObject({ ok: true })
    expect(await reviewOf(meera)).toMatchObject({ id: before.id, status: 'pending', version: before.version + 1, decidedAt: null, decidedBy: null })
    expect(await average()).toEqual({ rating: 50, count: 1 })
    expect(cache.tags).toContain('catalog')
    // Staff had the old words open: they never publish what they have not read.
    const stale = await as('manager', () => publishReviewAction(null, formOf({ id: before.id, version: before.version, status: before.status })))
    expect(stale).toMatchObject({ ok: false, conflict: true, message: 'The customer has changed this review since you opened it. Open the latest version to read it again.' })
    expect(await publish(meera)).toMatchObject({ ok: true })
    expect(await average()).toEqual({ rating: 35, count: 2 })
  })

  it('is not published for a reason its customer is told, and can be changed and sent again', async () => {
    const zoya = await buyer('Zoya Khan')
    await write(zoya, { body: 'Call me on 98200 41873 if you want to know how it fits.' })
    const row = (await reviewOf(zoya))!
    const reject = (reason: unknown, role: StaffRole = 'manager') => as(role, () => rejectReviewAction(null, formOf({ id: row.id, version: row.version, status: row.status, reason })))
    expect(await reject('low-rating')).toMatchObject({ ok: false, fieldErrors: { reason: 'Choose a reason.' } })
    expect(await reject('personal', 'assistant')).toMatchObject({ ok: false })
    expect(await reject('personal')).toMatchObject({ ok: true })
    const told = 'It contains personal information, such as a telephone number or an address.'
    expect((await reviewableLines(zoya.id, zoya.order))[0]!.review).toEqual({ status: 'rejected', told })
    expect((await asBrowser(zoya.browser, () => getReviewForm(zoya.order, zoya.line)))!.existing).toMatchObject({ status: 'rejected', told })
    expect(await average()).toEqual({ rating: 35, count: 2 })
    // A colleague had it open: what was decided since is said, not undone.
    const late = await as('owner', () => publishReviewAction(null, formOf({ id: row.id, version: row.version, status: row.status })))
    expect(late).toEqual({ ok: false, conflict: true, message: expect.stringMatching(/^At .+, Arjun Shah chose not to publish this review\. Open the latest version to see the reason\.$/) })
    expect(await as('owner', () => publishReviewAction(null, formOf({ id: row.id, version: row.version })))).toMatchObject({ ok: false, message: 'This page is out of date. Please reload it and try again.' })
    expect(await reviewOf(zoya)).toMatchObject({ status: 'rejected', rejection: 'personal' })
    await write(zoya, { body: 'It fits as the size chart says it will.' })
    expect(await reviewOf(zoya)).toMatchObject({ status: 'pending', rejection: null })
  })

  it('says where it stands when it is sent again as it was, once staff have decided', async () => {
    const farhan = await buyer('Farhan Ali')
    await write(farhan)
    await publish(farhan)
    const published = await reviewOf(farhan)
    expect(await write(farhan)).toEqual({ ok: false, message: 'Your review is published, and you have not changed it. Please change it before submitting it again.' })
    expect(await reviewOf(farhan)).toEqual(published)
    expect(await as('owner', () => rejectReviewAction(null, formOf({ id: published!.id, version: published!.version, status: published!.status, reason: 'personal' })))).toMatchObject({ ok: true })
    expect(await write(farhan)).toEqual({ ok: false, message: 'Your review was not published, and you have not changed it. Please change it before submitting it again.' })
    expect(await write(farhan, { rating: 3 })).toMatchObject({ ok: true, message: expect.stringContaining('once it has been checked') })
    expect(await asBrowser(farhan.browser, () => removeReviewAction(farhan.order, farhan.line))).toMatchObject({ ok: true })
  })

  it('can still be changed and removed by its customer once the product has left the shop, and no new one is asked for', async () => {
    const [wrote, waited] = [await buyer('Leela Menon'), await buyer('Dev Shah')]
    await write(wrote)
    await db.update(products).set({ status: 'archived' }).where(eq(products.id, productId))
    try {
      expect((await reviewableLines(wrote.id, wrote.order)).map((l) => l.review?.status)).toContain('pending')
      expect((await reviewableLines(waited.id, waited.order)).filter((l) => l.orderLineId === waited.line)).toEqual([])
      expect(await asBrowser(waited.browser, () => getReviewForm(waited.order, waited.line))).toBeNull()
      expect(await write(wrote, { rating: 2 })).toMatchObject({ ok: true })
      expect(await reviewOf(wrote)).toMatchObject({ rating: 2, version: 2 })
      expect(await asBrowser(wrote.browser, () => removeReviewAction(wrote.order, wrote.line))).toMatchObject({ ok: true })
      expect(await reviewOf(wrote)).toBeUndefined()
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.id, productId))
    }
  })

  it('is taken off the shop by staff, or removed by its customer, and the average follows', async () => {
    const row = (await reviewOf(meera))!
    expect(await as('owner', () => rejectReviewAction(null, formOf({ id: row.id, version: row.version, status: row.status, reason: 'request' })))).toMatchObject({ ok: true })
    expect(await average()).toEqual({ rating: 50, count: 1 })
    await publish(meera)
    expect(await average()).toEqual({ rating: 35, count: 2 })
    // Another customer cannot remove it.
    const other = await buyer('Isha Nair')
    expect(await asBrowser(other.browser, () => removeReviewAction(meera.order, meera.line))).toMatchObject({ ok: false })
    expect(await asBrowser(meera.browser, () => removeReviewAction(meera.order, meera.line))).toMatchObject({ ok: true })
    expect(await reviewOf(meera)).toBeUndefined()
    expect(await average()).toEqual({ rating: 50, count: 1 })
  })

  it('does not mark the product as changed: staff who have it open can still save', async () => {
    const before = (await db.select({ at: products.updatedAt }).from(products).where(eq(products.id, productId)))[0]!.at
    const isha = await buyer('Isha Nair')
    await write(isha)
    await publish(isha)
    expect((await db.select({ at: products.updatedAt }).from(products).where(eq(products.id, productId)))[0]!.at).toEqual(before)
  })
})

describe('reviews not shown in the shop', () => {
  const show = async (reviewsOn: boolean) => {
    const { value, info } = await readDocument('settings.policies')
    return as('manager', () => saveSettingsAction(null, formOf({ group: 'policies', version: info.version, ...policiesToForm({ ...value, reviewsOn }) })))
  }

  it('leave every card, page and search result and are not asked for, kept in the office for the day they return', async () => {
    const before = await average()
    const legal = async () => JSON.stringify(await Promise.all([getPage('/legal/terms'), getPage('/legal/privacy')]))
    for (const words of ['Customer reviews', 'Publishing your reviews', 'the reviews you write']) expect(await legal()).toContain(words)
    const meera = await buyer('Meera Pillai')
    expect(await show(false)).toMatchObject({ ok: true })
    try {
      expect(await getProduct(SLUG)).toMatchObject({ rating: null, reviewCount: 0 })
      for (const card of await listProducts({})) expect(card).toMatchObject({ rating: null, reviewCount: 0 })
      expect(JSON.stringify(productJsonLd((await getProduct(SLUG))!, await getSettings()))).not.toMatch(/Rating|Review/)
      // Nor do the terms of sale; the privacy policy still does, as the office keeps those written.
      expect(await legal()).not.toContain('Customer reviews')
      expect(JSON.stringify(await getPage('/legal/terms'))).not.toMatch(/\breviews?\b/i)
      for (const words of ['Publishing your reviews', 'the reviews you write', 'Until you remove them or we close your account']) expect(await legal()).toContain(words)
      expect((await moreReviewsAction(SLUG, 2_000_000_000)).reviews).toEqual([])
      expect(await reviewableLines(ananya, 'SF-0322')).toEqual([])
      expect(await write(meera)).toEqual({ ok: false, message: 'Reviews are currently unavailable.' })
      expect((await listReviews({})).total).toBeGreaterThan(0)
      expect(await average()).toEqual(before)
    } finally {
      expect(await show(true)).toMatchObject({ ok: true })
    }
    expect(await getProduct(SLUG)).toMatchObject({ rating: before!.rating, reviewCount: before!.count })
    expect((await reviewableLines(ananya, 'SF-0322')).length).toBeGreaterThan(0)
  })
})

describe('many reviews', () => {
  it('opens with the newest five and gives the rest in order, each once, even written at the same moment', async () => {
    await db.delete(reviews).where(eq(reviews.productId, productId))
    const at = new Date('2026-11-05T10:00:00+05:30')
    const manager = (await db.select({ id: staff.id }).from(staff).where(eq(staff.role, 'manager')))[0]!.id
    for (let i = 0; i < 18; i++) {
      const who = await buyer(`Buyer ${String.fromCharCode(65 + i)}`)
      await db.insert(reviews).values({
        productId, userId: who.id, orderLineId: who.line, rating: 4, body: `Review number ${i + 1} of this shirt.`, fit: i < 12 ? 'large' : null, name: 'Buyer', city: 'Pune', sizeLabel: 'Size L', colourName: 'Ecru',
        status: 'published', decidedAt: at, decidedBy: manager,
        // Three at a time at the same moment.
        writtenAt: new Date(at.getTime() + Math.floor(i / 3) * 60_000),
      })
    }
    const first = await getProductReviews(productId)
    expect(first).toMatchObject({ more: true, fit: 'Customers say it runs large. Please consider a size down.' })
    expect(first.reviews).toHaveLength(5)
    const seen = [...first.reviews]
    let more = true
    while (more) {
      const next = await moreReviewsAction(SLUG, seen.at(-1)!.id)
      expect(next.reviews.length).toBeGreaterThan(0)
      seen.push(...next.reviews)
      more = next.more
    }
    expect(seen.map((r) => r.body)).toEqual(Array.from({ length: 18 }, (_, i) => `Review number ${18 - i} of this shirt.`))
    // An unknown product, and a review of another one.
    expect(await moreReviews('no-such-shirt', seen[0]!.id)).toEqual({ reviews: [], more: false })
    expect(await moreReviews('the-oxford-shirt', seen[0]!.id)).toEqual({ reviews: [], more: false })
    expect(await moreReviewsAction({} as never, 'x' as never)).toEqual({ reviews: [], more: false })
  })

  it('is found in the office by status, rating, product, customer, order and words', async () => {
    const ids = async (filter: Parameters<typeof listReviews>[0]) => (await listReviews(filter)).total
    expect(await ids({ q: 'linen' })).toBe(18)
    expect(await ids({ q: 'Ananya' })).toBe(3)
    expect(await ids({ q: 'SF-0287' })).toBe(1)
    expect(await ids({ q: 'number 7 of' })).toBe(1)
    expect(await ids({ q: '100%' })).toBe(0)
    expect(await ids({ status: 'pending' })).toBe(1)
    expect(await ids({ rating: 5 })).toBe(1)
    const { rows, total } = await listReviews({ pageSize: 10, page: 2, sort: { key: 'rating', dir: 'asc' } })
    expect([rows.length, total]).toEqual([10, 21])
  })

  it('goes with its customer when the account is removed', async () => {
    const [one] = await db.select({ userId: reviews.userId }).from(reviews).where(eq(reviews.productId, productId))
    await db.update(orders).set({ userId: null }).where(eq(orders.userId, one!.userId))
    await db.delete(users).where(eq(users.id, one!.userId))
    expect(await db.$count(reviews, sql`${reviews.userId} = ${one!.userId}`)).toBe(0)
  })
})
