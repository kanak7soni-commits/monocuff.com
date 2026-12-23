import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import {
  addColourAction,
  createProductAction,
  duplicateProductAction,
  previewDetailsAction,
  removeImageAction,
  setStatusAction,
  updateDetailsAction,
  updatePriceAction,
} from '@/app/actions/admin/products'
import { adjustStockAction } from '@/app/actions/admin/stock'
import { detailsFromForm, imageDetailsSchema, parseRupees, priceSchema, productDetailsSchema, stockAdjustSchema } from '@/lib/admin-products'
import { signInStaff } from '@/server/admin/auth'
import { addImage, processPhotograph, removeImage, replaceImage, updateImage } from '@/server/admin/images'
import type { StaffRole } from '@/server/admin/permissions'
import {
  addColour,
  addSize,
  createProduct,
  getOfficeProduct,
  listOfficeProducts,
  moveSize,
  productHistory,
  renameSize,
  setProductStatus,
  updateProductDetails,
  updateProductPrice,
  updateSku,
} from '@/server/admin/products'
import { adjustStock, getStockVariant, listStock, notifyBackInStock, stockCounts } from '@/server/admin/stock'
import { addToBag, getBagCount, getCart, removeLine, setLineQuantity } from '@/server/cart'
import { getProduct, listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, notifyRequests, orders, outbox, productColours, productImages, products, rateLimitHits, staff, staffActions, stockMovements, variants } from '@/server/db/schema'
import { expireStaleOrders, placeOrder } from '@/server/orders'
import { readProductSlugs } from '@/server/product-paths'
import { getWishlistView } from '@/server/shopper'
import { addToWishlist, getWishlist } from '@/server/wishlist'
import { catalogueChangedAt } from '@/lib/catalogue-changes'

/*
 * The office's products, photographs and stock (ADMIN.md, screens 5 and 6) against a real
 * database: who may do what, validation, prices in rupees kept in paise, the shop's cache expired
 * after each change, photographs processed and stored, publishing rules, the stock ledger, and the
 * back-in-stock message to customers waiting with Notify me.
 */

/** What the actions asked of next/cache (the shop's cached pages), recorded per test. */
const cache = vi.hoisted(() => ({ tags: [] as unknown[][], refreshed: 0 }))
vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag: (tag: string) => void cache.tags.push(['update', tag]),
  revalidateTag: (...args: unknown[]) => void cache.tags.push(args),
  refresh: () => void cache.refreshed++,
  io: async () => {},
}))

const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const uploads = mkdtempSync(join(tmpdir(), 'stitchford-uploads-'))
const office: Partial<Record<StaffRole, Browser>> = {}

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  process.env.UPLOAD_DIR = uploads
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 120_000)

afterAll(() => {
  rmSync(uploads, { recursive: true, force: true })
})

beforeEach(() => {
  cache.tags = []
  cache.refreshed = 0
})

async function actor(role: StaffRole) {
  const [row] = await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

/** Runs a Server Action as a signed-in staff member. */
function as<T>(role: StaffRole, run: () => Promise<T>): Promise<T> {
  return asBrowser(office[role]!, run)
}

function form(fields: Record<string, string | string[] | Blob>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const v of value) data.append(name, v)
    else data.append(name, value)
  }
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

async function variantOf(slug: string, colour: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, stock: variants.stock, sku: variants.sku })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(eq(products.slug, slug), eq(productColours.name, colour), eq(variants.size, size)))
  return row!
}

async function productRow(slug: string) {
  const [row] = await db.select().from(products).where(eq(products.slug, slug))
  return row!
}

/** The details form's fields for a shirt, with any changes. */
async function detailsFields(changes: Record<string, string> = {}): Promise<Record<string, string>> {
  return {
    name: 'The Resort Shirt',
    fabricLine: 'in cotton voile',
    categoryId: String(await categoryId('cuban-collar-shirts')),
    fabricId: '',
    summary: 'A light half-sleeved shirt in cotton voile, with an open collar that lies flat.',
    description: 'A light half-sleeved shirt in cotton voile.\n\nIts open collar lies flat.',
    features: 'Open collar\nStraight hem with side vents',
    composition: '100% cotton',
    'care.machine-wash-30': 'on',
    'careLabel.machine-wash-30': 'Machine wash at 30 °C',
    countryOfOrigin: 'India',
    styleCode: 'RS-601',
    sizeSystem: 'shirt',
    hsn: '62052000',
    gstKind: 'apparel',
    label: '',
    ...changes,
  }
}

/** A photograph made for the test: `width` × 1.5 `width`, in a format. */
async function photograph(width: number, format: 'jpeg' | 'png' | 'webp' = 'jpeg', alpha = false): Promise<Buffer> {
  const image = sharp({ create: { width, height: Math.round(width * 1.5), channels: alpha ? 4 : 3, background: alpha ? { r: 40, g: 50, b: 70, alpha: 0.5 } : '#334455' } })
  return format === 'png' ? image.png().toBuffer() : format === 'webp' ? image.webp().toBuffer() : image.jpeg({ quality: 90 }).toBuffer()
}

const ALT = 'The Resort Shirt in sky, laid flat, seen from the front'

