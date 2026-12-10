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
  removeImageAction,
  setStatusAction,
  updateDetailsAction,
  updatePriceAction,
} from '@/app/actions/admin/products'
import { adjustStockAction } from '@/app/actions/admin/stock'
import { detailsFromForm, imageDetailsSchema, parseRupees, priceSchema, productDetailsSchema, stockAdjustSchema } from '@/lib/admin-products'
import { signInStaff } from '@/server/admin/auth'
import { addImage, processPhotograph, removeImage, updateImage } from '@/server/admin/images'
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
import { addToBag } from '@/server/cart'
import { getProduct, listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, notifyRequests, orders, outbox, productColours, productImages, products, rateLimitHits, staff, staffActions, stockMovements, variants } from '@/server/db/schema'
import { expireStaleOrders, placeOrder } from '@/server/orders'
import { readProductSlugs } from '@/server/product-paths'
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
}))

const PASSWORD = 'monocuff-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com', assistant: 'neha@monocuff.com' }
const uploads = mkdtempSync(join(tmpdir(), 'monocuff-uploads-'))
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

async function categoryId(side: 'women' | 'men' | 'unisex', slug: string) {
  const [row] = await db.select({ id: categories.id }).from(categories).where(and(eq(categories.side, side), eq(categories.slug, slug)))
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

/** The details form's fields for a women's coat, with any changes. */
async function detailsFields(changes: Record<string, string> = {}): Promise<Record<string, string>> {
  return {
    name: 'The Atelier Cape',
    fabricLine: 'in boiled wool',
    side: 'women',
    categoryId: String(await categoryId('women', 'coats-jackets')),
    fabricId: '',
    summary: 'A short cape in boiled wool that fastens with two horn toggles at the throat.',
    description: 'A short cape in boiled wool.\n\nIt fastens with two horn toggles.',
    features: 'Two horn toggles\nSlits for the arms',
    composition: '100% boiled wool',
    'care.dry-clean': 'on',
    'careLabel.dry-clean': 'Dry clean only',
    countryOfOrigin: 'Portugal',
    styleCode: '0777-01',
    sizeSystem: 'women-letter',
    hsn: '6202',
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

const ALT = 'A woman in the Atelier Cape, seen full length from the front against a pale wall'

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

async function newDraft(slug: string, sizes = 'XS, S, M', styleCode = '0777-01') {
  const result = await as('manager', async () =>
    createProductAction(null, form({ ...(await detailsFields({ name: nameFor(slug), styleCode })), slug, price: '42,000', salePrice: '', colourName: 'Ink', colourHex: '#22273a', sizes })),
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
    expect(priceSchema.safeParse({ price: '', salePrice: '' }).error!.issues[0]).toMatchObject({ path: ['price'], message: 'Enter the price, for example 68,500.' })
    expect(priceSchema.safeParse({ price: '6,00,00,000' }).error!.issues[0]!.message).toBe('Enter an amount of ₹50,00,000 or less.')
  })

  it('saves a price and a sale price, records both, and expires the shop’s catalogue so it shows them at once', async () => {
    const before = await productRow('the-check-overcoat')
    expect(before).toMatchObject({ price: 54_000_00, compareAtPrice: null })
    const result = await as('manager', () => updatePriceAction(null, form({ product: 'the-check-overcoat', price: '56,000', salePrice: '44,800' })))
    expect(result).toEqual({ ok: true, message: 'The Check Overcoat now costs ₹44,800, reduced from ₹56,000.' })
    // What customers pay is products.price; the full price waits in compare_at_price while it is on sale.
    expect(await productRow('the-check-overcoat')).toMatchObject({ price: 44_800_00, compareAtPrice: 56_000_00 })
    expect(cache.tags).toEqual([['catalog', { expire: 0 }]])
    expect(cache.refreshed).toBe(1)
    // The shop reads it: the product page's price and the Sale collection.
    expect(await getProduct('the-check-overcoat')).toMatchObject({ price: 44_800_00, compareAtPrice: 56_000_00 })
    expect((await listProducts({ side: 'women', onSale: true })).map((p) => p.slug)).toContain('the-check-overcoat')
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.entityId, 'the-check-overcoat'), eq(staffActions.action, 'product.price_changed'))).orderBy(desc(staffActions.id))
    expect(entry!.detail).toMatchObject({ from: { price: 54_000_00, salePrice: null }, to: { price: 56_000_00, salePrice: 44_800_00 } })

    // Ending the sale takes it out of Sale.
    expect(await as('owner', () => updatePriceAction(null, form({ product: 'the-check-overcoat', price: '54000', salePrice: '' })))).toMatchObject({ ok: true })
    expect(await productRow('the-check-overcoat')).toMatchObject({ price: 54_000_00, compareAtPrice: null })
    expect((await listProducts({ side: 'women', onSale: true })).map((p) => p.slug)).not.toContain('the-check-overcoat')
  })

  it('refuses a sale price at or above the price beside the field, and changes nothing', async () => {
    const result = await as('manager', () => updatePriceAction(null, form({ product: 'the-check-overcoat', price: '54,000', salePrice: '60,000' })))
    expect(result).toEqual({ ok: false, message: 'Please check the price.', fieldErrors: { salePrice: 'The sale price must be lower than the price.' } })
    expect(await productRow('the-check-overcoat')).toMatchObject({ price: 54_000_00, compareAtPrice: null })
    expect(cache.tags).toEqual([])
  })

  it('refuses the same in the server function, whoever calls it, and an amount that is not whole rupees', async () => {
    const arjun = await actor('manager')
    expect(await updateProductPrice(arjun, 'the-check-overcoat', { price: 54_000_00, salePrice: 54_000_00 })).toMatchObject({
      ok: false,
      fieldErrors: { salePrice: 'The sale price must be lower than the price.' },
    })
    expect(await updateProductPrice(arjun, 'the-check-overcoat', { price: 54_000_50, salePrice: null })).toMatchObject({ ok: false, fieldErrors: { price: expect.any(String) } })
    expect(await productRow('the-check-overcoat')).toMatchObject({ price: 54_000_00, compareAtPrice: null })
  })

  it('tells the shop’s proxy to read its product addresses again, so an archived product is gone at once', async () => {
    const before = catalogueChangedAt()
    await new Promise((resolve) => setTimeout(resolve, 2))
    expect(await as('manager', () => updatePriceAction(null, form({ product: 'the-check-overcoat', price: '54,000', salePrice: '' })))).toMatchObject({ ok: true })
    expect(catalogueChangedAt()).toBeGreaterThan(before)
  })
})

