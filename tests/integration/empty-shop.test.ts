import { execFileSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { createElement, type ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { emptyDatabase } from './empty-database'
import ProductsPage from '@/app/(admin)/admin/(office)/products/page'
import NewProductPage from '@/app/(admin)/admin/(office)/products/new/page'
import StockPage from '@/app/(admin)/admin/(office)/stock/page'
import SearchPage from '@/app/(shop)/search/page'
import { createProductAction } from '@/app/actions/admin/products'
import { addCategoryAction } from '@/app/actions/admin/site/categories'
import { signInStaff } from '@/server/admin/auth'
import { openingList } from '@/server/admin/before-opening'
import { duplicateProduct } from '@/server/admin/products'
import { db } from '@/server/db/client'
import { products, staff } from '@/server/db/schema'

/*
 * A shop that starts with an empty catalogue (SEED_SAMPLE_DATA=false, the README's "Putting it online"):
 * what its owner reads before there is a product, what customers are shown until then, and the first
 * products.
 */

// The pages are drawn without a browser, so nothing is mounted for a link or a button to move.
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }) }))

const OWNER = { ADMIN_EMAIL: 'owner@example.in', ADMIN_PASSWORD: 'a-long-first-password-2026', ADMIN_NAME: 'Asha Rao' }
let owner: Browser

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts'], { env: process.env, stdio: 'pipe' })
  await emptyDatabase()
  execFileSync('npx', ['tsx', 'scripts/setup-db.ts'], { env: { ...process.env, VERCEL: '', SEED_SAMPLE_DATA: 'false', ...OWNER }, stdio: 'pipe' })
  await db.update(staff).set({ mustChangePassword: false })
  owner = newBrowser()
  expect(await asBrowser(owner, () => signInStaff(OWNER.ADMIN_EMAIL, OWNER.ADMIN_PASSWORD))).toMatchObject({ ok: true })
}, 120_000)

// Leave the sample data for the next file, as every file expects.
afterAll(() => {
  execFileSync('npx', ['tsx', 'scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
}, 60_000)

type Page = (props: { searchParams: Promise<Record<string, string>> }) => ReactNode

/** The words of a page, as the owner reads them. */
async function words(page: Page, params: Record<string, string> = {}): Promise<string> {
  return asBrowser(owner, async () => {
    let failed: unknown
    const { prelude } = await prerender(createElement(() => page({ searchParams: Promise.resolve(params) })), { onError: (error) => void (failed ??= error) })
    const html = await new Response(prelude).text()
    if (failed) throw failed
    return html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  })
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const firstProduct = async () => (await openingList())?.find((line) => line.key === 'first-product')
const add = (name: string, category: number) =>
  asBrowser(owner, () => createProductAction(null, form({ name, slug: name.toLowerCase().replaceAll(' ', '-'), categoryId: String(category), price: '', salePrice: '' })))
const styleCode = async (slug: string) => (await db.select({ details: products.details }).from(products).where(eq(products.slug, slug)))[0]!.details.styleCode

describe('before the first product', () => {
  it('the office says what to add, and calls nothing a filter’s doing until something is filtered', async () => {
    const list = await words(ProductsPage)
    expect(list).toContain('No products yet. Add your first product')
    expect(list).not.toContain('match these filters')
    expect(await words(ProductsPage, { q: 'linen' })).toContain('No products match these filters. Clear filters')

    const stock = await words(StockPage)
    expect(stock).toContain('No sizes yet. The sizes of each published product are listed here.')
    expect(await words(StockPage, { q: 'linen' })).toContain('No sizes match these filters. Clear filters')

    const adding = await words(NewProductPage as Page)
    expect(adding).toContain('Add a category first')
    expect(adding).toContain('Add category')
    expect(adding).not.toContain('Save draft')
    expect(await firstProduct()).toMatchObject({ title: 'First product', done: false })
  })

  it('search offers customers no list of categories without one in it', async () => {
    for (const params of [{}, { q: 'linen' }] as Record<string, string>[]) {
      const page = await words(SearchPage as Page, params)
      expect(page).toContain('Need help finding an item?')
      expect(page).not.toContain('Shop by category')
    }
  })
})

describe('the first products', () => {
  it('are numbered from 1 in their style codes, and leave the list once customers can buy one', async () => {
    const added = await asBrowser(owner, () => addCategoryAction(null, form({ name: 'Oxford shirts', slug: 'oxford-shirts', description: '', shown: 'on' })))
    if (!added.ok) throw new Error(added.message)
    expect(await words(NewProductPage as Page)).toContain('Save draft')

    expect(await add('The Oxford Shirt', added.id!)).toMatchObject({ ok: true })
    expect(await add('The Linen Shirt', added.id!)).toMatchObject({ ok: true })
    expect(await styleCode('the-oxford-shirt')).toBe('OS-1')
    expect(await styleCode('the-linen-shirt')).toBe('LS-2')
    const [actor] = await db.select({ id: staff.id, role: staff.role }).from(staff)
    expect(await duplicateProduct(actor!, 'the-oxford-shirt', { name: 'The Oxford Shirt', slug: 'the-oxford-shirt-2', styleCode: '', photographs: false })).toMatchObject({ ok: true })
    expect(await styleCode('the-oxford-shirt-2')).toBe('OS-3')

    // Drafts are not in the shop.
    expect(await firstProduct()).toMatchObject({ done: false })
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-oxford-shirt'))
    expect(await firstProduct()).toBeUndefined()
    expect(await words(SearchPage as Page)).toContain('Shop by category')
  })
})