/** A shopper's checkout, paid by card (the order waits for payment until the card is charged). */
function checkoutDetails() {
  return {
    mobile: '9876543210',
    email: 'shopper@example.in',
    whatsappUpdates: false,
    newsletter: false,
    address: { fullName: 'Asha Pillai', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', city: 'Bengaluru', stateCode: '29' },
    billingSame: true,
    deliveryMethod: 'standard',
    payment: { method: 'card' },
  }
}

/** "the-publish-test" → "The Publish Test". */
function nameFor(slug: string) {
  return slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

async function newDraft(slug: string, sizes = 'S, M, L', styleCode = 'RS-601') {
  const result = await as('manager', async () =>
    createProductAction(null, form({ ...(await detailsFields({ name: nameFor(slug), styleCode })), slug, price: '1,099', salePrice: '', colourName: 'Sky', colourHex: '#bfd3e6', sizes })),
  )
  expect(result).toMatchObject({ ok: true, slug })
  return slug
}

/* ───────────────────────── Prices ───────────────────────── */

describe('prices in rupees', () => {
  it('reads rupees as staff type them and keeps paise', () => {
    expect(parseRupees('68500')).toBe(68_500_00)
    expect(parseRupees('68,500')).toBe(68_500_00)
    expect(parseRupees('₹ 1,48,000')).toBe(1_48_000_00)
    expect(parseRupees('68500.00')).toBe(68_500_00)
    expect(parseRupees('68,500.50')).toBeNull()
    expect(parseRupees('-500')).toBeNull()
    expect(parseRupees('about 500')).toBeNull()
  })

  it('needs a sale price lower than the price', () => {
    expect(priceSchema.safeParse({ price: '68,500', salePrice: '' }).data).toEqual({ price: 68_500_00, salePrice: null })
    expect(priceSchema.safeParse({ price: '68,500', salePrice: '47,950' }).data).toEqual({ price: 68_500_00, salePrice: 47_950_00 })
    const same = priceSchema.safeParse({ price: '68,500', salePrice: '68500' })
    expect(same.success).toBe(false)
    expect(same.error!.issues[0]).toMatchObject({ path: ['salePrice'], message: 'The sale price must be lower than the price.' })
    expect(priceSchema.safeParse({ price: '', salePrice: '' }).error!.issues[0]).toMatchObject({ path: ['price'], message: 'Enter the price, for example 1,199.' })
    expect(priceSchema.safeParse({ price: '6,00,00,000' }).error!.issues[0]!.message).toBe('Enter an amount of ₹50,00,000 or less.')
  })

  it('saves a price and a sale price, records both, and expires the shop’s catalogue so it shows them at once', async () => {
    const before = await productRow('the-poplin-shirt')
    expect(before).toMatchObject({ price: 849_00, compareAtPrice: null })
    const result = await as('manager', () => updatePriceAction(null, form({ product: 'the-poplin-shirt', price: '899', salePrice: '749' })))
    // The "was" price is the one it was offered at, not the regular price typed beside the sale price (./price-history.test.ts).
    expect(result).toEqual({ ok: true, message: 'Price saved. The Poplin Shirt is now ₹749, was ₹849, and appears in Sale.' })
    // What customers pay is products.price; the full price waits in compare_at_price while it is on sale.
    expect(await productRow('the-poplin-shirt')).toMatchObject({ price: 749_00, compareAtPrice: 899_00, priorPrice: 849_00 })
    expect(cache.tags).toEqual([['catalog', { expire: 0 }]])
    expect(cache.refreshed).toBe(1)
    // The shop reads it: the product page's price and the Sale collection.
    expect(await getProduct('the-poplin-shirt')).toMatchObject({ price: 749_00, priorPrice: 849_00, mrp: 899_00 })
    expect((await listProducts({ side: 'men', onSale: true })).map((p) => p.slug)).toContain('the-poplin-shirt')
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.entityId, 'the-poplin-shirt'), eq(staffActions.action, 'product.price_changed'))).orderBy(desc(staffActions.id))
    expect(entry!.detail).toMatchObject({ from: { price: 849_00, salePrice: null }, to: { price: 899_00, salePrice: 749_00 } })

    // Ending the sale takes it out of Sale.
    expect(await as('owner', () => updatePriceAction(null, form({ product: 'the-poplin-shirt', price: '849', salePrice: '' })))).toMatchObject({ ok: true })
    expect(await productRow('the-poplin-shirt')).toMatchObject({ price: 849_00, compareAtPrice: null })
    expect((await listProducts({ side: 'men', onSale: true })).map((p) => p.slug)).not.toContain('the-poplin-shirt')
  })

  it('refuses a sale price at or above the price beside the field, and changes nothing', async () => {
    const result = await as('manager', () => updatePriceAction(null, form({ product: 'the-poplin-shirt', price: '849', salePrice: '899' })))
    expect(result).toEqual({ ok: false, message: 'Please check the price.', fieldErrors: { salePrice: 'The sale price must be lower than the price.' } })
    expect(await productRow('the-poplin-shirt')).toMatchObject({ price: 849_00, compareAtPrice: null })
    expect(cache.tags).toEqual([])
  })

  it('refuses the same in the server function, whoever calls it, and an amount that is not whole rupees', async () => {
    const arjun = await actor('manager')
    expect(await updateProductPrice(arjun, 'the-poplin-shirt', { price: 849_00, salePrice: 849_00 })).toMatchObject({
      ok: false,
      fieldErrors: { salePrice: 'The sale price must be lower than the price.' },
    })
    expect(await updateProductPrice(arjun, 'the-poplin-shirt', { price: 849_50, salePrice: null })).toMatchObject({ ok: false, fieldErrors: { price: expect.any(String) } })
    expect(await productRow('the-poplin-shirt')).toMatchObject({ price: 849_00, compareAtPrice: null })
  })

  it('tells the shop’s proxy to read its product addresses again, so an archived product is gone at once', async () => {
    const before = catalogueChangedAt()
    await new Promise((resolve) => setTimeout(resolve, 2))
    expect(await as('manager', () => updatePriceAction(null, form({ product: 'the-poplin-shirt', price: '849', salePrice: '' })))).toMatchObject({ ok: true })
    expect(catalogueChangedAt()).toBeGreaterThan(before)
  })
})

/* ───────────────────────── Permissions ───────────────────────── */

describe('who may change products', () => {
  it('lets an assistant adjust stock but not change prices, words, colours, sizes, photographs or status', async () => {
    const neha = await actor('assistant')
    const refusal = { ok: false, message: 'Only managers and owners can do this.' }
    const details = productDetailsSchema.parse(detailsFromForm(form(await detailsFields())))
    expect(await updateProductPrice(neha, 'the-oxford-shirt', { price: 1_00, salePrice: null })).toEqual(refusal)
    expect(await updateProductDetails(neha, 'the-oxford-shirt', details, 1)).toEqual(refusal)
    expect(await setProductStatus(neha, 'the-oxford-shirt', 'archived')).toEqual(refusal)
    expect(await addColour(neha, 'the-oxford-shirt', { name: 'Red', hex: '#AA0000' })).toEqual(refusal)
    expect(await addSize(neha, 'the-oxford-shirt', '4XL')).toEqual(refusal)
    expect(await updateSku(neha, 'the-oxford-shirt', (await variantOf('the-oxford-shirt', 'White', 'M')).id, 'X-1')).toEqual(refusal)
    expect(await addImage(neha, 'the-oxford-shirt', await photograph(1200), { alt: ALT, caption: null, role: 'gallery', colourId: null })).toEqual(refusal)
    expect(
      await createProduct(neha, { details, slug: 'the-assistants-shirt', prices: { price: 1_000_00, salePrice: null }, colour: { name: 'Sky', hex: '#BFD3E6', sizes: ['M'] } }),
    ).toEqual(refusal)
    // The actions say the same, and nothing in the shop is expired.
    expect(await as('assistant', () => updatePriceAction(null, form({ product: 'the-oxford-shirt', price: '1' })))).toEqual(refusal)
    expect(await as('assistant', () => setStatusAction(null, form({ product: 'the-oxford-shirt', status: 'archived' })))).toEqual(refusal)
    expect(await as('assistant', async () => createProductAction(null, form({ ...(await detailsFields()), slug: 'x', price: '1', colourName: 'Sky', colourHex: '#BFD3E6', sizes: 'M' })))).toEqual(
      refusal,
    )
    expect(cache.tags).toEqual([])
    expect(await productRow('the-oxford-shirt')).toMatchObject({ price: 999_00, status: 'active' })

    const m = await variantOf('the-oxford-shirt', 'White', 'M')
    expect(await as('assistant', () => adjustStockAction(null, form({ variantId: String(m.id), reason: 'received', quantity: '1', note: '' })))).toMatchObject({ ok: true, stock: m.stock + 1 })
  })

  it('refuses a signed-out browser', async () => {
    expect(await asBrowser(newBrowser(), () => updatePriceAction(null, form({ product: 'the-oxford-shirt', price: '1' })))).toEqual({
      ok: false,
      message: 'You have been signed out. Please sign in again.',
    })
    expect(await asBrowser(newBrowser(), () => adjustStockAction(null, form({ variantId: '1', reason: 'received', quantity: '1' })))).toMatchObject({ ok: false })
  })
})

/* ───────────────────────── Adding and editing ───────────────────────── */

