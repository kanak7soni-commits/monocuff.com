import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { desc, eq, inArray } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actor, nextAwb, orderOf, place, sent, stockOf, variant } from './office-orders'
import { asBrowser, newBrowser, type Browser } from './setup'
import { changePricesAction } from '@/app/actions/admin/bulk'
import { addSubscriberAction, removeSubscriberAction } from '@/app/actions/admin/newsletter'
import { dispatchManyAction } from '@/app/actions/admin/orders'
import { addColourAction, addSizeAction, createProductAction, duplicateProductAction, updateDetailsAction } from '@/app/actions/admin/products'
import { addCategoryAction } from '@/app/actions/admin/site/categories'
import { addCollectionAction } from '@/app/actions/admin/site/collections'
import { addFabricAction } from '@/app/actions/admin/site/fabrics'
import { savePageAction } from '@/app/actions/admin/site/pages'
import { duplicateStoryAction, saveStoryAction } from '@/app/actions/admin/site/stories'
import { asSeen, officePrices } from '@/lib/admin-products'
import type { AdminResult } from '@/lib/admin-result'
import { FORM_KEY } from '@/lib/form-key'
import { signInStaff } from '@/server/admin/auth'
import { markPacked } from '@/server/admin/orders'
import { ordersToDispatch } from '@/server/admin/orders-together'
import { db } from '@/server/db/client'
import { categories, collections, contentPages, contentRevisions, fabrics, journalStories, newsletterSubscribers, productColours, products, rateLimitHits, sentForms, shipments, variants } from '@/server/db/schema'

/*
 * The office's forms as the browser sends them, to the Server Actions themselves (src/app/actions/admin): the
 * answer to one was lost, and the same form, with its key, arrives again. It is given the first answer, and
 * nothing happens twice; the steps on their own are in sent-once.test.ts.
 */

const owner = newBrowser()
const manager = newBrowser()

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const [browser, email] of [[owner, 'priya@stitchford.com'], [manager, 'arjun@stitchford.com']] as const) {
    const signed = await asBrowser(browser, () => signInStaff(email, 'stitchford-office-2026'))
    if (!signed.ok) throw new Error(`could not sign in as ${email}`)
  }
}, 180_000)
beforeEach(async () => {
  await db.delete(rateLimitHits)
})

type Action<Result> = (previous: null, form: FormData) => Promise<Result>
/** A form as a browser sends it, by the owner unless said otherwise. */
function send<Result extends AdminResult<object>>(action: Action<Result>, fields: Record<string, string | number>, browser: Browser = owner): Promise<Result> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, String(value))
  return asBrowser(browser, () => action(null, form))
}
const key = () => ({ [FORM_KEY]: randomUUID() })
/** What the same form is told the next time. */
const again = <Answer extends { message?: string }>(first: Answer) => ({ ...first, message: `Already done. ${first.message}` })
const rowsOf = async (table: Parameters<typeof db.$count>[0]) => db.$count(table)
const product = async (slug: string) => (await db.select().from(products).where(eq(products.slug, slug)))[0]!

describe('orders dispatched together', () => {
  it('leave once, each with one message; an AWB typed after the lost answer is sent with them', async () => {
    const [neha, id] = [await actor('assistant'), (await variant('the-poplin-shirt', 'White', 'M')).id]
    const orders = [await place([{ id }]), await place([{ id }]), await place([{ id }])]
    for (const { number } of orders) expect(await markPacked(neha, { number })).toMatchObject({ ok: true })
    const listed = await ordersToDispatch(orders.map((order) => order.number))
    const [first, second, third] = orders.map(({ number }) => listed.find((order) => order.number === number)!).map((order) => ({ number: order.number, carrier: 'Delhivery', awb: nextAwb(), arrives: order.estimatedDelivery, seen: order.estimatedDelivery, seenParcel: order.seenParcel }))
    const table = [first!, second!, { ...third!, awb: '' }]
    const { [FORM_KEY]: same } = key()

    const answers = [await asBrowser(owner, () => dispatchManyAction(table, same)), await asBrowser(owner, () => dispatchManyAction(table, same))]
    expect(answers[0]).toMatchObject({ ok: true, message: expect.stringMatching(/^2 orders marked as dispatched\./) })
    expect(answers[1]).toEqual(again(answers[0]!))
    // The third is typed on the page as it was, with the other two still in the table.
    expect(await asBrowser(owner, () => dispatchManyAction([first!, second!, third!], same))).toMatchObject({ ok: true, errors: {}, message: expect.stringMatching(/^3 orders marked as dispatched\./) })

    for (const order of orders) {
      expect(await orderOf(order.number)).toMatchObject({ status: 'shipped' })
      expect(await db.$count(shipments, eq(shipments.orderId, order.id))).toBe(1)
      expect(await sent(order.email, 'order-dispatched')).toHaveLength(1)
    }
  })
})

