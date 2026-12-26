import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, desc, eq, like, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import {
  addColourAction,
  addSizeAction,
  createProductAction,
  deletePartAction,
  deleteProductAction,
  duplicateProductAction,
  previewDetailsAction,
  setOfferedAction,
  setStatusAction,
  updateColourAction,
  updateDetailsAction,
  updateImageAction,
  updatePriceAction,
} from '@/app/actions/admin/products'
import { adjustProductStockAction, adjustStockAction } from '@/app/actions/admin/stock'
import { addCategoryAction, removeCategoryAction, updateCategoryAction } from '@/app/actions/admin/site/categories'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { searchAction } from '@/app/actions/search'
import { asSeen } from '@/lib/admin-products'
import { goneItem } from '@/lib/no-longer-available'
import { galleryForColour } from '@/lib/product-photos'
import type { CollectionsDocument } from '@/lib/site/content'
import type { SizeCharts } from '@/lib/site/size-charts'
import { NO_LINKS } from '@/lib/written-links'
import { signInStaff } from '@/server/admin/auth'
import { addImage, replaceImage, updateImage } from '@/server/admin/images'
import type { StaffRole } from '@/server/admin/permissions'
import { addColour, addSize, getOfficeProduct, renameSize, setProductStatus, updateProductPrice } from '@/server/admin/products'
import { subjectsOf } from '@/server/admin/audit-subjects'
import { readDocument } from '@/server/admin/site/documents'
import { listMovements, stockStaff } from '@/server/admin/stock'
import { whereProductShown } from '@/server/admin/site/usage'
import { addToBag, getCart } from '@/server/cart'
import { getCategories, getProduct, getProductForOrder, getProductPreview, listProducts, searchProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, fabrics, notifyRequests, orderLines, orders, outbox, productColours, productImages, products, rateLimitHits, returnLines, returns, staff, staffActions, stockMovements, variants } from '@/server/db/schema'
import { countSearchResults, getListingItems } from '@/server/listing'
import { placeOrder } from '@/server/orders'
import { getCompleteTheLook, getYouMayAlsoLike } from '@/server/related'
import { getShopRules } from '@/server/site'
import { getDeliveryTotals } from '@/server/checkout-defaults'
import { getReturnable, requestReturn } from '@/server/returns'
import { getWishlistView } from '@/server/shopper'
import { addToWishlist } from '@/server/wishlist'

/*
 * The range as the owner runs it (P4), against a real database: sizes named the same everywhere a
 * customer meets them, photographs that belong to a colour, search by colour and fabric, a product
 * leaving the shop without locking other words, exchanges of a product no longer sold, drafts and
 * what they still need, what a category gives a new product, and duplicating and deleting one.
 */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {}, io: async () => {} }))

const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const uploads = mkdtempSync(join(tmpdir(), 'stitchford-uploads-'))
const office: Partial<Record<StaffRole, Browser>> = {}

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  process.env.UPLOAD_DIR = uploads
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 240_000)

afterAll(() => rmSync(uploads, { recursive: true, force: true }))

beforeEach(async () => {
  await db.delete(rateLimitHits)
})

async function actor(role: StaffRole) {
  const [row] = await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

/** Runs a Server Action as a signed-in staff member. */
function as<T>(role: StaffRole, run: () => Promise<T>): Promise<T> {
  return asBrowser(office[role]!, run)
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.append(name, value)
  return data
}

/** Saves the details form as `role`, opened now (its version is the product's own). */
async function saveDetails(role: StaffRole, fields: Record<string, string>) {
  const [row] = await db.select({ version: products.version }).from(products).where(eq(products.slug, fields.product!))
  return as(role, () => updateDetailsAction(null, form({ version: String(row?.version ?? 1), ...fields })))
}

async function categoryId(slug: string) {
  const [row] = await db.select({ id: categories.id }).from(categories).where(and(eq(categories.side, 'men'), eq(categories.slug, slug)))
  return row!.id
}

async function productRow(slug: string) {
  const [row] = await db.select().from(products).where(eq(products.slug, slug))
  return row!
}

async function variantOf(slug: string, colour: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, productId: variants.productId, colourId: variants.colourId })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(eq(products.slug, slug), eq(productColours.name, colour), eq(variants.size, size)))
  return row!
}

/** The details form's fields for a shirt, with any changes. */
async function detailsFields(changes: Record<string, string> = {}): Promise<Record<string, string>> {
  return {
    name: 'The Resort Shirt',
    fabricLine: 'in cotton voile',
    categoryId: String(await categoryId('cuban-collar-shirts')),
    summary: 'A light half-sleeved shirt in cotton voile, with an open collar that lies flat.',
    description: 'A light half-sleeved shirt in cotton voile.',
    composition: '100% cotton',
    countryOfOrigin: 'India',
    styleCode: 'RS-601',
    sizeSystem: 'shirt',
    hsn: '62052000',
    gstKind: 'apparel',
    ...changes,
  }
}

/** Adds a draft with one colour, Sky, and answers its address. */
async function newDraft(slug: string, sizes = 'S, M, L', changes: Record<string, string> = {}) {
  const name = slug.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
  const result = await as('manager', async () =>
    createProductAction(null, form({ ...(await detailsFields({ name, ...changes })), slug, price: '1,099', salePrice: '', colourName: 'Sky', colourHex: '#bfd3e6', sizes })),
  )
  expect(result).toMatchObject({ ok: true, slug })
  return slug
}

const photograph = () => sharp({ create: { width: 1200, height: 1800, channels: 3, background: '#334455' } }).jpeg().toBuffer()