describe('adding a product', () => {
  it('saves a draft with its first colour, every size at no stock, SKUs from the style code, and an audit entry', async () => {
    const result = await as('manager', async () =>
      createProductAction(null, form({ ...(await detailsFields()), slug: 'the-resort-shirt', price: '1,149', salePrice: '', colourName: 'Sky', colourHex: '#bfd3e6', sizes: 'S, M, L, XL' })),
    )
    expect(result).toEqual({ ok: true, slug: 'the-resort-shirt', message: 'The Resort Shirt saved as a draft.' })
    const product = await getOfficeProduct('the-resort-shirt')
    expect(product).toMatchObject({ status: 'draft', price: 1_149_00, salePrice: null, sizes: ['S', 'M', 'L', 'XL'], stockTotal: 0, everPublished: false })
    expect(product!.colours).toEqual([expect.objectContaining({ name: 'Sky', hex: '#BFD3E6' })])
    expect(product!.variants.map((v) => [v.sku, v.stock])).toEqual([
      ['RS-601-01-S', 0],
      ['RS-601-01-M', 0],
      ['RS-601-01-L', 0],
      ['RS-601-01-XL', 0],
    ])
    expect(product!.details).toMatchObject({
      description: ['A light half-sleeved shirt in cotton voile.', 'Its open collar lies flat.'],
      features: ['Open collar', 'Straight hem with side vents'],
      care: [{ symbol: 'machine-wash-30', label: 'Machine wash at 30 °C' }],
    })
    expect(product!.publishProblems).toEqual([{ label: 'Main photograph', at: '#photographs' }])
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.action, 'product.created'), eq(staffActions.entityId, 'the-resort-shirt')))
    expect(entry).toBeTruthy()
    // A draft is not in the shop.
    expect(await getProduct('the-resort-shirt')).toBeNull()
    expect(await readProductSlugs()).not.toContain('the-resort-shirt')
  })

  it('puts each problem beside its field', async () => {
    const result = await as('manager', async () =>
      createProductAction(
        null,
        form({
          ...(await detailsFields({ name: '', categoryId: String(await categoryId('oxford-shirts')), hsn: '62', 'measurements.0.label': 'Chest' })),
          slug: 'new',
          price: '1,149',
          salePrice: '1,299',
          colourName: 'A colour name of more than thirty letters',
          colourHex: 'sky',
          sizes: 'S, S',
        }),
      ),
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors).toMatchObject({
      name: 'Enter the product name, for example The Oxford Shirt.',
      hsn: 'Enter a 4, 6 or 8-digit HSN code, for example 62052000.',
      'measurements.0.point': 'Enter the letter shown on the technical drawing, A to Z.',
      slug: 'This web address is reserved. Please choose another, for example the product’s name.',
      salePrice: 'The sale price must be lower than the price.',
      colourName: 'Keep the colour name to 30 characters.',
      colourHex: 'Choose a colour or enter its code, for example #BFD3E6.',
      sizes: 'Enter each size only once.',
    })
    // A category the shop does not sell (a women's one, kept in an older database) is caught by
    // the server, once the form itself is right.
    const [stray] = await db.insert(categories).values({ side: 'women', slug: 'dresses', name: 'Dresses', sort: 99 }).returning({ id: categories.id })
    try {
      const strayCategory = await as('manager', async () =>
        createProductAction(null, form({ ...(await detailsFields({ categoryId: String(stray!.id) })), slug: 'the-stray-shirt', price: '1,000', colourName: 'Sky', colourHex: '#BFD3E6', sizes: 'M' })),
      )
      expect(strayCategory).toMatchObject({ ok: false, fieldErrors: { categoryId: 'Choose a category.' } })
      expect(await getOfficeProduct('the-stray-shirt')).toBeNull()
    } finally {
      await db.delete(categories).where(eq(categories.id, stray!.id))
    }
    const taken = await as('manager', async () =>
      createProductAction(null, form({ ...(await detailsFields()), slug: 'the-oxford-shirt', price: '1,000', colourName: 'Sky', colourHex: '#BFD3E6', sizes: 'M' })),
    )
    expect(taken).toMatchObject({ ok: false, fieldErrors: { slug: expect.stringContaining('This web address is already in use') } })
  })

  it('changes the words of a product in the shop, keeps its address, and expires the catalogue', async () => {
    const fields = await detailsFields({
      name: 'The Oxford Shirt',
      fabricLine: 'in Oxford cotton',
      categoryId: String(await categoryId('oxford-shirts')),
      summary: 'An everyday button-down in soft Oxford cotton, cut and sewn in Bengaluru.',
      styleCode: 'OX-101',
    })
    const changed = await saveDetails('owner', { ...fields, product: 'the-oxford-shirt', slug: 'the-new-oxford-shirt' })
    expect(changed).toMatchObject({ ok: false, fieldErrors: { slug: expect.stringContaining('Change its web address on the product’s own page') } })
    const saved = await saveDetails('owner', { ...fields, product: 'the-oxford-shirt' })
    expect(saved).toMatchObject({ ok: true, slug: 'the-oxford-shirt', message: 'The Oxford Shirt saved.' })
    expect((await productRow('the-oxford-shirt')).summary).toBe('An everyday button-down in soft Oxford cotton, cut and sewn in Bengaluru.')
    expect(cache.tags).toContainEqual(['catalog', { expire: 0 }])
    expect((await getProduct('the-oxford-shirt'))!.summary).toContain('cut and sewn in Bengaluru')
  })

  it('refuses a Fabric details that gives another composition, adding, editing, previewing and copying a product', async () => {
    const outer = '100% cotton voile, woven in Erode, Tamil Nadu'
    const disagree = 'Fabric details says 100% cotton voile, but Composition says 98% cotton, 2% elastane. Please correct one of them.'
    const fields = await detailsFields({ name: 'The Lawn Shirt', styleCode: 'LA-1', composition: '98% cotton, 2% elastane', outer })
    const add = (changes: Record<string, string>) => as('manager', () => createProductAction(null, form({ ...fields, ...changes, slug: 'the-lawn-shirt' })))
    expect(await add({})).toMatchObject({ ok: false, fieldErrors: { outer: disagree } })
    expect(await add({ composition: '100% cotton' })).toMatchObject({ ok: true })

    const before = await productRow('the-lawn-shirt')
    expect(await saveDetails('manager', { ...fields, product: 'the-lawn-shirt' })).toMatchObject({ ok: false, fieldErrors: { outer: disagree } })
    expect(await as('manager', () => previewDetailsAction(form({ ...fields, product: 'the-lawn-shirt' })))).toMatchObject({ ok: false, fieldErrors: { outer: disagree } })
    expect(await productRow('the-lawn-shirt')).toEqual(before)
    // Corrected in either field, it is saved.
    expect(await saveDetails('manager', { ...fields, product: 'the-lawn-shirt', outer: 'Cotton voile with a little stretch, woven in Erode' })).toMatchObject({ ok: true })

    // Saved so before the two were compared: it is corrected before it is copied.
    const { details } = await productRow('the-lawn-shirt')
    await db.update(products).set({ details: { ...details, outer } }).where(eq(products.slug, 'the-lawn-shirt'))
    const copy = { product: 'the-lawn-shirt', name: 'The Second Lawn Shirt', slug: 'the-second-lawn-shirt', styleCode: '' }
    expect(await as('manager', () => duplicateProductAction(null, form(copy)))).toEqual({ ok: false, message: `The Lawn Shirt cannot be duplicated yet. ${disagree}` })
    expect(await getOfficeProduct('the-second-lawn-shirt')).toBeNull()
  })

  it('lets a draft change its address, and other products’ Complete the look follow it', async () => {
    await newDraft('the-draft-shirt')
    const manager = await actor('manager')
    const details = productDetailsSchema.parse(detailsFromForm(form(await detailsFields({ name: 'The Draft Shirt' }))))
    // A product cannot complete its own look.
    expect(await updateProductDetails(manager, 'the-draft-shirt', { ...details, completeTheLook: ['the-draft-shirt'] }, 1)).toEqual({
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { 'look.0': 'Choose a product other than this one.' },
    })
    expect(await updateProductDetails(manager, 'the-draft-shirt', { ...details, newSlug: 'the-voile-shirt' }, 1)).toMatchObject({ ok: true, slug: 'the-voile-shirt' })
    expect(await getOfficeProduct('the-draft-shirt')).toBeNull()
    expect(await getOfficeProduct('the-voile-shirt')).toMatchObject({ name: 'The Draft Shirt' })

    // Its history reads whole under the new address, SKU changes (recorded against the size) included.
    const draft = (await getOfficeProduct('the-voile-shirt'))!
    expect(await updateSku(manager, 'the-voile-shirt', draft.variants[0]!.id, 'RS-601-01-S-B')).toMatchObject({ ok: true })
    expect((await productHistory(draft.id)).map((e) => [e.action, e.label])).toEqual([
      ['variant.updated', 'Size changed'],
      ['product.updated', 'Details changed'],
      ['product.created', 'Product added'],
    ])
  })
})

/* ───────────────────────── Colours and sizes ───────────────────────── */

