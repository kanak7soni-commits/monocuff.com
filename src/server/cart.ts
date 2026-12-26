import 'server-only'

import { and, asc, eq, inArray, isNull, lte, notExists, or, sql } from 'drizzle-orm'
import { bagFigures, type BagFigures, type BagPricingLine, type DiscountWords } from '@/lib/bag-pricing'
import { codeProblem, normaliseCode } from '@/lib/discounts'
import { totals, type Totals } from '@/lib/pricing'
import { itemsLimit, overLimits, perItemLimit } from '@/lib/order-limits'
import { itemReturns } from '@/lib/return-terms'
import type { ShopRules } from '@/lib/shop-rules'
import type { Paise } from '@/lib/money'
import { productHref } from '@/lib/product-address'
import { bagStockNote, nameInColour, onlyLeft, sizeSoldOut, stockRefusal } from '@/lib/product-display'
import { leadPhotographs } from '@/lib/product-photos'
import type { ShopScope } from '@/lib/sides'
import { isProductShown } from '@/lib/site/shown'
import { packedSizeLabel, sizeLabel } from '@/lib/size-chart'
import { asSizeSystem } from '@/lib/sizes'
import { sellableWhere } from './catalog'
import { db, type Tx } from './db/client'
import { cartLines, carts, categories, productColours, productImages, products, sessions, variants } from './db/schema'
import { discountChoices, shownCodes, standingOf } from './discounts'
import { coloursOffered, variantOffered } from './off-shop'
import { settleSales } from './sale-dates'
import { getViewer, requireViewer, type Viewer } from './session'
import { savedPinOf } from './shopper'
import { getShopRules, getSizeCharts } from './site'
import { getShopScope } from './site/sides'
import { heldByUnpaidOrders, releaseOverdueQuietly } from './unpaid-orders'
import { addToWishlist, isSaved, removeFromWishlist } from './wishlist'
import { inSize, NO_LONGER_AVAILABLE } from '@/lib/no-longer-available'

export { NO_LONGER_AVAILABLE }

/** Refused when the line pressed is no longer in the bag. */
export const LINE_GONE = 'This item is no longer in your bag.'
/** Refused when an item to move to the bag is no longer in the wishlist. */
export const NOT_SAVED = 'This item is no longer in your wishlist.'

export interface CartLineView {
  id: number
  variantId: number
  productId: number
  productSlug: string
  href: string
  name: string
  /**
   * "The Oxford Shirt in Pink": its name with its colour, when it comes in more than one, to tell two of its
   * colours apart; with its size as well ("in Pink in size M (40)") while the bag holds another size of it.
   */
  title: string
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
  /** This size was taken off the shop, and its product and colour were not: it is then named with its size (`goneItem`). */
  sizeGone?: boolean
  /** Sold as not returnable, or for exchange only, now (src/lib/return-terms.ts, itemReturns). */
  noReturns?: boolean
  exchangeOnly?: boolean
}

/** What the bag comes to, and what is said of its discount (STITCHFORD.md §6), which is already inside the totals. */
export interface CartFigures extends DiscountWords {
  totals: Totals
}

