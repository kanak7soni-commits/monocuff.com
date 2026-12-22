import 'server-only'

import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { codeProblem, discountRowLabel, nextOffer, normaliseCode, type CodeOutcome, type DiscountLine } from '@/lib/discounts'
import { totals, type Totals } from '@/lib/pricing'
import { itemsLimit, overLimits, perItemLimit } from '@/lib/order-limits'
import { itemReturns } from '@/lib/return-terms'
import type { ShopRules } from '@/lib/shop-rules'
import type { Paise } from '@/lib/money'
import { leadPhotographs } from '@/lib/product-page'
import { isOnSale, type ShopScope } from '@/lib/sides'
import { packedSizeLabel, sizeLabel } from '@/lib/size-chart'
import { asSizeSystem } from '@/lib/sizes'
import { sellableWhere } from './catalog'
import { db, type Tx } from './db/client'
import { cartLines, carts, categories, productColours, productImages, products, variants } from './db/schema'
import { discountFor, getOffers, standingOf } from './discounts'
import { variantOffered } from './off-shop'
import { settleSales } from './sale-dates'
import { getViewer, requireViewer, type Viewer } from './session'
import { getShopRules, getSizeCharts } from './site'
import { getShopScope } from './site/sides'
import { heldByUnpaidOrders, releaseOverdueQuietly } from './unpaid-orders'
import { addToWishlist } from './wishlist'
import { NO_LONGER_AVAILABLE } from '@/lib/no-longer-available'

export { NO_LONGER_AVAILABLE }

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
  /** The most this line can hold: its stock, up to the store's limit for one item. */
  maxQuantity: number
  stock: number
  unitPrice: Paise
  /** The line at its price, before any discount. */
  lineTotal: Paise
  /** Its share of the bag's discount, for all its units. */
  discount: Paise
  image: { src: string; width: number; height: number; alt: string; position?: string }
  /** Sold as not returnable, or for exchange only, now (src/lib/return-terms.ts, itemReturns). */
  noReturns?: boolean
  exchangeOnly?: boolean
}

/** The discount on a bag: what its row says ("Any 2 shirts for ₹1,799", "Code WELCOME10") and what it takes off. */
export interface CartDiscount {
  code: string | null
  label: string
  amount: Paise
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
  /** The one discount that applies (STITCHFORD.md §6), already inside `totals`; null when none does. */
  discount: CartDiscount | null
  /** The code entered and what became of it; null when the bag holds none. */
  code: CodeOutcome | null
  /** "Add 1 more to get any 2 shirts for ₹1,799." while one or two more items would save more. */
  nextOffer: string | null
  /** The totals at a remote PIN code, when delivery there has a fee of its own; null when they are the same. */
  remoteTotals: Totals | null
  /** What must change before this bag can be ordered (src/lib/order-limits.ts), or null. */
  refusal: string | null
}

/** An empty bag, with what the store's rules say of a total of nothing. */
function emptyView(rules: ShopRules): CartView {
  return {
    id: null,
    lines: [],
    unavailable: [],
    totals: totals([], rules),
    discount: null,
    code: null,
    nextOffer: null,
    remoteTotals: null,
    refusal: null,
  }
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
  return loadCart(cart, viewer, rules)
}

export async function getBagCount(): Promise<number> {
  const cart = await getCart()
  return cart.totals.itemCount
}