describe('colours and sizes', () => {
  it('adds a colour in every size and a size in every colour, at no stock, with their SKUs', async () => {
    await newDraft('the-colour-test', 'S, M', 'RS-602')
    expect(await as('manager', () => addColourAction(null, form({ product: 'the-colour-test', name: 'Sage', hex: '#b7c4ae' })))).toEqual({
      ok: true,
      message: 'Sage added in all 2 sizes, with 0 in stock.',
    })
    expect(await as('manager', () => addColourAction(null, form({ product: 'the-colour-test', name: 'sage', hex: '#b7c4ae' })))).toMatchObject({
      ok: false,
      fieldErrors: { name: 'This product already has the colour sage.' },
    })
    const manager = await actor('manager')
    expect(await addSize(manager, 'the-colour-test', 'L')).toEqual({ ok: true, message: 'Size L added in all 2 colours, with 0 in stock.' })
    expect(await addSize(manager, 'the-colour-test', 'l')).toMatchObject({ ok: false, fieldErrors: { size: expect.stringContaining('already has size l') } })
    const product = await getOfficeProduct('the-colour-test')
    expect(product!.sizes).toEqual(['S', 'M', 'L'])
    expect(product!.variants.map((v) => v.sku).sort()).toEqual(['RS-602-01-L', 'RS-602-01-M', 'RS-602-01-S', 'RS-602-02-L', 'RS-602-02-M', 'RS-602-02-S'].sort())
    // A style code shared with another product still gives each size a SKU of its own.
    await newDraft('the-twin-test', 'S', 'RS-602')
    expect((await getOfficeProduct('the-twin-test'))!.variants.map((v) => v.sku)).toEqual(['RS-602-01-S-2'])

    // Renaming keeps the size's rows (stock, requests); moving reorders it in every colour.
    expect(await renameSize(manager, 'the-colour-test', 'L', 'XL')).toEqual({ ok: true, message: 'Size L renamed to XL.' })
    expect(await moveSize(manager, 'the-colour-test', 'XL', 'up')).toEqual({ ok: true, message: 'Size XL moved to position 2 of 3.' })
    expect((await getOfficeProduct('the-colour-test'))!.sizes).toEqual(['S', 'XL', 'M'])
    // A SKU is unique across the shop.
    const variant = (await getOfficeProduct('the-colour-test'))!.variants[0]!
    expect(await updateSku(manager, 'the-colour-test', variant.id, 'OX-101-01-M')).toMatchObject({ ok: false, fieldErrors: { sku: 'SKU OX-101-01-M is already in use. Please enter another.' } })
  })
})

/* ───────────────────────── Photographs ───────────────────────── */

describe('photographs', () => {
  it('makes an upload a 2,000 px wide JPEG at its proportions, stores it and records its size', async () => {
    const processed = await processPhotograph(await photograph(3000))
    expect(processed.ok).toBe(true)
    if (!processed.ok) return
    expect(processed.photo).toMatchObject({ width: 2000, height: 3000 })
    const meta = await sharp(processed.photo.data).metadata()
    expect(meta).toMatchObject({ format: 'jpeg', width: 2000, height: 3000 })
    // A transparent PNG and a WebP are accepted, and become JPEGs too.
    const png = await processPhotograph(await photograph(1600, 'png', true))
    expect(png.ok && (await sharp(png.photo.data).metadata()).format).toBe('jpeg')
    expect(png.ok && png.photo.width).toBe(1600)
    const webp = await processPhotograph(await photograph(1200, 'webp'))
    expect(webp.ok).toBe(true)
  })

  it('refuses what is not a photograph, too small or too large', async () => {
    expect(await processPhotograph(new TextEncoder().encode('not a photograph at all'))).toEqual({ ok: false, message: 'Choose a JPEG, PNG or WebP photograph.' })
    expect(await processPhotograph(await photograph(800))).toEqual({
      ok: false,
      message: 'The photograph is 800 pixels wide. Please upload one at least 1,000 pixels wide.',
    })
    const large = new Uint8Array(15 * 1024 * 1024 + 1)
    large.set([0xff, 0xd8, 0xff])
    expect(await processPhotograph(large)).toEqual({ ok: false, message: 'The file is larger than 15 MB. Please upload a smaller photograph.' })
    const broken = new Uint8Array(2048)
    broken.set([0xff, 0xd8, 0xff, 0xe0])
    expect(await processPhotograph(broken)).toMatchObject({ ok: false, message: expect.stringContaining('The file could not be read') })
  })

  it('needs alt text that describes the photograph', () => {
    const base = { caption: '', role: 'gallery', colourId: '' }
    expect(imageDetailsSchema.safeParse({ ...base, alt: '' }).error!.issues[0]!.message).toContain('Describe what the photograph shows')
    expect(imageDetailsSchema.safeParse({ ...base, alt: 'IMG_2041.jpg' }).error!.issues[0]!.message).toBe('Enter a description of the photograph, not its file name.')
    expect(imageDetailsSchema.safeParse({ ...base, alt: 'Product photo' }).error!.issues[0]!.message).toBe('Describe the product, its colour and the view.')
    expect(imageDetailsSchema.safeParse({ ...base, alt: ALT }).data).toEqual({ alt: ALT, caption: null, role: 'gallery', colourId: null, position: null })
  })

  it('uploads through the office’s route for staff who may edit products, from this site only', async () => {
    await newDraft('the-photo-test')
    const { POST } = await import('@/app/(admin)/admin/(office)/products/[slug]/photographs/route')
    const upload = (origin: string, fields: Record<string, string | Blob>) =>
      POST(new NextRequest('http://localhost:3000/admin/products/the-photo-test/photographs', { method: 'POST', body: form(fields), headers: { origin, host: 'localhost:3000' } }), {
        params: Promise.resolve({ slug: 'the-photo-test' }),
      })
    const file = new Blob([new Uint8Array(await photograph(2400))], { type: 'image/jpeg' })

    const refused = await as('assistant', () => upload('http://localhost:3000', { file, alt: ALT, role: 'main', colourId: '' }))
    expect(refused.status).toBe(403)
    expect(await refused.json()).toEqual({ ok: false, message: 'Only managers and owners can do this.' })
    const crossSite = await as('manager', () => upload('https://elsewhere.example', { file, alt: ALT, role: 'main', colourId: '' }))
    expect(crossSite.status).toBe(403)
    const noAlt = await as('manager', () => upload('http://localhost:3000', { file, alt: '', role: 'main', colourId: '' }))
    expect(await noAlt.json()).toMatchObject({ ok: false, fieldErrors: { alt: expect.stringContaining('Describe what the photograph shows') } })

    const added = await as('manager', () => upload('http://localhost:3000', { file, alt: ALT, role: 'main', colourId: '', caption: 'Shown in sky.' }))
    expect(added.status).toBe(200)
    expect(await added.json()).toMatchObject({ ok: true, message: 'Main photograph added.' })
    expect(cache.tags).toEqual([['catalog', { expire: 0 }]])
    const [image] = await db.select().from(productImages).innerJoin(products, eq(products.id, productImages.productId)).where(eq(products.slug, 'the-photo-test'))
    expect(image!.product_images).toMatchObject({ role: 'main', width: 2000, height: 3000, alt: ALT, caption: 'Shown in sky.', sort: 0 })
    expect(image!.product_images.src).toMatch(/^\/uploads\/products\/\d+\/[0-9a-f-]{36}\.jpg$/)
    const stored = join(uploads, image!.product_images.src.replace('/uploads/', ''))
    expect(existsSync(stored)).toBe(true)
    expect(readFileSync(stored).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]))

    // The file is served at its address, once the server is running too.
    const { GET } = await import('@/app/uploads/[...path]/route')
    const served = await GET(new Request(`http://localhost:3000${image!.product_images.src}`), { params: Promise.resolve({ path: image!.product_images.src.split('/').slice(2) }) })
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/jpeg')
    expect(served.headers.get('cache-control')).toContain('immutable')
    const missing = await GET(new Request('http://localhost:3000/uploads/../package.json'), { params: Promise.resolve({ path: ['..', 'package.json'] }) })
    expect(missing.status).toBe(404)

    // An address no product could have is answered as not found, not with an error.
    for (const slug of ['%', '%E0%A4', '..']) {
      const odd = await as('manager', () =>
        POST(new NextRequest('http://localhost:3000/admin/products/x/photographs', { method: 'POST', body: form({ file, alt: ALT, role: 'gallery', colourId: '' }), headers: { origin: 'http://localhost:3000', host: 'localhost:3000' } }), {
          params: Promise.resolve({ slug }),
        }),
      )
      expect(odd.status).toBe(404)
      expect(await odd.json()).toEqual({ ok: false, message: 'This product could not be found. Please go back to Products.' })
    }
  })

  it('says what to do where the host has no storage for photographs, and changes nothing', async () => {
    const manager = await actor('manager')
    const slug = await newDraft('the-storage-test')
    const first = await addImage(manager, slug, await photograph(1200), { alt: ALT, caption: null, role: 'main', colourId: null })
    if (!first.ok) throw new Error(first.message)
    const images = async () => (await getOfficeProduct(slug))!.images
    const before = await images()
    vi.stubEnv('VERCEL', '1')
    try {
      const refusal = { ok: false, message: expect.stringContaining('Photograph storage is not connected yet') }
      expect(await addImage(manager, slug, await photograph(1200), { alt: ALT, caption: null, role: 'gallery', colourId: null })).toEqual(refusal)
      expect(await replaceImage(manager, slug, first.id, await photograph(1200))).toEqual(refusal)
    } finally {
      vi.unstubAllEnvs()
    }
    expect(await images()).toEqual(before)
  })

  it('keeps the main photograph first, moves the old main to the gallery, and guards it while the product is in the shop', async () => {
    const manager = await actor('manager')
    const slug = await newDraft('the-gallery-test')
    const first = await addImage(manager, slug, await photograph(1200), { alt: ALT, caption: null, role: 'main', colourId: null })
    const second = await addImage(manager, slug, await photograph(1200), { alt: `${ALT}, from the back`, caption: null, role: 'gallery', colourId: null })
    const third = await addImage(manager, slug, await photograph(1200), { alt: `${ALT}, close up`, caption: null, role: 'main', colourId: null })
    if (!first.ok || !second.ok || !third.ok) throw new Error('upload failed')
    const order = async () =>
      (await db.select({ id: productImages.id, role: productImages.role }).from(productImages).innerJoin(products, eq(products.id, productImages.productId)).where(eq(products.slug, slug)).orderBy(asc(productImages.sort))).map(
        (r) => [r.id, r.role],
      )
    expect(await order()).toEqual([
      [third.id, 'main'],
      [first.id, 'gallery'],
      [second.id, 'gallery'],
    ])
    // A colour that is not the product's is refused, and the stored file is let go.
    const files = () => readdirCount(uploads)
    const before = files()
    expect(await addImage(manager, slug, await photograph(1200), { alt: ALT, caption: null, role: 'gallery', colourId: 999_999 })).toMatchObject({ ok: false, fieldErrors: { colourId: expect.any(String) } })
    expect(files()).toBe(before)

    // In the shop, the main photograph stays until another takes its place.
    await stockUp(slug, 'S', 2)
    expect(await setProductStatus(manager, slug, 'active')).toMatchObject({ ok: true })
    expect(await removeImage(manager, slug, third.id)).toMatchObject({ ok: false, message: expect.stringContaining('needs a main photograph') })
    expect(await updateImage(manager, slug, third.id, { alt: ALT, caption: null, role: 'gallery', colourId: null })).toMatchObject({ ok: false, fieldErrors: { role: expect.any(String) } })
    expect(await updateImage(manager, slug, first.id, { alt: ALT, caption: null, role: 'main', colourId: null })).toEqual({ ok: true, message: 'Photograph saved.' })
    expect((await order())[0]).toEqual([first.id, 'main'])
    expect(await as('manager', () => removeImageAction(null, form({ product: slug, imageId: String(third.id) })))).toEqual({ ok: true, message: 'Photograph removed.' })
    expect(cache.tags).toContainEqual(['catalog', { expire: 0 }])
  })
})

