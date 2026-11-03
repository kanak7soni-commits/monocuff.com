import { execSync } from 'node:child_process'
import { and, eq, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { getProduct, getStock, listProducts } from '@/server/catalog'
import { PRODUCTS } from '@/server/data/catalogue'
import { db } from '@/server/db/client'
import { productColours, products, users, variants } from '@/server/db/schema'
import { readProductSlugs } from '@/server/product-paths'
import { getCompleteTheLook, getImageColours, getYouMayAlsoLike, sideOf } from '@/server/related'
import { signInAs } from '@/server/session'
import { getSavedPin, getWishlistView } from '@/server/shopper'
import { setWishlistSize, toggleWishlist } from '@/server/wishlist'
import { restoreWishlistAction } from '@/app/actions/wishlist'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

beforeEach(() => jar.clear())

async function productId(slug: string): Promise<number> {
  const [row] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug))
  if (!row) throw new Error(`No product ${slug}`)
  return row.id
}

describe('the catalogue agrees with the Product, MProduct and SizeGuide boards', () => {
  it('measures every garment at the three points on its drawing, with the boards’ labels', () => {
    for (const product of PRODUCTS) {
      for (const m of product.details.measurements ?? []) {
        expect(['A', 'B', 'C']).toContain(m.point)
        expect({ A: 'Chest, laid flat', B: 'Length, centre back', C: 'Sleeve, shoulder to cuff' }[m.point]).toBe(m.label)
        expect(Object.keys(m.bySize)).toEqual(product.sizes)
      }
    }
  })

  it('gives the Ink Coat the SizeGuide board’s figures and the Reading Coat the MProduct board’s size 40', async () => {
    const ink = await getProduct('the-ink-coat')
    const figures = (label: string) => ink!.details.measurements!.find((m) => m.label === label)!.bySize
    expect(figures('Chest, laid flat')).toEqual({ XS: 56, S: 58, M: 60, L: 62, XL: 64 })
    expect(figures('Length, centre back')).toEqual({ XS: 128, S: 130, M: 132, L: 134, XL: 136 })
    expect(figures('Sleeve, shoulder to cuff')).toEqual({ XS: 60, S: 61, M: 62, L: 63, XL: 64 })

    const reading = await getProduct('the-reading-coat')
    expect(reading!.details.measurements!.map((m) => [m.point, m.bySize['40']])).toEqual([
      ['A', 60],
      ['B', 112],
      ['C', 65],
    ])
  })

  it('shows the Ink Coat as on the Product board: four photographs, the coat worn closed across both columns, then the drawing', async () => {
    const ink = await getProduct('the-ink-coat')
    expect(ink!.images.map((i) => i.src.split('/').pop())).toEqual([
      '2-front.jpg',
      '1-full-length.jpg',
      '3-back.jpg',
      '4-fabric.jpg',
      '5-fog.jpg',
      'flat.svg',
    ])
    const fog = ink!.images.find((i) => i.src.endsWith('5-fog.jpg'))!
    expect([fog.width, fog.height]).toEqual([1600, 1067])
    const flat = ink!.images.find((i) => i.role === 'flat')!
    expect(flat.alt).toContain('A for chest, B for length and C for sleeve')
    expect(flat.caption).toBe('A for chest, B for length and C for sleeve.')
    // The card still leads with the full-length photograph.
    const [card] = await listProducts({ slugs: ['the-ink-coat'] })
    expect(card!.image.src).toBe('/images/products/ink-coat/1-full-length.jpg')
  })
})

describe('getCompleteTheLook', () => {
  it('returns the Ink Coat’s pieces in the order chosen, as on the Product board', async () => {
    const look = await getCompleteTheLook('the-ink-coat')
    expect(look.map((c) => c.name)).toEqual(['The Roll-neck', 'The Driving Gloves', 'The Bias Slip'])
  })

  it('names only real, different products for every piece in the range', async () => {
    const slugs = new Set(PRODUCTS.map((p) => p.slug))
    for (const product of PRODUCTS) {
      const chosen = product.details.completeTheLook ?? []
      expect(chosen.length, product.slug).toBeGreaterThan(0)
      expect(chosen).not.toContain(product.slug)
      for (const slug of chosen) expect(slugs.has(slug), `${product.slug} → ${slug}`).toBe(true)
      expect((await getCompleteTheLook(product.slug)).length).toBe(chosen.length)
    }
  })

  it('leaves out a piece that is no longer sold, and returns nothing for an unknown product', async () => {
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-bias-slip'))
    try {
      expect((await getCompleteTheLook('the-ink-coat')).map((c) => c.slug)).toEqual(['the-roll-neck', 'the-driving-gloves'])
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-bias-slip'))
    }
    expect(await getCompleteTheLook('the-velvet-cape')).toEqual([])
  })
})