/* ───────────────────────── Permissions ───────────────────────── */

describe('who may change products', () => {
  it('lets an assistant adjust stock but not change prices, words, colours, sizes, photographs or status', async () => {
    const neha = await actor('assistant')
    const refusal = { ok: false, message: 'Only managers and owners can do this.' }
    const details = productDetailsSchema.parse(detailsFromForm(form(await detailsFields())))
    expect(await updateProductPrice(neha, 'the-ink-coat', { price: 1_00, salePrice: null })).toEqual(refusal)
    expect(await updateProductDetails(neha, 'the-ink-coat', details)).toEqual(refusal)
    expect(await setProductStatus(neha, 'the-ink-coat', 'archived')).toEqual(refusal)
    expect(await addColour(neha, 'the-ink-coat', { name: 'Red', hex: '#AA0000' })).toEqual(refusal)
    expect(await addSize(neha, 'the-ink-coat', 'XXL')).toEqual(refusal)
    expect(await updateSku(neha, 'the-ink-coat', (await variantOf('the-ink-coat', 'Ink', 'M')).id, 'X-1')).toEqual(refusal)
    expect(await addImage(neha, 'the-ink-coat', await photograph(1200), { alt: ALT, caption: null, role: 'gallery', colourId: null })).toEqual(refusal)
    expect(
      await createProduct(neha, { details, slug: 'the-assistants-coat', prices: { price: 1_000_00, salePrice: null }, colour: { name: 'Ink', hex: '#22273A' }, sizes: ['M'] }),
    ).toEqual(refusal)
    // The actions say the same, and nothing in the shop is expired.
    expect(await as('assistant', () => updatePriceAction(null, form({ product: 'the-ink-coat', price: '1' })))).toEqual(refusal)
    expect(await as('assistant', () => setStatusAction(null, form({ product: 'the-ink-coat', status: 'archived' })))).toEqual(refusal)
    expect(await as('assistant', async () => createProductAction(null, form({ ...(await detailsFields()), slug: 'x', price: '1', colourName: 'Ink', colourHex: '#22273A', sizes: 'M' })))).toEqual(
      refusal,
    )
    expect(cache.tags).toEqual([])
    expect(await productRow('the-ink-coat')).toMatchObject({ price: 68_500_00, status: 'active' })

    const m = await variantOf('the-ink-coat', 'Ink', 'M')
    expect(await as('assistant', () => adjustStockAction(null, form({ variantId: String(m.id), reason: 'received', quantity: '1', note: '' })))).toMatchObject({ ok: true, stock: m.stock + 1 })
  })

  it('refuses a signed-out browser', async () => {
    expect(await asBrowser(newBrowser(), () => updatePriceAction(null, form({ product: 'the-ink-coat', price: '1' })))).toEqual({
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
      createProductAction(null, form({ ...(await detailsFields()), slug: 'the-atelier-cape', price: '38,500', salePrice: '', colourName: 'Ink', colourHex: '#22273a', sizes: 'XS, S, M, L' })),
    )
    expect(result).toEqual({ ok: true, slug: 'the-atelier-cape', message: 'The Atelier Cape is saved as a draft. Add photographs and stock, then publish it.' })
    const product = await getOfficeProduct('the-atelier-cape')
    expect(product).toMatchObject({ status: 'draft', price: 38_500_00, salePrice: null, sizes: ['XS', 'S', 'M', 'L'], stockTotal: 0, everPublished: false })
    expect(product!.colours).toEqual([expect.objectContaining({ name: 'Ink', hex: '#22273A' })])
    expect(product!.variants.map((v) => [v.sku, v.stock])).toEqual([
      ['0777-01-01-XS', 0],
      ['0777-01-01-S', 0],
      ['0777-01-01-M', 0],
      ['0777-01-01-L', 0],
    ])
    expect(product!.details).toMatchObject({
      description: ['A short cape in boiled wool.', 'It fastens with two horn toggles.'],
      features: ['Two horn toggles', 'Slits for the arms'],
      care: [{ symbol: 'dry-clean', label: 'Dry clean only' }],
    })
    expect(product!.publishProblems).toEqual(['Add a main photograph.', 'Put at least one size in stock.'])
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.action, 'product.created'), eq(staffActions.entityId, 'the-atelier-cape')))
    expect(entry).toBeTruthy()
    // A draft is not in the shop.
    expect(await getProduct('the-atelier-cape')).toBeNull()
    expect(await readProductSlugs()).not.toContain('the-atelier-cape')
  })

  it('puts each problem beside its field', async () => {
    const result = await as('manager', async () =>
      createProductAction(
        null,
        form({
          ...(await detailsFields({ name: '', categoryId: String(await categoryId('men', 'shirts')), hsn: '62', 'measurements.0.label': 'Chest' })),
          slug: 'new',
          price: '38,500',
          salePrice: '40,000',
          colourName: '',
          colourHex: 'ink',
          sizes: 'S, S',
        }),
      ),
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors).toMatchObject({
      name: 'Enter the product’s name, for example The Ink Coat.',
      hsn: 'Enter the 4, 6 or 8-figure HSN code, for example 6202.',
      'measurements.0.point': 'Use the letter on the drawing, A to Z.',
      slug: 'This address is used by the office. Choose another, for example the product’s name.',
      salePrice: 'The sale price must be lower than the price.',
      colourName: 'Enter the colour’s name, for example Ink.',
      colourHex: 'Choose the colour, or type it as # and six figures, for example #22273A.',
      sizes: 'Enter each size once.',
    })
    // A category on the other side is caught by the server, once the form itself is right.
    const sideMismatch = await as('manager', async () =>
      createProductAction(null, form({ ...(await detailsFields({ categoryId: String(await categoryId('men', 'shirts')) })), slug: 'the-mismatched-cape', price: '1,000', colourName: 'Ink', colourHex: '#22273A', sizes: 'M' })),
    )
    expect(sideMismatch).toMatchObject({ ok: false, fieldErrors: { categoryId: 'Choose a category on the same side as the product.' } })
    const taken = await as('manager', async () =>
      createProductAction(null, form({ ...(await detailsFields()), slug: 'the-ink-coat', price: '1,000', colourName: 'Ink', colourHex: '#22273A', sizes: 'M' })),
    )
    expect(taken).toMatchObject({ ok: false, fieldErrors: { slug: expect.stringContaining('Another product has this web address') } })
  })

  it('changes the words of a product in the shop, keeps its address, and expires the catalogue', async () => {
    const fields = await detailsFields({ name: 'The Ink Coat', fabricLine: 'in double-faced wool', summary: 'A long coat in double-faced wool with a deep collar, cut and sewn in Portugal.', styleCode: '0412-09' })
    const changed = await as('owner', () => updateDetailsAction(null, form({ ...fields, product: 'the-ink-coat', slug: 'the-new-ink-coat' })))
    expect(changed).toMatchObject({ ok: false, fieldErrors: { slug: expect.stringContaining('cannot change once the product has been in the shop') } })
    const saved = await as('owner', () => updateDetailsAction(null, form({ ...fields, product: 'the-ink-coat' })))
    expect(saved).toMatchObject({ ok: true, slug: 'the-ink-coat', message: 'The Ink Coat is saved.' })
    expect((await productRow('the-ink-coat')).summary).toBe('A long coat in double-faced wool with a deep collar, cut and sewn in Portugal.')
    expect(cache.tags).toContainEqual(['catalog', { expire: 0 }])
    expect((await getProduct('the-ink-coat'))!.summary).toContain('cut and sewn in Portugal')
  })

  it('lets a draft change its address, and other products’ Complete the look follow it', async () => {
    await newDraft('the-draft-wrap')
    const manager = await actor('manager')
    const details = productDetailsSchema.parse(detailsFromForm(form(await detailsFields({ name: 'The Draft Wrap' }))))
    expect(await updateProductDetails(manager, 'the-draft-wrap', { ...details, newSlug: 'the-wool-wrap' })).toMatchObject({ ok: true, slug: 'the-wool-wrap' })
    expect(await getOfficeProduct('the-draft-wrap')).toBeNull()
    expect(await getOfficeProduct('the-wool-wrap')).toMatchObject({ name: 'The Draft Wrap' })

    // Its history reads whole under the new address, SKU changes (recorded against the size) included.
    const wrap = (await getOfficeProduct('the-wool-wrap'))!
    expect(await updateSku(manager, 'the-wool-wrap', wrap.variants[0]!.id, '0777-01-01-XS-B')).toMatchObject({ ok: true })
    expect((await productHistory(wrap.id)).map((e) => [e.action, e.label])).toEqual([
      ['variant.updated', 'Size changed'],
      ['product.updated', 'Details changed'],
      ['product.created', 'Product added'],
    ])
  })
})