function readdirCount(dir: string): number {
  const output = execFileSync('sh', ['-c', `find "${dir}" -type f | wc -l`]).toString().trim()
  return Number(output)
}

async function stockUp(slug: string, size: string, quantity: number) {
  const v = (await getOfficeProduct(slug))!.variants.find((x) => x.size === size)!
  const result = await adjustStock(await actor('assistant'), { variantId: v.id, reason: 'received', quantity, expected: null, note: 'Delivery' })
  expect(result.ok).toBe(true)
  return v.id
}

/* ───────────────────────── Publishing ───────────────────────── */

describe('publishing', () => {
  it('needs a main photograph, then the product opens in the shop without a rebuild', async () => {
    const manager = await actor('manager')
    const slug = await newDraft('the-publish-test')
    expect(await setProductStatus(manager, slug, 'active')).toEqual({ ok: false, message: 'The Publish Test cannot be published yet. Please add its main photograph.' })
    await addImage(manager, slug, await photograph(1200), { alt: ALT, caption: null, role: 'main', colourId: null })
    expect((await getOfficeProduct(slug))!.publishProblems).toEqual([])

    // A customer waiting for a size of a draft (asked before it was withdrawn) hears nothing until it is published.
    const small = (await getOfficeProduct(slug))!.variants.find((v) => v.size === 'S')!
    await db.insert(notifyRequests).values({ variantId: small.id, contact: 'waiting.for.draft@example.in' })
    await stockUp(slug, 'S', 1)
    expect(await db.select().from(outbox).where(and(eq(outbox.recipient, 'waiting.for.draft@example.in'), eq(outbox.template, 'back-in-stock')))).toHaveLength(0)

    const { proxy } = await import('@/proxy')
    const visit = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`))
    expect((await visit(`/products/${slug}`)).headers.get('x-middleware-rewrite')).toContain('/_not-found')

    const published = await as('manager', () => setStatusAction(null, form({ product: slug, status: 'active' })))
    expect(published).toEqual({ ok: true, notified: 1, message: 'The Publish Test published. 1 message has been queued for a customer to say it is in stock.' })
    expect(cache.tags).toEqual([['catalog', { expire: 0 }]])
    expect(await db.select().from(outbox).where(and(eq(outbox.recipient, 'waiting.for.draft@example.in'), eq(outbox.template, 'back-in-stock')))).toHaveLength(1)
    expect(await readProductSlugs()).toContain(slug)
    expect(await getProduct(slug)).toMatchObject({ slug, price: 1_099_00 })
    // The proxy's list of product pages picks it up: a second later at most, the page opens.
    await new Promise((resolve) => setTimeout(resolve, 1_100))
    const opened = await visit(`/products/${slug}`)
    expect(opened.headers.get('x-middleware-rewrite')).toBeNull()
    expect(opened.headers.get('x-middleware-next')).toBe('1')
    // An address that never existed is still a 404.
    expect((await visit('/products/no-such-shirt')).headers.get('x-middleware-rewrite')).toContain('/_not-found')

    // Archived: out of the shop, kept in the office.
    expect(await setProductStatus(manager, slug, 'archived')).toMatchObject({ ok: true, message: 'The Publish Test archived. It is no longer visible to customers.' })
    expect(await readProductSlugs()).not.toContain(slug)
    expect(await getOfficeProduct(slug)).toMatchObject({ status: 'archived', everPublished: true })
    const audit = await db.select({ action: staffActions.action }).from(staffActions).where(eq(staffActions.entityId, slug)).orderBy(asc(staffActions.id))
    expect(audit.map((a) => a.action)).toEqual(['product.created', 'product.image_added', 'product.published', 'product.archived'])
  })
})

/* ───────────────────────── Stock ───────────────────────── */

describe('stock adjustments', () => {
  it('writes each adjustment to the stock ledger with who, why and the note, and to the audit log', async () => {
    const neha = await actor('assistant')
    const m = await variantOf('the-denim-shirt', 'Indigo', 'M')
    const result = await as('assistant', () => adjustStockAction(null, form({ variantId: String(m.id), reason: 'received', quantity: '3', note: 'Delivery note 4471' })))
    expect(result).toEqual({ ok: true, stock: m.stock + 3, notified: 0, message: `Stock updated. The Denim Shirt in Indigo, size M, now has ${m.stock + 3} in stock.` })
    expect(cache.tags).toEqual([['stock', 'max']])
    expect(cache.refreshed).toBe(1)
    const [movement] = await db.select().from(stockMovements).where(eq(stockMovements.variantId, m.id)).orderBy(desc(stockMovements.id)).limit(1)
    expect(movement).toMatchObject({ delta: 3, stockAfter: m.stock + 3, reason: 'received', staffId: neha.id, note: 'Delivery note 4471', orderId: null })
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.action, 'stock.adjusted'), eq(staffActions.entityId, String(m.id)))).orderBy(desc(staffActions.id))
    expect(entry!.detail).toMatchObject({ reason: 'received', delta: 3, from: m.stock, to: m.stock + 3, note: 'Delivery note 4471' })

    // Damaged or lost takes pieces away; a count sets the number on the shelf.
    expect(await adjustStock(neha, { variantId: m.id, reason: 'damaged', quantity: 1, expected: null, note: 'Torn seam' })).toMatchObject({ ok: true, stock: m.stock + 2 })
    expect(await adjustStock(neha, { variantId: m.id, reason: 'count', quantity: 2, expected: m.stock + 2, note: null })).toMatchObject({ ok: true, stock: 2 })
    const history = await getStockVariant(m.id)
    expect(history!.movements.slice(0, 3).map((x) => [x.reason, x.delta, x.stockAfter, x.staff])).toEqual([
      ['correction', -m.stock, 2, 'Neha Kulkarni'],
      ['damaged', -1, m.stock + 2, 'Neha Kulkarni'],
      ['received', 3, m.stock + 3, 'Neha Kulkarni'],
    ])
    // The ledger adds up to the stock.
    const all = await db.select({ delta: stockMovements.delta }).from(stockMovements).where(eq(stockMovements.variantId, m.id))
    expect(all.reduce((sum, x) => sum + x.delta, 0)).toBe(2)
  })

  it('counts the shelf: pieces sold and still to be packed are on it, and are not put back on sale', async () => {
    const neha = await actor('assistant')
    const [size] = await db
      .select({ id: variants.id, stock: variants.stock })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.slug, 'the-linen-shirt'), sql`${variants.stock} >= 4`))
      .orderBy(asc(variants.id))
      .limit(1)
    const start = size!.stock
    const buy = async (quantity: number) => {
      const placed = await asBrowser(newBrowser(), async () => {
        const added = await addToBag(size!.id, quantity)
        if (!added.ok) throw new Error(added.message)
        return placeOrder(checkoutDetails())
      })
      if (!placed.ok) throw new Error(placed.message)
      return placed.orderNumber
    }
    // One order confirmed, one waiting for its payment: three pieces sold, all still on the shelf.
    const confirmed = await buy(2)
    await db.update(orders).set({ status: 'confirmed', paymentStatus: 'paid', paymentDueBy: null }).where(eq(orders.number, confirmed))
    const unpaid = await buy(1)
    const shown = await getStockVariant(size!.id)
    expect(shown).toMatchObject({ stock: start - 3, toPack: { quantity: 3, orders: [confirmed, unpaid] } })
    expect((await listStock({ product: 'the-linen-shirt' })).rows.find((r) => r.variantId === size!.id)!.toPack).toEqual({ quantity: 3, orders: [confirmed, unpaid] })

    // Nothing is missing: the shelf holds the stock and the three sold pieces, and the count changes nothing.
    const count = (quantity: number, expected: number, toPack: number) => adjustStock(neha, { variantId: size!.id, reason: 'count', quantity, expected, toPack, note: null })
    expect(await count(start, start - 3, 3)).toMatchObject({ ok: false, fieldErrors: { quantity: `The stock is already ${start - 3}: ${start} counted, less 3 sold and not yet packed.` } })
    // Two more than expected on the shelf: two more for sale, not five.
    expect(await count(start + 2, start - 3, 3)).toMatchObject({ ok: true, stock: start - 1 })
    // Fewer than are sold: nothing is for sale, and staff are told that an order cannot be packed.
    expect(await count(1, start - 1, 3)).toMatchObject({ ok: true, stock: 0, message: expect.stringContaining('2 of the items sold and not yet packed were not counted. Please check orders ') })

    // Packed while the count was being typed: the shelf changed, so it is counted again.
    await db.update(orders).set({ status: 'packed' }).where(eq(orders.number, confirmed))
    expect(await count(6, 0, 3)).toMatchObject({ ok: false, message: 'Orders were packed before your count was saved. Please count again.' })
    expect(await count(6, 0, 1)).toMatchObject({ ok: true, stock: 5 })
    await db.update(orders).set({ status: 'cancelled' }).where(eq(orders.number, unpaid))
  })

  it('refuses taking more than there is, a count when the stock moved meanwhile, and a change of nothing', async () => {
    const neha = await actor('assistant')
    const s = await variantOf('the-pinstripe-shirt', 'Navy pinstripe', 'XL')
    const ledger = async () => (await db.select().from(stockMovements).where(eq(stockMovements.variantId, s.id))).length
    const before = await ledger()
    expect(await adjustStock(neha, { variantId: s.id, reason: 'damaged', quantity: s.stock + 1, expected: null, note: null })).toMatchObject({
      ok: false,
      fieldErrors: { quantity: `Only ${s.stock} in stock. Enter ${s.stock === 1 ? '1' : `${s.stock} or fewer`}.` },
    })
    expect(await adjustStock(neha, { variantId: s.id, reason: 'count', quantity: 5, expected: s.stock + 4, note: null })).toMatchObject({
      ok: false,
      fieldErrors: { quantity: `The stock is now ${s.stock}. Enter the new quantity counted.` },
    })
    expect(await adjustStock(neha, { variantId: s.id, reason: 'count', quantity: s.stock, expected: s.stock, note: null })).toMatchObject({ ok: false, fieldErrors: { quantity: `The stock is already ${s.stock}.` } })
    expect(await ledger()).toBe(before)
    expect(stockAdjustSchema.safeParse({ variantId: '1', reason: 'received', quantity: '0' }).error!.issues[0]!.message).toBe('Enter a quantity of 1 or more.')
    expect(stockAdjustSchema.safeParse({ variantId: '1', reason: 'received', quantity: '-2' }).error!.issues[0]!.message).toBe('Enter a whole number, for example 3.')
    expect(stockAdjustSchema.safeParse({ variantId: '1', reason: 'sold', quantity: '2' }).error!.issues[0]!.message).toBe('Choose a reason.')
  })

  it('tells the customers waiting with Notify me, once, when a sold-out size comes back', async () => {
    // The Striped Oxford in green stripe sells out in L: the last pieces are counted off the shelf.
    // (The seeded sold-out size, the Oxford Shirt in white in 3XL, stays sold out for the list below.)
    const counted = await variantOf('the-striped-oxford', 'Green stripe', 'L')
    expect(await adjustStock(await actor('assistant'), { variantId: counted.id, reason: 'count', quantity: 0, expected: counted.stock, note: null })).toMatchObject({ ok: true, stock: 0 })
    const l = await variantOf('the-striped-oxford', 'Green stripe', 'L')
    expect(l.stock).toBe(0)
    await db.insert(notifyRequests).values([
      { variantId: l.id, contact: 'meera.iyer@example.in' },
      { variantId: l.id, contact: '+919820041873' },
    ])
    expect((await listStock({ state: 'waiting' })).rows.map((r) => r.variantId)).toContain(l.id)
    expect((await listStock({ state: 'sold_out' })).rows.map((r) => r.variantId)).toContain(l.id)
    const counts = await stockCounts()
    expect(counts.waiting).toBeGreaterThanOrEqual(1)

    const result = await as('assistant', () => adjustStockAction(null, form({ variantId: String(l.id), reason: 'received', quantity: '2', note: '' })))
    expect(result).toEqual({
      ok: true,
      stock: 2,
      notified: 2,
      message: 'Stock updated. The Striped Oxford in Green stripe, size L, now has 2 in stock. 2 messages have been queued for customers.',
    })
    const messages = await db.select().from(outbox).where(and(eq(outbox.template, 'back-in-stock'), inArray(outbox.recipient, ['meera.iyer@example.in', '+919820041873']))).orderBy(asc(outbox.channel))
    expect(messages.map((m) => [m.channel, m.recipient, m.subject])).toEqual([
      ['sms', '+919820041873', null],
      ['email', 'meera.iyer@example.in', 'The Striped Oxford in Green stripe, size L, is back in stock'],
    ])
    expect(messages[0]!.body).toBe(
      'The Striped Oxford in Green stripe, size L, is back in stock at Stitchford. You can now order it at http://localhost:3000/products/the-striped-oxford?colour=green-stripe',
    )
    expect(await db.select().from(notifyRequests).where(and(eq(notifyRequests.variantId, l.id), isNull(notifyRequests.notifiedAt)))).toHaveLength(0)
    expect((await listStock({ state: 'waiting' })).rows.map((r) => r.variantId)).not.toContain(l.id)

    // More stock later sends nothing more; neither does calling the sender again.
    expect(await as('assistant', () => adjustStockAction(null, form({ variantId: String(l.id), reason: 'received', quantity: '1' })))).toMatchObject({ ok: true, notified: 0 })
    expect(await db.transaction((tx) => notifyBackInStock(tx, [l.id]))).toBe(0)
    expect(await db.select().from(outbox).where(and(eq(outbox.template, 'back-in-stock'), eq(outbox.recipient, 'meera.iyer@example.in')))).toHaveLength(1)
  })

  it('answers requests left waiting on a size in stock (an unpaid order’s pieces put back) at its next adjustment', async () => {
    const neha = await actor('assistant')
    const m = await variantOf('the-pinstripe-shirt', 'Navy pinstripe', 'M')
    expect(m.stock).toBeGreaterThan(1)
    await db.insert(notifyRequests).values({ variantId: m.id, contact: 'kabir.mehta@example.in' })
    expect((await listStock({ state: 'waiting' })).rows.map((r) => r.variantId)).toContain(m.id)

    // Taking pieces away while some stay tells the customer too: it can be bought.
    expect(await adjustStock(neha, { variantId: m.id, reason: 'damaged', quantity: 1, expected: null, note: 'Pulled thread' })).toMatchObject({
      ok: true,
      stock: m.stock - 1,
      notified: 1,
      message: `Stock updated. The Pinstripe Shirt in Navy pinstripe, size M, now has ${m.stock - 1} in stock. 1 message has been queued for a customer.`,
    })
    const sent = await db.select().from(outbox).where(and(eq(outbox.template, 'back-in-stock'), eq(outbox.recipient, 'kabir.mehta@example.in')))
    expect(sent.map((x) => x.subject)).toEqual(['The Pinstripe Shirt in Navy pinstripe, size M, is back in stock'])
    expect((await listStock({ state: 'waiting' })).rows.map((r) => r.variantId)).not.toContain(m.id)

    // A request waiting on a size counted down to none stays waiting.
    await db.insert(notifyRequests).values({ variantId: m.id, contact: 'tara.sethi@example.in' })
    expect(await adjustStock(neha, { variantId: m.id, reason: 'count', quantity: 0, expected: m.stock - 1, note: null })).toMatchObject({ ok: true, stock: 0, notified: 0 })
    const [waiting] = await db.select().from(notifyRequests).where(eq(notifyRequests.contact, 'tara.sethi@example.in'))
    expect(waiting!.notifiedAt).toBeNull()
  })

  it('sends one message to a customer who asked twice for the same size', async () => {
    const owner = await actor('owner')
    const xs = await variantOf('the-poplin-shirt', 'White', 'S')
    const before = xs.stock
    // Two taps at once can leave two requests: the shop checks for one before it saves another.
    await db.insert(notifyRequests).values([
      { variantId: xs.id, contact: 'ira.bose@example.in' },
      { variantId: xs.id, contact: 'ira.bose@example.in' },
    ])
    expect(await adjustStock(owner, { variantId: xs.id, reason: 'received', quantity: 1, expected: null, note: null })).toMatchObject({ ok: true, notified: 1 })
    expect(await db.select().from(outbox).where(and(eq(outbox.template, 'back-in-stock'), eq(outbox.recipient, 'ira.bose@example.in')))).toHaveLength(1)
    expect(await db.select().from(notifyRequests).where(and(eq(notifyRequests.contact, 'ira.bose@example.in'), isNull(notifyRequests.notifiedAt)))).toHaveLength(0)
    await adjustStock(owner, { variantId: xs.id, reason: 'count', quantity: before, expected: before + 1, note: null })
  })

  it('tells the customers waiting when an unpaid order’s pieces go back as its time to pay runs out', async () => {
    // The last piece of a size, in a product the other tests leave alone.
    const [size] = await db
      .select({ id: variants.id, stock: variants.stock, slug: products.slug, size: variants.size })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.status, 'active'), eq(variants.stock, 1), notInArray(products.slug, ['the-poplin-shirt', 'the-pinstripe-shirt', 'the-oxford-shirt', 'the-striped-oxford'])))
      .orderBy(asc(variants.id))
      .limit(1)
    expect(size).toBeDefined()
    const shopper = newBrowser()
    const placed = await asBrowser(shopper, async () => {
      const added = await addToBag(size!.id, 1)
      if (!added.ok) throw new Error(added.message)
      return placeOrder(checkoutDetails())
    })
    if (!placed.ok) throw new Error(placed.message)
    expect((await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, size!.id)))[0]!.stock).toBe(0)
    // Sold out while the order waits for payment: a customer asks to be told.
    await db.insert(notifyRequests).values({ variantId: size!.id, contact: 'dev.anand@example.in' })

    await db.update(orders).set({ paymentDueBy: sql`now() - interval '1 minute'` }).where(eq(orders.number, placed.orderNumber))
    expect(await expireStaleOrders()).toBeGreaterThanOrEqual(1)
    expect((await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, size!.id)))[0]!.stock).toBe(1)
    const sent = await db.select().from(outbox).where(and(eq(outbox.template, 'back-in-stock'), eq(outbox.recipient, 'dev.anand@example.in')))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toContain(`/products/${size!.slug}`)
    const [request] = await db.select().from(notifyRequests).where(eq(notifyRequests.contact, 'dev.anand@example.in'))
    expect(request!.notifiedAt).not.toBeNull()
    // Once only.
    await expireStaleOrders()
    expect(await db.select().from(outbox).where(and(eq(outbox.template, 'back-in-stock'), eq(outbox.recipient, 'dev.anand@example.in')))).toHaveLength(1)
  })

  /** A size in stock of a product, with what a bag and an order need of it. */
  async function sizeInStock(slug: string) {
    const [size] = await db
      .select({ id: variants.id, productId: products.id, stock: variants.stock, name: products.name, price: products.price })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.slug, slug), sql`${variants.stock} >= 2`))
      .orderBy(asc(variants.id))
      .limit(1)
    return size!
  }
  const stockNow = async (id: number) => (await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, id)))[0]!.stock

  it.each(['archived', 'draft'] as const)('takes a product made %s out of every bag and wishlist, as a hidden one: kept apart, never counted, priced or ordered', async (status) => {
    const owner = await actor('owner')
    const [linen, oxford] = [await sizeInStock('the-linen-shirt'), await sizeInStock('the-oxford-shirt')]
    await asBrowser(newBrowser(), async () => {
      for (const { id } of [linen, oxford]) expect(await addToBag(id)).toMatchObject({ ok: true })
      for (const { productId } of [linen, oxford]) expect(await addToWishlist(productId)).toBe(true)
      expect((await getCart()).discount).toMatchObject({ label: 'Any 2 shirts for ₹1,799' })
      expect(await setProductStatus(owner, 'the-linen-shirt', status)).toMatchObject({ ok: true })
      try {
        const cart = await getCart()
        expect(cart.lines.map((l) => l.name)).toEqual(['The Oxford Shirt'])
        expect(cart.unavailable.map((l) => l.name)).toEqual(['The Linen Shirt'])
        // One shirt: no offer for two, and its own price.
        expect(cart).toMatchObject({ discount: null, totals: { itemCount: 1, subtotal: oxford.price, total: oxford.price } })
        expect(await getBagCount()).toBe(1)
        // Refused, with the bag as it is.
        expect(await setLineQuantity(cart.unavailable[0]!.id, 2)).toEqual({ ok: false, message: 'This item is no longer available.', cart })

        const wishlist = await getWishlistView()
        expect(wishlist.pieces.map((p) => p.name)).toEqual(['The Oxford Shirt'])
        expect(wishlist.unavailable.map((p) => p.title)).toEqual(['The Linen Shirt in White'])
        expect((await getWishlist()).map((w) => w.productId)).toEqual([oxford.productId])

        // Alone in the bag, it is not ordered: nothing is reserved or charged.
        await removeLine(cart.lines[0]!.id)
        expect(await placeOrder(checkoutDetails())).toMatchObject({ ok: false, unavailable: { names: [], total: null } })
        expect(await stockNow(linen.id)).toBe(linen.stock)
      } finally {
        expect(await setProductStatus(owner, 'the-linen-shirt', 'active')).toMatchObject({ ok: true })
      }
      // Back on the shop, it is an ordinary line and an ordinary entry again.
      expect((await getCart()).lines.map((l) => l.name)).toEqual(['The Linen Shirt'])
      expect((await getWishlistView()).pieces.map((p) => p.name).sort()).toEqual(['The Linen Shirt', 'The Oxford Shirt'])
    })
  })

  it('does not sell a product archived in the very moment its order is placed', async () => {
    const owner = await actor('owner')
    const linen = await sizeInStock('the-linen-shirt')
    const shopper = newBrowser()
    const cartId = await asBrowser(shopper, async () => {
      const added = await addToBag(linen.id)
      if (!added.ok) throw new Error(added.message)
      return added.cart.id!
    })
    // The bag's row is held, so the order has read the bag and waits there while the product leaves the shop.
    let letGo = () => {}
    const holding = db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from carts where id = ${cartId} for update`)
      await new Promise<void>((resolve) => (letGo = resolve))
    })
    const placing = asBrowser(shopper, () => placeOrder(checkoutDetails()))
    await vi.waitFor(async () => expect((await db.execute(sql`select 1 from pg_locks where not granted`)).length).toBeGreaterThan(0), { timeout: 5000 })
    expect(await setProductStatus(owner, 'the-linen-shirt', 'archived')).toMatchObject({ ok: true })
    letGo()
    await holding
    try {
      expect(await placing).toEqual({ ok: false, message: 'The Linen Shirt in White is no longer available. Please remove it from your bag.' })
      expect(await stockNow(linen.id)).toBe(linen.stock)
    } finally {
      expect(await setProductStatus(owner, 'the-linen-shirt', 'active')).toMatchObject({ ok: true })
    }
  })

  it('lists sizes by state, product and search, and pages them', async () => {
    const all = await listStock({})
    expect(all.total).toBeGreaterThan(50)
    expect(all.rows).toHaveLength(50)
    const oxford = await listStock({ product: 'the-oxford-shirt' })
    expect(oxford.total).toBe(24)
    expect(new Set(oxford.rows.map((r) => r.colourName))).toEqual(new Set(['White', 'Sky', 'Pink', 'Sage']))
    expect((await listStock({ q: 'OX-101-01-M' })).rows.map((r) => r.sku)).toEqual(['OX-101-01-M'])
    const low = await listStock({ state: 'low' })
    expect(low.rows.every((r) => r.stock >= 1 && r.stock <= 3)).toBe(true)
    const byStock = await listStock({ sort: { key: 'stock', dir: 'desc' } })
    expect(byStock.rows[0]!.stock).toBeGreaterThanOrEqual(byStock.rows[1]!.stock)
  })
})