describe('getYouMayAlsoLike', () => {
  it('offers the rest of the category with its real count, without this piece or its look', async () => {
    const { items, category } = await getYouMayAlsoLike('the-ink-coat')
    const [{ count }] = (await db.execute(
      sql`select count(*)::int as count from products p join categories c on c.id = p.category_id
          where c.slug = 'coats-jackets' and p.status = 'active' and p.side in ('women', 'unisex')`,
    )) as unknown as [{ count: number }]
    expect(category).toEqual({ label: `All coats & jackets (${count})`, href: '/women/coats-jackets', count })
    expect(items.length).toBe(Math.min(4, count - 1))
    expect(items.map((c) => c.slug)).not.toContain('the-ink-coat')
    for (const card of items) {
      const product = await getProduct(card.slug)
      expect(product!.category.slug).toBe('coats-jackets')
      expect(product!.side).not.toBe('men')
    }
  })

  it('keeps to the man’s side for a men’s coat, and lists a unisex piece under Women', async () => {
    const reading = await getYouMayAlsoLike('the-reading-coat')
    expect(reading.category?.href).toBe('/men/coats-jackets')
    expect(reading.items.every((c) => c.side !== 'women')).toBe(true)

    const gloves = await getYouMayAlsoLike('the-driving-gloves')
    expect(sideOf('unisex')).toBe('women')
    expect(gloves.category?.href).toBe('/women/accessories')
    expect(gloves.items.map((c) => c.slug)).not.toContain('the-driving-gloves')
  })

  it('returns nothing for an unknown product', async () => {
    expect(await getYouMayAlsoLike('the-velvet-cape')).toEqual({ items: [], category: null })
  })
})

describe('readProductSlugs', () => {
  it('lists every product on sale, for the proxy to answer any other address with a 404', async () => {
    const slugs = await readProductSlugs()
    expect(new Set(slugs)).toEqual(new Set(PRODUCTS.map((p) => p.slug)))
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-bias-slip'))
    try {
      const after = await readProductSlugs()
      expect(after).not.toContain('the-bias-slip')
      expect(after).toContain('the-ink-coat')
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-bias-slip'))
    }
  })
})

describe('getImageColours', () => {
  it('ties each photograph to the colour it shows', async () => {
    const ink = await getProduct('the-ink-coat')
    const colours = await getImageColours(ink!.id)
    const inkColour = ink!.colours[0]!.id
    expect(Object.keys(colours).sort()).toEqual(ink!.images.map((i) => i.src).sort())
    expect(new Set(Object.values(colours))).toEqual(new Set([inkColour]))
  })
})

describe('getSavedPin', () => {
  it('is null for a visitor and the saved address’s PIN code once signed in', async () => {
    expect(await getSavedPin()).toBeNull()
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    await signInAs(ananya!.id)
    expect(await getSavedPin()).toBe('400050')
  })

  it('never offers another customer’s PIN code', async () => {
    const [kabir] = await db.select().from(users).where(eq(users.mobile, '+919811027364'))
    await signInAs(kabir!.id)
    expect(await getSavedPin()).toBe('110017')
  })
})

