import { execFileSync } from 'node:child_process'
import { eq, like } from 'drizzle-orm'
import { renderToReadableStream } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import BagPage from '@/app/(shop)/bag/page'
import FabricPage from '@/app/(shop)/fabrics/[slug]/page'
import { PAGE_SIZE } from '@/lib/listing'
import { namedProductsAction } from '@/app/actions/admin/site/products'
import { signInStaff } from '@/server/admin/auth'
import { pickedProducts, searchShopProducts } from '@/server/admin/site/products'
import { getFabrics } from '@/server/catalog'
import { db } from '@/server/db/client'
import { productColours, productImages, products, variants } from '@/server/db/schema'
import { addToWishlist } from '@/server/wishlist'
import { productNamed } from '@/ui/admin/ProductPicker/named'

/* A shop of more than two hundred products: a fabric's page says how many are made in it and leads to every one, the bag knows each one saved, and the office's product picker finds them all. Against a real database. */

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}))
vi.mock('@/app/actions/wishlist', () => ({ toggleWishlistAction: vi.fn() }))

const ADDED = 205

/** Adds products like the denim shirt, in one colour and size with two left of each. */
async function addDenimShirts() {
  const [denim] = await db.select().from(products).where(eq(products.slug, 'the-denim-shirt'))
  const [photograph] = await db.select().from(productImages).where(eq(productImages.productId, denim!.id))
  const added = await db
    .insert(products)
    .values(Array.from({ length: ADDED }, (_, n) => ({ ...denim!, id: undefined, slug: `denim-shirt-${n + 1}`, name: `Denim Shirt ${n + 1}`, sort: 1000 + n })))
    .returning({ id: products.id })
  await db.insert(productImages).values(added.map(({ id }) => ({ ...photograph!, id: undefined, productId: id, colourId: null, role: 'main' as const })))
  const colours = await db
    .insert(productColours)
    .values(added.map(({ id }) => ({ productId: id, name: 'Indigo', hex: '#2f3e5c' })))
    .returning({ id: productColours.id, productId: productColours.productId })
  await db.insert(variants).values(colours.map((colour) => ({ productId: colour.productId, colourId: colour.id, size: 'M', sku: `DENIM-${colour.productId}`, stock: 2 })))
}

/** The page as the shop answers with it, everything streamed in. */
async function fabricPage(query: Record<string, string> = {}, slug = 'denim'): Promise<string> {
  const stream = await renderToReadableStream(await FabricPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) }), { progressiveChunkSize: Infinity })
  await stream.allReady
  return new Response(stream).text()
}
const productsOn = (html: string) => [...new Set([...html.matchAll(/href="\/products\/([^"]+)"/g)].map(([, slug]) => slug!))]

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await addDenimShirts()
}, 180_000)