const checkoutDetails = {
  mobile: '9876543210',
  email: 'shopper@example.in',
  whatsappUpdates: false,
  newsletter: false,
  address: { fullName: 'Asha Pillai', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', city: 'Bengaluru', stateCode: '29' },
  billingSame: true,
  deliveryMethod: 'standard',
  payment: { method: 'cod' },
}

/** Publishes, archives or moves to draft, as the office's buttons do. */
const status = (slug: string, to: string) => as('manager', () => setStatusAction(null, form({ product: slug, status: to })))

/* ───────────────────────── Sizes ───────────────────────── */

describe('a size is named wherever a customer meets it', () => {
  it('refuses One size for a product with several sizes, adding it or editing it', async () => {
    const added = await as('manager', async () =>
      createProductAction(null, form({ ...(await detailsFields({ sizeSystem: 'one-size' })), slug: 'the-several-shirt', price: '1,149', colourName: 'Sky', colourHex: '#bfd3e6', sizes: 'S, M, L' })),
    )
    expect(added).toMatchObject({ ok: false, fieldErrors: { sizeSystem: 'This product has 3 sizes. Choose Shirt sizes, T-shirt sizes or another size chart.' } })

    const fields = await detailsFields({ name: 'The Oxford Shirt', categoryId: String(await categoryId('oxford-shirts')), styleCode: 'OX-101', sizeSystem: 'one-size' })
    const edited = await saveDetails('manager', { ...fields, product: 'the-oxford-shirt' })
    expect(edited).toMatchObject({ ok: false, fieldErrors: { sizeSystem: 'This product has 6 sizes. Choose Shirt sizes, T-shirt sizes or another size chart.' } })
    expect((await productRow('the-oxford-shirt')).sizeSystem).toBe('shirt')

    // One size is still for a product with a single size, and a second one is not added to it.
    const single = await as('manager', async () =>
      createProductAction(null, form({ ...(await detailsFields({ name: 'The Scarf', sizeSystem: 'one-size', styleCode: 'SC-1' })), slug: 'the-scarf', price: '499', colourName: 'Sky', colourHex: '#bfd3e6', sizes: 'One size' })),
    )
    expect(single).toMatchObject({ ok: true })
    expect(await addSize(await actor('manager'), 'the-scarf', 'L')).toMatchObject({ ok: false, message: expect.stringContaining('This product is sold in one size.') })
  })

  it('writes the size chosen on the bag and the order for a product stored as one size with several', async () => {
    await db.update(products).set({ sizeSystem: 'one-size' }).where(eq(products.slug, 'the-oxford-shirt'))
    try {
      expect((await getProduct('the-oxford-shirt'))!.sizeSystem).toBe('shirt')
      const shopper = newBrowser()
      const m = await variantOf('the-oxford-shirt', 'White', 'M')
      const number = await asBrowser(shopper, async () => {
        await addToBag(m.id)
        expect((await getCart())!.lines[0]!.sizeLabel).toBe('Size M (40)')
        const placed = await placeOrder(checkoutDetails)
        if (!placed.ok) throw new Error(placed.message)
        return placed.orderNumber
      })
      const [line] = await db.select({ sizeLabel: orderLines.sizeLabel }).from(orderLines).innerJoin(orders, eq(orders.id, orderLines.orderId)).where(eq(orders.number, number))
      expect(line!.sizeLabel).toBe('Size M (40)')
    } finally {
      await db.update(products).set({ sizeSystem: 'shirt' }).where(eq(products.slug, 'the-oxford-shirt'))
    }
  })

  it('takes an Indian size changed in the size charts to the bag and the wishlist, and leaves orders as they were placed', async () => {
    const shopper = newBrowser()
    const m = await variantOf('the-oxford-shirt', 'White', 'M')
    const number = await asBrowser(shopper, async () => {
      await addToBag(m.id)
      const placed = await placeOrder(checkoutDetails)
      if (!placed.ok) throw new Error(placed.message)
      await addToBag(m.id)
      await addToWishlist(m.productId, { colourId: m.colourId, size: 'M' })
      return placed.orderNumber
    })
    const before = await readDocument('size-charts')
    const charts = structuredClone(before.value) as SizeCharts
    charts.shirts[1]!.chestIn = 39
    const save = (value: SizeCharts, version: number) => as('manager', () => saveDocumentAction(null, form({ key: 'size-charts', version: String(version), value: JSON.stringify(value) })))
    expect(await save(charts, before.info.version)).toMatchObject({ ok: true })
    try {
      await asBrowser(shopper, async () => {
        expect((await getCart())!.lines[0]!.sizeLabel).toBe('Size M (39)')
        expect((await getWishlistView()).pieces[0]!.sizes.find((s) => s.size === 'M')).toMatchObject({ indian: 39 })
      })
      const [line] = await db.select({ sizeLabel: orderLines.sizeLabel }).from(orderLines).innerJoin(orders, eq(orders.id, orderLines.orderId)).where(eq(orders.number, number))
      expect(line!.sizeLabel).toBe('Size M (40)')
    } finally {
      expect(await save(before.value as SizeCharts, before.info.version + 1)).toMatchObject({ ok: true })
    }
  })
})

/* ───────────────────────── Photographs ───────────────────────── */

describe('a photograph belongs to its colour', () => {
  const words = (view: string) => ({ alt: `The Colour Shirt in sky, seen from the ${view}`, caption: null })

  it('goes to the only colour there is, and stays there when a second colour is added', async () => {
    const slug = await newDraft('the-colour-shirt')
    const manager = await actor('manager')
    expect(await addImage(manager, slug, await photograph(), { ...words('front'), role: 'main', colourId: null })).toMatchObject({ ok: true })
    expect(await addImage(manager, slug, await photograph(), { ...words('drawing'), role: 'flat', colourId: null })).toMatchObject({ ok: true })
    const one = (await getOfficeProduct(slug))!
    const sky = one.colours[0]!.id
    expect(one.images.map((i) => [i.role, i.colourId])).toEqual([['main', sky], ['flat', null]])
    // Editing its words keeps it there; the drawing stays for every colour.
    expect(await updateImage(manager, slug, one.images[0]!.id, { ...words('front, close to'), role: 'main', colourId: null })).toMatchObject({ ok: true })
    expect((await getOfficeProduct(slug))!.images.map((i) => i.colourId)).toEqual([sky, null])

    // One left without a colour by an older version goes to the first colour, and keeps the lead on cards.
    const older = await db.insert(productImages).values({ productId: one.id, role: 'main', src: '/media/older.jpg', width: 1200, height: 1800, alt: 'Older', sort: 5 }).returning({ id: productImages.id })
    expect(await addColour(manager, slug, { name: 'Sage', hex: '#B7C4AE' })).toMatchObject({ ok: true })
    const two = (await getOfficeProduct(slug))!
    expect(two.images.map((i) => [i.id === older[0]!.id, i.role, i.colourId])).toEqual([[false, 'gallery', sky], [false, 'flat', null], [true, 'main', sky]])

    // The new colour has none of its own: the shop says which colour it shows, and does not pass one off as the other.
    const sage = two.colours[1]!.id
    expect(galleryForColour(two.images, sage, [sky, sage]).shownColourId).toBe(sky)
    // With several colours, All colours is a choice again.
    expect(await addImage(manager, slug, await photograph(), { ...words('side'), role: 'gallery', colourId: null })).toMatchObject({ ok: true })
    expect((await getOfficeProduct(slug))!.images.at(-1)!.colourId).toBeNull()
  })

  it('is given to the first colour in products already stored, with migration 0021, once and for all', async () => {
    const run = () => db.execute(sql.raw(readFileSync('drizzle/0021_photograph_colours.sql', 'utf8')))
    const single = await newDraft('the-stored-shirt', 'S')
    const several = await newDraft('the-stored-pair', 'S')
    const manager = await actor('manager')
    await addColour(manager, several, { name: 'Sage', hex: '#B7C4AE' })
    const ids = { single: (await getOfficeProduct(single))!, several: (await getOfficeProduct(several))! }
    const image = { src: '/media/a.jpg', width: 1200, height: 1800, alt: 'Stored' }
    await db.insert(productImages).values([
      { ...image, productId: ids.single.id, role: 'main', sort: 0 },
      { ...image, productId: ids.single.id, role: 'flat', sort: 1 },
      { ...image, productId: ids.several.id, role: 'main', sort: 0 },
    ])
    const mixed = (await getOfficeProduct('the-colour-shirt'))!.images.map((i) => i.colourId)
    await run()
    await run()
    expect((await getOfficeProduct(single))!.images.map((i) => i.colourId)).toEqual([ids.single.colours[0]!.id, null])
    expect((await getOfficeProduct(several))!.images.map((i) => i.colourId)).toEqual([ids.several.colours[0]!.id])
    expect((await getOfficeProduct('the-colour-shirt'))!.images.map((i) => i.colourId)).toEqual(mixed)
  })
})

describe('a photograph’s frame, place and file', () => {
  const words = (view: string) => ({ alt: `The Framed Shirt in sky, seen from the ${view}`, caption: `The ${view}.` })

  it('keeps the point in view on the cards, the page and the bag, moves to a place, and takes another file', async () => {
    const slug = await newDraft('the-framed-shirt', 'S', { fabricLine: 'in cotton voile' })
    const manager = await actor('manager')
    for (const view of ['front', 'back', 'cuff']) await addImage(manager, slug, await photograph(), { ...words(view), role: view === 'front' ? 'main' : 'gallery', colourId: null })
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, slug))
    const [front, back, cuff] = (await getOfficeProduct(slug))!.images
    expect(await updateImage(manager, slug, front!.id, { ...words('front'), role: 'main', colourId: null, position: '50% 20%' })).toEqual({ ok: true, message: 'Photograph saved.' })
    expect((await getProduct(slug))!.images[0]).toMatchObject({ position: '50% 20%' })
    expect((await searchProducts('framed shirt', 10))[0]!.image).toMatchObject({ position: '50% 20%' })
    const s = await variantOf(slug, 'Sky', 'S')
    await db.update(variants).set({ stock: 2 }).where(eq(variants.id, s.id))
    await asBrowser(newBrowser(), async () => {
      await addToBag(s.id)
      expect((await getCart())!.lines[0]!.image).toMatchObject({ position: '50% 20%' })
    })

    expect(await updateImage(manager, slug, cuff!.id, { ...words('cuff'), role: 'gallery', colourId: null, place: 2 })).toEqual({ ok: true, message: 'Photograph saved and moved to position 2 of 3.' })
    expect((await getOfficeProduct(slug))!.images.map((i) => i.id)).toEqual([front!.id, cuff!.id, back!.id])
    // A main photograph moved on purpose is not put first again.
    expect(await updateImage(manager, slug, front!.id, { ...words('front'), role: 'main', colourId: null, position: '50% 20%', place: 3 })).toMatchObject({ ok: true })
    expect((await getOfficeProduct(slug))!.images.map((i) => i.id)).toEqual([cuff!.id, back!.id, front!.id])
    // Its words saved from a page opened before that leave it where it is now: the place the page showed was not chosen. Another is.
    const asOpened = (fields: Record<string, string>) => as('manager', () => updateImageAction(null, form({ product: slug, imageId: String(front!.id), ...words('front'), role: 'main', colourId: '', position: '50% 20%', seenPlace: '1', ...fields })))
    expect(await asOpened({ place: '1' })).toMatchObject({ ok: true, message: 'Photograph saved.' })
    expect((await getOfficeProduct(slug))!.images.map((i) => i.id)).toEqual([cuff!.id, back!.id, front!.id])
    expect(await asOpened({ place: '2' })).toMatchObject({ ok: true, message: 'Photograph saved and moved to position 2 of 3.' })
    expect(await asOpened({ place: '3' })).toMatchObject({ ok: true, message: 'Photograph saved and moved to position 3 of 3.' })
    expect((await getOfficeProduct(slug))!.images.map((i) => i.id)).toEqual([cuff!.id, back!.id, front!.id])

    const small = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#334455' } }).jpeg().toBuffer()
    expect(await replaceImage(manager, slug, front!.id, small)).toMatchObject({ ok: false, message: expect.stringContaining('600 pixels wide') })
    expect(await replaceImage(await actor('assistant'), slug, front!.id, await photograph())).toMatchObject({ ok: false })
    const wide = await sharp({ create: { width: 1400, height: 1750, channels: 3, background: '#998877' } }).jpeg().toBuffer()
    expect(await replaceImage(manager, slug, front!.id, wide)).toEqual({ ok: true, message: 'Photograph replaced. Its position in the frame has been reset to the centre.' })
    const after = (await getOfficeProduct(slug))!.images[2]!
    expect(after).toMatchObject({ id: front!.id, ...words('front'), role: 'main', width: 1400, height: 1750, position: null })
    expect(after.src).not.toBe(front!.src)
  })
})

/* ───────────────────────── Search ───────────────────────── */

