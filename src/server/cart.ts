import 'server-only'

import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { totals, type Totals } from '@/lib/pricing'
import type { ShopRules } from '@/lib/shop-rules'
import type { Paise } from '@/lib/money'
import { leadPhotographs } from '@/lib/product-page'
import { isOnSale, type ShopScope } from '@/lib/sides'
import { sizeLabel } from '@/lib/size-chart'
import { asSizeSystem } from '@/lib/sizes'
import { sellableWhere } from './catalog'
import { db, type Tx } from './db/client'
import { cartLines, carts, categories, productColours, productImages, products, variants } from './db/schema'
import { variantOffered } from './off-shop'
import { getViewer, requireViewer, type Viewer } from './session'
import { getShopRules, getSizeCharts } from './site'
import { getShopScope } from './site/sides'
import { addToWishlist } from './wishlist'
import { NO_LONGER_AVAILABLE } from '@/lib/no-longer-available'

export { NO_LONGER_AVAILABLE }

export const MAX_PER_LINE = 5

export interface CartLineView {
  id: number
  variantId: number
  productId: number
  productSlug: string
  href: string
  name: string
  fabricLine: string
  colourName: string
  size: string
  sizeLabel: string
  quantity: number
  /** The most this line can hold: stock, capped at five. */
  maxQuantity: number
  stock: number
  unitPrice: Paise
  lineTotal: Paise
  image: { src: string; width: number; height: number; alt: string; position?: string }
  /** Sold as not returnable (src/lib/refunds.ts, NO_RETURNS_NOTE). */
  noReturns?: true
}

export interface CartView {
  id: string | null
  /** The lines that can be ordered: counted, priced and charged. */
  lines: CartLineView[]
  /**
   * Lines of pieces taken off the shop with their side (spec/SIDES.md §13.1), their category
   * (STITCHFORD.md §4.6), their colour or their size (Catalogue, Products): kept until the customer removes them, never counted, priced or charged;
   * ordinary lines again when it is shown again. (A product archived or made a draft again stays
   * among `lines`, as it always did, and checkout refuses it.)
   */
  unavailable: CartLineView[]
  totals: Totals
}

/** An empty bag, with what the store's rules say of a total of nothing. */
function emptyView(rules: ShopRules): CartView {
  return { id: null, lines: [], unavailable: [], totals: totals([], rules) }
}

async function findCart(viewer: Viewer) {
  const where = viewer.userId ? eq(carts.userId, viewer.userId) : eq(carts.sessionId, viewer.sessionId)
  const [cart] = await db.select().from(carts).where(where).limit(1)
  return cart ?? null
}

async function findOrCreateCart(viewer: Viewer) {
  const existing = await findCart(viewer)
  if (existing) return existing
  // Two first additions at once (a double click) both find no bag; the second uses the first's.
  const [created] = await db
    .insert(carts)
    .values(viewer.userId ? { userId: viewer.userId } : { sessionId: viewer.sessionId })
    .onConflictDoNothing()
    .returning()
  const cart = created ?? (await findCart(viewer))
  if (!cart) throw new Error('Could not create a bag')
  return cart
}

/** The viewer's bag with live stock and totals. Request-time: use inside Suspense or actions. */
export async function getCart(): Promise<CartView> {
  const [viewer, rules] = await Promise.all([getViewer(), getShopRules()])
  if (!viewer) return emptyView(rules)
  const cart = await findCart(viewer)
  if (!cart) return emptyView(rules)
  return loadCart(cart, rules)
}

export async function getBagCount(): Promise<number> {
  const cart = await getCart()
  return cart.totals.itemCount
}

