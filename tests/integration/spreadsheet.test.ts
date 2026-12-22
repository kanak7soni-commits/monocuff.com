import { execFileSync } from 'node:child_process'
import { and, desc, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import { applySheetAction, checkSheetAction, type SheetAnswer } from '@/app/actions/admin/spreadsheet'
import { GET } from '@/app/(admin)/admin/(office)/products/spreadsheet/file/route'
import { signInStaff } from '@/server/admin/auth'
import type { SheetPlan } from '@/server/admin/spreadsheet'
import { db } from '@/server/db/client'
import { notifyRequests, products, rateLimitHits, staffActions, stockMovements, variants } from '@/server/db/schema'
import { recordedPrices } from '@/server/price-history'

/* Products as a spreadsheet: the file downloaded, every change shown before it is made, and the prices and stock changed through the same records as in the office. Against a real database. */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {} }))

const owner = newBrowser()
const assistant = newBrowser()

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const [browser, email] of [[owner, 'priya@stitchford.com'], [assistant, 'neha@stitchford.com']] as const) {
    const signed = await asBrowser(browser, () => signInStaff(email, 'stitchford-office-2026'))
    if (!signed.ok) throw new Error(`could not sign in as ${email}`)
  }
}, 180_000)

const download = (query = '', browser = owner) => asBrowser(browser, () => GET(new Request(`http://shop.test/admin/products/spreadsheet/file${query}`)))
const check = (text: string) => asBrowser(owner, () => checkSheetAction(text))
const apply = (text: string, key: string) => asBrowser(owner, () => applySheetAction(text, key))
function planOf(answer: SheetAnswer): SheetPlan {
  if (!answer.ok || answer.step !== 'plan') throw new Error(JSON.stringify(answer))
  return answer.plan
}
const oxford = async () => (await db.select().from(products).where(eq(products.slug, 'the-oxford-shirt')))[0]!
const sizes = async () => db.select().from(variants).where(eq(variants.productId, (await oxford()).id)).orderBy(variants.id)
const stockOf = async (id: number) => (await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, id)))[0]!.stock

describe('downloading the products', () => {
  it('gives a row for each size, following the list’s filters, to anyone signed in to the office', async () => {
    const everything = await download()
    expect(everything.headers.get('content-type')).toContain('text/csv')
    expect(everything.headers.get('content-disposition')).toMatch(/products-\d{4}-\d\d-\d\d\.csv/)
    const text = await everything.text()
    expect(text.trim().split('\r\n')).toHaveLength(1 + (await db.$count(variants)))
    const [first] = await sizes()
    expect(text).toContain(`,${first!.sku},`)
    const one = await (await download('?q=the-oxford-shirt', assistant)).text()
    expect(one.trim().split('\r\n')).toHaveLength(1 + (await sizes()).length)
    expect((await asBrowser(newBrowser(), () => GET(new Request('http://shop.test/x')))).status).toBe(401)
  })

  it('changes nothing when it is uploaded as it was', async () => {
    expect(planOf(await check(await (await download()).text()))).toMatchObject({ prices: [], stock: [], problems: [] })
  })
})

describe('uploading prices and stock', () => {
  it('shows every change and every row it cannot use, then makes the changes', async () => {
    const [a, b, c] = await sizes()
    const before = await oxford()
    const price = (before.compareAtPrice ?? before.price) / 100 + 200
    await db.insert(notifyRequests).values({ variantId: a!.id, contact: 'waiting@example.in' })
    const text = ['SKU,Price,Sale price,Stock', `${a!.sku},${price},,${a!.stock + 5}`, `${b!.sku},${price},,0`, `${c!.sku},,,${c!.stock}`, 'NOT-A-SKU,100,,4'].join('\n')

    const answer = await check(text)
    const plan = planOf(answer)
    expect(plan.prices).toEqual([expect.objectContaining({ slug: 'the-oxford-shirt', to: { price: price * 100, salePrice: null } })])
    expect(plan.stock.map(({ sku, from, to }) => [sku, from, to])).toEqual([[a!.sku, a!.stock, a!.stock + 5], [b!.sku, b!.stock, 0]].filter(([, from, to]) => from !== to))
    expect(plan.problems).toEqual([{ row: 5, message: 'No product has the SKU NOT-A-SKU.' }])
    // Nothing has changed yet.
    expect((await oxford()).price).toBe(before.price)
    expect(await stockOf(a!.id)).toBe(a!.stock)

    expect(await apply(text, plan.key)).toEqual({ ok: true, step: 'done', message: `${1 + plan.stock.length} changes saved.`, refused: [] })
    expect(await oxford()).toMatchObject({ price: price * 100, compareAtPrice: null })
    expect((await recordedPrices(db, before.id)).at(-1)).toMatchObject({ price: price * 100, until: null })
    expect(await stockOf(a!.id)).toBe(a!.stock + 5)
    expect(await stockOf(b!.id)).toBe(0)
    const [movement] = await db.select().from(stockMovements).where(eq(stockMovements.variantId, a!.id)).orderBy(desc(stockMovements.id)).limit(1)
    expect(movement).toMatchObject({ delta: 5, reason: 'correction', stockAfter: a!.stock + 5, note: 'From a spreadsheet.' })
    expect(await db.select().from(staffActions).where(and(eq(staffActions.action, 'stock.adjusted'), eq(staffActions.entityId, String(a!.id))))).toHaveLength(1)
    // A customer waiting for the size hears of it.
    expect((await db.select().from(notifyRequests).where(eq(notifyRequests.contact, 'waiting@example.in')))[0]!.notifiedAt).not.toBeNull()
  })

  it('shows the changes again when the shop has changed since they were seen', async () => {
    const [a] = await sizes()
    const text = `SKU,Stock\n${a!.sku},50`
    const { key } = planOf(await check(text))
    await db.update(variants).set({ stock: a!.stock - 1 }).where(eq(variants.id, a!.id))
    const again = await apply(text, key)
    expect(again).toMatchObject({ ok: true, step: 'plan', message: expect.stringContaining('have changed in the shop') })
    expect(planOf(again).stock).toEqual([expect.objectContaining({ from: a!.stock - 1, to: 50 })])
    expect(await stockOf(a!.id)).toBe(a!.stock - 1)
    expect(await apply(text, planOf(again).key)).toMatchObject({ step: 'done' })
    expect(await stockOf(a!.id)).toBe(50)
  })

  it('refuses a price that a sale to come would be above, and anyone who may not change prices', async () => {
    const [a] = await sizes()
    const { id } = await oxford()
    await db.update(products).set({ nextSalePrice: 900_00, saleStartsAt: new Date(Date.now() + 86_400_000) }).where(eq(products.id, id))
    expect(planOf(await check(`SKU,Price\n${a!.sku},800`))).toMatchObject({ prices: [], problems: [{ row: 2, message: expect.stringContaining('is set to start') }] })
    await db.update(products).set({ nextSalePrice: null, saleStartsAt: null }).where(eq(products.id, id))
    expect(await asBrowser(assistant, () => checkSheetAction(`SKU,Price\n${a!.sku},800`))).toMatchObject({ ok: false })
    expect(await check('Name\nx')).toMatchObject({ ok: false, message: expect.stringContaining('no SKU column') })
  })
})