async function loadCart(cart: typeof carts.$inferSelect, viewer: Viewer, rules: ShopRules, scope?: ShopScope): Promise<CartView> {
  // Items held by an order whose time to pay has run out are on sale again.
  await releaseOverdueQuietly()
  // A sale that has started or ended meanwhile changes what the lines cost.
  await settleSales()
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
  // What the customer's own order still waiting for its payment holds is theirs: checking out again
  // releases it first, so the bag never tells them that items they have reserved are sold out.
  const held = rows.some((r) => r.variant.stock < r.line.quantity) ? await heldByUnpaidOrders(viewer) : new Map<number, number>()
  const views = rows.map(({ line, variant, product, colour, sizeCount }): CartLineView => {
    const stock = variant.stock + (held.get(variant.id) ?? 0)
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
      sizeLabel: packedSizeLabel(sizeLabel(asSizeSystem(product.sizeSystem, sizeCount), variant.size, charts), product.details.piecesInPack),
      quantity: line.quantity,
      maxQuantity: Math.min(rules.maxPerItem, Math.max(stock, line.quantity)),
      stock,
      unitPrice: product.price,
      lineTotal: product.price * line.quantity,
      discount: 0,
      image: img
        ? { src: img.src, width: img.width, height: img.height, alt: img.alt, ...(img.position ? { position: img.position } : {}) }
        : { src: '/images/products/placeholders/shirt.svg', width: 200, height: 300, alt: product.name },
      ...itemReturns({ details: product.details, onSale: product.priorPrice !== null }, rules),
    }
  })
  // The sellable rule (SIDES.md §2.4, STITCHFORD.md §4.6): only lines of the sides open, the
  // categories shown, and the colours and sizes offered are counted and priced.
  const sellable = rows.map((r) => r.offered && isOnSale({ side: r.product.side, categoryHidden: r.categoryHidden }, live))
  const unavailable = views.filter((_, i) => !sellable[i])
  const ordered = rows.filter((_, i) => sellable[i])
  // The one discount the bag gets now, and each line's share of it. The mobile number is not known
  // here: a code that is not for this customer after all is refused when the order is placed.
  const now = new Date()
  const discountLines = ordered.map((r): DiscountLine => ({ key: r.line.id, unitPrice: r.product.price, quantity: r.line.quantity, categoryId: r.product.categoryId, onSale: r.product.priorPrice !== null }))
  const [{ applied, code }, offers] = await Promise.all([discountFor(discountLines, cart.discountCode, { ...viewer, mobile: null }, now), getOffers()])
  const shareOf = (lineId: number) => applied?.byLine.get(lineId) ?? 0
  const lines = views.filter((_, i) => sellable[i]).map((view) => ({ ...view, discount: shareOf(view.id) }))
  const pricedInput = ordered.map((r) => ({ unitPrice: r.product.price, quantity: r.line.quantity, gstRule: r.product.gstRule, discount: shareOf(r.line.id) }))
  const priced = totals(pricedInput, rules)
  const remote = rules.remoteFee === null ? null : totals(pricedInput, rules, { remote: true })
  return {
    id: cart.id,
    lines,
    unavailable,
    totals: priced,
    remoteTotals: remote && remote.deliveryFee !== priced.deliveryFee ? remote : null,
    // The smallest order counts the items at their prices: a discount never takes a bag below it.
    refusal: lines.length ? overLimits({ lines, goods: priced.subtotal }, rules) : null,
    discount: applied ? { code: applied.code, label: discountRowLabel(applied), amount: applied.amount } : null,
    code,
    nextOffer: nextOffer(offers, discountLines, now, applied?.amount),
  }
}

export type BagResult = { ok: true; cart: CartView } | { ok: false; message: string }

export async function addToBag(variantId: number, quantity = 1): Promise<BagResult> {
  const rules = await getShopRules()
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > rules.maxPerItem) {
    return { ok: false, message: rules.maxPerItem === 1 ? perItemLimit(rules) : `Please choose a quantity between 1 and ${rules.maxPerItem}.` }
  }
  const scope = await getShopScope()
  const [variant] = await db
    .select({ stock: variants.stock, size: variants.size, name: products.name })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(variants.id, variantId), variantOffered, sellableWhere(scope)))
    .limit(1)
  if (!variant) return { ok: false, message: NO_LONGER_AVAILABLE }
  if (variant.stock < 1) return { ok: false, message: variant.size === 'One size' ? 'This item is sold out.' : `Size ${variant.size} is sold out.` }

  const viewer = await requireViewer()
  const cart = await findOrCreateCart(viewer)
  const [existing] = await db
    .select()
    .from(cartLines)
    .where(and(eq(cartLines.cartId, cart.id), eq(cartLines.variantId, variantId)))
    .limit(1)
  const allowed = Math.min(rules.maxPerItem, variant.stock)
  const refusal = (held: number): BagResult => ({
    ok: false,
    message:
      allowed === rules.maxPerItem
        ? perItemLimit(rules)
        : `Only ${variant.stock} left${variant.size === 'One size' ? '' : ` in ${variant.size}`}.${held > 0 ? ` You already have ${held} in your bag.` : ''}`,
  })
  if ((existing?.quantity ?? 0) + quantity > allowed) return refusal(existing?.quantity ?? 0)
  if (rules.maxItems !== null && (await itemsIn(cart.id, scope)) + quantity > rules.maxItems) return { ok: false, message: itemsLimit(rules.maxItems) }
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
  return { ok: true, cart: await loadCart(cart, viewer, rules) }
}

