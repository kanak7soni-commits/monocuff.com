import { execSync } from 'node:child_process'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser } from './setup'
import { getProduct, getStock, listProducts } from '@/server/catalog'
import { PRODUCTS } from '@/server/data/catalogue'
import { SHOWN_PRODUCTS } from '../shown-products'
import { db } from '@/server/db/client'
import { productColours, products, users, variants, wishlistItems } from '@/server/db/schema'
import { readProductSlugs } from '@/server/product-paths'
import { getCompleteTheLook, getYouMayAlsoLike, sideOf } from '@/server/related'
import { addToBag, getCart, moveLineToWishlist, moveSavedToBag, removeLine } from '@/server/cart'
import { getViewer, signInAs } from '@/server/session'
import { getSavedPin, getWishlistView } from '@/server/shopper'
import BagPage from '@/app/(shop)/bag/page'
import { addToWishlist, getWishlist, removeFromWishlist, setWishlistSize } from '@/server/wishlist'
import { setWishlistAction, setWishlistSizeAction } from '@/app/actions/wishlist'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

beforeEach(() => jar.clear())

async function productId(slug: string): Promise<number> {
  const [row] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug))
  if (!row) throw new Error(`No product ${slug}`)
  return row.id
}

/** Sets the pieces staff chose to wear with a product (Catalogue, Products: Complete the look). */
async function setLook(slug: string, look: string[] | undefined) {
  const [row] = await db.select({ details: products.details }).from(products).where(eq(products.slug, slug))
  await db.update(products).set({ details: { ...row!.details, completeTheLook: look } }).where(eq(products.slug, slug))
}

async function setStatus(slugs: string[], status: 'active' | 'archived') {
  await db.update(products).set({ status }).where(inArray(products.slug, slugs))
}

describe('the catalogue agrees with the size guide and the product page', () => {
  it('measures every product at the four points on its drawing, with the size guide’s labels', () => {
    for (const product of PRODUCTS) {
      // A shirt's length starts at the collar seam, a T-shirt's at the shoulder beside the neckline.
      const length = product.sizeSystem === 't-shirt' ? 'Length, from the shoulder' : 'Length, centre back'
      const labels: Record<string, string> = { A: 'Chest, laid flat', B: length, C: 'Sleeve, from the shoulder seam', D: 'Shoulder, seam to seam' }
      const measurements = product.details.measurements ?? []
      expect(measurements.map((m) => m.point), product.slug).toEqual(['A', 'B', 'C', 'D'])
      for (const m of measurements) {
        expect(labels[m.point!]).toBe(m.label)
        expect(Object.keys(m.bySize)).toEqual(product.sizes)
      }
    }
  })

  it('gives the regular shirts the size chart’s garment, and the Cuban collar shirts their boxier cut', async () => {
    const oxford = await getProduct('the-oxford-shirt')
    const figures = (label: string) => oxford!.details.measurements!.find((m) => m.label === label)!.bySize
    // Half the size chart's shirt chest (102 to 127 cm), laid flat.
    expect(figures('Chest, laid flat')).toEqual({ S: 51, M: 53.5, L: 56, XL: 58.5, XXL: 61, '3XL': 63.5 })
    expect(figures('Length, centre back')).toEqual({ S: 72, M: 74, L: 76, XL: 78, XXL: 79, '3XL': 80 })
    expect(figures('Sleeve, from the shoulder seam')).toEqual({ S: 62, M: 63.5, L: 65, XL: 65.5, XXL: 66, '3XL': 66.5 })
    expect(figures('Shoulder, seam to seam')).toEqual({ S: 43, M: 44.5, L: 46, XL: 47.5, XXL: 49, '3XL': 50.5 })

    const cuban = await getProduct('the-cuban-collar-shirt')
    expect(cuban!.details.measurements!.map((m) => [m.point, m.bySize['L']])).toEqual([
      ['A', 58],
      ['B', 73],
      ['C', 24],
      ['D', 47.5],
    ])
  })

  it('shows each colour’s photographs, front, back, collar and cuff, then the drawing', async () => {
    const oxford = await getProduct('the-oxford-shirt')
    expect(oxford!.images.map((i) => i.src.split('/').pop())).toEqual([
      ...['white', 'sky', 'pink', 'sage'].flatMap((colour) => [`${colour}-front.jpg`, `${colour}-back.jpg`, `${colour}-collar.jpg`, `${colour}-cuff.jpg`]),
      'flat.svg',
    ])
    for (const photograph of oxford!.images.filter((i) => i.role !== 'flat')) expect([photograph.width, photograph.height]).toEqual([1600, 2000])
    expect(oxford!.images.find((i) => i.src.endsWith('sky-front.jpg'))!.alt).toBe('The Oxford Shirt in sky, laid flat, seen from the front')
    const flat = oxford!.images.find((i) => i.role === 'flat')!
    expect(flat.alt).toContain('A for chest, B for length, C for sleeve and D for shoulder')
    expect(flat.caption).toBe('A for chest, B for length, C for sleeve and D for shoulder.')
    // The card leads with the first colour's front.
    const [card] = await listProducts({ slugs: ['the-oxford-shirt'] })
    expect(card!.image.src).toBe('/images/products/the-oxford-shirt/white-front.jpg')
  })
})