describe('prices raised together', () => {
  it('go up once; typed anew on the page as it was, they are not raised on top of it', async () => {
    const slugs = ['the-oxford-shirt', 'the-poplin-shirt']
    const prices = async () => Object.fromEntries((await db.select().from(products).where(inArray(products.slug, slugs))).map((row) => [row.slug, officePrices(row)]))
    const before = await prices()
    const seen = JSON.stringify(Object.fromEntries(slugs.map((slug) => [slug, asSeen(before[slug]!.price, before[slug]!.salePrice)])))
    const form = { products: slugs.join(), direction: 'raise', kind: 'amount', percent: '', amount: '100', ending: 'rupee', seen, ...key() }
    const first = await send(changePricesAction, form)
    expect(first).toMatchObject({ ok: true, message: '2 products given a new price.' })
    const raised = await prices()
    for (const slug of slugs) expect(raised[slug]!.price).toBe(before[slug]!.price + 100_00)

    expect(await send(changePricesAction, form)).toEqual(again(first))
    expect(await prices()).toEqual(raised)
    const corrected = await send(changePricesAction, { ...form, amount: '50' })
    expect(corrected).toMatchObject({ ok: true, outcomes: [{ ok: false }, { ok: false }] })
    expect(await prices()).toEqual(raised)
  })
})

describe('a page and a story in the editor', () => {
  const page = async () => (await db.select().from(contentPages).where(eq(contentPages.href, '/help/returns')))[0]!
  const versions = async (kind: 'page' | 'story', id: number) => (await db.select({ version: contentRevisions.version }).from(contentRevisions).where(eq(contentRevisions.ref, String(id))).orderBy(desc(contentRevisions.id)).limit(3)).map((row) => row.version)

  it('are saved once, and what is typed after the lost answer is saved over it, not refused over the form’s own change', async () => {
    const opened = await page()
    const words = (opened.draft ?? opened.published) as Record<string, unknown>
    const form = { id: opened.id, version: opened.version, intent: 'draft', value: JSON.stringify({ ...words, title: 'Returns and exchanges, first' }), ...key() }
    const first = await send(savePageAction, form)
    expect(first).toMatchObject({ ok: true, version: opened.version + 1 })
    expect(await send(savePageAction, form)).toEqual(again(first))
    expect((await page()).version).toBe(opened.version + 1)

    // The page on the screen still holds the version it was opened at.
    const typed = { ...form, value: JSON.stringify({ ...words, title: 'Returns and exchanges, second' }) }
    expect(await send(savePageAction, typed)).toMatchObject({ ok: true, version: opened.version + 2 })
    expect((await page()).draft).toMatchObject({ title: 'Returns and exchanges, second' })
    expect((await versions('page', opened.id)).slice(0, 2)).toEqual([opened.version + 2, opened.version + 1])

    // Somebody else’s change since is still not written over.
    const theirs = await page()
    expect(await send(savePageAction, { id: theirs.id, version: theirs.version, intent: 'draft', value: JSON.stringify({ ...words, title: 'By Arjun' }), ...key() }, manager)).toMatchObject({ ok: true })
    expect(await send(savePageAction, { ...typed, value: JSON.stringify({ ...words, title: 'Returns and exchanges, third' }) })).toEqual({ ok: false, conflict: true, message: expect.stringMatching(/^Arjun Shah saved this at .+\. Open the latest version to see their changes\.$/) })
    expect((await page()).draft).toMatchObject({ title: 'By Arjun' })
  })

  it('added with their first saving, are added once, and typed on they are the same page or story', async () => {
    const [another] = await db.select().from(journalStories).orderBy(journalStories.id).limit(1)
    const words = another!.published as Record<string, unknown>
    const [before, form] = [await rowsOf(journalStories), { slug: 'a-week-at-the-mill', version: 0, intent: 'draft', value: JSON.stringify({ ...words, title: 'A week at the mill' }), ...key() }]
    const first = await send(saveStoryAction, form)
    expect(first).toMatchObject({ ok: true, id: expect.any(Number) })
    expect(await send(saveStoryAction, form)).toEqual(again(first))
    const typed = await send(saveStoryAction, { ...form, value: JSON.stringify({ ...words, title: 'A week at the mill in Karur' }) })
    expect(typed).toMatchObject({ ok: true, id: (first as { id?: number }).id })
    expect(await rowsOf(journalStories)).toBe(before + 1)
    const [story] = await db.select().from(journalStories).where(eq(journalStories.slug, 'a-week-at-the-mill'))
    expect(story).toMatchObject({ version: 2, draft: { title: 'A week at the mill in Karur' } })
  })

  it('are copied once', async () => {
    const [story] = await db.select({ id: journalStories.id }).from(journalStories).orderBy(journalStories.id).limit(1)
    const [before, form] = [await rowsOf(journalStories), { id: story!.id, ...key() }]
    const first = await send(duplicateStoryAction, form)
    expect(first).toMatchObject({ ok: true, message: expect.stringMatching(/^Story duplicated as a draft at /) })
    expect(await send(duplicateStoryAction, form)).toEqual(again(first))
    expect(await rowsOf(journalStories)).toBe(before + 1)
  })
})