/* ───────────────────────── The list ───────────────────────── */

describe('the products list', () => {
  it('filters by side, status, stock and search (name, style code or SKU)', async () => {
    expect((await listOfficeProducts({ q: 'oxford shirt' })).rows.map((r) => r.slug)).toEqual(['the-oxford-shirt'])
    expect((await listOfficeProducts({ q: 'OX-101' })).rows.map((r) => r.slug)).toEqual(['the-oxford-shirt'])
    expect((await listOfficeProducts({ q: 'LN-202-02-XL' })).rows.map((r) => r.slug)).toEqual(['the-band-collar-linen'])
    const drafts = await listOfficeProducts({ status: 'draft' })
    expect(drafts.rows.every((r) => r.status === 'draft')).toBe(true)
    expect(drafts.rows.map((r) => r.slug)).toContain('the-resort-shirt')
    const men = await listOfficeProducts({ side: 'men' })
    expect(men.rows.every((r) => r.side === 'men')).toBe(true)
    const oxford = (await listOfficeProducts({ q: 'the-oxford-shirt' })).rows[0]!
    expect(oxford).toMatchObject({ category: 'Oxford shirts', sizes: 24, image: expect.objectContaining({ src: expect.stringMatching(/^\//) }) })
    expect(oxford.soldOutSizes).toBeGreaterThan(0)
    const byPrice = await listOfficeProducts({ status: 'active', sort: { key: 'price', dir: 'desc' } })
    expect(byPrice.rows[0]!.price).toBeGreaterThanOrEqual(byPrice.rows[1]!.price)
  })

  it('counts what each filter finds, for the pages and "11 products"', async () => {
    for (const filter of [{}, { stock: 'sold_out' as const }, { stock: 'low' as const }, { q: 'LN-202-02-XL' }, { q: 'oxford' }]) {
      const { rows, total } = await listOfficeProducts(filter)
      expect({ filter, total }).toEqual({ filter, total: rows.length })
    }
    const soldOut = await listOfficeProducts({ stock: 'sold_out' })
    expect(soldOut.rows.length).toBeGreaterThan(0)
    expect(soldOut.rows.every((r) => r.soldOutSizes > 0)).toBe(true)
  })
})

describe('Notify me requests on a product’s page', () => {
  it('counts the requests waiting for each size, whatever their ids', async () => {
    const xs = await variantOf('the-oxford-shirt', 'White', 'S')
    await db.delete(notifyRequests).where(eq(notifyRequests.variantId, xs.id))
    // Ids far from the size's own, so a count that compared the wrong columns would find none.
    await db.insert(notifyRequests).values([
      { variantId: xs.id, contact: 'first.waiting@example.in' },
      { variantId: xs.id, contact: 'second.waiting@example.in' },
      { variantId: xs.id, contact: 'told.already@example.in', notifiedAt: new Date() },
    ])
    const product = await getOfficeProduct('the-oxford-shirt')
    expect(product!.variants.find((v) => v.id === xs.id)!.waiting).toBe(2)
    expect(product!.variants.filter((v) => v.id !== xs.id).every((v) => v.waiting === 0)).toBe(true)
    await db.delete(notifyRequests).where(eq(notifyRequests.variantId, xs.id))
  })
})