describe('getCompleteTheLook', () => {
  it('is empty for every starting shirt, so the section hides', async () => {
    for (const product of PRODUCTS) {
      expect(product.details.completeTheLook ?? [], product.slug).toEqual([])
      expect(await getCompleteTheLook(product.slug)).toEqual([])
    }
  })

  it('returns the pieces staff choose in their order, leaving out one no longer sold, and nothing for an unknown product', async () => {
    await setLook('the-oxford-shirt', ['the-denim-shirt', 'the-linen-shirt', 'the-chambray-shirt', 'the-oxford-shirt'])
    try {
      expect((await getCompleteTheLook('the-oxford-shirt')).map((c) => c.name)).toEqual(['The Denim Shirt', 'The Linen Shirt', 'The Chambray Shirt'])
      await setStatus(['the-chambray-shirt'], 'archived')
      expect((await getCompleteTheLook('the-oxford-shirt')).map((c) => c.slug)).toEqual(['the-denim-shirt', 'the-linen-shirt'])
      // One piece left is no look: it leads You may also like instead.
      await setStatus(['the-linen-shirt'], 'archived')
      expect(await getCompleteTheLook('the-oxford-shirt')).toEqual([])
      expect((await getYouMayAlsoLike('the-oxford-shirt')).items[0]!.slug).toBe('the-denim-shirt')
    } finally {
      await setStatus(['the-chambray-shirt', 'the-linen-shirt'], 'active')
      await setLook('the-oxford-shirt', undefined)
    }
    expect(await getCompleteTheLook('the-velvet-shirt')).toEqual([])
  })
})

describe('getYouMayAlsoLike', () => {
  it('offers the rest of the category first, with its real count, then the newest shirts, never this one', async () => {
    const { items, category } = await getYouMayAlsoLike('the-oxford-shirt')
    const [{ count }] = (await db.execute(
      sql`select count(*)::int as count from products p join categories c on c.id = p.category_id
          where c.slug = 'oxford-shirts' and p.status = 'active' and p.side = 'men'`,
    )) as unknown as [{ count: number }]
    // Oxford keeps its capital inside the sentence, as everywhere in the shop; linen does not.
    expect(category).toEqual({ label: `All Oxford shirts (${count})`, href: '/men/oxford-shirts', count })
    expect((await getYouMayAlsoLike('the-linen-shirt')).category?.label).toBe('All linen shirts (2)')
    expect(items).toHaveLength(4)
    expect(items.map((c) => c.slug)).not.toContain('the-oxford-shirt')
    for (const card of items.slice(0, count - 1)) expect((await getProduct(card.slug))!.category.slug).toBe('oxford-shirts')
    expect(new Set(items.map((c) => c.slug)).size).toBe(items.length)
  })

  it('links the category only while it holds another shirt, and lists every piece under Men', async () => {
    expect(sideOf('unisex')).toBe('men')
    await setStatus(['the-chambray-shirt'], 'archived')
    try {
      const alone = await getYouMayAlsoLike('the-denim-shirt')
      expect(alone.category).toBeNull()
      expect(alone.items).toHaveLength(4)
      expect(alone.items.map((c) => c.slug)).not.toContain('the-denim-shirt')
    } finally {
      await setStatus(['the-chambray-shirt'], 'active')
    }
    expect((await getYouMayAlsoLike('the-denim-shirt')).category?.href).toBe('/men/denim-shirts')
  })

  it('returns nothing for an unknown product', async () => {
    expect(await getYouMayAlsoLike('the-velvet-shirt')).toEqual({ items: [], category: null })
  })
})

