/**
 * Resets the database and loads the stand-in catalogue plus two sample customers with an
 * order history (the stories on the design canvas), the site's starting content (settings, menus,
 * written pages, journal, home pages: src/server/site/load.ts), and, outside production, three
 * staff accounts for the office at /admin. Run with `npm run db:seed`.
 *
 * It empties every table first (orders, customers, staff, the site's content and its history), so
 * it refuses to run on a host (NODE_ENV=production or VERCEL set) unless `--force` is passed:
 * scripts/setup-db.ts passes it only for a brand-new, empty database.
 */

import { readFileSync } from 'node:fs'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { usualCourier } from '@/lib/courier'
import { creditNoteRows } from '../src/lib/credit-note'
import type { GstRule } from '../src/lib/gst'
import { documentNumber, financialYear, sellerSnapshot } from '../src/lib/invoice'
import { orderNumberFor, returnNumberFor } from '../src/lib/ids'
import { hashPassword } from '../src/lib/password'
import { priceLine, totals } from '../src/lib/pricing'
import { averageTenths, reviewerName } from '../src/lib/reviews'
import { STARTING_RULES } from '../src/lib/shop-rules'
import { CREDIT_NOTE_PREFIX } from '../src/lib/site/settings'
import { startingSettings } from '../src/lib/site/starting-settings'
import { orderInvoice } from '../src/lib/tax-invoice'
import { store } from '../src/theme/store'
import { rupees } from '../src/lib/money'
import { sizeLabel, STARTING_BODY_CHARTS } from '../src/lib/size-chart'
import type { SizeSystem } from '../src/lib/sizes'
import { directDatabaseUrl, MISSING_DATABASE_URL } from '../src/lib/hosting'
import { stateByCode } from '../src/lib/states'
import * as s from '../src/server/db/schema'
import { CATEGORIES, FABRICS, PRODUCTS } from '../src/server/data/catalogue'
import { loadStartingContent } from '../src/server/site/load'

if ((process.env.NODE_ENV === 'production' || process.env.VERCEL) && !process.argv.includes('--force')) {
  console.error(
    'The seed deletes every order, customer, staff account and the site’s content before loading the sample data, so it does not run in production (NODE_ENV=production or VERCEL is set). Pass --force to run it anyway.',
  )
  process.exit(1)
}

const url = directDatabaseUrl()
if (!url) throw new Error(MISSING_DATABASE_URL)
const client = postgres(url, { max: 1, onnotice: () => {} })
const db = drizzle(client, { schema: s, casing: 'snake_case' })

const dims = JSON.parse(readFileSync(new URL('../src/data/images.json', import.meta.url), 'utf8')) as Record<
  string,
  { width: number; height: number; credit: string }
>

function imageDims(src: string) {
  const d = dims[src]
  if (!d) throw new Error(`No dimensions for ${src}; run scripts/images/grade.mjs`)
  return d
}

/** An IST wall-clock time as a Date. */
function ist(isoLocal: string): Date {
  return new Date(`${isoLocal}+05:30`)
}

async function reset() {
  const tables = [
    'staff_actions', 'staff_sessions', 'stock_movements', 'order_notes', 'refunds', 'staff',
    'complaints', 'complaint_notes', 'customer_notes', 'cod_blocks', 'staff_recovery_codes', 'office_notices',
    'credit_notes', 'document_counters', 'return_lines', 'returns', 'shipments', 'payments', 'order_lines', 'orders', 'discounts', 'outbox', 'newsletter_subscribers',
    'reviews', 'notify_requests', 'wishlist_items', 'cart_lines', 'carts', 'addresses', 'otp_challenges', 'rate_limit_hits', 'sessions', 'users',
    'variants', 'product_images', 'product_colours', 'product_prices', 'products', 'fabrics', 'categories', 'collection_products', 'collections',
  ]
  await db.execute(sql.raw(`TRUNCATE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`))
  await db.execute(sql`ALTER SEQUENCE order_number_seq RESTART WITH 419`)
  await db.execute(sql`ALTER SEQUENCE return_number_seq RESTART WITH 120`)
  await db.execute(sql`ALTER SEQUENCE complaint_number_seq RESTART WITH 1`)
}