describe('search', () => {
  const find = async (q: string) => {
    const found = (await searchProducts(q, 100)).map((p) => p.slug)
    // The dialog and the page count what the list shows.
    expect(await countSearchResults(q), q).toBe(found.length)
    return found
  }

  it('finds a shirt by a colour and what it is, and by its fabric and category together', async () => {
    const inWhite = (await db.select({ slug: products.slug }).from(products).innerJoin(productColours, eq(productColours.productId, products.id)).innerJoin(categories, eq(categories.id, products.categoryId)).where(and(eq(products.status, 'active'), eq(categories.hidden, false), eq(productColours.name, 'White')))).map((r) => r.slug)
    expect(inWhite.length).toBeGreaterThan(1)
    const found = await find('white shirt')
    expect(found).toEqual(expect.arrayContaining(inWhite))
    expect((await searchAction('white shirt')).total).toBe(found.length)
    expect(await find('white oxford shirts')).toContain('the-oxford-shirt')
    // A colour the shirt does not come in still finds nothing with it.
    expect(await find('purple oxford shirt')).toEqual([])
  })

  it('finds a product and a whole category by the search words staff add, which customers never see', async () => {
    expect(await find('popover')).toEqual([])
    const fields = await detailsFields({ name: 'The Oxford Shirt', categoryId: String(await categoryId('oxford-shirts')), styleCode: 'OX-101', searchWords: ' popover ,  button  down collar ,' })
    expect(await saveDetails('manager', { ...fields, product: 'the-oxford-shirt' })).toMatchObject({ ok: true })
    expect((await productRow('the-oxford-shirt')).searchWords).toBe('popover, button down collar')
    expect(await find('white popover')).toEqual(['the-oxford-shirt'])

    const [linen] = await db.select().from(categories).where(eq(categories.slug, 'linen-shirts'))
    const saved = await as('manager', () =>
      updateCategoryAction(null, form({ id: String(linen!.id), version: String(linen!.version), name: linen!.name, description: linen!.description ?? '', searchWords: 'summer, beachwear' })),
    )
    expect(saved).toMatchObject({ ok: true })
    const inLinen = (await db.select({ slug: products.slug }).from(products).where(and(eq(products.categoryId, linen!.id), eq(products.status, 'active')))).map((r) => r.slug)
    expect((await find('beachwear')).sort()).toEqual(inLinen.sort())
    expect((await getCategories('men')).find((c) => c.slug === 'linen-shirts')).toMatchObject({ searchWords: 'summer, beachwear' })
  })

  it('finds T-shirts, and only them, however customers write the word, while they are shown', async () => {
    const ways = ['T-shirt', 't-shirts', 't shirt', 'T Shirts', 'tshirt', 'tshirts', 'tee', 'tees', 'tee shirt', 't–shirt', 'mens tee']
    const inTShirts = (await db.select({ slug: products.slug }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(and(eq(products.status, 'active'), eq(categories.slug, 't-shirts')))).map((r) => r.slug).sort()
    expect(inTShirts.length).toBeGreaterThan(2)
    const show = (shown: boolean) => db.update(categories).set({ hidden: !shown }).where(eq(categories.slug, 't-shirts'))
    for (const typed of ways) expect(await find(typed), typed).toEqual([])
    await show(true)
    try {
      for (const typed of ways) expect((await find(typed)).sort(), typed).toEqual(inTShirts)
      expect(await find('striped tee')).toEqual(['the-striped-t-shirt'])
      // The panel names their category alone, as the results page does.
      expect(await find('oxford shirt')).not.toContain('the-crew-neck-t-shirt')
    } finally {
      await show(false)
    }
  })
})

/* ───────────────────────── Leaving the shop ───────────────────────── */

describe('a product that leaves the shop', () => {
  const collections = async () => {
    const { value, info } = await readDocument('collections')
    return { value: structuredClone(value) as CollectionsDocument, version: info.version }
  }
  const save = (value: CollectionsDocument, version: number, intent = 'publish') => as('manager', () => saveDocumentAction(null, form({ key: 'collections', version: String(version), value: JSON.stringify(value), intent })))

  it('does not lock the words of the collections: it is noted, and the rest saves', async () => {
    const before = await collections()
    const row = before.value.lookRows.find((r) => r.side === 'men')!
    const slug = row.productSlugs[0]!
    const { name } = await productRow(slug)
    expect(await status(slug, 'archived')).toMatchObject({ ok: true })
    try {
      const other = before.value
      other.introductions['men/oxford-shirts'] = `Crisp cotton for the office. See [the ${name}](/products/${slug}).`
      const saved = await save(other, before.version)
      expect(saved).toMatchObject({ ok: true })
      const at = before.value.lookRows.indexOf(row)
      expect(saved.ok && saved.notes).toEqual(
        expect.arrayContaining([
          { path: `lookRows.${at}.productSlugs.0`, message: `${name} is not in the shop. It is left out until it is published.` },
          { path: 'introductions.men/oxford-shirts', message: `${name} is not in the shop. The link does not open until the product is published.` },
        ]),
      )
      expect((await collections()).value.introductions['men/oxford-shirts']).toContain('Crisp cotton for the office')

      // An address no product has is still refused, beside its field.
      const wrong = await collections()
      wrong.value.lookRows[at]!.productSlugs[0] = 'no-such-shirt'
      expect(await save(wrong.value, wrong.version)).toMatchObject({ ok: false, fieldErrors: { [`lookRows.${at}.productSlugs.0`]: 'This product is not in the catalogue. Choose another product.' } })
    } finally {
      expect(await status(slug, 'active')).toMatchObject({ ok: true })
    }
  })

  it('keeps an exchange still to be handed over when its size is renamed, and leaves the ones already made as they were', async () => {
    const slug = 'the-linen-shirt'
    const [m, l] = [await variantOf(slug, 'White', 'M'), await variantOf(slug, 'White', 'L')]
    await db.update(variants).set({ stock: 10 }).where(sql`${variants.id} in (${m.id}, ${l.id})`)
    const rename = async (from: string, to: string) => expect(await renameSize(await actor('manager'), slug, from, to)).toMatchObject({ ok: true })
    await asBrowser(newBrowser(), async () => {
      await addToBag(m.id)
      const placed = await placeOrder(checkoutDetails)
      if (!placed.ok) throw new Error(placed.message)
      await db.update(orders).set({ status: 'delivered' }).where(eq(orders.number, placed.orderNumber))
      const info = (await getReturnable(placed.orderNumber))!
      const lines = [{ orderLineId: info.lines[0]!.orderLineId, quantity: 1, reason: 'Too small', resolution: 'exchange', exchangeSize: 'L' }]
      expect(await requestReturn({ orderNumber: placed.orderNumber, lines, pickupDate: info.pickupDates[0], refundTo: 'original' })).toMatchObject({ ok: true })
      const asked = eq(returnLines.orderLineId, lines[0]!.orderLineId)
      const size = async () => (await db.select({ size: returnLines.exchangeSize }).from(returnLines).where(asked))[0]!.size
      await rename('L', 'Large')
      expect(await size()).toBe('Large')
      // Handed over, it stays as it was sent.
      await db.update(returns).set({ status: 'picked_up' }).where(sql`${returns.id} = (select return_id from ${returnLines} where ${asked})`)
      await rename('Large', 'L')
      expect(await size()).toBe('Large')
    })
  })

  it('keeps its exchange sizes for the customers who bought it, archived or in a hidden category', async () => {
    const bought = await variantOf('the-linen-shirt', 'White', 'M')
    const exchangeable = async () => {
      const product = await getProductForOrder('the-linen-shirt')
      return product?.variants.filter((v) => v.colourId === bought.colourId).map((v) => v.size)
    }
    const sizes = await exchangeable()
    expect(sizes!.length).toBeGreaterThan(1)
    expect(await status('the-linen-shirt', 'archived')).toMatchObject({ ok: true })
    try {
      expect(await getProduct('the-linen-shirt')).toBeNull()
      expect(await exchangeable()).toEqual(sizes)
      expect(await status('the-linen-shirt', 'draft')).toMatchObject({ ok: true })
      await db.update(categories).set({ hidden: true }).where(eq(categories.slug, 'linen-shirts'))
      expect(await exchangeable()).toEqual(sizes)
      expect(await getProductForOrder('no-such-shirt')).toBeNull()
    } finally {
      await db.update(categories).set({ hidden: false }).where(eq(categories.slug, 'linen-shirts'))
      expect(await status('the-linen-shirt', 'active')).toMatchObject({ ok: true })
    }
  })

  it('tells the customers waiting for a size when it moves to a category that is shown', async () => {
    const slug = await newDraft('the-moved-shirt', 'S, M', { styleCode: 'MV-1' })
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, slug))
    const m = await variantOf(slug, 'Sky', 'M')
    await db.update(variants).set({ stock: 3 }).where(eq(variants.id, m.id))
    await db.update(categories).set({ hidden: true }).where(eq(categories.slug, 'cuban-collar-shirts'))
    try {
      await db.insert(notifyRequests).values({ variantId: m.id, contact: 'moved@example.in' })
      const fields = { ...(await detailsFields({ name: 'The Moved Shirt', styleCode: 'MV-1' })), product: slug, categoryId: String(await categoryId('oxford-shirts')) }
      expect(await saveDetails('manager', fields)).toMatchObject({ ok: true, message: 'The Moved Shirt saved. 1 message has been queued for a customer to say it is in stock.' })
      // Between two categories that are shown, or saved again, there is nobody left to tell.
      expect(await saveDetails('manager', { ...fields, summary: 'A light half-sleeved shirt.' })).toMatchObject({ ok: true, message: 'The Moved Shirt saved.' })
    } finally {
      await db.update(categories).set({ hidden: false }).where(eq(categories.slug, 'cuban-collar-shirts'))
      await db.update(products).set({ status: 'archived' }).where(eq(products.slug, slug))
    }
  })

  it('is named with every place that shows it, before it is archived', async () => {
    const { value } = await collections()
    const row = value.lookRows.find((r) => r.side === 'men')!
    const [category] = await db.select({ name: categories.name }).from(categories).where(and(eq(categories.side, 'men'), eq(categories.slug, row.slug)))
    const places = await whereProductShown(row.productSlugs[0]!)
    expect(places).toContainEqual({ label: `Shop the look on ${category!.name}`, officeHref: `/admin/site/collections/men/${row.slug}` })
    expect(await whereProductShown('no-such-shirt')).toEqual([])
  })

  it('leaves nothing behind when its category is removed: the introduction and Shop the look go too', async () => {
    const added = await as('manager', () => addCategoryAction(null, form({ name: 'Camp shirts', slug: 'camp-shirts', description: '' })))
    if (!added.ok || !added.id) throw new Error(added.message)
    const before = await collections()
    const row = before.value.lookRows.find((r) => r.side === 'men')!
    before.value.introductions['men/camp-shirts'] = 'Light shirts for the hills.'
    before.value.lookRows.push({ ...structuredClone(row), slug: 'camp-shirts' })
    expect(await save(before.value, before.version)).toMatchObject({ ok: true })
    // A draft waiting on the collections keeps waiting, without the category's words.
    const drafted = await collections()
    drafted.value.introductions['men/linen-shirts'] = 'Linen for the warm months.'
    expect(await save(drafted.value, drafted.version, 'draft')).toMatchObject({ ok: true })

    const removed = await as('manager', () => removeCategoryAction(null, form({ id: String(added.id), version: '1' })))
    expect(removed).toMatchObject({ ok: true, message: 'Camp shirts removed. Its text in Site, Collections was also removed.' })
    const after = await readDocument('collections')
    for (const words of [after.value, after.published] as CollectionsDocument[]) {
      expect(words.introductions).not.toHaveProperty(['men/camp-shirts'])
      expect(words.lookRows.some((r) => r.slug === 'camp-shirts')).toBe(false)
    }
    expect(after.info.hasDraft).toBe(true)
    expect((after.value as CollectionsDocument).introductions['men/linen-shirts']).toBe('Linen for the warm months.')
    expect((after.published as CollectionsDocument).introductions['men/linen-shirts']).not.toBe('Linen for the warm months.')
  })
})

/* ───────────────────────── Drafts ───────────────────────── */