describe('a product’s details', () => {
  it('typed on after the lost answer are saved to the product at its new address', async () => {
    const [{ id: categoryId } = { id: 0 }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'oxford-shirts'))
    expect(await send(createProductAction, { name: 'The Mill Shirt', slug: 'the-mill-shirt', categoryId, price: '', salePrice: '' })).toMatchObject({ ok: true })
    const opened = await product('the-mill-shirt')
    const form = { product: 'the-mill-shirt', version: opened.version, name: 'The Karur Shirt', slug: 'the-karur-shirt', fabricLine: '', categoryId, fabricId: '', summary: '', description: '', features: '', composition: '', countryOfOrigin: 'India', styleCode: 'MS-701', sizeSystem: 'shirt', hsn: '62052000', gstKind: 'apparel', label: '', ...key() }
    const first = await send(updateDetailsAction, form)
    expect(first, JSON.stringify(first)).toMatchObject({ ok: true, slug: 'the-karur-shirt' })
    expect(await send(updateDetailsAction, form)).toEqual(again(first))
    expect(await send(updateDetailsAction, { ...form, summary: 'A plain shirt from Karur.' })).toMatchObject({ ok: true })
    expect(await product('the-karur-shirt')).toMatchObject({ summary: 'A plain shirt from Karur.', version: opened.version + 2 })
  })
})

