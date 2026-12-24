import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { salesSeen } from './sale-form'
import { asBrowser, newBrowser } from './setup'
import { endSaleAction, setSaleAction } from '@/app/actions/admin/bulk'
import { applySheetAction, checkSheetAction, type SheetAnswer } from '@/app/actions/admin/spreadsheet'
import { GET } from '@/app/(admin)/admin/(office)/products/spreadsheet/file/route'
import { csvFile } from '@/lib/admin-newsletter'
import { parseCsv } from '@/lib/product-sheet'
import { signInStaff } from '@/server/admin/auth'
import { applySheet, type SheetPlan } from '@/server/admin/spreadsheet'
import { db } from '@/server/db/client'
import { notifyRequests, orderLines, orders, products, rateLimitHits, staff, staffActions, stockMovements, variants } from '@/server/db/schema'
import { recordedPrices } from '@/server/price-history'

/* Products as a spreadsheet: the file downloaded, every change shown before it is made, and the prices and stock changed through the same records as in the office. Against a real database. */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {}, io: async () => {} }))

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
const apply = (text: string, key: string, form?: string) => asBrowser(owner, () => applySheetAction(text, key, form))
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

  it('sent again after its answer was lost, says what was done, and never that changes to check again have been made', async () => {
    const [a] = await sizes()
    const text = `SKU,Stock\n${a!.sku},60`
    const { key } = planOf(await check(text))
    await db.update(variants).set({ stock: a!.stock - 1 }).where(eq(variants.id, a!.id))
    // Nothing is changed, however often the form arrives: the prices and the stock are to be looked at again.
    const form = randomUUID()
    const first = await apply(text, key, form)
    expect(first).toMatchObject({ ok: true, step: 'plan', message: 'Prices or stock have changed in the shop since you checked the file. Please check the changes again.' })
    expect(await apply(text, key, form)).toEqual(first)
    expect(await stockOf(a!.id)).toBe(a!.stock - 1)
    // The page's next press has the same key of its own, until something has been saved.
    const seen = planOf(first).key
    expect(await apply(text, seen, form)).toMatchObject({ step: 'done', message: '1 change saved.' })
    expect(await apply(text, seen, form)).toMatchObject({ step: 'done', message: 'Already done. 1 change saved.' })
    expect(await stockOf(a!.id)).toBe(60)
    expect(await db.$count(stockMovements, and(eq(stockMovements.variantId, a!.id), eq(stockMovements.stockAfter, 60)))).toBe(1)
  })

  it('answers the requests waiting for a size it leaves in stock, though with fewer than before', async () => {
    const [a, b] = await sizes()
    expect(a!.stock).toBeGreaterThan(1)
    await db.insert(notifyRequests).values([a!, b!].map(({ id }) => ({ variantId: id, contact: `lowered.${id}@example.in` })))
    const text = `SKU,Stock\n${a!.sku},${a!.stock - 1}\n${b!.sku},0`
    expect(await apply(text, planOf(await check(text)).key)).toMatchObject({ step: 'done' })
    const answered = async (id: number) => (await db.select().from(notifyRequests).where(eq(notifyRequests.contact, `lowered.${id}@example.in`)))[0]!.notifiedAt !== null
    expect([await answered(a!.id), await answered(b!.id)]).toEqual([true, false])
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

describe('a file downloaded before the shop changed', () => {
  const POPLIN = 'the-poplin-shirt'
  const OXFORD = 'the-oxford-shirt'
  const LINEN = 'the-linen-shirt'
  const row = async (slug: string) => (await db.select().from(products).where(eq(products.slug, slug)))[0]!
  const sizesOf = async (slug: string) => db.select().from(variants).where(eq(variants.productId, (await row(slug)).id)).orderBy(variants.id)
  /** The file with what `change` types in each row's cells, by their headings. */
  const edited = (text: string, change: (row: Record<string, string>) => Record<string, string> | undefined) => {
    const [head = [], ...rows] = parseCsv(text)
    return csvFile([head, ...rows.map((cells) => {
      const typed = change(Object.fromEntries(head.map((name, i) => [name, cells[i]!])))
      return cells.map((cell, i) => typed?.[head[i]!] ?? cell)
    })])
  }
  const sale = async (action: typeof setSaleAction, fields: Record<string, string>) => {
    const form = new FormData()
    for (const [name, value] of Object.entries({ ...fields, seen: await salesSeen(fields.products!.split(',')) })) form.set(name, value)
    return asBrowser(owner, () => action(null, form))
  }

  it('undoes no price and no sale changed since, when only a stock figure was edited', async () => {
    const regular = (await row(OXFORD)).compareAtPrice ?? (await row(OXFORD)).price
    const [size] = await sizesOf(POPLIN)
    const restock = (text: string, stock: number) => edited(text, ({ SKU }) => (SKU === size!.sku ? { Stock: String(stock) } : undefined))

    // Downloaded during a sale that has ended by now.
    expect(await sale(setSaleAction, { products: OXFORD, kind: 'price', price: String(regular / 100 - 200) })).toMatchObject({ ok: true })
    const during = await (await download()).text()
    expect(await sale(endSaleAction, { products: OXFORD })).toMatchObject({ ok: true })
    const plan = planOf(await check(restock(during, size!.stock + 5)))
    expect(plan).toMatchObject({ prices: [], stock: [{ sku: size!.sku, from: size!.stock, to: size!.stock + 5 }], problems: [] })
    expect(await apply(restock(during, size!.stock + 5), plan.key)).toMatchObject({ step: 'done', message: '1 change saved.' })
    expect(await row(OXFORD)).toMatchObject({ price: regular, compareAtPrice: null })

    // And downloaded before a sale that has begun by now.
    const before = await (await download()).text()
    expect(await sale(setSaleAction, { products: `${OXFORD},${LINEN}`, kind: 'percent', percent: '20' })).toMatchObject({ ok: true, message: '2 products now on sale.' })
    const reduced = await row(OXFORD)
    expect(planOf(await check(before))).toMatchObject({ prices: [], stock: [], problems: [] })
    const again = planOf(await check(restock(before, size!.stock)))
    expect(again).toMatchObject({ prices: [], stock: [{ from: size!.stock + 5, to: size!.stock }], problems: [] })
    expect(await apply(restock(before, size!.stock), again.key)).toMatchObject({ step: 'done' })
    expect(await row(OXFORD)).toMatchObject({ price: reduced.price, compareAtPrice: regular })
    expect((await row(LINEN)).compareAtPrice).not.toBeNull()
    expect(await sale(endSaleAction, { products: `${OXFORD},${LINEN}` })).toMatchObject({ ok: true })
  })

  it('names what is sold and not yet packed beside the stock, for who has counted the shelf', async () => {
    const size = (await sizesOf(POPLIN)).at(-1)!
    const [order] = await db.select().from(orders).where(eq(orders.number, 'SF-0322'))
    const [like] = await db.select().from(orderLines).where(eq(orderLines.orderId, order!.id)).limit(1)
    const [waiting] = await db.insert(orders).values({ ...order!, id: undefined, number: 'SF-8990', invoiceNumber: null, status: 'confirmed' }).returning()
    await db.insert(orderLines).values({ ...like!, id: undefined, orderId: waiting!.id, variantId: size.id, quantity: 3 })
    try {
      const text = await (await download()).text()
      const [head = [], ...rows] = parseCsv(text)
      const at = (name: string) => head.indexOf(name)
      expect(rows.find((cells) => cells[at('SKU')] === size.sku)![at('Sold and not yet packed')]).toBe('3')
      expect(rows.filter((cells) => cells[at('Sold and not yet packed')] !== '0').length).toBeGreaterThanOrEqual(1)
      const plan = planOf(await check(edited(text, ({ SKU }) => (SKU === size.sku ? { Stock: String(size.stock + 3) } : undefined))))
      expect(plan.stock).toEqual([expect.objectContaining({ sku: size.sku, from: size.stock, to: size.stock + 3, toPack: 3 })])
    } finally {
      await db.delete(orderLines).where(eq(orderLines.orderId, waiting!.id))
      await db.delete(orders).where(eq(orders.id, waiting!.id))
    }
  })

  it('names an edited figure the shop has changed since, with both, and uses the rest', async () => {
    const [sold, other] = await sizesOf(POPLIN)
    const { compareAtPrice, price } = await row(POPLIN)
    const [regular, linen] = [(compareAtPrice ?? price) / 100, (await row(LINEN)).price / 100]
    const file = edited(await (await download()).text(), ({ SKU, Product }) => ({
      ...(SKU === sold!.sku ? { Stock: String(sold!.stock + 8) } : SKU === other!.sku ? { Stock: String(other!.stock + 1) } : {}),
      ...(Product === 'The Poplin Shirt' ? { Price: String(regular + 300) } : Product === 'The Linen Shirt' ? { Price: String(linen + 100) } : {}),
    }))
    const line = (sku: string) => parseCsv(file).findIndex((cells) => cells.includes(sku)) + 1
    const fresh = planOf(await check(file))
    expect([fresh.prices.map(({ slug }) => slug).sort(), fresh.stock.length, fresh.problems]).toEqual([[LINEN, POPLIN], 2, []])

    // Two are sold, and the shirt's price is raised in the office.
    await db.update(variants).set({ stock: sold!.stock - 2 }).where(eq(variants.id, sold!.id))
    await db.update(products).set({ price: (regular + 200) * 100, compareAtPrice: null, priorPrice: null }).where(eq(products.slug, POPLIN))
    const plan = planOf(await check(file))
    const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`
    expect(plan.problems).toEqual([
      { row: line(sold!.sku), message: `Stock was ${sold!.stock} when the file was downloaded and is ${sold!.stock - 2} now. Download the file again to change it.` },
      { row: line(sold!.sku), message: `Price was ${rupees(regular)} when the file was downloaded and is ${rupees(regular + 200)} now. Download the file again to change it.` },
    ])
    expect(plan.prices).toMatchObject([{ slug: LINEN, to: { price: (linen + 100) * 100 } }])
    expect(plan.stock).toMatchObject([{ sku: other!.sku, from: other!.stock, to: other!.stock + 1 }])
    expect(await apply(file, plan.key)).toMatchObject({ step: 'done', message: '2 changes saved.', refused: [] })
    expect(await stockOf(sold!.id)).toBe(sold!.stock - 2)
    expect((await row(POPLIN)).price).toBe((regular + 200) * 100)
    // The same file once more: what it changed is as it asks, and the rest is still listed.
    expect(planOf(await check(file))).toMatchObject({ prices: [], stock: [], problems: plan.problems })
  })

  it('leaves a price that is changed while the file is being saved', async () => {
    const [priya] = await db.select().from(staff).where(eq(staff.email, 'priya@stitchford.com'))
    const { price } = await row(LINEN)
    const plan: SheetPlan = { prices: [{ slug: LINEN, name: 'The Linen Shirt', from: { price: price - 100_00, salePrice: null }, to: { price: price + 100_00, salePrice: null } }], stock: [], problems: [], key: '' }
    expect(await applySheet(priya!, plan)).toEqual([{ slug: LINEN, name: 'The Linen Shirt', ok: false, message: 'Its price changed while the file was being saved. Please check it.' }])
    expect((await row(LINEN)).price).toBe(price)
  })
})