describe('adding a product step by step', () => {
  it('saves a draft from a name and a category, lists what is missing, and publishes it once that is added', async () => {
    const manager = await actor('manager')
    const added = await as('manager', async () => createProductAction(null, form({ name: 'The Step Shirt', categoryId: String(await categoryId('t-shirts')), slug: 'the-step-shirt' })))
    expect(added).toEqual({ ok: true, slug: 'the-step-shirt', message: 'The Step Shirt saved as a draft.' })
    const draft = (await getOfficeProduct('the-step-shirt'))!
    // It starts as its category says, with a style code made from its name.
    expect(draft).toMatchObject({ status: 'draft', price: 0, hsn: '61091000', sizeSystem: 't-shirt', gstRule: { kind: 'apparel' }, colours: [], variants: [] })
    expect(draft.details.styleCode).toMatch(/^SS-\d+$/)
    expect(draft.publishProblems.map((p) => p.label)).toEqual(['Fabric line', 'Summary', 'Description', 'Composition', 'Price', 'Colour with sizes', 'Main photograph'])
    expect(await setProductStatus(manager, 'the-step-shirt', 'active')).toMatchObject({ ok: false, message: expect.stringContaining('The Step Shirt cannot be published yet. Please add its fabric line, summary') })

    // Its details may be saved half done, and its SKUs follow the style code until it is published.
    expect(await as('manager', () => addColourAction(null, form({ product: 'the-step-shirt', name: 'Sky', hex: '#BFD3E6' })))).toMatchObject({ ok: false, fieldErrors: { sizes: expect.stringContaining('Enter the sizes') } })
    expect(await as('manager', () => addColourAction(null, form({ product: 'the-step-shirt', name: 'Sky', hex: '#BFD3E6', sizes: 'S, M' })))).toEqual({ ok: true, message: 'Sky added in all 2 sizes, with 0 in stock.' })
    const words = { product: 'the-step-shirt', name: 'The Step Shirt', categoryId: String(await categoryId('cuban-collar-shirts')), sizeSystem: 't-shirt', gstKind: 'apparel', styleCode: 'ST-9', hsn: '6109 10 00' }
    expect(await saveDetails('manager', { ...words, summary: 'Short.' })).toMatchObject({ ok: true })
    const half = (await getOfficeProduct('the-step-shirt'))!
    expect(half.variants.map((v) => v.sku)).toEqual(['ST-9-01-S', 'ST-9-01-M'])
    expect(half.hsn).toBe('61091000')

    const full = { ...(await detailsFields({ ...words, fabricLine: 'in cotton jersey' })) }
    expect(await saveDetails('manager', full)).toMatchObject({ ok: true })
    expect(await updateProductPrice(manager, 'the-step-shirt', { price: 599_00, salePrice: null })).toMatchObject({ ok: true })
    expect(await addImage(manager, 'the-step-shirt', await photograph(), { alt: 'The Step Shirt in sky, laid flat', caption: null, role: 'main', colourId: null })).toMatchObject({ ok: true })
    // With no stock it is published as sold out, and the office says so.
    expect(await status('the-step-shirt', 'active')).toMatchObject({ ok: true, message: 'The Step Shirt published. It shows as sold out until stock is added.' })
    expect((await getOfficeProduct('the-step-shirt'))!.priorPrice).toBeNull()

    // A published product keeps what the shop shows, and its SKUs.
    const emptied = await saveDetails('manager', { ...full, summary: '', composition: '' })
    expect(emptied).toMatchObject({ ok: false, fieldErrors: { summary: 'Enter a summary of at least 20 characters.', composition: 'Enter the composition, for example 100% cotton.' } })
    expect(await saveDetails('manager', { ...full, styleCode: 'ST-10' })).toMatchObject({ ok: true })
    expect((await getOfficeProduct('the-step-shirt'))!.variants.map((v) => v.sku)).toEqual(['ST-9-01-S', 'ST-9-01-M'])
  })
})

/* ───────────────────────── What a category gives its products ───────────────────────── */

describe('a category’s settings for new products', () => {
  it('start the next product added to it, and name what its items are called in the shop', async () => {
    const manager = await actor('manager')
    const id = await categoryId('linen-shirts')
    const [row] = await db.select().from(categories).where(eq(categories.id, id))
    const [linen] = await db.select({ id: fabrics.id }).from(fabrics).limit(1)
    const before = await productRow('the-linen-shirt')
    const save = (fields: Record<string, string>, version: number) => as('manager', () => updateCategoryAction(null, form({ id: String(id), version: String(version), name: row!.name, description: row!.description ?? '', searchWords: row!.searchWords ?? '', ...fields })))
    const start = { sizeSystem: 'shirt', gstKind: 'apparel', hsn: '62052000' }
    expect((await getProduct('the-linen-shirt'))!.itemName).toBe('Shirt')
    // What the form shows before anything is chosen is not a change.
    expect(await save(start, row!.version)).toMatchObject({ ok: true, message: 'No changes to save.' })

    expect(await save({ ...start, gstKind: 'fixed', gstRate: '', hsn: '62' }, row!.version)).toMatchObject({
      ok: false,
      fieldErrors: { hsn: 'Enter a 4, 6 or 8-digit HSN code, for example 62052000.', gstRate: 'Enter the GST rate as a whole number, for example 18.' },
    })
    const kurta = { itemName: 'kurta', sizeSystem: 't-shirt', gstKind: 'fixed', gstRate: '12', hsn: '6211 42 00', fabricId: String(linen!.id), 'care.hand-wash': 'on', 'careLabel.hand-wash': 'Hand wash cold', careNote: 'Dry in shade.' }
    const saved = await save(kurta, row!.version)
    expect(saved).toMatchObject({ ok: true })
    expect((await getProduct('the-linen-shirt'))!.itemName).toBe('Kurta')

    expect(await as('manager', () => createProductAction(null, form({ name: 'The Long Kurta', categoryId: String(id), slug: 'the-long-kurta' })))).toMatchObject({ ok: true })
    const added = (await getOfficeProduct('the-long-kurta'))!
    expect(added).toMatchObject({ hsn: '62114200', gstRule: { kind: 'fixed', ratePercent: 12 }, sizeSystem: 't-shirt', fabricId: linen!.id })
    expect(added.details).toMatchObject({ care: [{ symbol: 'hand-wash', label: 'Hand wash cold' }], careNote: 'Dry in shade.' })
    // Products already there keep their own settings.
    expect(await productRow('the-linen-shirt')).toEqual(before)
    // A fabric removed since is left out of the next one.
    await db.update(categories).set({ newProduct: { ...(await db.select({ start: categories.newProduct }).from(categories).where(eq(categories.id, id)))[0]!.start, fabricId: 999_999 } }).where(eq(categories.id, id))
    expect(await as('manager', () => createProductAction(null, form({ name: 'The Short Kurta', categoryId: String(id), slug: 'the-short-kurta' })))).toMatchObject({ ok: true })
    expect((await getOfficeProduct('the-short-kurta'))!).toMatchObject({ hsn: '62114200', fabricId: null })
    // Care written with a link before links were refused there stops no new product, whose form does not show it: its own details ask for it to be corrected.
    const careNote = 'Dry in shade. See [fabric care](/help/care).'
    await db.update(categories).set({ newProduct: { sizeSystem: 'shirt', care: [{ symbol: 'hand-wash', label: '[Hand wash](/help/care) cold' }], careNote } }).where(eq(categories.id, id))
    expect(await as('manager', () => createProductAction(null, form({ name: 'The Summer Kurta', categoryId: String(id), slug: 'the-summer-kurta' })))).toMatchObject({ ok: true })
    expect((await getOfficeProduct('the-summer-kurta'))!.details).toMatchObject({ care: [{ symbol: 'hand-wash', label: '[Hand wash](/help/care) cold' }], careNote })
    expect(await as('manager', () => createProductAction(null, form({ name: 'The [Winter](/men) Kurta', categoryId: String(id), slug: 'the-winter-kurta' })))).toMatchObject({ ok: false, fieldErrors: { name: NO_LINKS } })

    // A product may have a word of its own.
    const own = await detailsFields({ name: 'The Linen Shirt', categoryId: String(id), styleCode: 'LN-201', genericName: 'Overshirt' })
    expect(await saveDetails('manager', { ...own, product: 'the-linen-shirt' })).toMatchObject({ ok: true })
    expect((await getProduct('the-linen-shirt'))!.itemName).toBe('Overshirt')
    await db.update(categories).set({ itemName: null, newProduct: null }).where(eq(categories.id, id))
    expect(await updateProductPrice(manager, 'the-long-kurta', { price: 1_499_00, salePrice: null })).toMatchObject({ ok: true })
  })
})

/* ───────────────────────── Duplicating, archiving and deleting ───────────────────────── */