async function loadCart(cart: typeof carts.$inferSelect, rules?: ShopRules, scope?: ShopScope): Promise<CartView> {
  const [rows, live, charts] = await Promise.all([db
    .select({
      line: cartLines,
      variant: variants,
      product: products,
      colour: productColours,
      categoryHidden: categories.hidden,
      offered: sql<boolean>`${variantOffered}`,
      sizeCount: sql<number>`(select count(distinct s.size) from ${variants} s where s.product_id = ${products}.${sql.identifier('id')})::int`,
    })
    .from(cartLines)
    .innerJoin(variants, eq(variants.id, cartLines.variantId))
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(eq(cartLines.cartId, cart.id))
    .orderBy(asc(cartLines.addedAt)), scope ?? getShopScope(), getSizeCharts()])
  const productIds = [...new Set(rows.map((r) => r.product.id))]
  const images = productIds.length
    ? await db
        .select()
        .from(productImages)
        .where(and(inArray(productImages.productId, productIds), eq(productImages.role, 'main')))
    : []
  const views = rows.map(({ line, variant, product, colour, sizeCount }): CartLineView => {
    // The colour in the bag, photographed in that colour when it has its own photographs.
    const img = leadPhotographs(
      images.filter((i) => i.productId === product.id),
      [],
      colour.id,
    ).main
    return {
      id: line.id,
      variantId: variant.id,
      productId: product.id,
      productSlug: product.slug,
      href: `/products/${product.slug}`,
      name: product.name,
      fabricLine: product.fabricLine,
      colourName: colour.name,
      size: variant.size,
      sizeLabel: sizeLabel(asSizeSystem(product.sizeSystem, sizeCount), variant.size, charts),
      quantity: line.quantity,
      maxQuantity: Math.min(MAX_PER_LINE, Math.max(variant.stock, line.quantity)),
      stock: variant.stock,
      unitPrice: product.price,
      lineTotal: product.price * line.quantity,
      image: img
        ? { src: img.src, width: img.width, height: img.height, alt: img.alt, ...(img.position ? { position: img.position } : {}) }
        : { src: '/images/products/placeholders/shirt.svg', width: 200, height: 300, alt: product.name },
      ...(product.details.noReturns ? { noReturns: true as const } : {}),
    }
  })
  // The sellable rule (SIDES.md §2.4, STITCHFORD.md §4.6): only lines of the sides open, the
  // categories shown, and the colours and sizes offered are counted and priced.
  const sellable = rows.map((r) => r.offered && isOnSale({ side: r.product.side, categoryHidden: r.categoryHidden }, live))
  const lines = views.filter((_, i) => sellable[i])
  const unavailable = views.filter((_, i) => !sellable[i])
  const pricedInput = rows.filter((_, i) => sellable[i]).map((r) => ({ unitPrice: r.product.price, quantity: r.line.quantity, gstRule: r.product.gstRule }))
  return { id: cart.id, lines, unavailable, totals: totals(pricedInput, rules ?? (await getShopRules())) }
}

export type BagResult = { ok: true; cart: CartView } | { ok: false; message: string }

export async function addToBag(variantId: number, quantity = 1): Promise<BagResult> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PER_LINE) {
    return { ok: false, message: 'Please choose a quantity between 1 and 5.' }
  }
  const scope = await getShopScope()
  const [variant] = await db
    .select({ stock: variants.stock, size: variants.size, name: products.name })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(variants.id, variantId), variantOffered, sellableWhere(scope)))
    .limit(1)
  if (!variant) return { ok: false, message: NO_LONGER_AVAILABLE }
  if (variant.stock < 1) return { ok: false, message: `Size ${variant.size} is sold out.` }

  const viewer = await requireViewer()
  const cart = await findOrCreateCart(viewer)
  const [existing] = await db
    .select()
    .from(cartLines)
    .where(and(eq(cartLines.cartId, cart.id), eq(cartLines.variantId, variantId)))
    .limit(1)
  const allowed = Math.min(MAX_PER_LINE, variant.stock)
  const refusal = (held: number): BagResult => ({
    ok: false,
    message:
      allowed === MAX_PER_LINE
        ? 'You can add up to 5 of each item. For larger orders, please contact customer care.'
        : `Only ${variant.stock} left in ${variant.size}.${held > 0 ? ` You already have ${held} in your bag.` : ''}`,
  })
  if ((existing?.quantity ?? 0) + quantity > allowed) return refusal(existing?.quantity ?? 0)
  // One statement adds the line or adds to it, within the limit, so two additions at once (a
  // double click, two tabs) can neither fail on each other nor take the line past the limit.
  const [saved] = await db
    .insert(cartLines)
    .values({ cartId: cart.id, variantId, quantity })
    .onConflictDoUpdate({
      target: [cartLines.cartId, cartLines.variantId],
      set: { quantity: sql`${cartLines.quantity} + excluded.quantity` },
      setWhere: sql`${cartLines.quantity} + excluded.quantity <= ${allowed}`,
    })
    .returning({ id: cartLines.id })
  if (!saved) {
    const [held] = await db
      .select({ quantity: cartLines.quantity })
      .from(cartLines)
      .where(and(eq(cartLines.cartId, cart.id), eq(cartLines.variantId, variantId)))
    return refusal(held?.quantity ?? 0)
  }
  return { ok: true, cart: await loadCart(cart) }
}