/* ───────────────────────── Colours and sizes ───────────────────────── */

describe('colours and sizes', () => {
  it('adds a colour in every size and a size in every colour, at no stock, with their SKUs', async () => {
    await newDraft('the-colour-test', 'S, M', '0888-02')
    expect(await as('manager', () => addColourAction(null, form({ product: 'the-colour-test', name: 'Loden', hex: '#5b5e45' })))).toEqual({
      ok: true,
      message: 'Loden is added, with all 2 sizes at no stock.',
    })
    expect(await as('manager', () => addColourAction(null, form({ product: 'the-colour-test', name: 'loden', hex: '#5b5e45' })))).toMatchObject({
      ok: false,
      fieldErrors: { name: 'The Colour Test already comes in loden.' },
    })
    const manager = await actor('manager')
    expect(await addSize(manager, 'the-colour-test', 'L')).toEqual({ ok: true, message: 'Size L is added in all 2 colours, at no stock.' })
    expect(await addSize(manager, 'the-colour-test', 'l')).toMatchObject({ ok: false, fieldErrors: { size: expect.stringContaining('already has size l') } })
    const product = await getOfficeProduct('the-colour-test')
    expect(product!.sizes).toEqual(['S', 'M', 'L'])
    expect(product!.variants.map((v) => v.sku).sort()).toEqual(['0888-02-01-L', '0888-02-01-M', '0888-02-01-S', '0888-02-02-L', '0888-02-02-M', '0888-02-02-S'].sort())
    // A style code shared with another product still gives each size a SKU of its own.
    await newDraft('the-twin-test', 'S', '0888-02')
    expect((await getOfficeProduct('the-twin-test'))!.variants.map((v) => v.sku)).toEqual(['0888-02-01-S-2'])

    // Renaming keeps the size's rows (stock, requests); moving reorders it in every colour.
    expect(await renameSize(manager, 'the-colour-test', 'L', 'XL')).toEqual({ ok: true, message: 'Size L is now size XL.' })
    expect(await moveSize(manager, 'the-colour-test', 'XL', 'up')).toEqual({ ok: true, message: 'Size XL is now second of 3.' })
    expect((await getOfficeProduct('the-colour-test'))!.sizes).toEqual(['S', 'XL', 'M'])
    // A SKU is unique across the shop.
    const variant = (await getOfficeProduct('the-colour-test'))!.variants[0]!
    expect(await updateSku(manager, 'the-colour-test', variant.id, '0412-09-01-M')).toMatchObject({ ok: false, fieldErrors: { sku: '0412-09-01-M is already used by another size.' } })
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
      message: 'That photograph is 800 pixels wide. Upload one at least 1,000 pixels wide, so it stays sharp on large screens.',
    })
    const large = new Uint8Array(15 * 1024 * 1024 + 1)
    large.set([0xff, 0xd8, 0xff])
    expect(await processPhotograph(large)).toEqual({ ok: false, message: 'That file is larger than 15 MB. Export the photograph at a smaller size and try again.' })
    const broken = new Uint8Array(2048)
    broken.set([0xff, 0xd8, 0xff, 0xe0])
    expect(await processPhotograph(broken)).toMatchObject({ ok: false, message: expect.stringContaining('could not read that file') })
  })

  it('needs alt text that describes the photograph', () => {
    const base = { caption: '', role: 'gallery', colourId: '' }
    expect(imageDetailsSchema.safeParse({ ...base, alt: '' }).error!.issues[0]!.message).toContain('Describe what the photograph shows')
    expect(imageDetailsSchema.safeParse({ ...base, alt: 'IMG_2041.jpg' }).error!.issues[0]!.message).toBe('Describe what the photograph shows rather than its file name.')
    expect(imageDetailsSchema.safeParse({ ...base, alt: 'Product photo' }).error!.issues[0]!.message).toBe('Say what is in the photograph: who or what, the colour and the view.')
    expect(imageDetailsSchema.safeParse({ ...base, alt: ALT }).data).toEqual({ alt: ALT, caption: null, role: 'gallery', colourId: null })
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

    const added = await as('manager', () => upload('http://localhost:3000', { file, alt: ALT, role: 'main', colourId: '', caption: 'Shown in Ink.' }))
    expect(added.status).toBe(200)
    expect(await added.json()).toMatchObject({ ok: true, message: 'The photograph is added as the main photograph, first in the gallery.' })
    expect(cache.tags).toEqual([['catalog', { expire: 0 }]])
    const [image] = await db.select().from(productImages).innerJoin(products, eq(products.id, productImages.productId)).where(eq(products.slug, 'the-photo-test'))
    expect(image!.product_images).toMatchObject({ role: 'main', width: 2000, height: 3000, alt: ALT, caption: 'Shown in Ink.', sort: 0 })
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
      expect(await odd.json()).toEqual({ ok: false, message: 'We could not find that product. Please go back to Products.' })
    }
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
    expect(await removeImage(manager, slug, third.id)).toMatchObject({ ok: false, message: expect.stringContaining('needs its main photograph') })
    expect(await updateImage(manager, slug, third.id, { alt: ALT, caption: null, role: 'gallery', colourId: null })).toMatchObject({ ok: false, fieldErrors: { role: expect.any(String) } })
    expect(await updateImage(manager, slug, first.id, { alt: ALT, caption: null, role: 'main', colourId: null })).toEqual({ ok: true, message: 'The photograph is saved.' })
    expect((await order())[0]).toEqual([first.id, 'main'])
    expect(await as('manager', () => removeImageAction(null, form({ product: slug, imageId: String(third.id) })))).toEqual({ ok: true, message: 'The photograph is removed from the product.' })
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
  it('needs a main photograph and a size in stock, then the product opens in the shop without a rebuild', async () => {
    const manager = await actor('manager')
    const slug = await newDraft('the-publish-test')
    expect(await setProductStatus(manager, slug, 'active')).toEqual({ ok: false, message: 'The Publish Test cannot go in the shop yet. Add a main photograph. Put at least one size in stock.' })
    await addImage(manager, slug, await photograph(1200), { alt: ALT, caption: null, role: 'main', colourId: null })
    expect(await setProductStatus(manager, slug, 'active')).toEqual({ ok: false, message: 'The Publish Test cannot go in the shop yet. Put at least one size in stock.' })

    // A customer waiting for a size of a draft (asked before it was withdrawn) hears nothing until it is published.
    const xs = (await getOfficeProduct(slug))!.variants.find((v) => v.size === 'XS')!
    await db.insert(notifyRequests).values({ variantId: xs.id, contact: 'waiting.for.draft@example.in' })
    await stockUp(slug, 'XS', 1)
    expect(await db.select().from(outbox).where(and(eq(outbox.recipient, 'waiting.for.draft@example.in'), eq(outbox.template, 'back-in-stock')))).toHaveLength(0)

    const { proxy } = await import('@/proxy')
    const visit = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`))
    expect((await visit(`/products/${slug}`)).headers.get('x-middleware-rewrite')).toContain('/_not-found')

    const published = await as('manager', () => setStatusAction(null, form({ product: slug, status: 'active' })))
    expect(published).toEqual({ ok: true, notified: 1, message: 'The Publish Test is in the shop. One customer who asked was told it is in stock.' })
    expect(cache.tags).toEqual([['catalog', { expire: 0 }]])
    expect(await db.select().from(outbox).where(and(eq(outbox.recipient, 'waiting.for.draft@example.in'), eq(outbox.template, 'back-in-stock')))).toHaveLength(1)
    expect(await readProductSlugs()).toContain(slug)
    expect(await getProduct(slug)).toMatchObject({ slug, price: 42_000_00 })
    // The proxy's list of product pages picks it up: a second later at most, the page opens.
    await new Promise((resolve) => setTimeout(resolve, 1_100))
    const opened = await visit(`/products/${slug}`)
    expect(opened.headers.get('x-middleware-rewrite')).toBeNull()
    expect(opened.headers.get('x-middleware-next')).toBe('1')
    // An address that never existed is still a 404.
    expect((await visit('/products/no-such-coat')).headers.get('x-middleware-rewrite')).toContain('/_not-found')

    // Archived: out of the shop, kept in the office.
    expect(await setProductStatus(manager, slug, 'archived')).toMatchObject({ ok: true, message: 'The Publish Test is archived and no longer in the shop.' })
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
    const m = await variantOf('the-field-trench', 'Loden', 'M')
    const result = await as('assistant', () => adjustStockAction(null, form({ variantId: String(m.id), reason: 'received', quantity: '3', note: 'Delivery note 4471' })))
    expect(result).toEqual({ ok: true, stock: m.stock + 3, notified: 0, message: `Received: The Field Trench in Loden, size M now has ${m.stock + 3} in stock.` })
    expect(cache.tags).toEqual([['stock', 'max']])
    expect(cache.refreshed).toBe(1)
    const [movement] = await db.select().from(stockMovements).where(eq(stockMovements.variantId, m.id)).orderBy(desc(stockMovements.id)).limit(1)
    expect(movement).toMatchObject({ delta: 3, stockAfter: m.stock + 3, reason: 'received', staffId: neha.id, note: 'Delivery note 4471', orderId: null })
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.action, 'stock.adjusted'), eq(staffActions.entityId, String(m.id)))).orderBy(desc(staffActions.id))
    expect(entry!.detail).toMatchObject({ reason: 'received', delta: 3, from: m.stock, to: m.stock + 3, note: 'Delivery note 4471' })

    // Damaged or lost takes pieces away; a count sets the number on the shelf.
    expect(await adjustStock(neha, { variantId: m.id, reason: 'damaged', quantity: 1, expected: null, note: 'Torn lining' })).toMatchObject({ ok: true, stock: m.stock + 2 })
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

  it('refuses taking more than there is, a count when the stock moved meanwhile, and a change of nothing', async () => {
    const neha = await actor('assistant')
    const s = await variantOf('the-roll-neck', 'Ink', 'XL')
    const ledger = async () => (await db.select().from(stockMovements).where(eq(stockMovements.variantId, s.id))).length
    const before = await ledger()
    expect(await adjustStock(neha, { variantId: s.id, reason: 'damaged', quantity: s.stock + 1, expected: null, note: null })).toMatchObject({
      ok: false,
      fieldErrors: { quantity: `Enter ${s.stock} or fewer: that is all there is in stock.` },
    })
    expect(await adjustStock(neha, { variantId: s.id, reason: 'count', quantity: 5, expected: s.stock + 4, note: null })).toMatchObject({
      ok: false,
      fieldErrors: { quantity: `The stock is now ${s.stock}. Count again and enter the number on the shelf.` },
    })
    expect(await adjustStock(neha, { variantId: s.id, reason: 'count', quantity: s.stock, expected: s.stock, note: null })).toMatchObject({ ok: false, fieldErrors: { quantity: expect.stringContaining('nothing to change') } })
    expect(await ledger()).toBe(before)
    expect(stockAdjustSchema.safeParse({ variantId: '1', reason: 'received', quantity: '0' }).error!.issues[0]!.message).toBe('Enter at least 1 piece.')
    expect(stockAdjustSchema.safeParse({ variantId: '1', reason: 'received', quantity: '-2' }).error!.issues[0]!.message).toBe('Enter a whole number of pieces, for example 3.')
    expect(stockAdjustSchema.safeParse({ variantId: '1', reason: 'sold', quantity: '2' }).error!.issues[0]!.message).toBe('Choose why the stock is changing.')
  })

  it('tells the customers waiting with Notify me, once, when a sold-out size comes back', async () => {
    const l = await variantOf('the-check-overcoat', 'Brown check', 'L')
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
      message: 'Received: The Check Overcoat, size L now has 2 in stock. 2 customers who asked have been told it is back.',
    })
    const messages = await db.select().from(outbox).where(and(eq(outbox.template, 'back-in-stock'), inArray(outbox.recipient, ['meera.iyer@example.in', '+919820041873']))).orderBy(asc(outbox.channel))
    expect(messages.map((m) => [m.channel, m.recipient, m.subject])).toEqual([
      ['sms', '+919820041873', null],
      ['email', 'meera.iyer@example.in', 'The Check Overcoat, size L, is back in stock'],
    ])
    expect(messages[0]!.body).toBe(
      'The Check Overcoat, size L, is back in stock at monocuff. You can order it at http://localhost:3000/products/the-check-overcoat. As promised, this is the only message we will send about it.',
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
    const m = await variantOf('the-roll-neck', 'Ink', 'M')
    expect(m.stock).toBeGreaterThan(1)
    await db.insert(notifyRequests).values({ variantId: m.id, contact: 'kabir.mehta@example.in' })
    expect((await listStock({ state: 'waiting' })).rows.map((r) => r.variantId)).toContain(m.id)

    // Taking pieces away while some stay tells the customer too: it can be bought.
    expect(await adjustStock(neha, { variantId: m.id, reason: 'damaged', quantity: 1, expected: null, note: 'Pulled thread' })).toMatchObject({
      ok: true,
      stock: m.stock - 1,
      notified: 1,
      message: `Damaged or lost: The Roll-neck, size M now has ${m.stock - 1} in stock. One customer who asked has been told it is back.`,
    })
    const sent = await db.select().from(outbox).where(and(eq(outbox.template, 'back-in-stock'), eq(outbox.recipient, 'kabir.mehta@example.in')))
    expect(sent.map((x) => x.subject)).toEqual(['The Roll-neck, size M, is back in stock'])
    expect((await listStock({ state: 'waiting' })).rows.map((r) => r.variantId)).not.toContain(m.id)

    // A request waiting on a size counted down to none stays waiting.
    await db.insert(notifyRequests).values({ variantId: m.id, contact: 'tara.sethi@example.in' })
    expect(await adjustStock(neha, { variantId: m.id, reason: 'count', quantity: 0, expected: m.stock - 1, note: null })).toMatchObject({ ok: true, stock: 0, notified: 0 })
    const [waiting] = await db.select().from(notifyRequests).where(eq(notifyRequests.contact, 'tara.sethi@example.in'))
    expect(waiting!.notifiedAt).toBeNull()
  })

  it('sends one message to a customer who asked twice for the same size', async () => {
    const owner = await actor('owner')
    const xs = await variantOf('the-check-overcoat', 'Brown check', 'XS')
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
      .where(and(eq(products.status, 'active'), eq(variants.stock, 1), notInArray(products.slug, ['the-check-overcoat', 'the-roll-neck', 'the-ink-coat'])))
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

  it('does not sell a piece taken out of the shop after it went in a bag', async () => {
    const owner = await actor('owner')
    const [size] = await db
      .select({ id: variants.id, stock: variants.stock, name: products.name })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.slug, 'the-driving-gloves'), sql`${variants.stock} >= 1`))
      .orderBy(asc(variants.id))
      .limit(1)
    const shopper = newBrowser()
    await asBrowser(shopper, async () => {
      const added = await addToBag(size!.id, 1)
      if (!added.ok) throw new Error(added.message)
    })
    expect(await setProductStatus(owner, 'the-driving-gloves', 'archived')).toMatchObject({ ok: true })
    try {
      const placed = await asBrowser(shopper, () => placeOrder(checkoutDetails()))
      expect(placed).toEqual({ ok: false, message: `${size!.name} is no longer available. Please remove it from your bag.` })
      expect((await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, size!.id)))[0]!.stock).toBe(size!.stock)
    } finally {
      expect(await setProductStatus(owner, 'the-driving-gloves', 'active')).toMatchObject({ ok: true })
    }
  })

  it('lists sizes by state, product and search, and pages them', async () => {
    const all = await listStock({})
    expect(all.total).toBeGreaterThan(50)
    expect(all.rows).toHaveLength(50)
    const ink = await listStock({ product: 'the-ink-coat' })
    expect(ink.total).toBe(15)
    expect(new Set(ink.rows.map((r) => r.colourName))).toEqual(new Set(['Ink', 'Loden', 'Tobacco']))
    expect((await listStock({ q: '0412-09-01-M' })).rows.map((r) => r.sku)).toEqual(['0412-09-01-M'])
    const low = await listStock({ state: 'low' })
    expect(low.rows.every((r) => r.stock >= 1 && r.stock <= 3)).toBe(true)
    const byStock = await listStock({ sort: { key: 'stock', dir: 'desc' } })
    expect(byStock.rows[0]!.stock).toBeGreaterThanOrEqual(byStock.rows[1]!.stock)
  })
})

/* ───────────────────────── The list ───────────────────────── */

describe('the products list', () => {
  it('filters by side, status, stock and search (name, style code or SKU)', async () => {
    expect((await listOfficeProducts({ q: 'ink coat' })).rows.map((r) => r.slug)).toEqual(['the-ink-coat'])
    expect((await listOfficeProducts({ q: '0412-09' })).rows.map((r) => r.slug)).toEqual(['the-ink-coat'])
    expect((await listOfficeProducts({ q: '0901-31-01-75' })).rows.map((r) => r.slug)).toEqual(['the-driving-gloves'])
    const drafts = await listOfficeProducts({ status: 'draft' })
    expect(drafts.rows.every((r) => r.status === 'draft')).toBe(true)
    expect(drafts.rows.map((r) => r.slug)).toContain('the-atelier-cape')
    const men = await listOfficeProducts({ side: 'men' })
    expect(men.rows.every((r) => r.side === 'men')).toBe(true)
    const ink = (await listOfficeProducts({ q: 'the-ink-coat' })).rows[0]!
    expect(ink).toMatchObject({ category: 'Coats & jackets', sizes: 15, image: expect.objectContaining({ src: expect.stringMatching(/^\//) }) })
    expect(ink.soldOutSizes).toBeGreaterThan(0)
    const byPrice = await listOfficeProducts({ status: 'active', sort: { key: 'price', dir: 'desc' } })
    expect(byPrice.rows[0]!.price).toBeGreaterThanOrEqual(byPrice.rows[1]!.price)
  })

  it('counts what each filter finds, for the pages and "11 products"', async () => {
    for (const filter of [{}, { stock: 'sold_out' as const }, { stock: 'low' as const }, { q: '0901-31-01-75' }, { q: 'ink' }]) {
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
    const xs = await variantOf('the-ink-coat', 'Ink', 'XS')
    await db.delete(notifyRequests).where(eq(notifyRequests.variantId, xs.id))
    // Ids far from the size's own, so a count that compared the wrong columns would find none.
    await db.insert(notifyRequests).values([
      { variantId: xs.id, contact: 'first.waiting@example.in' },
      { variantId: xs.id, contact: 'second.waiting@example.in' },
      { variantId: xs.id, contact: 'told.already@example.in', notifiedAt: new Date() },
    ])
    const product = await getOfficeProduct('the-ink-coat')
    expect(product!.variants.find((v) => v.id === xs.id)!.waiting).toBe(2)
    expect(product!.variants.filter((v) => v.id !== xs.id).every((v) => v.waiting === 0)).toBe(true)
    await db.delete(notifyRequests).where(eq(notifyRequests.variantId, xs.id))
  })
})