const DAY_MS = 86_400_000
/**
 * The record of prices the starting catalogue begins with (product_prices; src/lib/prior-price.ts):
 * every shirt offered for the last 90 days, and one on sale at its regular price until 14 days ago,
 * so its "was" price is that regular price. A stand-in like the shirts themselves (DESIGN.md §16).
 */
const OFFERED_FROM = new Date(Date.now() - 90 * DAY_MS)
const REDUCED_FROM = new Date(Date.now() - 14 * DAY_MS)

async function seedCatalogue() {
  const fabricRows = await db
    .insert(s.fabrics)
    .values(FABRICS.map((f, i) => ({ ...f, sort: i })))
    .returning()
  const fabricId = new Map(fabricRows.map((f) => [f.slug, f.id]))

  const categoryRows = await db
    .insert(s.categories)
    .values(CATEGORIES.map((c, i) => ({ ...c, sort: i })))
    .returning()
  const categoryId = new Map(categoryRows.map((c) => [`${c.side}/${c.slug}`, c.id]))

  const variantIndex = new Map<string, { id: number; productId: number; colourName: string }>()

  // A category hidden from the shop keeps its products off it, so they were never offered at a price.
  const hidden = new Set(categoryRows.filter((c) => c.hidden).map((c) => c.id))

  for (const [i, p] of PRODUCTS.entries()) {
    const catId = categoryId.get(`${p.side}/${p.category}`)
    if (!catId) throw new Error(`Unknown category ${p.side}/${p.category}`)
    const [product] = await db
      .insert(s.products)
      .values({
        slug: p.slug,
        name: p.name,
        fabricLine: p.fabricLine,
        side: p.side,
        categoryId: catId,
        fabricId: p.fabric ? fabricId.get(p.fabric) : null,
        price: rupees(p.priceRupees),
        compareAtPrice: p.compareAtRupees ? rupees(p.compareAtRupees) : null,
        priorPrice: p.compareAtRupees ? rupees(p.compareAtRupees) : null,
        reducedSince: p.compareAtRupees ? REDUCED_FROM : null,
        gstRule: p.gstRule,
        hsn: p.hsn,
        sizeSystem: p.sizeSystem,
        summary: p.summary,
        details: p.details,
        label: p.label ?? null,
        isNew: p.isNew ?? false,
        rating: p.rating ?? null,
        reviewCount: p.reviewCount ?? 0,
        sort: i,
      })
      .returning()
    if (!product) throw new Error('insert failed')
    if (!hidden.has(catId)) await db.insert(s.productPrices).values([
      ...(p.compareAtRupees ? [{ productId: product.id, price: rupees(p.compareAtRupees), startsAt: OFFERED_FROM, endsAt: REDUCED_FROM }] : []),
      { productId: product.id, price: product.price, priorPrice: product.priorPrice, startsAt: product.reducedSince ?? OFFERED_FROM },
    ])

    const colourRows = await db
      .insert(s.productColours)
      .values(p.colours.map((c, ci) => ({ productId: product.id, name: c.name, hex: c.hex, sort: ci })))
      .returning()

    // Each photograph belongs to the colour it shows (STITCHFORD.md §4.5), so choosing a colour shows
    // its own; the technical drawing shows the cut, for every colour.
    const colourIdOf = (name: string | undefined) => {
      if (!name) return null
      const row = colourRows.find((c) => c.name === name)
      if (!row) throw new Error(`${p.slug}: a photograph names the colour ${name}, which the product does not have`)
      return row.id
    }
    await db.insert(s.productImages).values(
      p.images.map((img, ii) => {
        const d = imageDims(img.src)
        return {
          productId: product.id,
          colourId: colourIdOf(img.colour),
          role: img.role,
          src: img.src,
          width: d.width,
          height: d.height,
          alt: img.alt,
          caption: img.caption ?? null,
          credit: d.credit,
          sort: ii,
        }
      }),
    )

    const variantValues = colourRows.flatMap((colour, ci) =>
      p.sizes.map((size, si) => ({
        productId: product.id,
        colourId: colour.id,
        size,
        sku: `${p.details.styleCode}-${String(ci + 1).padStart(2, '0')}-${size.replace('.', '')}`,
        stock: p.colours[ci]!.stock[si] ?? 0,
        sort: si,
      })),
    )
    const variantRows = await db.insert(s.variants).values(variantValues).returning()
    for (const v of variantRows) {
      const colour = colourRows.find((c) => c.id === v.colourId)!
      variantIndex.set(`${p.slug}/${colour.name}/${v.size}`, { id: v.id, productId: product.id, colourName: colour.name })
    }
    // Each size's history in the office starts with its opening stock.
    const opening = variantRows.filter((v) => v.stock > 0)
    if (opening.length) {
      await db.insert(s.stockMovements).values(
        opening.map((v) => ({ variantId: v.id, delta: v.stock, stockAfter: v.stock, reason: 'received' as const, note: 'Opening stock' })),
      )
    }
  }
  return variantIndex
}