describe('getWishlistView', () => {
  it('is empty for a visitor with nothing saved', async () => {
    expect(await getWishlistView()).toEqual({ signedIn: false, pieces: [], unavailable: [] })
  })

  it('shows each saved piece with live stock by size, the size chosen and the newest first', async () => {
    const ink = await productId('the-ink-coat')
    const gloves = await productId('the-driving-gloves')
    await toggleWishlist(ink)
    await new Promise((r) => setTimeout(r, 5))
    await toggleWishlist(gloves)
    await setWishlistSize(ink, 'M')

    const view = await getWishlistView()
    expect(view.signedIn).toBe(false)
    expect(view.pieces.map((p) => p.name)).toEqual(['The Driving Gloves', 'The Ink Coat'])

    const coat = view.pieces[1]!
    expect(coat.href).toBe('/products/the-ink-coat')
    expect(coat.colour.name).toBe('Ink')
    expect(coat.size).toBe('M')
    expect(coat.image.src).toBe('/images/products/ink-coat/1-full-length.jpg')
    const live = await getStock(ink)
    expect(coat.sizes.map((s) => [s.size, s.stock])).toEqual(
      ['XS', 'S', 'M', 'L', 'XL'].map((size) => {
        const variant = coat.sizes.find((s) => s.size === size)!
        return [size, live[variant.variantId]]
      }),
    )
    // As seeded: two left in M and none in L, in Ink.
    expect(coat.sizes.find((s) => s.size === 'M')?.stock).toBe(2)
    expect(coat.sizes.find((s) => s.size === 'L')?.stock).toBe(0)
    // Every size offered is the colour shown.
    const [inkColour] = await db
      .select({ id: productColours.id })
      .from(productColours)
      .where(and(eq(productColours.productId, ink), eq(productColours.name, 'Ink')))
    const rows = await db.select({ id: variants.id, colourId: variants.colourId }).from(variants).where(eq(variants.productId, ink))
    for (const size of coat.sizes) expect(rows.find((r) => r.id === size.variantId)?.colourId).toBe(inkColour!.id)

    // A piece no longer sold drops out; a size no longer made is forgotten.
    await setWishlistSize(gloves, '12')
    await db.update(products).set({ status: 'archived' }).where(eq(products.id, ink))
    try {
      const after = await getWishlistView()
      expect(after.pieces.map((p) => p.name)).toEqual(['The Driving Gloves'])
      expect(after.pieces[0]!.size).toBeNull()
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.id, ink))
    }
  })

  it('puts a removed piece back with its colour and size in one step (Undo)', async () => {
    const ink = await productId('the-ink-coat')
    const [loden] = await db
      .select({ id: productColours.id })
      .from(productColours)
      .where(and(eq(productColours.productId, ink), eq(productColours.name, 'Loden')))
    expect(await toggleWishlist(ink)).toBe(true)
    expect(await toggleWishlist(ink)).toBe(false)
    expect((await getWishlistView()).pieces).toEqual([])

    expect(await restoreWishlistAction(ink, { colourId: loden!.id, size: 'M' })).toBe(true)
    const [coat] = (await getWishlistView()).pieces
    expect(coat?.colour.name).toBe('Loden')
    expect(coat?.size).toBe('M')
    // Its sizes are the colour saved.
    const lodenVariants = await db.select({ id: variants.id }).from(variants).where(eq(variants.colourId, loden!.id))
    expect(coat!.sizes.every((s) => lodenVariants.some((v) => v.id === s.variantId))).toBe(true)

    // Already there: nothing changes. Nonsense is refused.
    expect(await restoreWishlistAction(ink, { size: 'XL' })).toBe(true)
    expect((await getWishlistView()).pieces.map((p) => [p.name, p.size])).toEqual([['The Ink Coat', 'M']])
    expect(await restoreWishlistAction(-4)).toBe(false)
    expect(await restoreWishlistAction(1.5)).toBe(false)
  })

  it('keeps each visitor’s wishlist to themselves', async () => {
    const ink = await productId('the-ink-coat')
    expect(await toggleWishlist(ink)).toBe(true)
    const first = new Map(jar)

    // Another browser sees nothing of it and cannot change it.
    jar.clear()
    expect((await getWishlistView()).pieces).toEqual([])
    await toggleWishlist(await productId('the-driving-gloves'))
    await setWishlistSize(ink, 'S')
    expect((await getWishlistView()).pieces.map((p) => p.name)).toEqual(['The Driving Gloves'])

    jar.clear()
    for (const [name, value] of first) jar.set(name, value)
    const [coat] = (await getWishlistView()).pieces
    expect(coat?.name).toBe('The Ink Coat')
    expect(coat?.size).toBeNull()
  })

  it('says when the shopper is signed in', async () => {
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    await signInAs(ananya!.id)
    const view = await getWishlistView()
    expect(view.signedIn).toBe(true)
  })
})