describe('a product copied, set aside or deleted', () => {
  it('copies a product into a draft of its own, with no stock and its photographs only when asked', async () => {
    const copied = await as('manager', () => duplicateProductAction(null, form({ product: 'the-oxford-shirt', name: 'The Oxford Overshirt', slug: 'the-oxford-overshirt', styleCode: 'OV-1', photographs: 'on' })))
    expect(copied).toEqual({ ok: true, slug: 'the-oxford-overshirt', message: 'The Oxford Overshirt saved as a draft, copied from the Oxford Shirt.' })
    const [from, copy] = [(await getOfficeProduct('the-oxford-shirt'))!, (await getOfficeProduct('the-oxford-overshirt'))!]
    expect(copy).toMatchObject({ status: 'draft', price: from.price, salePrice: null, label: null, categoryId: from.categoryId, hsn: from.hsn, summary: from.summary, sizes: from.sizes, stockTotal: 0, everPublished: false })
    expect(copy.details).toEqual({ ...from.details, styleCode: 'OV-1' })
    expect(copy.colours.map((c) => [c.name, c.hex])).toEqual(from.colours.map((c) => [c.name, c.hex]))
    expect(copy.variants).toHaveLength(from.variants.length)
    expect(copy.variants.map((v) => v.sku)).toContain('OV-1-01-M')
    expect(from.images.some((i) => i.alt.includes('the Oxford Shirt'))).toBe(true)
    // Each photograph follows its colour, and is described with the new name.
    const colour = (p: typeof copy, id: number | null) => p.colours.find((c) => c.id === id)?.name
    expect(copy.images.map((i) => [i.src, i.role, colour(copy, i.colourId)])).toEqual(from.images.map((i) => [i.src, i.role, colour(from, i.colourId)]))
    expect(copy.images.some((i) => /the oxford shirt/i.test(i.alt))).toBe(false)

    // A name that contains the old one is written once.
    await as('manager', () => duplicateProductAction(null, form({ product: 'the-oxford-overshirt', name: 'Overshirt', slug: 'overshirt', styleCode: '', photographs: 'on' })))
    await as('manager', () => duplicateProductAction(null, form({ product: 'overshirt', name: 'Overshirt Two', slug: 'overshirt-two', styleCode: '', photographs: 'on' })))
    const second = (await getOfficeProduct('overshirt-two'))!
    expect(second.images.some((i) => i.alt.includes('Overshirt Two'))).toBe(true)
    expect(second.images.some((i) => i.alt.includes('Two Two'))).toBe(false)

    expect(await as('manager', () => duplicateProductAction(null, form({ product: 'the-oxford-shirt', name: 'The Plain Copy', slug: 'the-plain-copy', styleCode: '' })))).toMatchObject({ ok: true })
    expect(await getOfficeProduct('the-plain-copy')).toMatchObject({ images: [], details: { styleCode: expect.stringMatching(/^PC-\d+$/) } })
    expect(await as('manager', () => duplicateProductAction(null, form({ product: 'the-oxford-shirt', name: 'Again', slug: 'the-plain-copy', styleCode: '' })))).toMatchObject({ ok: false, fieldErrors: { slug: expect.stringContaining('already in use') } })
    expect(await as('assistant', () => duplicateProductAction(null, form({ product: 'the-oxford-shirt', name: 'Again', slug: 'again', styleCode: '' })))).toMatchObject({ ok: false })
  })

  it('archives a draft, and deletes only a product never published or ordered', async () => {
    await newDraft('the-short-lived', 'S', { styleCode: 'SL-1' })
    expect(await status('the-short-lived', 'archived')).toMatchObject({ ok: true, message: 'The Short Lived archived.' })
    expect(await getOfficeProduct('the-short-lived')).toMatchObject({ status: 'archived', everPublished: false })
    // Another product's look leaves it out once it is gone.
    const other = await productRow('the-denim-shirt')
    await db.update(products).set({ details: { ...other.details, completeTheLook: ['the-short-lived', 'the-oxford-shirt'] } }).where(eq(products.id, other.id))
    const remove = (slug: string, role: StaffRole = 'manager') => as(role, () => deleteProductAction(null, form({ product: slug })))
    const size = await variantOf('the-short-lived', 'Sky', 'S')
    expect(await remove('the-short-lived', 'assistant')).toMatchObject({ ok: false })
    expect(await remove('the-short-lived')).toEqual({ ok: true, message: 'The Short Lived deleted.' })
    expect(await getOfficeProduct('the-short-lived')).toBeNull()
    expect((await productRow('the-denim-shirt')).details.completeTheLook).toEqual(['the-oxford-shirt'])
    const [kept] = await db.select().from(staffActions).where(and(eq(staffActions.action, 'product.deleted'), eq(staffActions.entityId, 'the-short-lived')))
    expect(kept!.detail).toMatchObject({ name: 'The Short Lived', styleCode: 'SL-1' })
    // History still names what was done to it before.
    const done = [
      { action: 'stock.adjusted', entity: 'variant' as const, entityId: String(size.id), detail: { from: 0, to: 6, reason: 'received' } },
      { action: 'product.image_added', entity: 'product' as const, entityId: 'the-short-lived', detail: { productId: size.productId } },
    ]
    expect(await subjectsOf(done)).toEqual([{ name: 'The Short Lived, size S', href: null }, { name: 'The Short Lived', href: null }])
    await db.update(products).set({ details: other.details }).where(eq(products.id, other.id))

    // Once in the shop, a product is archived, never deleted, even one published before the office kept its history.
    expect(await status('the-poplin-shirt', 'draft')).toMatchObject({ ok: true })
    expect(await getOfficeProduct('the-poplin-shirt')).toMatchObject({ status: 'draft', everPublished: true })
    expect(await remove('the-poplin-shirt')).toEqual({ ok: false, message: 'The Poplin Shirt has been published, so it cannot be deleted. Archive it instead.' })
    expect(await status('the-poplin-shirt', 'active')).toMatchObject({ ok: true })
  })
})

/* ───────────────────────── Colours and sizes offered ───────────────────────── */

describe('colours and sizes offered or not', () => {
  const slug = 'the-oxford-shirt'
  const offer = (fields: Record<string, string>, offered: boolean, product = slug) => as('manager', () => setOfferedAction(null, form({ product, ...fields, offered: offered ? '1' : '0' })))
  const remove = (fields: Record<string, string>, product: string) => as('manager', () => deletePartAction(null, form({ product, ...fields })))
  const menListing = () => getListingItems('men', 'category', 'oxford-shirts')
  const inShop = async () => {
    const shown = (await getProduct(slug))!
    return { colours: shown.colours.map((c) => c.name), sizes: shown.sizes, images: shown.images.map((i) => i.src) }
  }

  it('takes a colour off the product page, the cards, search, the bag and the wishlist, and brings it back as it was', async () => {
    const before = await inShop()
    const white = await variantOf(slug, 'White', 'M')
    const shopper = newBrowser()
    await asBrowser(shopper, async () => {
      expect(await addToBag(white.id)).toMatchObject({ ok: true })
      await addToWishlist(white.productId, { colourId: white.colourId, size: 'M' })
    })
    const part = { colourId: String(white.colourId) }
    expect(await offer(part, false)).toEqual({ ok: true, message: 'White is now hidden from the shop.' })
    try {
      const without = await inShop()
      expect(without.colours).toEqual(before.colours.filter((c) => c !== 'White'))
      const ofWhite = (await getOfficeProduct(slug))!.images.filter((i) => i.colourId === white.colourId).map((i) => i.src)
      expect(ofWhite.length).toBeGreaterThan(0)
      expect(without.images.filter((src) => ofWhite.includes(src))).toEqual([])
      expect(await searchProducts('white oxford shirt', 100)).toEqual([])
      expect((await menListing()).find((i) => i.slug === slug)!.colours.map((c) => c.name)).not.toContain('White')
      await asBrowser(shopper, async () => {
        const bag = (await getCart())!
        expect(bag.lines).toEqual([])
        expect(bag.unavailable.map(goneItem)).toEqual(['The Oxford Shirt in White'])
        expect(await addToBag(white.id)).toMatchObject({ ok: false })
        expect((await getWishlistView()).pieces[0]).toMatchObject({ colour: expect.not.objectContaining({ name: 'White' }) })
      })
      // The office keeps it, marked, with its stock.
      const office = (await getOfficeProduct(slug))!
      expect(office.colours.find((c) => c.name === 'White')).toMatchObject({ hidden: true })
      expect(office.variants.find((v) => v.id === white.id)).toMatchObject({ offered: false, hidden: false })
    } finally {
      expect(await offer(part, true)).toMatchObject({ ok: true })
    }
    expect(await inShop()).toEqual(before)
    await asBrowser(shopper, async () => expect((await getCart())!.lines).toHaveLength(1))
  })

  it('takes a size off in every colour, or in one, and keeps the ones never made when a colour is shown again', async () => {
    const before = await inShop()
    expect(await offer({ size: 'S' }, false)).toEqual({ ok: true, message: 'Size S is now hidden from the shop.' })
    expect((await inShop()).sizes).toEqual(before.sizes.filter((s) => s !== 'S'))
    const m = await variantOf(slug, 'White', 'M')
    const shopper = newBrowser()
    await asBrowser(shopper, async () => expect(await addToBag(m.id)).toMatchObject({ ok: true }))
    expect(await offer({ variantId: String(m.id) }, false)).toEqual({ ok: true, message: 'White, size M is now hidden from the shop.' })
    // The colour is still sold, so the size is what the bag names as gone.
    expect((await asBrowser(shopper, getCart))!.unavailable.map(goneItem)).toEqual(['The Oxford Shirt in White in size M (40)'])
    const white = async () => (await getProduct(slug))!.variants.filter((v) => v.colourId === m.colourId).map((v) => v.size)
    const some = before.sizes.filter((s) => s !== 'S' && s !== 'M')
    expect(await white()).toEqual(some)
    // M is still offered in the other colours, so the product still lists it.
    expect((await inShop()).sizes).toContain('M')
    await offer({ colourId: String(m.colourId) }, false)
    await offer({ colourId: String(m.colourId) }, true)
    expect(await white()).toEqual(some)
    await offer({ variantId: String(m.id) }, true)
    await offer({ size: 'S' }, true)
    expect(await inShop()).toEqual(before)
  })

  it('sends a customer waiting for a size their message when it is shown with stock', async () => {
    const m = await variantOf(slug, 'White', 'L')
    await db.update(variants).set({ stock: 0 }).where(eq(variants.id, m.id))
    await db.insert(notifyRequests).values({ variantId: m.id, contact: 'waiting@example.in' })
    await offer({ size: 'L' }, false)
    await db.update(variants).set({ stock: 4 }).where(eq(variants.id, m.id))
    expect(await offer({ size: 'L' }, true)).toEqual({ ok: true, message: 'Size L is now shown in the shop. 1 message has been queued for a customer to say it is in stock.' })
  })

  it('adds a colour to a product in the shop hidden, with its stock, until staff show it; a draft’s is shown', async () => {
    const added = await as('manager', () => addColourAction(null, form({ product: slug, name: 'Clay', hex: '#B5694D', family: 'Brown', 'stock.M': '5', 'stock.L': '2' })))
    expect(added).toEqual({ ok: true, message: 'Clay added in all 6 sizes, with 7 in stock. It is hidden from the shop: add its photographs, then choose Show.' })
    expect((await inShop()).colours).not.toContain('Clay')
    const clay = await variantOf(slug, 'Clay', 'M')
    const [moved] = await db.select().from(stockMovements).where(eq(stockMovements.variantId, clay.id))
    expect(moved).toMatchObject({ delta: 5, stockAfter: 5, reason: 'received', note: 'Opening stock' })
    // It has stock, so it is hidden, not deleted.
    expect(await remove({ colourId: String(clay.colourId) }, slug)).toEqual({ ok: false, message: 'Clay has been sold or is in stock, so it cannot be deleted. Hide it instead.' })
    // Shown, the colour filter lists it as Brown.
    expect(await offer({ colourId: String(clay.colourId) }, true)).toMatchObject({ ok: true })
    expect((await inShop()).colours).toContain('Clay')
    const listed = (await menListing()).find((i) => i.slug === slug)!.colours
    expect(listed).toContainEqual({ slug: 'brown', name: 'Brown', hex: '#7A5638' })
    expect(listed.map((c) => c.name)).not.toContain('Clay')
    expect(await as('manager', () => updateColourAction(null, form({ product: slug, colourId: String(clay.colourId), name: 'Clay', hex: '#B5694D', family: '' })))).toMatchObject({ ok: true })
    expect((await menListing()).find((i) => i.slug === slug)!.colours.map((c) => c.name)).toContain('Clay')
    await db.update(variants).set({ stock: 0 }).where(eq(variants.colourId, clay.colourId))
    expect(await remove({ colourId: String(clay.colourId) }, slug)).toEqual({ ok: true, message: 'Clay deleted.' })
    expect((await getOfficeProduct(slug))!.colours.map((c) => c.name)).not.toContain('Clay')

    const draft = await newDraft('the-offer-shirt', 'S, M')
    await as('manager', () => addColourAction(null, form({ product: draft, name: 'Sage', hex: '#B7C4AE', 'stock.S': '1.5' }))).then((r) => expect(r).toMatchObject({ ok: false, fieldErrors: { 'stock.S': 'Enter a whole number, for example 3.' } }))
    expect(await as('manager', () => addColourAction(null, form({ product: draft, name: 'Sage', hex: '#B7C4AE' })))).toEqual({ ok: true, message: 'Sage added in all 2 sizes, with 0 in stock.' })
    expect((await getOfficeProduct(draft))!.colours.map((c) => c.hidden)).toEqual([false, false])
  })

  it('deletes a size added by mistake with its measurements, and never the last one or one that was sold', async () => {
    const draft = await newDraft('the-mistaken-shirt', 'S, M')
    const sky = (await getOfficeProduct(draft))!.colours[0]!.id
    expect(await as('manager', () => addSizeAction(null, form({ product: draft, size: 'L', [`stock.${sky}`]: '3' })))).toEqual({ ok: true, message: 'Size L added, with 3 in stock.' })
    const row = await productRow(draft)
    await db.update(products).set({ details: { ...row.details, measurements: [{ label: 'Chest', point: 'pit to pit', bySize: { S: 50, M: 52 } }] } }).where(eq(products.id, row.id))
    const small = await variantOf(draft, 'Sky', 'S')
    expect(await remove({ size: 'S' }, draft)).toEqual({ ok: true, message: 'Size S deleted.' })
    // History still names the size.
    expect(await subjectsOf([{ action: 'variant.created', entity: 'variant', entityId: String(small.id), detail: { size: 'S' } }])).toEqual([{ name: 'The Mistaken Shirt, size S', href: null }])
    expect((await productRow(draft)).details.measurements).toEqual([{ label: 'Chest', point: 'pit to pit', bySize: { M: 52 } }])
    expect(await remove({ size: 'L' }, draft)).toMatchObject({ ok: false, message: expect.stringContaining('Hide it instead') })
    expect((await getOfficeProduct(draft))!.sizeRows).toEqual([{ size: 'M', hidden: false, deletable: true }, { size: 'L', hidden: false, deletable: false }])
    // Ordered once, and with none left, it still stays.
    const l = await variantOf(draft, 'Sky', 'L')
    await db.update(variants).set({ stock: 0 }).where(eq(variants.id, l.id))
    await db.insert(stockMovements).values({ variantId: l.id, delta: -1, stockAfter: 0, reason: 'order' })
    expect(await remove({ size: 'L' }, draft)).toMatchObject({ ok: false })
    await remove({ size: 'M' }, draft)
    expect(await remove({ size: 'L' }, draft)).toMatchObject({ ok: false, message: 'Size L is the only size of this product, so it cannot be deleted.' })
  })

  it('never leaves a published product without a size, a colour or a main photograph, nor lets an assistant change what is offered', async () => {
    const office = (await getOfficeProduct(slug))!
    const [first, ...others] = office.colours
    for (const colour of others) expect(await offer({ colourId: String(colour.id) }, false)).toMatchObject({ ok: true })
    expect(await offer({ colourId: String(first!.id) }, false)).toMatchObject({ ok: false, message: `${office.name} is published and needs at least one colour and size in the shop. Unpublish the product instead.` })
    expect((await getOfficeProduct(slug))!.colours[0]!.hidden).toBe(false)
    // The main photograph of the only colour left: another colour has to have one first.
    await db.update(productImages).set({ role: 'gallery' }).where(and(eq(productImages.productId, office.id), eq(productImages.colourId, others[0]!.id)))
    await offer({ colourId: String(others[0]!.id) }, true)
    expect(await offer({ colourId: String(first!.id) }, false)).toMatchObject({ ok: false, message: `${office.name} is published and needs a main photograph of a colour in the shop. Add one to another colour first.` })
    for (const colour of others) await offer({ colourId: String(colour.id) }, true)
    expect(await as('assistant', () => setOfferedAction(null, form({ product: slug, size: 'S', offered: '0' })))).toMatchObject({ ok: false })
    expect(await as('assistant', () => deletePartAction(null, form({ product: slug, size: 'S' })))).toMatchObject({ ok: false })
  })

  it('keeps the only main photograph out of a hidden colour, and lists still open if a published product ever lacks one', async () => {
    const office = (await getOfficeProduct(slug))!
    const own = eq(productImages.productId, office.id)
    const before = await db.select().from(productImages).where(own)
    const [first, second] = office.colours
    const main = before.find((i) => i.role === 'main' && i.colourId === first!.id)!
    const details = { product: slug, imageId: String(main.id), alt: main.alt, caption: main.caption ?? '', position: main.position ?? '' }
    try {
      await db.update(productImages).set({ role: 'gallery' }).where(and(own, eq(productImages.role, 'main'), sql`${productImages.id} <> ${main.id}`))
      await offer({ colourId: String(second!.id) }, false)
      const move = (fields: Record<string, string>) => as('manager', () => updateImageAction(null, form({ ...details, role: 'main', colourId: String(first!.id), ...fields })))
      const message = `${office.name} is published and needs a main photograph of a colour in the shop.`
      expect(await move({ colourId: String(second!.id) })).toEqual({ ok: false, message, fieldErrors: { colourId: 'This colour is hidden from the shop. Set another photograph as the main one first.' } })
      expect(await move({ role: 'gallery' })).toEqual({ ok: false, message, fieldErrors: { role: 'Set another photograph as the main one first.' } })
      expect((await db.select().from(productImages).where(eq(productImages.id, main.id)))[0]).toEqual({ ...main })
      expect(await move({})).toMatchObject({ ok: true })
      expect((await listProducts({ slugs: [slug] })).map((c) => c.slug)).toEqual([slug])

      // However it came to be, a published product with none is left out of the lists, and they open.
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      await db.update(productImages).set({ role: 'gallery' }).where(eq(productImages.id, main.id))
      const listed = (await listProducts({ category: office.category.slug })).map((c) => c.slug)
      expect(listed.length).toBeGreaterThan(0)
      expect(listed).not.toContain(slug)
      expect(log).toHaveBeenCalledWith(expect.stringContaining(`${slug} is published without a main photograph`))
      log.mockRestore()
    } finally {
      for (const image of before) await db.update(productImages).set({ role: image.role, colourId: image.colourId, position: image.position }).where(eq(productImages.id, image.id))
      await offer({ colourId: String(second!.id) }, true)
    }
  })
})