interface LineInput {
  slug: string
  name: string
  fabricLine: string
  colour: string
  size: string
  sizeSystem: SizeSystem
  priceRupees: number
  gstRule: GstRule
  hsn: string
  imageSrc: string
  imageAlt: string
}

function lineFromCatalogue(slug: string, colour: string, size: string): LineInput {
  const p = PRODUCTS.find((x) => x.slug === slug)
  if (!p) throw new Error(`Unknown product ${slug}`)
  if (!p.colours.some((c) => c.name === colour) || !p.sizes.includes(size)) throw new Error(`${slug} has no ${colour} in ${size}`)
  // The photograph of the colour bought, as the bag shows it when the order is placed.
  const main = p.images.find((i) => i.role === 'main' && i.colour === colour) ?? p.images.find((i) => i.role === 'main')!
  return {
    slug,
    name: p.name,
    fabricLine: p.fabricLine,
    colour,
    size,
    sizeSystem: p.sizeSystem,
    priceRupees: p.priceRupees,
    gstRule: p.gstRule,
    hsn: p.hsn,
    imageSrc: main.src,
    imageAlt: main.alt,
  }
}

/**
 * Shirts sold earlier that are no longer in the range: kept only as order history. With no size
 * left to send, they can be refunded but not exchanged, and a return of one restocks nothing.
 */
const MADRAS_SHIRT: LineInput = {
  slug: 'the-madras-check-shirt',
  name: 'The Madras Check Shirt',
  fabricLine: 'in cotton madras',
  colour: 'Green check',
  size: 'XL',
  sizeSystem: 'shirt',
  priceRupees: 949,
  gstRule: { kind: 'apparel' },
  hsn: '62052000',
  imageSrc: '/images/products/placeholders/shirt.svg',
  imageAlt: 'Line drawing of a shirt',
}
const SEERSUCKER_SHIRT: LineInput = {
  slug: 'the-seersucker-shirt',
  name: 'The Seersucker Shirt',
  fabricLine: 'in cotton seersucker',
  colour: 'Blue stripe',
  size: 'L',
  sizeSystem: 'shirt',
  priceRupees: 899,
  gstRule: { kind: 'apparel' },
  hsn: '62052000',
  imageSrc: '/images/products/placeholders/shirt.svg',
  imageAlt: 'Line drawing of a shirt',
}