export interface CartView extends CartFigures {
  id: string | null
  /** The lines that can be ordered: counted, priced and charged. */
  lines: CartLineView[]
  /**
   * Lines of pieces taken off the shop: archived or made a draft again, or with their side
   * (spec/SIDES.md §13.1), their category (STITCHFORD.md §4.6), their colour or their size (Catalogue,
   * Products). Kept until the customer removes them, never counted, priced or charged; ordinary lines
   * again when they are shown again.
   */
  unavailable: CartLineView[]
  /** The same at a remote PIN code, when delivery there has a fee of its own; null when it has none. */
  remote: CartFigures | null
  /** What must change before this bag can be ordered (an item sold out meanwhile, or a limit, src/lib/order-limits.ts), or null. */
  refusal: string | null
  /** The PIN code of the signed-in customer's saved address, which dates the delivery until one is checked in the browser. */
  savedPin: string | null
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
    codes: [],
    nextOffer: null,
    freeDeliveryEnds: null,
    remote: null,
    refusal: null,
    savedPin: null,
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
  const [rows, live, charts, savedPin] = await Promise.all([db
    .select({
      line: cartLines,
      variant: variants,
      product: products,
      colour: productColours,
      colours: coloursOffered,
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
    .orderBy(asc(cartLines.addedAt)), scope ?? getShopScope(), getSizeCharts(), viewer.userId ? savedPinOf(viewer.userId) : null])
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
  const each = rows.map(({ line, variant, product, colour, colours, sizeCount, offered, categoryHidden }): CartLineView => {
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
      href: productHref(product.slug, colour),
      name: product.name,
      // One taken off the shop is counted with the colours still offered.
      title: nameInColour(product.name, colour.name, colours + (colour.hidden ? 1 : 0)),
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
      ...(!offered && !colour.hidden && isProductShown({ ...product, categoryHidden }, live) ? { sizeGone: true } : {}),
      ...itemReturns({ details: product.details, onSale: product.priorPrice !== null }, rules),
    }
  })
  const views = each.map((view) => (each.some((other) => other !== view && other.title === view.title) ? { ...view, title: inSize(view) } : view))
  // The sellable rule (SIDES.md §2.4, STITCHFORD.md §4.6): only lines of active products, of the sides
  // open, the categories shown, and the colours and sizes offered are counted and priced.
  const sellable = rows.map((r) => r.offered && isProductShown({ ...r.product, categoryHidden: r.categoryHidden }, live))
  const unavailable = views.filter((_, i) => !sellable[i])
  const ordered = rows.filter((_, i) => sellable[i])
  // The one discount the bag gets now, and each line's share of it. The mobile number is not known
  // here: a code that is not for this customer after all is refused when the order is placed.
  const now = new Date()
  const customer = { ...viewer, mobile: null }
  const [choices, shown] = await Promise.all([discountChoices(cart.discountCode, customer), shownCodes(customer, now)])
  const pricing = ordered.map(({ line, product }): BagPricingLine => ({ key: line.id, unitPrice: product.price, quantity: line.quantity, productId: product.id, categoryId: product.categoryId, onSale: product.priorPrice !== null, gstRule: product.gstRule }))
  const priced = (remote: boolean) => bagFigures(pricing, { ...choices, shown }, rules, { remote, now })
  const figures = priced(false)
  const lines = views.filter((_, i) => sellable[i]).map((view) => ({ ...view, discount: figures.shares.get(view.id) ?? 0 }))
  return {
    id: cart.id,
    lines,
    unavailable,
    ...asShown(figures),
    remote: rules.remoteFee === null ? null : asShown(priced(true)),
    // The smallest order counts the items at their prices: a discount never takes a bag below it.
    refusal: stockRefusal(lines) ?? (lines.length ? overLimits({ lines, goods: figures.totals.subtotal }, rules) : null),
    savedPin,
  }
}

const asShown = ({ totals, discount, code, codes, nextOffer, freeDeliveryEnds }: BagFigures): CartFigures => ({ totals, discount, code, codes, nextOffer, freeDeliveryEnds })

/** A refusal brings the bag as well when it is no longer what the page shows. */
export type BagResult = { ok: true; cart: CartView } | { ok: false; message: string; cart?: CartView }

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
  // Items held by the customer's own order still waiting for its payment are theirs to order again.
  const known = variant.stock < rules.maxPerItem ? await getViewer() : null
  const stock = variant.stock + (known ? ((await heldByUnpaidOrders(known)).get(variantId) ?? 0) : 0)
  if (stock < 1) return { ok: false, message: sizeSoldOut(variant.size) }