/* ───────────────────────── Stock of a whole product ───────────────────────── */

describe('the stock of a whole product at once', () => {
  const save = (slug: string, fields: Record<string, string>) => as('assistant', () => adjustProductStockAction(null, form({ product: slug, ...fields })))
  const stockOf = async (slug: string) => Object.fromEntries((await getOfficeProduct(slug))!.variants.map((v) => [v.size, v.stock]))

  it('receives a delivery in several sizes with one note, tells customers waiting, and lists every change', async () => {
    const slug = await newDraft('the-delivered-shirt', 'S, M, L')
    const [s, m, l] = await Promise.all(['S', 'M', 'L'].map((size) => variantOf(slug, 'Sky', size)))
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, slug))
    await db.insert(notifyRequests).values({ variantId: m!.id, contact: 'waiting@example.in' })
    expect(await save(slug, { reason: 'received', note: 'Challan 118', [`quantity.${s!.id}`]: '4', [`quantity.${m!.id}`]: ' 6 ', [`quantity.${l!.id}`]: '' })).toEqual({
      ok: true,
      message: 'Stock of the Delivered Shirt updated in 2 sizes. 1 message has been queued for a customer.',
    })
    expect(await stockOf(slug)).toEqual({ S: 4, M: 6, L: 0 })
    const { rows, total } = await listMovements({ q: 'Delivered Shirt' })
    expect(total).toBe(2)
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ size: 'M', delta: 6, stockAfter: 6, reason: 'received', note: 'Challan 118', staff: expect.any(String) })]))
    const neha = (await stockStaff()).find((p) => p.id)!
    expect((await listMovements({ q: 'Delivered Shirt', staffId: neha.id, reason: 'damaged' })).total).toBe(0)

    // One size at fault: nothing is saved, and each problem is at its own box.
    expect(await save(slug, { reason: 'given_out', [`quantity.${s!.id}`]: '1', [`quantity.${m!.id}`]: '9', [`quantity.${l!.id}`]: '2' })).toEqual({
      ok: false,
      message: 'Please check the highlighted sizes.',
      fieldErrors: { [`quantity.${m!.id}`]: 'Only 6 in stock. Enter 6 or fewer.', [`quantity.${l!.id}`]: 'There is no stock to remove.' },
    })
    expect(await stockOf(slug)).toEqual({ S: 4, M: 6, L: 0 })
    expect(await save(slug, { reason: 'given_out', note: 'Exhibition', [`quantity.${s!.id}`]: '1' })).toMatchObject({ ok: true, message: 'Stock of the Delivered Shirt updated in 1 size.' })
    expect((await listMovements({ q: 'Delivered Shirt', reason: 'given_out' })).rows).toMatchObject([{ delta: -1, stockAfter: 3, note: 'Exhibition' }])
    // The same reason for one size.
    expect(await as('assistant', () => adjustStockAction(null, form({ variantId: String(m!.id), reason: 'given_out', quantity: '2' })))).toMatchObject({ ok: true, stock: 4 })
  })

  it('counts the shelf in every size, leaves the ones that match, and refuses a count overtaken by an order', async () => {
    const slug = 'the-delivered-shirt'
    const [s, m, l] = await Promise.all(['S', 'M', 'L'].map((size) => variantOf(slug, 'Sky', size)))
    const seen = { [`expected.${s!.id}`]: '3', [`toPack.${s!.id}`]: '0', [`expected.${m!.id}`]: '4', [`toPack.${m!.id}`]: '0', [`expected.${l!.id}`]: '0', [`toPack.${l!.id}`]: '0' }
    expect(await save(slug, { ...seen, reason: 'count', [`quantity.${s!.id}`]: '3', [`quantity.${m!.id}`]: '5', [`quantity.${l!.id}`]: '0' })).toEqual({ ok: true, message: 'Stock of the Delivered Shirt updated in 1 size.' })
    expect(await stockOf(slug)).toEqual({ S: 3, M: 5, L: 0 })
    expect(await save(slug, { ...seen, reason: 'count', [`quantity.${m!.id}`]: '7' })).toMatchObject({ ok: false, fieldErrors: { [`quantity.${m!.id}`]: 'The stock is now 5. Enter the new quantity counted.' } })
    expect(await save(slug, { ...seen, reason: 'count', [`quantity.${s!.id}`]: '3' })).toEqual({ ok: false, message: 'The stock already matches your count. Nothing was changed.' })
    expect(await save(slug, { reason: 'received' })).toEqual({ ok: false, message: 'Enter a quantity for at least one size.' })
    expect(await save(slug, { reason: 'received', [`quantity.${m!.id}`]: 'two' })).toMatchObject({ ok: false, fieldErrors: { [`quantity.${m!.id}`]: 'Enter a whole number.' } })
    // Another product's size is refused.
    expect(await save('the-oxford-shirt', { reason: 'received', [`quantity.${m!.id}`]: '1' })).toMatchObject({ ok: false })
    // It was put in the shop without a photograph; the lists of the tests after this one need one.
    await db.update(products).set({ status: 'draft' }).where(eq(products.slug, slug))
  })

  it('answers the requests waiting for every size a count leaves in stock, though with fewer than before, and each once', async () => {
    const slug = await newDraft('the-counted-shirt', 'S, M, L')
    const [s, m, l] = await Promise.all(['S', 'M', 'L'].map((size) => variantOf(slug, 'Sky', size)))
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, slug))
    expect(await save(slug, { reason: 'received', [`quantity.${s!.id}`]: '3', [`quantity.${m!.id}`]: '6' })).toMatchObject({ ok: true })
    await db.insert(notifyRequests).values(['s', 'm', 'l'].map((size, i) => ({ variantId: [s, m, l][i]!.id, contact: `counted.${size}@example.in` })))
    const told = async () => (await db.select({ to: outbox.recipient }).from(outbox).where(and(eq(outbox.template, 'back-in-stock'), like(outbox.recipient, 'counted.%'))).orderBy(outbox.recipient)).map((o) => o.to)
    /** The shelf holds 3 of S, as the shop says, none of L, and this many of M. */
    const count = (medium: number, was: number) =>
      save(slug, Object.fromEntries([['reason', 'count'], ...[[s!.id, 3, 3], [m!.id, medium, was], [l!.id, 0, 0]].flatMap(([id, quantity, expected]) => [[`quantity.${id}`, String(quantity)], [`expected.${id}`, String(expected)], [`toPack.${id}`, '0']])]))
    expect(await count(5, 6)).toEqual({ ok: true, message: 'Stock of the Counted Shirt updated in 1 size. 2 messages have been queued for customers.' })
    expect(await told()).toEqual(['counted.m@example.in', 'counted.s@example.in'])
    expect(await count(4, 5)).toEqual({ ok: true, message: 'Stock of the Counted Shirt updated in 1 size.' })
    expect(await told()).toHaveLength(2)
    await db.update(products).set({ status: 'draft' }).where(eq(products.slug, slug))
  })
})