async function seedCustomers(variantIndex: Map<string, { id: number; productId: number }>, refunder: string | null) {
  const [ananya] = await db
    .insert(s.users)
    .values({ mobile: '+919820041873', email: 'ananya.rao@gmail.com', name: 'Ananya Rao' })
    .returning()
  const [kabir] = await db
    .insert(s.users)
    .values({ mobile: '+919811027364', email: 'kabir.mehta@gmail.com', name: 'Kabir Mehta' })
    .returning()
  if (!ananya || !kabir) throw new Error('user insert failed')

  const ananyaAddress = {
    fullName: 'Ananya Rao',
    mobile: '+919820041873',
    pin: '400050',
    line1: 'Flat 12B, Sea Breeze Apartments',
    line2: 'Carter Road, Bandra West',
    landmark: 'Opposite Otters Club',
    city: 'Mumbai',
    stateCode: '27',
  }
  const kabirAddress = {
    fullName: 'Kabir Mehta',
    mobile: '+919811027364',
    pin: '110017',
    line1: 'B-14, Second floor',
    line2: 'Panchsheel Park',
    landmark: null,
    city: 'New Delhi',
    stateCode: '07',
  }
  await db.insert(s.addresses).values([
    { userId: ananya.id, ...ananyaAddress, isDefault: true },
    { userId: kabir.id, ...kabirAddress, isDefault: true },
  ])
  const snapshot = { ...ananyaAddress, stateName: stateByCode('27')!.name }

  async function order(input: {
    number: string
    placed: string
    status: (typeof s.orderStatusEnum.enumValues)[number]
    method: 'upi' | 'card'
    lines: LineInput[]
    delivered?: string
    estimated: string
  }) {
    // Priced as the shop prices an order (src/lib/pricing.ts), under the starting rules: standard
    // delivery, free from ₹999 of goods and ₹79 below (SF-0287, one ₹699 shirt), paid online.
    const priced = input.lines.map((l) => ({ unitPrice: rupees(l.priceRupees), quantity: 1, gstRule: l.gstRule }))
    const lines = input.lines.map((l, i) => ({ l, price: priced[i]!.unitPrice, b: priceLine(priced[i]!) }))
    const sum = totals(priced, STARTING_RULES, { delivery: 'standard', payment: input.method, placeOfSupplyStateCode: snapshot.stateCode })
    const placedAt = ist(input.placed)
    const [o] = await db
      .insert(s.orders)
      .values({
        number: input.number,
        userId: ananya!.id,
        email: ananya!.email!,
        mobile: ananya!.mobile!,
        status: input.status,
        paymentStatus: 'paid',
        paymentMethod: input.method,
        deliveryMethod: 'standard',
        deliveryFee: sum.deliveryFee,
        codFee: sum.codFee,
        feeGstRate: sum.feeGstRate,
        deliveryFeeTax: sum.deliveryFeeTax,
        codFeeTax: sum.codFeeTax,
        subtotal: sum.subtotal,
        taxTotal: sum.tax,
        ...sum.split!,
        total: sum.total,
        placeOfSupply: snapshot.stateCode,
        // Sold under the starting content, as every order keeps its seller and return window.
        seller: sellerSnapshot(startingSettings.contact),
        returnDays: startingSettings.policies.returnDays,
        shippingAddress: snapshot,
        // Invoiced the day it was placed, by its order number, as every order was before invoices had a series of their own.
        invoiceNumber: documentNumber(store.orderPrefix, financialYear(placedAt), Number(input.number.split('-')[1])),
        invoicedAt: placedAt,
        whatsappUpdates: true,
        estimatedDelivery: input.estimated,
        placedAt,
        createdAt: placedAt,
      })
      .returning()
    if (!o) throw new Error('order insert failed')
    const lineRows = await db
      .insert(s.orderLines)
      .values(
        lines.map(({ l, price, b }) => {
          const v = variantIndex.get(`${l.slug}/${l.colour}/${l.size}`)
          return {
            orderId: o.id,
            variantId: v?.id ?? null,
            productId: v?.productId ?? null,
            productSlug: l.slug,
            name: l.name,
            fabricLine: l.fabricLine,
            colourName: l.colour,
            size: l.size,
            sizeLabel: sizeLabel(l.sizeSystem, l.size, STARTING_BODY_CHARTS),
            imageSrc: l.imageSrc,
            imageAlt: l.imageAlt,
            unitPrice: price,
            quantity: 1,
            gstRate: b.gstRate,
            taxable: b.taxable,
            tax: b.tax,
            hsn: l.hsn,
          }
        }),
      )
      .returning()
    const [payment] = await db.insert(s.payments).values({
      orderId: o.id,
      provider: 'test',
      providerRef: `pay_seed_${input.number}`,
      method: input.method,
      amount: sum.total,
      status: 'captured',
      upiId: input.method === 'upi' ? 'ananyarao@okicici' : null,
      cardLast4: input.method === 'card' ? '4417' : null,
      events: [{ at: placedAt.toISOString(), type: 'captured' }],
      createdAt: placedAt,
    }).returning()
    return { order: o, lines: lineRows, payment: payment! }
  }

  const sf0287 = await order({
    number: orderNumberFor(287),
    placed: '2026-06-03T11:20:00',
    status: 'delivered',
    method: 'upi',
    lines: [lineFromCatalogue('the-cuban-collar-shirt', 'Ecru', 'L')],
    estimated: '2026-06-06',
  })
  const sf0322 = await order({
    number: orderNumberFor(322),
    placed: '2026-08-14T16:05:00',
    status: 'delivered',
    method: 'card',
    lines: [lineFromCatalogue('the-oxford-shirt', 'White', 'L'), lineFromCatalogue('the-poplin-shirt', 'Light blue', 'L')],
    estimated: '2026-08-18',
  })
  const sf0371 = await order({
    number: orderNumberFor(371),
    placed: '2026-10-02T12:40:00',
    status: 'delivered',
    method: 'card',
    lines: [MADRAS_SHIRT, SEERSUCKER_SHIRT],
    estimated: '2026-10-06',
  })
  const sf0396 = await order({
    number: orderNumberFor(396),
    placed: '2026-10-21T18:40:00',
    status: 'shipped',
    method: 'upi',
    lines: [lineFromCatalogue('the-denim-shirt', 'Indigo', 'L')],
    estimated: '2026-10-27',
  })

  await db.insert(s.documentCounters).values({ kind: 'invoice', year: financialYear(sf0396.order.invoicedAt!), last: 396 })

  // Sent with the store's own courier (Settings, Delivery), as the office offers first.
  const carrier = usualCourier(startingSettings.delivery)
  await db.insert(s.shipments).values([
    {
      orderId: sf0371.order.id,
      carrier,
      awb: '77312039114',
      events: [
        { at: ist('2026-10-03T17:10:00').toISOString(), label: `Dispatched with ${carrier}` },
        { at: ist('2026-10-06T13:22:00').toISOString(), label: 'Delivered', location: 'Bandra West, Mumbai' },
      ],
    },
    {
      orderId: sf0396.order.id,
      carrier,
      awb: '77312045881',
      deliveryCode: '4821',
      events: [
        { at: ist('2026-10-21T18:40:00').toISOString(), label: 'Order placed' },
        { at: ist('2026-10-22T15:30:00').toISOString(), label: 'Packed', location: 'Mumbai' },
        { at: ist('2026-10-23T17:05:00').toISOString(), label: `Dispatched with ${carrier}`, location: 'Mumbai' },
        { at: ist('2026-10-23T22:40:00').toISOString(), label: 'Left the sorting centre', location: 'Bhiwandi' },
        { at: ist('2026-10-26T08:12:00').toISOString(), label: 'Arrived at the Mumbai hub', location: 'Andheri East' },
      ],
    },
  ])

  // The Madras Check Shirt was returned for a refund (too big); the Seersucker Shirt can still be
  // returned. A refund is recorded by a member of staff (refunds.staff_id), so where the sample
  // staff are loaded the sample manager refunded it to Ananya's card, and the office reads SF-0371
  // as it would after that refund: ₹949 refunded, ₹899 left to refund. A host never loads the
  // sample staff, so there the return has reached us and waits for its refund, for the owner to
  // make in the office: a return marked refunded with no refund behind it would offer the whole
  // order to refund again.
  const shirtLine = sf0371.lines.find((l) => l.name === MADRAS_SHIRT.name)!
  const refundedAt = ist('2026-10-24T11:00:00')
  const [ret] = await db
    .insert(s.returns)
    .values({
      number: returnNumberFor(119),
      orderId: sf0371.order.id,
      status: refunder ? 'refunded' : 'received',
      resolution: 'refund',
      refundTo: 'original',
      refundAmount: shirtLine.unitPrice,
      refundExpectedBy: refunder ? '2026-11-02' : null,
      refundedAt: refunder ? refundedAt : null,
      pickupDate: '2026-10-20',
      collectedOn: '2026-10-20',
      pickupAddress: snapshot,
      createdAt: ist('2026-10-19T09:30:00'),
    })
    .returning()
  await db.insert(s.returnLines).values({ returnId: ret!.id, orderLineId: shirtLine.id, quantity: 1, paid: shirtLine.unitPrice, reason: 'Too big' })
  if (refunder) {
    const [refund] = await db
      .insert(s.refunds)
      .values({
        orderId: sf0371.order.id,
        returnId: ret!.id,
        paymentId: sf0371.payment.id,
        amount: shirtLine.unitPrice,
        method: 'original',
        reason: 'returned',
        status: 'processed',
        providerRef: `rfnd_seed_${ret!.number}`,
        staffId: refunder,
        createdAt: refundedAt,
        processedAt: refundedAt,
      })
      .returning()
    // The credit note the refund took off the order's invoice.
    const credited = creditNoteRows({
      invoice: orderInvoice(sf0371.order, sf0371.lines).rows,
      credited: [],
      amount: refund!.amount,
      parts: [{ row: sf0371.lines.indexOf(shirtLine), amount: refund!.amount, quantity: 1 }],
    })
    const of = (key: 'taxable' | 'cgst' | 'sgst' | 'igst') => credited.reduce((t, r) => t + r[key], 0)
    const year = financialYear(refundedAt)
    await db.insert(s.creditNotes).values({
      number: documentNumber(CREDIT_NOTE_PREFIX, year, 1),
      orderId: sf0371.order.id,
      refundId: refund!.id,
      returnId: ret!.id,
      reason: 'returned',
      rows: credited,
      amount: refund!.amount,
      taxable: of('taxable'),
      cgst: of('cgst'),
      sgst: of('sgst'),
      igst: of('igst'),
      issuedAt: refundedAt,
    })
    await db.insert(s.documentCounters).values({ kind: 'credit_note', year, last: 1 })
    await db.update(s.orders).set({ paymentStatus: 'partially_refunded' }).where(sql`${s.orders.id} = ${sf0371.order.id}`)
    // The office's history of the return and the order, as Refund return writes it.
    await db.insert(s.staffActions).values([
      { staffId: refunder, action: 'return.refunded', entity: 'return', entityId: ret!.number, detail: { amount: refund!.amount, refund: refund!.id }, createdAt: refundedAt },
      {
        staffId: refunder,
        action: 'refund.processed',
        entity: 'order',
        entityId: sf0371.order.number,
        detail: { refund: refund!.id, amount: refund!.amount, method: 'original', reference: refund!.providerRef, returnNumber: ret!.number },
        createdAt: refundedAt,
      },
    ])
  }

  // Reviews of what the sample customer bought, for trying the shop and the office on a developer's
  // computer: two published and one to check. Like the sample staff, who checked them, they are
  // never loaded on a host: a review there may only come from a customer who bought the item
  // (Consumer Protection (E-Commerce) Rules 2020; STITCHFORD.md §7).
  if (refunder) {
    const sample = [
      {
        line: sf0322.lines.find((l) => l.name === 'The Oxford Shirt')!,
        written: '2026-08-30T10:15:00',
        rating: 5,
        title: 'Keeps its shape',
        body: 'The fabric feels thick without being heavy, and the collar stays neat under a jacket. I have washed it several times and the colour and shape have not changed.',
        fit: 'true',
        published: true,
      },
      {
        line: sf0322.lines.find((l) => l.name === 'The Poplin Shirt')!,
        written: '2026-08-30T10:32:00',
        rating: 4,
        title: null,
        body: 'Light and comfortable through a full day at the office. It creases a little by the evening, but it irons easily.',
        fit: 'true',
        published: true,
      },
      {
        line: sf0287.lines[0]!,
        written: '2026-10-25T21:05:00',
        rating: 3,
        title: 'Comfortable, but one button was loose',
        body: 'Relaxed and cool in the heat. It is roomier than I expected, so consider a size down if you prefer a closer fit. One button was loose when it arrived, and I had to sew it on again.',
        fit: 'large',
        published: false,
      },
    ] as const
    for (const { line, written, rating, title, body, fit, published } of sample) {
      const checkedAt = new Date(ist(written).getTime() + 18 * 3_600_000)
      const [review] = await db
        .insert(s.reviews)
        .values({
          productId: line.productId!,
          userId: ananya.id,
          orderLineId: line.id,
          rating,
          title,
          body,
          fit,
          name: reviewerName(ananya.name!),
          city: ananyaAddress.city,
          sizeLabel: line.sizeLabel,
          colourName: line.colourName,
          writtenAt: ist(written),
          createdAt: ist(written),
          ...(published ? { status: 'published' as const, decidedAt: checkedAt, decidedBy: refunder } : {}),
        })
        .returning()
      if (!published) continue
      // As recountReviews (src/server/reviews.ts) works it out: one review, so its rating is the average.
      await db.update(s.products).set({ rating: averageTenths([rating]), reviewCount: 1 }).where(sql`${s.products.id} = ${line.productId}`)
      await db.insert(s.staffActions).values({ staffId: refunder, action: 'review.published', entity: 'review', entityId: String(review!.id), detail: { name: line.name, rating }, createdAt: checkedAt })
    }
  }
}