  const viewer = await requireViewer()
  const cart = await findOrCreateCart(viewer)
  const [existing] = await db
    .select()
    .from(cartLines)
    .where(and(eq(cartLines.cartId, cart.id), eq(cartLines.variantId, variantId)))
    .limit(1)
  const allowed = Math.min(rules.maxPerItem, stock)
  const refusal = (held: number): BagResult => ({
    ok: false,
    message:
      allowed === rules.maxPerItem
        ? perItemLimit(rules)
        : `${onlyLeft(stock, variant.size)}.${held > 0 ? ` You already have ${held} in your bag.` : ''}`,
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

/**
 * Moves an item saved in the wishlist to the bag. One that has left the wishlist since the page was drawn is not added:
 * when the bag holds it, it has been moved already (in another tab, or by a press whose answer never arrived), and
 * otherwise the customer has removed it.
 */
export async function moveSavedToBag(variantId: number, productId: number, colourId: number): Promise<BagResult> {
  if (!(await isSaved(productId, colourId))) {
    const cart = await getCart()
    return cart.lines.some((line) => line.variantId === variantId) ? { ok: true, cart } : { ok: false, message: NOT_SAVED, cart }
  }
  const result = await addToBag(variantId)
  if (result.ok) await removeFromWishlist(productId, colourId)
  return result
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

/** The line has gone from the bag, in another tab: the page is given the bag as it is. */
const lineGone = async (): Promise<BagResult> => ({ ok: false, message: LINE_GONE, cart: await getCart() })

async function ownedLine(lineId: number) {
  const viewer = await getViewer()
  if (!viewer) return null
  const cart = await findCart(viewer)
  if (!cart) return null
  const [line] = await db
    .select({ line: cartLines, size: variants.size, stock: variants.stock, status: products.status, side: products.side, categoryHidden: categories.hidden, offered: sql<boolean>`${variantOffered}` })
    .from(cartLines)
    .innerJoin(variants, eq(variants.id, cartLines.variantId))
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(cartLines.id, lineId), eq(cartLines.cartId, cart.id)))
    .limit(1)
  if (!line) return null
  const scope = await getShopScope()
  // A line among `unavailable` offers Remove only.
  return { viewer, cart, line: line.line, size: line.size, stock: line.stock, sellable: line.offered && isProductShown(line, scope) }
}

export async function setLineQuantity(lineId: number, quantity: number): Promise<BagResult> {
  const owned = await ownedLine(lineId)
  if (!owned) return lineGone()
  if (!Number.isInteger(quantity) || quantity < 0) return { ok: false, message: 'Please choose a valid quantity.' }
  const rules = await getShopRules()
  if (quantity === 0) {
    await db.delete(cartLines).where(eq(cartLines.id, lineId))
  } else if (!owned.sellable) {
    // Only Remove is offered for a piece no longer available (SIDES.md §13.1), where the bag brought along lists it.
    return { ok: false, message: NO_LONGER_AVAILABLE, cart: await loadCart(owned.cart, owned.viewer, rules) }
  } else {
    const more = quantity - owned.line.quantity
    // Fewer is always taken: a bag filled before a limit was lowered, or before the last ones sold,
    // comes down one press at a time, and cannot be ordered until it is within them (`refusal`).
    if (more > 0) {
      const stock = quantity > owned.stock ? owned.stock + ((await heldByUnpaidOrders(owned.viewer)).get(owned.line.variantId) ?? 0) : owned.stock
      if (quantity > Math.min(rules.maxPerItem, stock)) {
        if (stock >= rules.maxPerItem) return { ok: false, message: perItemLimit(rules) }
        // Bought by others since the page was drawn: the answer is the line's own note where it has one now.
        const note = bagStockNote({ size: owned.size, stock, quantity: owned.line.quantity })
        return { ok: false, message: note ?? `${onlyLeft(stock, owned.size)}.`, cart: await loadCart(owned.cart, owned.viewer, rules) }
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
  if (!owned) return lineGone()
  const rules = await getShopRules()
  const unavailable = async (): Promise<BagResult> => ({ ok: false, message: NO_LONGER_AVAILABLE, cart: await loadCart(owned.cart, owned.viewer, rules) })
  if (!owned.sellable) return unavailable()
  const [variant] = await db.select().from(variants).where(eq(variants.id, owned.line.variantId)).limit(1)
  // A piece that cannot be saved (no longer on sale) stays in the bag rather than being lost.
  if (variant && !(await addToWishlist(variant.productId, { colourId: variant.colourId, size: variant.size }))) return unavailable()
  await db.delete(cartLines).where(eq(cartLines.id, lineId))
  return { ok: true, cart: await loadCart(owned.cart, owned.viewer, rules) }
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
 * The bag an order was placed from: its account's, or its browser's. One begun as a guest stays with the browser once they
 * sign in (src/server/session.ts), and its bag has gone into the account's by then.
 */
export async function bagOfOrder(order: { userId: string | null; sessionId: string | null }, via: Tx | typeof db = db): Promise<{ id: string; discountCode: string | null } | null> {
  if (!order.userId && !order.sessionId) return null
  const [session] = order.userId ? [] : await via.select({ userId: sessions.userId }).from(sessions).where(eq(sessions.id, order.sessionId!))
  const userId = order.userId ?? session?.userId
  const [bag] = await via
    .select({ id: carts.id, discountCode: carts.discountCode })
    .from(carts)
    .where(userId ? eq(carts.userId, userId) : and(eq(carts.sessionId, order.sessionId!), isNull(carts.userId)))
    .limit(1)
  return bag ?? null
}

/**
 * Takes what was ordered out of the bag, with the discount code it was ordered with. Pieces added while
 * the order waited for its payment stay, one more of the same size among them, with a code entered for
 * them; so do lines no longer available, which were not ordered, until the customer removes them
 * (spec/SIDES.md §13.4).
 */
export async function takeOrdered(cartId: string, order: { lines: readonly { variantId: number | null; quantity: number }[]; discountCode: string | null }, tx: Tx | typeof db = db): Promise<void> {
  for (const { variantId, quantity } of order.lines) {
    if (variantId === null) continue
    const line = and(eq(cartLines.cartId, cartId), eq(cartLines.variantId, variantId))
    await tx.delete(cartLines).where(and(line, lte(cartLines.quantity, quantity)))
    await tx.update(cartLines).set({ quantity: sql`${cartLines.quantity} - ${quantity}` }).where(line)
  }
  const nothingLeft = notExists(tx.select({ id: cartLines.id }).from(cartLines).where(eq(cartLines.cartId, carts.id)))
  await tx
    .update(carts)
    .set({ discountCode: null })
    .where(and(eq(carts.id, cartId), or(order.discountCode === null ? undefined : eq(carts.discountCode, order.discountCode), nothingLeft)))
}