describe('previewing a product, and two people editing one', () => {
  it('shows staff a draft as customers will find it, and changes not yet saved, while the shop stays as it is', async () => {
    const slug = await newDraft('the-preview-shirt')
    expect(await getProduct(slug)).toBeNull()
    const saved = await getProductPreview(slug)
    expect(saved).toMatchObject({ status: 'draft', product: { name: 'The Preview Shirt', sizes: ['S', 'M', 'L'], category: { slug: 'cuban-collar-shirts' } } })
    // Hidden in the office, a size is not in the preview either.
    await as('manager', () => setOfferedAction(null, form({ product: slug, size: 'L', offered: '0' })))
    expect((await getProductPreview(slug))!.product.sizes).toEqual(['S', 'M'])

    const typed = await detailsFields({ name: 'The Oxford Shirt, Second Edition', categoryId: String(await categoryId('linen-shirts')), styleCode: 'OX-101' })
    const before = await productRow('the-oxford-shirt')
    const [manager, owner] = [(await actor('manager')).id, (await actor('owner')).id]
    expect(await as('manager', () => previewDetailsAction(form({ ...typed, product: 'the-oxford-shirt' })))).toEqual({ ok: true })
    expect((await getProductPreview('the-oxford-shirt', manager))!.product).toMatchObject({ name: 'The Oxford Shirt, Second Edition', category: { slug: 'linen-shirts' }, price: before.price })
    expect((await getProductPreview('the-oxford-shirt'))!.product.name).toBe(before.name)
    expect((await getProduct('the-oxford-shirt'))!.name).toBe(before.name)
    // Nothing about the product has changed: not its version, nor when it was last updated.
    expect(await productRow('the-oxford-shirt')).toEqual({ ...before, previewDetails: expect.any(Object) })
    // Someone else previewing theirs meanwhile does not change what this person sees.
    expect((await getProductPreview('the-oxford-shirt', owner))!.product.name).toBe(before.name)
    expect(await as('owner', () => previewDetailsAction(form({ ...typed, name: 'The Oxford', product: 'the-oxford-shirt' })))).toEqual({ ok: true })
    expect((await getProductPreview('the-oxford-shirt', owner))!.product.name).toBe('The Oxford')
    expect((await getProductPreview('the-oxford-shirt', manager))!.product.name).toBe('The Oxford Shirt, Second Edition')
    // An assistant sees previews and does not keep changes; a problem is said and nothing is kept.
    expect(await as('assistant', () => previewDetailsAction(form({ ...typed, product: 'the-oxford-shirt' })))).toMatchObject({ ok: false })
    expect(await as('manager', () => previewDetailsAction(form({ ...typed, name: '', product: 'the-oxford-shirt' })))).toMatchObject({ ok: false, fieldErrors: { name: expect.any(String) } })
    // Saved, nothing of theirs waits for the preview.
    const save = () => saveDetails('manager', { ...typed, name: before.name, categoryId: String(before.categoryId), product: 'the-oxford-shirt' })
    expect(await save()).toMatchObject({ ok: true })
    expect((await getProductPreview('the-oxford-shirt', manager))!.product.name).toBe(before.name)
    expect(Object.keys((await productRow('the-oxford-shirt')).previewDetails ?? {})).toEqual([owner])
    // Saved again as it is, only the preview goes: no new version, no line in History, the same time.
    await as('manager', () => previewDetailsAction(form({ ...typed, product: 'the-oxford-shirt' })))
    await as('owner', () => previewDetailsAction(form({ ...typed, product: 'the-oxford-shirt' })))
    const stored = await productRow('the-oxford-shirt')
    const entries = () => db.$count(staffActions, eq(staffActions.entityId, 'the-oxford-shirt'))
    const lines = await entries()
    expect(await save()).toMatchObject({ ok: true, message: 'No changes to save.' })
    expect(await productRow('the-oxford-shirt')).toEqual({ ...stored, previewDetails: { [owner]: expect.any(Object) } })
    expect(await entries()).toBe(lines)
  })

  it('refuses details typed over someone else’s, naming who saved first', async () => {
    const slug = await newDraft('the-shared-shirt')
    const fields = await detailsFields({ name: 'The Shared Shirt', styleCode: 'SH-1', product: slug })
    const { version } = await productRow(slug)
    expect(await saveDetails('manager', { ...fields, summary: 'Saved by the manager.' })).toMatchObject({ ok: true })
    const late = await saveDetails('owner', { ...fields, version: String(version), summary: 'Typed by the owner.' })
    expect(late).toMatchObject({ ok: false, conflict: true, message: expect.stringMatching(/^Arjun .+ saved this at .+ Open the latest version to see their changes\.$/) })
    expect((await productRow(slug)).summary).toBe('Saved by the manager.')
    // A size renamed meanwhile counts too: the form's measurements name every size.
    const opened = String((await productRow(slug)).version)
    expect(await renameSize(await actor('owner'), slug, 'L', 'XL')).toMatchObject({ ok: true })
    expect(await saveDetails('manager', { ...fields, version: opened })).toMatchObject({ conflict: true, message: expect.stringContaining('Priya') })
    // Saving again with nothing changed does not disturb a form open elsewhere.
    expect(await saveDetails('manager', { ...fields, summary: 'Saved by the manager.' })).toMatchObject({ ok: true, message: 'No changes to save.' })
    expect((await productRow(slug)).version).toBe(Number(opened) + 1)
  })

  it('refuses a price, a colour or a photograph’s details saved over someone else’s, naming who saved first', async () => {
    const slug = await newDraft('the-crowded-shirt')
    const late = (who: string) => ({ ok: false, conflict: true, message: expect.stringMatching(new RegExp(`^${who} .+ saved this at .+ Open the latest version to see their changes\\.$`)) })

    const price = (role: StaffRole, value: string, seen: string) => as(role, () => updatePriceAction(null, form({ product: slug, price: value, salePrice: '', seen })))
    const opened = asSeen(1_099_00, null)
    expect(await price('manager', '1,299', opened)).toMatchObject({ ok: true })
    expect(await price('owner', '1,199', opened)).toMatchObject(late('Arjun'))
    expect((await productRow(slug)).price).toBe(1_299_00)
    // The price already saved is nothing to argue about, and one typed on the latest price is taken.
    expect(await price('owner', '1,299', opened)).toMatchObject({ ok: true, message: 'No changes to save.' })
    expect(await price('owner', '1,199', asSeen(1_299_00, null))).toMatchObject({ ok: true })

    const sky = (await getOfficeProduct(slug))!.colours[0]!
    const colour = (role: StaffRole, fields: Record<string, string>) => as(role, () => updateColourAction(null, form({ product: slug, colourId: String(sky.id), hex: '#BFD3E6', family: '', seen: asSeen('Sky', '#BFD3E6', null), ...fields })))
    expect(await colour('manager', { name: 'Pale Sky' })).toMatchObject({ ok: true, message: 'Sky renamed to Pale Sky.' })
    expect(await colour('owner', { name: 'Sky', hex: '#AABBCC' })).toMatchObject(late('Arjun'))
    expect((await getOfficeProduct(slug))!.colours[0]).toMatchObject({ name: 'Pale Sky', hex: '#BFD3E6' })

    const added = await addImage(await actor('manager'), slug, await photograph(), { alt: 'The Crowded Shirt in Pale Sky, from the front.', caption: null, role: 'main', colourId: null })
    if (!added.ok) throw new Error(added.message)
    const [image] = await db.select().from(productImages).where(eq(productImages.id, added.id))
    const shown = asSeen(image!.role, image!.colourId, image!.alt, image!.caption, image!.position)
    const photo = (role: StaffRole, fields: Record<string, string>) => as(role, () => updateImageAction(null, form({ product: slug, imageId: String(added.id), role: 'main', colourId: '', alt: image!.alt, caption: '', position: '', seen: shown, ...fields })))
    expect(await photo('owner', { caption: 'Front view.' })).toMatchObject({ ok: true })
    expect(await photo('manager', { alt: 'The Crowded Shirt, buttoned to the collar.' })).toMatchObject(late('Priya'))
    // Another file in its place counts too: the position typed was for the old one.
    const now = asSeen('main', image!.colourId, image!.alt, 'Front view.', '50% 20%')
    await db.update(productImages).set({ position: '50% 20%' }).where(eq(productImages.id, added.id))
    expect(await replaceImage(await actor('manager'), slug, added.id, await photograph())).toMatchObject({ ok: true })
    expect(await photo('owner', { position: '50% 30%', seen: now })).toMatchObject(late('Arjun'))
    expect((await db.select().from(productImages).where(eq(productImages.id, added.id)))[0]).toMatchObject({ caption: 'Front view.', position: null, alt: image!.alt })
  })
})