/**
 * Staff for trying the office (/admin) on a developer's computer: an owner, a manager and an
 * assistant, all with the password below (it is in the README, so it is public). Never on a host:
 * not when NODE_ENV is production, not in a Vercel build, and not when db:setup runs the seed
 * (SEED_SAMPLE_STAFF=false). Real accounts come from ADMIN_EMAIL or npm run admin:create.
 */
/**
 * The offer and the code the shop starts with (STITCHFORD.md §6), stand-ins for the owner to change
 * or pause in the office (Shop, Discounts): two shirts together, and a first order.
 */
async function seedDiscounts() {
  const shirts = await db.select({ id: s.categories.id }).from(s.categories).where(sql`${s.categories.slug} <> 't-shirts'`).orderBy(s.categories.id)
  await db.insert(s.discounts).values([
    { kind: 'offer', rule: { type: 'bundle', quantity: 2, price: rupees(1_799) }, goods: 'shirts', categoryIds: shirts.map((c) => c.id) },
    { kind: 'code', code: 'WELCOME10', rule: { type: 'percent', percent: 10, cap: rupees(200) }, goods: 'items', firstOrderOnly: true, customerLimit: 1 },
  ])
}

const SAMPLE_STAFF_PASSWORD = 'stitchford-office-2026'
const SAMPLE_STAFF = [
  { email: 'priya@stitchford.com', name: 'Priya Nair', role: 'owner' },
  { email: 'arjun@stitchford.com', name: 'Arjun Shah', role: 'manager' },
  { email: 'neha@stitchford.com', name: 'Neha Kulkarni', role: 'assistant' },
] as const