describe('readProductSlugs', () => {
  it('lists every product on sale, for the proxy to answer any other address with a 404', async () => {
    const slugs = await readProductSlugs()
    expect(new Set(slugs)).toEqual(new Set(SHOWN_PRODUCTS.map((p) => p.slug)))
    await setStatus(['the-pinstripe-shirt'], 'archived')
    try {
      const after = await readProductSlugs()
      expect(after).not.toContain('the-pinstripe-shirt')
      expect(after).toContain('the-oxford-shirt')
    } finally {
      await setStatus(['the-pinstripe-shirt'], 'active')
    }
  })
})

describe('a product’s photographs', () => {
  it('each say which colour they show, and the drawing none', async () => {
    const { colours, images } = (await getProduct('the-oxford-shirt'))!
    for (const colour of colours) {
      const own = images
        .filter((image) => image.colourId === colour.id)
        .map((image) => image.src.split('/').pop())
        .sort()
      const name = colour.name.toLowerCase()
      expect(own).toEqual([`${name}-back.jpg`, `${name}-collar.jpg`, `${name}-cuff.jpg`, `${name}-front.jpg`])
    }
    expect(images.filter((image) => image.colourId === null).map((image) => image.src)).toEqual(['/images/products/the-oxford-shirt/flat.svg'])
  })
})

describe('getSavedPin', () => {
  it('is null for a visitor and the saved address’s PIN code once signed in, on the product page and in the bag', async () => {
    const [ananya] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    expect(await getSavedPin()).toBeNull()
    const { variants: sizes } = (await getProduct('the-oxford-shirt'))!
    expect(await addToBag(sizes.find((v) => v.size === 'M')!.id)).toMatchObject({ ok: true, cart: { savedPin: null } })
    await signInAs(ananya!.id)
    expect(await getSavedPin()).toBe('400050')
    expect((await getCart()).savedPin).toBe('400050')
  })

  it('never offers another customer’s PIN code', async () => {
    const [kabir] = await db.select().from(users).where(eq(users.mobile, '+919811027364'))
    await signInAs(kabir!.id)
    expect(await getSavedPin()).toBe('110017')
  })
})

/** The id of a product's colour, by the names both are shown with. */
async function colourId(slug: string, name: string): Promise<number> {
  const [row] = await db
    .select({ id: productColours.id })
    .from(productColours)
    .innerJoin(products, eq(products.id, productColours.productId))
    .where(and(eq(products.slug, slug), eq(productColours.name, name)))
  if (!row) throw new Error(`No ${slug} in ${name}`)
  return row.id
}

/** Moves an item to the bag's wishlist from the bag, as its "Move to wishlist" does. */
async function moveFromBag(slug: string, colour: string, size: string) {
  const [variant] = await db
    .select({ id: variants.id })
    .from(variants)
    .where(and(eq(variants.colourId, await colourId(slug, colour)), eq(variants.size, size)))
  const added = await addToBag(variant!.id)
  if (!added.ok) throw new Error(added.message)
  const moved = await moveLineToWishlist(added.cart.lines.find((line) => line.variantId === variant!.id)!.id)
  if (!moved.ok) throw new Error(moved.message)
}

/** What the wishlist page shows: each entry's name with its colour, and its size. */
const shown = async () => (await getWishlistView()).pieces.map((piece) => [piece.title, piece.size])