/** How many items on sale the bag holds, for the limit of items in an order. */
async function itemsIn(cartId: string, scope: ShopScope): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`coalesce(sum(${cartLines.quantity}), 0)::int` })
    .from(cartLines)
    .innerJoin(variants, eq(variants.id, cartLines.variantId))
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(cartLines.cartId, cartId), variantOffered, sellableWhere(scope)))
  return row?.count ?? 0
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
  return { viewer, cart, line: line.line, stock: line.stock, sellable: line.offered && isOnSale(line, scope) }
}

export async function setLineQuantity(lineId: number, quantity: number): Promise<BagResult> {
  const owned = await ownedLine(lineId)
  if (!owned) return { ok: false, message: 'This item is no longer in your bag.' }
  if (!Number.isInteger(quantity) || quantity < 0) return { ok: false, message: 'Please choose a valid quantity.' }
  const rules = await getShopRules()
  if (quantity === 0) {
    await db.delete(cartLines).where(eq(cartLines.id, lineId))
  } else if (!owned.sellable) {
    // Only Remove is offered for a piece no longer available (SIDES.md §13.1).
    return { ok: false, message: NO_LONGER_AVAILABLE }
  } else {
    const more = quantity - owned.line.quantity
    // Fewer is always taken: a bag filled before a limit was lowered, or before the last ones sold,
    // comes down one press at a time, and cannot be ordered until it is within them (`refusal`).
    if (more > 0) {
      const stock = quantity > owned.stock ? owned.stock + ((await heldByUnpaidOrders(owned.viewer)).get(owned.line.variantId) ?? 0) : owned.stock
      if (quantity > Math.min(rules.maxPerItem, stock)) {
        return { ok: false, message: stock < rules.maxPerItem ? `Only ${stock} left in this size.` : perItemLimit(rules) }
      }
    }
    if (more > 0 && rules.maxItems !== null && (await itemsIn(owned.cart.id, await getShopScope())) + more > rules.maxItems) {
      return { ok: false, message: itemsLimit(rules.maxItems) }
    }
    await db.update(cartLines).set({ quantity }).where(eq(cartLines.id, lineId))
  }
  return { ok: true, cart: await loadCart(owned.cart, owned.viewer, rules) }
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
  return { ok: true, cart: await loadCart(owned.cart, owned.viewer, await getShopRules()) }
}

/* ───────────────────────── The discount code ───────────────────────── */

const ENTER_A_CODE = 'Enter a discount code.'

/**
 * Keeps a code with the bag. A code this customer can never use here (unknown, over, already used)
 * is refused and the bag stays as it is, with any code it had; one that only needs more in the bag
 * is kept, and the bag says what is missing (`CartView.code`).
 */
export async function enterCode(typed: string): Promise<BagResult> {
  const code = normaliseCode(typed)
  if (!code) return { ok: false, message: ENTER_A_CODE }
  const viewer = await requireViewer()
  const problem = codeProblem(await standingOf(code, { ...viewer, mobile: null }), new Date())
  if (problem) return { ok: false, message: problem }
  const cart = await findOrCreateCart(viewer)
  await db.update(carts).set({ discountCode: code }).where(eq(carts.id, cart.id))
  return { ok: true, cart: await loadCart({ ...cart, discountCode: code }, viewer, await getShopRules()) }
}

/** Takes the code off the bag. An offer that applies by itself then does. */
export async function removeCode(): Promise<BagResult> {
  const viewer = await requireViewer()
  const cart = await findOrCreateCart(viewer)
  await dropCode(cart.id)
  return { ok: true, cart: await loadCart({ ...cart, discountCode: null }, viewer, await getShopRules()) }
}

/** Takes the code off a bag (null: a bag not begun, which has none). */
export async function dropCode(cartId: string | null, tx: Tx | typeof db = db): Promise<void> {
  if (cartId) await tx.update(carts).set({ discountCode: null }).where(eq(carts.id, cartId))
}

/**
 * Empties the bag after an order: the lines ordered (`variantIds`; every line when left out) and its
 * discount code. Lines of pieces no longer available were not ordered, so they stay until the
 * customer removes them (spec/SIDES.md §13.4).
 */
export async function emptyCart(cartId: string, tx: Tx | typeof db = db, variantIds?: readonly number[]): Promise<void> {
  await dropCode(cartId, tx)
  await tx.delete(cartLines).where(variantIds ? and(eq(cartLines.cartId, cartId), inArray(cartLines.variantId, variantIds.length ? [...variantIds] : [-1])) : eq(cartLines.cartId, cartId))
}