describe('a fabric used for more products than a page of them shows', () => {
  it('says how many there are, and offers the rest of them', async () => {
    const { count } = (await getFabrics()).find((fabric) => fabric.slug === 'denim')!
    expect(count).toBe(ADDED + 1)
    const html = await fabricPage()
    expect(html).toContain(`>${count} items<`)
    expect(html).toContain(`>Showing ${PAGE_SIZE} of ${count} items<`)
    expect(productsOn(html)).toHaveLength(PAGE_SIZE)
    expect(html).toContain('href="/fabrics/denim?page=2"')
    expect(html).not.toContain('noindex')
  })

  it('reaches every one of them, each with its stock', async () => {
    const all = [...Array.from({ length: ADDED }, (_, n) => `denim-shirt-${n + 1}`), 'the-denim-shirt'].sort()
    const second = await fabricPage({ page: '2' })
    expect(productsOn(second)).toHaveLength(2 * PAGE_SIZE)
    expect(second).toContain('href="/fabrics/denim?page=3"')
    const last = await fabricPage({ page: String(Math.ceil(all.length / PAGE_SIZE)) })
    expect(productsOn(last).sort()).toEqual(all)
    expect(last).toContain(`>Showing ${all.length} of ${all.length} items<`)
    expect(last).not.toContain('?page=')
    expect(last.match(/>Only 2 left in M</g)).toHaveLength(ADDED)
    // Only the plain address is for search engines, and one past the last page is the last page.
    expect(last).toContain('<meta name="robots" content="noindex, follow"/>')
    expect(productsOn(await fabricPage({ page: '40' }))).toHaveLength(all.length)
  })

  it('keeps one order from page to page, also where products share a place in the shop’s', async () => {
    await db.update(products).set({ sort: 1000 }).where(like(products.slug, 'denim-shirt-%'))
    const all = productsOn(await fabricPage({ page: '18' }))
    expect(all).toHaveLength(ADDED + 1)
    for (const page of [1, 2, 3]) expect(productsOn(await fabricPage({ page: String(page) }))).toEqual(all.slice(0, page * PAGE_SIZE))
  })

  it('leaves the page of any other fabric as it is, every product at once', async () => {
    const html = await fabricPage({}, 'cotton-poplin')
    const { count } = (await getFabrics()).find((fabric) => fabric.slug === 'cotton-poplin')!
    expect(html).toContain(`>${count} items<`)
    expect(productsOn(html)).toHaveLength(count)
    expect(html).not.toContain('Showing ')
  })
})

describe('the wishlist under the bag', () => {
  it('has every product saved, however many the shop sells', async () => {
    const [last] = await db.select({ id: products.id }).from(products).where(eq(products.slug, `denim-shirt-${ADDED}`))
    const customer = newBrowser()
    expect(await asBrowser(customer, () => addToWishlist(last!.id, { size: 'M' }))).toBe(true)
    const bag = await asBrowser(customer, BagPage)
    expect(bag.props.children.props.wishlist).toEqual([expect.objectContaining({ productId: last!.id, name: `Denim Shirt ${ADDED}`, detail: 'Indigo, size M (40)', soldOut: false })])
  })
})

describe('the search of the office’s product picker', () => {
  it('answers twenty at a time with how many there are, and reaches every one, drafts last', async () => {
    await db.update(products).set({ status: 'draft' }).where(eq(products.slug, 'denim-shirt-1'))
    const found: string[] = []
    for (let more = true; more; ) {
      const { products: next, total } = await searchShopProducts('denim', found.length)
      expect(total).toBe(ADDED + 1)
      expect(next.length).toBe(Math.min(20, total - found.length))
      found.push(...next.map((product) => product.slug))
      more = found.length < total
    }
    expect(new Set(found).size).toBe(ADDED + 1)
    expect(found.at(-1)).toBe('denim-shirt-1')
    expect(await searchShopProducts('no such product')).toEqual({ products: [], total: 0 })
  })

  it('looks up the products a list knows only by address, and leaves out one that is not in the catalogue', async () => {
    const known = productNamed('the-oxford-shirt', { 'the-oxford-shirt': (await pickedProducts(['the-oxford-shirt']))[0]! })
    expect(known).toMatchObject({ name: 'The Oxford Shirt', inShop: true })
    expect(known).not.toHaveProperty('known')
    // Its name is read from its address, and it has no price to show.
    expect(productNamed('the-khadi-kurta', {})).toMatchObject({ slug: 'the-khadi-kurta', name: 'The khadi kurta', inShop: false, known: false })

    expect(await asBrowser(newBrowser(), () => namedProductsAction(['the-oxford-shirt']))).toMatchObject({ ok: false })
    const neha = newBrowser()
    expect(await asBrowser(neha, () => signInStaff('neha@stitchford.com', 'stitchford-office-2026'))).toMatchObject({ ok: true })
    const answer = await asBrowser(neha, () => namedProductsAction(['the-khadi-kurta', 'the-oxford-shirt']))
    expect(answer.ok && answer.products.map((product) => product.name)).toEqual(['The Oxford Shirt'])
  })
})