describe('what a product page can say of its own', () => {
  it('shows more details, the maker, the pack and its price for each piece’s GST, and words for shared links', async () => {
    const slug = await newDraft('the-pack-shirt', 'S, M, L', { styleCode: 'PK-1' })
    const [image] = await db.select({ id: productImages.id }).from(productImages).innerJoin(products, eq(products.id, productImages.productId)).where(eq(products.slug, 'the-oxford-shirt')).limit(1)
    const fields = { ...(await detailsFields({ name: 'The Pack Shirt', styleCode: 'PK-1' })), product: slug, 'facts.0.label': 'Collar', 'facts.0.text': 'Button-down', makerName: 'Kaveri Garments', makerAddress: '14 Mill Road, Tiruppur 641601', piecesInPack: '3', label: 'Pack of three', shareTitle: 'Shirts in a pack' }
    // Only the product's own photographs can be its shared picture.
    expect(await saveDetails('manager', { ...fields, shareImageId: String(image!.id) })).toMatchObject({ ok: false, fieldErrors: { shareImageId: expect.any(String) } })
    expect(await saveDetails('manager', fields)).toMatchObject({ ok: true })
    const row = await productRow(slug)
    expect(row).toMatchObject({ label: 'Pack of three', gstRule: { kind: 'apparel', pieces: 3 } })
    expect(row.details).toMatchObject({ facts: [{ label: 'Collar', text: 'Button-down' }], maker: { name: 'Kaveri Garments', address: '14 Mill Road, Tiruppur 641601' }, piecesInPack: 3, sharing: { title: 'Shirts in a pack' } })
    const changed = async () => (await db.select({ detail: staffActions.detail }).from(staffActions).where(and(eq(staffActions.action, 'product.updated'), eq(staffActions.entityId, slug))).orderBy(desc(staffActions.id)).limit(1))[0]!.detail as { changed: string[] }
    expect((await changed()).changed.sort()).toEqual(['facts', 'gstRule', 'label', 'maker', 'piecesInPack', 'sharing'])
    // The bag and the order say what one of the item is; the order keeps the words it was placed with.
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, slug))
    const m = await variantOf(slug, 'Sky', 'M')
    await db.update(variants).set({ stock: 5 }).where(eq(variants.id, m.id))
    await asBrowser(newBrowser(), async () => {
      await addToBag(m.id)
      expect((await getCart())!.lines[0]).toMatchObject({ size: 'M', sizeLabel: 'Size M (40), pack of 3' })
      const placed = await placeOrder(checkoutDetails)
      if (!placed.ok) throw new Error(placed.message)
      const [line] = await db.select({ size: orderLines.size, sizeLabel: orderLines.sizeLabel }).from(orderLines).innerJoin(orders, eq(orders.id, orderLines.orderId)).where(eq(orders.number, placed.orderNumber))
      expect(line).toEqual({ size: 'M', sizeLabel: 'Size M (40), pack of 3' })
    })
    // Cleared, they leave the product as it was, and History says so.
    expect(await saveDetails('manager', { ...(await detailsFields({ name: 'The Pack Shirt', styleCode: 'PK-1' })), product: slug })).toMatchObject({ ok: true })
    const { details, gstRule } = await productRow(slug)
    expect(gstRule).toEqual({ kind: 'apparel' })
    for (const key of ['facts', 'maker', 'piecesInPack', 'sharing', 'noReturns', 'alsoLike']) expect(details).not.toHaveProperty(key)
    expect((await changed()).changed.sort()).toEqual(['facts', 'gstRule', 'label', 'maker', 'piecesInPack', 'sharing'])
  })

  it('tells customers an item cannot be returned before they buy, keeps it with the order, and takes back only a faulty one', async () => {
    const slug = 'the-denim-shirt'
    const before = (await productRow(slug)).details
    const m = (await db.select({ id: variants.id }).from(variants).innerJoin(products, eq(products.id, variants.productId)).where(and(eq(products.slug, slug), eq(variants.size, 'M'))).limit(1))[0]!
    await db.update(variants).set({ stock: 10 }).where(eq(variants.id, m.id))
    await db.update(products).set({ details: { ...before, noReturns: true } }).where(eq(products.slug, slug))
    const shopper = newBrowser()
    try {
      expect((await getProduct(slug))!.details.noReturns).toBe(true)
      const number = await asBrowser(shopper, async () => {
        await addToBag(m.id)
        const bag = (await getCart())!
        expect(bag.lines[0]).toMatchObject({ noReturns: true })
        // Checkout opened before it was made so did not say it: the customer is told before anything is placed.
        const total = (await getDeliveryTotals(bag, await getShopRules())).standard.cod.total
        const asShown = (noReturns?: true) => ({ ...checkoutDetails, expected: { lines: [{ variantId: m.id, quantity: 1, noReturns }], total } })
        expect(await placeOrder(asShown())).toMatchObject({ ok: false, changed: { lines: true }, message: expect.stringContaining('The Denim Shirt can no longer be returned or exchanged, unless faulty, delivered late or not what you ordered.') })
        const placed = await placeOrder(asShown(true))
        if (!placed.ok) throw new Error(placed.message)
        return placed.orderNumber
      })
      const [mail] = await db.select({ body: outbox.body }).from(outbox).where(and(eq(outbox.channel, 'email'), sql`${outbox.body} like ${`%${number}%`}`)).orderBy(desc(outbox.id)).limit(1)
      expect(mail!.body).toContain('The items in this order can be returned only if they are faulty, delivered late or not what you ordered.')
      // Made returnable again, orders already placed keep what the customer was told.
      await db.update(products).set({ details: before }).where(eq(products.slug, slug))
      await db.update(orders).set({ status: 'delivered' }).where(eq(orders.number, number))
      await asBrowser(shopper, async () => {
        const info = (await getReturnable(number))!
        expect(info).toMatchObject({ open: true, lines: [{ noReturns: true }] })
        const ask = (reason: string) => requestReturn({ orderNumber: number, lines: [{ orderLineId: info.lines[0]!.orderLineId, quantity: 1, reason, resolution: 'refund' }], pickupDate: info.pickupDates[0], refundTo: 'original' })
        expect(await ask('Too big')).toEqual({ ok: false, message: 'The Denim Shirt cannot be returned or exchanged, unless it is faulty, delivered late or not what you ordered.' })
        expect(await ask('Arrived damaged')).toMatchObject({ ok: true })
      })
    } finally {
      await db.update(products).set({ details: before }).where(eq(products.slug, slug))
    }
  })
})

describe('products shown with another', () => {
  it('shows You may also like as staff chose it, in order, and chooses again once the list is empty or none is on sale', async () => {
    const slug = 'the-oxford-shirt'
    const before = (await productRow(slug)).details
    const slugs = async () => (await getYouMayAlsoLike(slug)).items.map((p) => p.slug)
    const automatic = await slugs()
    const save = (alsoLike: string[] | undefined) => db.update(products).set({ details: { ...before, completeTheLook: undefined, alsoLike } }).where(eq(products.slug, slug))
    try {
      await save(['the-linen-shirt', 'the-denim-shirt'])
      expect(await slugs()).toEqual(['the-linen-shirt', 'the-denim-shirt'])
      // What Complete the look already shows on the page is not shown again here.
      await db.update(products).set({ details: { ...before, completeTheLook: ['the-linen-shirt', 'the-chambray-shirt'], alsoLike: ['the-linen-shirt', 'the-denim-shirt'] } }).where(eq(products.slug, slug))
      expect((await getCompleteTheLook(slug)).map((p) => p.slug)).toEqual(['the-linen-shirt', 'the-chambray-shirt'])
      expect(await slugs()).toEqual(['the-denim-shirt'])
      await save(['the-linen-shirt', 'the-denim-shirt'])
      expect(await status('the-linen-shirt', 'archived')).toMatchObject({ ok: true })
      expect(await slugs()).toEqual(['the-denim-shirt'])
      await save(['the-linen-shirt'])
      expect((await slugs()).length).toBeGreaterThan(0)
      expect(await slugs()).not.toContain('the-linen-shirt')
    } finally {
      await status('the-linen-shirt', 'active')
      await db.update(products).set({ details: before }).where(eq(products.slug, slug))
    }
    expect(await slugs()).toEqual(automatic)
  })

  it('takes the two lists from the details form, refuses one unknown to the shop beside its place, and needs two for Complete the look', async () => {
    const slug = await newDraft('the-paired-shirt')
    const base = { ...(await detailsFields({ name: 'The Paired Shirt', styleCode: 'PR-1' })), product: slug }
    const send = async (lists: [string, string][]) => {
      const data = form({ version: String((await productRow(slug)).version), ...base })
      for (const [name, value] of lists) data.append(name, value)
      return as('manager', () => updateDetailsAction(null, data))
    }
    expect(await send([['look', 'the-linen-shirt'], ['look', 'no-such-shirt']])).toMatchObject({ ok: false, fieldErrors: { 'look.1': expect.any(String) } })
    expect(await send([['look', 'the-linen-shirt'], ['alsoLike', 'the-denim-shirt'], ['alsoLike', slug]])).toMatchObject({ ok: false, fieldErrors: { 'alsoLike.1': expect.any(String) } })
    expect(await send([['look', 'the-linen-shirt'], ['look', 'the-denim-shirt'], ['alsoLike', 'the-chambray-shirt']])).toMatchObject({ ok: true })
    expect((await productRow(slug)).details).toMatchObject({ completeTheLook: ['the-linen-shirt', 'the-denim-shirt'], alsoLike: ['the-chambray-shirt'] })
    expect((await getCompleteTheLook('the-oxford-shirt')).length).not.toBe(1)
  })
})