describe('a step that adds something under a name of its own', () => {
  type Adding = { action: Action<AdminResult<object>>; form: Record<string, string | number>; corrected: Record<string, string | number>; count: () => Promise<number> }
  const oxford = async () => (await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'oxford-shirts')))[0]!.id
  const fabric = { slug: 'seersucker', name: 'Seersucker', origin: 'Erode, Tamil Nadu', weight: '120 g per square metre', description: 'A cotton woven with puckered stripes, so it stands away from the skin and dries quickly in the heat.', usedFor: 'Summer shirts', swatch: { src: '/images/fabrics/cotton-poplin.jpg', width: null, height: null, alt: 'Seersucker, close up' } }

  const steps: [string, () => Promise<Adding>][] = [
    ['a product', async () => ({ action: createProductAction, form: { name: 'The Khadi Shirt', slug: 'the-khadi-shirt', categoryId: await oxford(), price: '', salePrice: '' }, corrected: { slug: 'the-khadi-shirt-2' }, count: () => rowsOf(products) })],
    ['a copy of a product', async () => ({ action: duplicateProductAction, form: { product: 'the-oxford-shirt', name: 'The Oxford Shirt, Copy', slug: 'the-oxford-shirt-copy', styleCode: '' }, corrected: { slug: 'the-oxford-shirt-again' }, count: () => rowsOf(products) })],
    ['a colour', async () => ({ action: addColourAction, form: { product: 'the-oxford-shirt', name: 'Moss', hex: '#6B705C', family: 'Green' }, corrected: { name: 'Fern' }, count: () => rowsOf(productColours) })],
    ['a size', async () => ({ action: addSizeAction, form: { product: 'the-oxford-shirt', size: '5XL' }, corrected: { size: '6XL' }, count: () => rowsOf(variants) })],
    ['a category', async () => ({ action: addCategoryAction, form: { name: 'Overshirts', slug: 'overshirts', description: '', itemName: '', shown: 'on' }, corrected: { name: 'Overshirts and jackets', slug: 'overshirts-and-jackets' }, count: () => rowsOf(categories) })],
    ['a collection', async () => ({ action: addCollectionAction, form: { name: 'For the office', slug: 'for-the-office', introduction: '' }, corrected: { slug: 'office-wear' }, count: () => rowsOf(collections) })],
    ['a fabric', async () => ({ action: addFabricAction, form: { value: JSON.stringify(fabric) }, corrected: { value: JSON.stringify({ ...fabric, name: 'Seersucker cotton', slug: 'seersucker-cotton' }) }, count: () => rowsOf(fabrics) })],
  ]

  it.each(steps)('%s: is added once; corrected after the lost answer, it is refused with what was added and where to change it', async (_, prepare) => {
    const { action, form: fields, corrected, count: counted } = await prepare()
    const form = { ...fields, ...key() }
    const first = await send(action, form)
    expect(first, JSON.stringify(first)).toMatchObject({ ok: true })
    const after = await counted()
    expect(await send(action, form)).toEqual(again(first as { message?: string }))
    expect(await send(action, { ...form, ...corrected })).toEqual({ ok: false, conflict: true, message: `The form had already been saved as it was first sent: “${first.message}” To change it, open it from its list.` })
    expect(await counted()).toBe(after)
    // With a key of its own, the page read again, it is another one.
    expect(await send(action, { ...fields, ...corrected, ...key() })).toMatchObject({ ok: true })
  })
})

describe('the newsletter', () => {
  it('takes on a subscriber once, and lets one go; no answer kept names the address, which may be erased before it', async () => {
    const email = 'rukmini.das@example.in'
    const listed = () => db.$count(newsletterSubscribers, eq(newsletterSubscribers.email, email))
    const adding = { email, agreed: 'phone', ...key() }
    expect(await send(addSubscriberAction, adding)).toEqual({ ok: true, message: `${email} added to the newsletter list.` })
    expect(await send(addSubscriberAction, adding)).toEqual({ ok: true, message: 'Already done. The subscriber has been added to the newsletter list.' })
    expect(await listed()).toBe(1)

    const removing = { email, ...key() }
    expect(await send(removeSubscriberAction, removing)).toEqual({ ok: true, message: `${email} removed from the newsletter list.` })
    expect(await send(removeSubscriberAction, removing)).toEqual({ ok: false, message: 'This address is no longer on the list. It may already have been removed.' })
    expect(await listed()).toBe(0)
    expect(JSON.stringify(await db.select({ answer: sentForms.answer }).from(sentForms))).not.toContain(email)
  })
})

it('counts what was in stock once for a colour added with its sizes', async () => {
  const [{ stock, ...form }] = [{ stock: { 'stock.M': '7' }, product: 'the-poplin-shirt', name: 'Moss', hex: '#6B705C', family: 'Green', ...key() }]
  for (let time = 0; time < 2; time += 1) expect(await send(addColourAction, { ...form, ...stock })).toMatchObject({ ok: true })
  expect(await stockOf((await variant('the-poplin-shirt', 'Moss', 'M')).id)).toBe(7)
})