/** The sample staff, by role, once loaded; none on a host. */
async function seedStaff(): Promise<Partial<Record<(typeof SAMPLE_STAFF)[number]['role'], string>>> {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL || process.env.SEED_SAMPLE_STAFF === 'false') return {}
  const rows = await Promise.all(SAMPLE_STAFF.map(async (member) => ({ ...member, passwordHash: await hashPassword(SAMPLE_STAFF_PASSWORD) })))
  const inserted = await db.insert(s.staff).values(rows).returning({ id: s.staff.id, role: s.staff.role })
  return Object.fromEntries(inserted.map((member) => [member.role, member.id]))
}

await reset()
// The site's words, menus, settings and size charts as src/theme and src/content set them.
const content = await loadStartingContent(db, { reset: true })
const index = await seedCatalogue()
await seedDiscounts()
// Staff before customers: the sample manager refunded the sample return.
const sampleStaff = await seedStaff()
const staffCount = Object.keys(sampleStaff).length
await seedCustomers(index, sampleStaff.manager ?? null)
const [{ count }] = (await db.execute(sql`select count(*)::int as count from variants`)) as unknown as [{ count: number }]
console.log(
  `Seeded ${PRODUCTS.length} products, ${count} variants and 2 customers${staffCount ? `, and ${staffCount} staff (password ${SAMPLE_STAFF_PASSWORD})` : ''}; the site’s starting content: ${content.documents} settings and documents, ${content.pages} pages and ${content.stories} journal stories.`,
)
await client.end()