describe('getWishlistView', () => {
  it('is empty for a visitor with nothing saved', async () => {
    expect(await getWishlistView()).toEqual({ signedIn: false, pieces: [], unavailable: [] })
  })

  it('shows each saved piece with live stock by size, the size chosen and the newest first', async () => {
    const oxford = await productId('the-oxford-shirt')
    const denim = await productId('the-denim-shirt')
    const white = await colourId('the-oxford-shirt', 'White')
    await addToWishlist(oxford)
    await new Promise((r) => setTimeout(r, 5))
    await addToWishlist(denim)
    await setWishlistSize(oxford, white, 'M')

    const view = await getWishlistView()
    expect(view.signedIn).toBe(false)
    expect(view.pieces.map((p) => p.name)).toEqual(['The Denim Shirt', 'The Oxford Shirt'])

    const shirt = view.pieces[1]!
    expect(shirt.href).toBe('/products/the-oxford-shirt')
    expect(shirt.colour.name).toBe('White')
    expect(shirt.size).toBe('M')
    expect(shirt.image.src).toBe('/images/products/the-oxford-shirt/white-front.jpg')
    const live = await getStock(oxford)
    expect(shirt.sizes.map((s) => [s.size, s.stock])).toEqual(
      ['S', 'M', 'L', 'XL', 'XXL', '3XL'].map((size) => {
        const variant = shirt.sizes.find((s) => s.size === size)!
        return [size, live[variant.variantId]]
      }),
    )
    // As seeded: fourteen in M and none in 3XL, in white.
    expect(shirt.sizes.find((s) => s.size === 'M')?.stock).toBe(14)
    expect(shirt.sizes.find((s) => s.size === '3XL')?.stock).toBe(0)
    // Every size offered is the colour shown.
    const rows = await db.select({ id: variants.id, colourId: variants.colourId }).from(variants).where(eq(variants.productId, oxford))
    for (const size of shirt.sizes) expect(rows.find((r) => r.id === size.variantId)?.colourId).toBe(white)

    // A piece no longer sold drops out; a size no longer made is forgotten.
    await setWishlistSize(denim, view.pieces[0]!.colour.id, '5XL')
    await db.update(products).set({ status: 'archived' }).where(eq(products.id, oxford))
    try {
      const after = await getWishlistView()
      expect(after.pieces.map((p) => p.name)).toEqual(['The Denim Shirt'])
      expect(after.pieces[0]!.size).toBeNull()
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.id, oxford))
    }
  })

  it('keeps each colour of a shirt on its own, moved from the bag one after the other', async () => {
    await moveFromBag('the-oxford-shirt', 'White', 'M')
    await moveFromBag('the-oxford-shirt', 'Pink', 'M')
    expect(await shown()).toEqual([
      ['The Oxford Shirt in Pink', 'M'],
      ['The Oxford Shirt in White', 'M'],
    ])
    expect((await getWishlist()).length).toBe(2)
    // The bag page lists both below, each ready to move back in its own colour.
    const { wishlist } = (await BagPage()).props.children.props
    expect(wishlist).toMatchObject([
      { title: 'The Oxford Shirt in Pink', detail: 'Pink, size M (40)', href: '/products/the-oxford-shirt?colour=pink' },
      { title: 'The Oxford Shirt in White', detail: 'White, size M (40)', href: '/products/the-oxford-shirt' },
    ])
    expect(wishlist[0].variantId).not.toBe(wishlist[1].variantId)

    // Pink again, in another size: the same entry, in the size moved last. One saved without a size keeps the one it has.
    await moveFromBag('the-oxford-shirt', 'Pink', 'L')
    const oxford = await productId('the-oxford-shirt')
    const [pink, white] = [await colourId('the-oxford-shirt', 'Pink'), await colourId('the-oxford-shirt', 'White')]
    expect(await addToWishlist(oxford, { colourId: pink })).toBe(true)
    expect(await shown()).toEqual([
      ['The Oxford Shirt in Pink', 'L'],
      ['The Oxford Shirt in White', 'M'],
    ])
    // A size chosen, and a colour taken out, leave the other colour as it is.
    await setWishlistSizeAction(oxford, white, 'S')
    expect(await setWishlistAction(oxford, { colourId: pink }, false)).toEqual({ ok: true, saved: false, size: 'L' })
    expect(await shown()).toEqual([['The Oxford Shirt in White', 'S']])
  })

  it('moves to the bag once, however often it is pressed, and stays saved when it cannot', async () => {
    const oxford = await productId('the-oxford-shirt')
    const pink = await colourId('the-oxford-shirt', 'Pink')
    const [variant] = await db.select().from(variants).where(and(eq(variants.productId, oxford), eq(variants.colourId, pink), eq(variants.size, 'M')))
    const stock = (left: number) => db.update(variants).set({ stock: left }).where(eq(variants.id, variant!.id))
    await addToWishlist(oxford, { colourId: pink, size: 'M' })
    try {
      await stock(0)
      expect(await moveSavedToBag(variant!.id, oxford, pink)).toEqual({ ok: false, message: 'Size M is sold out.' })
      expect(await shown()).toEqual([['The Oxford Shirt in Pink', 'M']])
      await stock(5)
      // The answer to the first press never arrived, say, or another tab was quicker.
      for (let press = 1; press <= 2; press++) {
        expect(await moveSavedToBag(variant!.id, oxford, pink)).toMatchObject({ ok: true, cart: { lines: [{ variantId: variant!.id, quantity: 1 }] } })
        expect(await shown()).toEqual([])
      }
      // Removed from the wishlist in another tab: it is in neither list, and the answer says so.
      await removeLine((await getCart()).lines[0]!.id)
      expect(await moveSavedToBag(variant!.id, oxford, pink)).toMatchObject({ ok: false, message: 'This item is no longer in your wishlist.', cart: { lines: [] } })
    } finally {
      await stock(variant!.stock)
    }
  })

  it('shows what was saved in a colour deleted or taken off the shop since in the first colour, once, and takes it out whole', async () => {
    const oxford = await productId('the-oxford-shirt')
    const [pink, white, sky] = [await colourId('the-oxford-shirt', 'Pink'), await colourId('the-oxford-shirt', 'White'), await colourId('the-oxford-shirt', 'Sky')]
    const hide = (colour: number, hidden: boolean) => db.update(productColours).set({ hidden }).where(eq(productColours.id, colour))
    await addToWishlist(oxford, { colourId: pink, size: 'L' })
    await addToWishlist(oxford, { colourId: sky, size: 'S' })
    // One whose colour has been deleted holds none.
    await db.insert(wishlistItems).values({ sessionId: (await getViewer())!.sessionId, productId: oxford, colourId: null, size: 'XL' })
    try {
      await hide(pink, true)
      expect(await shown()).toEqual([
        ['The Oxford Shirt in White', 'XL'],
        ['The Oxford Shirt in Sky', 'S'],
      ])
      expect(await getWishlist()).toEqual([
        { productId: oxford, colourId: white, size: 'XL' },
        { productId: oxford, colourId: sky, size: 'S' },
      ])
      // Saved in that colour too, it is still there once, in the size chosen for it.
      await addToWishlist(oxford, { colourId: white, size: 'M' })
      expect(await shown()).toEqual([
        ['The Oxford Shirt in White', 'M'],
        ['The Oxford Shirt in Sky', 'S'],
      ])
      // The colour hidden is no longer one to save: the first is.
      expect(await addToWishlist(oxford, { colourId: pink })).toBe(true)
      expect((await getWishlist()).length).toBe(2)
      await removeFromWishlist(oxford, white)
      expect(await shown()).toEqual([['The Oxford Shirt in Sky', 'S']])
      expect(await db.select().from(wishlistItems).where(eq(wishlistItems.sessionId, (await getViewer())!.sessionId))).toHaveLength(1)

      // Taken out on a page drawn before its colour was hidden, it goes alone.
      await hide(pink, false)
      await addToWishlist(oxford, { colourId: white })
      await addToWishlist(oxford, { colourId: pink })
      await hide(pink, true)
      await removeFromWishlist(oxford, pink)
      expect(await shown()).toEqual([
        ['The Oxford Shirt in White', null],
        ['The Oxford Shirt in Sky', 'S'],
      ])
    } finally {
      await hide(pink, false)
    }
  })

  it('puts a removed piece back with its colour and size in one step (Undo)', async () => {
    const oxford = await productId('the-oxford-shirt')
    const sky = await colourId('the-oxford-shirt', 'Sky')
    expect(await setWishlistAction(oxford, { colourId: sky, size: 'M' }, true)).toEqual({ ok: true, saved: true })
    // What Undo needs comes back with the answer: a heart on a card does not know the size.
    expect(await setWishlistAction(oxford, { colourId: sky }, false)).toEqual({ ok: true, saved: false, size: 'M' })
    expect((await getWishlistView()).pieces).toEqual([])

    expect(await setWishlistAction(oxford, { colourId: sky, size: 'M' }, true)).toEqual({ ok: true, saved: true })
    const [shirt] = (await getWishlistView()).pieces
    expect(shirt?.colour.name).toBe('Sky')
    expect(shirt?.size).toBe('M')
    // Its sizes and its photograph are the colour saved.
    const skyVariants = await db.select({ id: variants.id }).from(variants).where(eq(variants.colourId, sky))
    expect(shirt!.sizes.every((s) => skyVariants.some((v) => v.id === s.variantId))).toBe(true)
    expect(shirt!.image.src).toBe('/images/products/the-oxford-shirt/sky-front.jpg')
    // The bag lists it below in the same colour and size, ready to move.
    const bag = await BagPage()
    const skyM = shirt!.sizes.find((s) => s.size === 'M')!
    expect(bag.props.children.props.wishlist).toMatchObject([
      { detail: 'Sky, size M (40)', image: { src: '/images/products/the-oxford-shirt/sky-front.jpg' }, variantId: skyM.variantId, soldOut: skyM.stock < 1 },
    ])

    expect(shirt!.href).toBe('/products/the-oxford-shirt?colour=sky')
  })

  it('does what a heart asks for, whatever another tab has done meanwhile', async () => {
    const oxford = await productId('the-oxford-shirt')
    const white = { colourId: await colourId('the-oxford-shirt', 'White') }
    // Saved in one tab; a second one, drawn before, still says "Add to wishlist".
    expect(await setWishlistAction(oxford, white, true)).toEqual({ ok: true, saved: true })
    expect(await setWishlistAction(oxford, white, true)).toEqual({ ok: true, saved: true })
    expect(await shown()).toEqual([['The Oxford Shirt in White', null]])
    // And the other way round.
    expect(await setWishlistAction(oxford, white, false)).toEqual({ ok: true, saved: false, size: null })
    expect(await setWishlistAction(oxford, white, false)).toEqual({ ok: true, saved: false, size: null })
    expect(await shown()).toEqual([])
    // Nonsense is refused.
    for (const id of [-4, 1.5]) expect(await setWishlistAction(id, white, true)).toEqual({ ok: false, message: 'This item is no longer available.' })
  })

  it('saves a shirt in the colour and size chosen on its page, and nothing a request makes up', async () => {
    const oxford = await productId('the-oxford-shirt')
    const pink = await colourId('the-oxford-shirt', 'Pink')
    const white = await colourId('the-oxford-shirt', 'White')
    expect(await setWishlistAction(oxford, { colourId: pink, size: 'L' }, true)).toEqual({ ok: true, saved: true })
    const [shirt] = (await getWishlistView()).pieces
    expect(shirt).toMatchObject({ colour: { name: 'Pink' }, size: 'L', href: '/products/the-oxford-shirt?colour=pink', image: { src: '/images/products/the-oxford-shirt/pink-front.jpg' } })
    expect(await setWishlistAction(oxford, { colourId: pink }, false)).toMatchObject({ saved: false })

    // Another shirt's colour is not saved with it, nor what is no colour or size at all: it is saved in its first.
    for (const choice of [{ colourId: await colourId('the-denim-shirt', 'Indigo') }, { colourId: -1, size: 'x'.repeat(200) }, { colourId: '1 or 1=1', size: 4 }, null] as never[]) {
      expect(await setWishlistAction(oxford, choice, true)).toEqual({ ok: true, saved: true })
      expect((await getWishlistView()).pieces).toMatchObject([{ colour: { name: 'White' }, size: null, href: '/products/the-oxford-shirt' }])
      expect(await setWishlistAction(oxford, { colourId: white }, false)).toMatchObject({ saved: false })
    }
  })

  it('keeps each visitor’s wishlist to themselves', async () => {
    const oxford = await productId('the-oxford-shirt')
    const white = await colourId('the-oxford-shirt', 'White')
    expect(await addToWishlist(oxford)).toBe(true)
    // Another browser sees nothing of it and cannot change it.
    await asBrowser(newBrowser(), async () => {
      expect((await getWishlistView()).pieces).toEqual([])
      await addToWishlist(await productId('the-denim-shirt'))
      await setWishlistSize(oxford, white, 'S')
      await removeFromWishlist(oxford, white)
      expect((await getWishlistView()).pieces.map((p) => p.name)).toEqual(['The Denim Shirt'])
    })
    expect(await shown()).toEqual([['The Oxford Shirt in White', null]])
  })

  it('joins the account’s by product and colour as the shopper signs in, the sizes chosen in this browser kept', async () => {
    const [kabir] = await db.select().from(users).where(eq(users.mobile, '+919811027364'))
    const oxford = await productId('the-oxford-shirt')
    const [pink, white, sky] = [await colourId('the-oxford-shirt', 'Pink'), await colourId('the-oxford-shirt', 'White'), await colourId('the-oxford-shirt', 'Sky')]
    await asBrowser(newBrowser(), async () => {
      await signInAs(kabir!.id)
      await addToWishlist(oxford, { colourId: pink, size: 'M' })
      await addToWishlist(oxford, { colourId: sky, size: 'S' })
    })
    // As a guest: White, then Pink in another size, then Sky without one.
    await addToWishlist(oxford, { colourId: white, size: 'XL' })
    await addToWishlist(oxford, { colourId: pink, size: 'L' })
    await addToWishlist(oxford, { colourId: sky })
    await signInAs(kabir!.id)
    expect(await shown()).toEqual([
      ['The Oxford Shirt in White', 'XL'],
      ['The Oxford Shirt in Sky', 'S'],
      ['The Oxford Shirt in Pink', 'L'],
    ])
    expect((await getWishlistView()).signedIn).toBe(true)
  })
})