async function ownedLine(lineId: number) {
  const viewer = await getViewer()
  if (!viewer) return null
  const cart = await findCart(viewer)
  if (!cart) return null
  const [line] = await db
    .select({ line: cartLines, stock: variants.stock, side: products.side, categoryHidden: categories.hidden, offered: sql<boolean>`${variantOffered}` })
    .from(cartLines)
    .innerJoin(variants, eq(variants.id, cartLines.variantId))
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(cartLines.id, lineId), eq(cartLines.cartId, cart.id)))
    .limit(1)
  if (!line) return null
  const scope = await getShopScope()
  // A line of a side that is off, or a category, colour or size that is hidden, offers Remove only; an archived
  // piece's line is as it always was.
  return { cart, line: line.line, stock: line.stock, sellable: line.offered && isOnSale(line, scope) }
}

export async function setLineQuantity(lineId: number, quantity: number): Promise<BagResult> {
  const owned = await ownedLine(lineId)
  if (!owned) return { ok: false, message: 'This item is no longer in your bag.' }
  if (!Number.isInteger(quantity) || quantity < 0) return { ok: false, message: 'Please choose a valid quantity.' }
  if (quantity === 0) {
    await db.delete(cartLines).where(eq(cartLines.id, lineId))
  } else if (!owned.sellable) {
    // Only Remove is offered for a piece no longer available (SIDES.md §13.1).
    return { ok: false, message: NO_LONGER_AVAILABLE }
  } else {
    const allowed = Math.min(MAX_PER_LINE, owned.stock)
    if (quantity > allowed) {
      return { ok: false, message: owned.stock < MAX_PER_LINE ? `Only ${owned.stock} left in this size.` : 'You can add up to 5 of each item.' }
    }
    await db.update(cartLines).set({ quantity }).where(eq(cartLines.id, lineId))
  }
  return { ok: true, cart: await loadCart(owned.cart) }
}

export async function removeLine(lineId: number): Promise<BagResult> {
  return setLineQuantity(lineId, 0)
}

export async function moveLineToWishlist(lineId: number): Promise<BagResult> {
  const owned = await ownedLine(lineId)
  if (!owned) return { ok: false, message: 'This item is no longer in your bag.' }
  if (!owned.sellable) return { ok: false, message: NO_LONGER_AVAILABLE }
  const [variant] = await db.select().from(variants).where(eq(variants.id, owned.line.variantId)).limit(1)
  // A piece that cannot be saved (no longer on sale) stays in the bag rather than being lost.
  if (variant && !(await addToWishlist(variant.productId, { colourId: variant.colourId, size: variant.size }))) {
    return { ok: false, message: NO_LONGER_AVAILABLE }
  }
  await db.delete(cartLines).where(eq(cartLines.id, lineId))
  return { ok: true, cart: await loadCart(owned.cart) }
}

/**
 * Empties the bag after an order: the lines ordered (`variantIds`; every line when left out). Lines
 * of pieces no longer available were not ordered, so they stay until the customer removes them
 * (spec/SIDES.md §13.4).
 */
export async function emptyCart(cartId: string, tx: Tx | typeof db = db, variantIds?: readonly number[]): Promise<void> {
  await tx.delete(cartLines).where(variantIds ? and(eq(cartLines.cartId, cartId), inArray(cartLines.variantId, variantIds.length ? [...variantIds] : [-1])) : eq(cartLines.cartId, cartId))
}
