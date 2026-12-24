import 'server-only'

import { asc, eq, inArray, isNotNull, or } from 'drizzle-orm'
import { discountDates } from '@/lib/admin-discounts'
import { officePrices, storedPrices, type ProductStatus } from '@/lib/admin-products'
import type { ProductOutcome } from '@/lib/admin-result'
import type { GstRule } from '@/lib/gst'
import { formatINR, type Paise } from '@/lib/money'
import type { OfferedPrice } from '@/lib/prior-price'
import { saleEnd, salePriceOf, saleProblem, saleSeen, type SaleInput, type SaleProduct, type SaleToCome } from '@/lib/sale'
import { inSentence } from '@/ui/ShopTheLook/words'
import { db } from '../db/client'
import { categories, products } from '../db/schema'
import { recordedPrices, recordPrice } from '../price-history'
import { settleSales } from '../sale-dates'
import { recordAction } from './audit'
import { can } from './permissions'
import { lockProduct, type Staff } from './products'
import { pickedProducts, type PickedProduct } from './site/products'

/*
 * Sales set on several products at once, with a start and an end if wanted, and ended the same way
 * (products.price). Every price goes through the one record of prices (../price-history.ts); a start
 * or an end to come is kept on the product and settled when its moment has passed (../sale-dates.ts).
 */

const MAY_NOT = 'Only managers and owners can change prices.'

/** Runs `change` for each product, each in a transaction of its own, so one that is refused leaves the others changed. */
export async function forEachProduct(slugs: readonly string[], change: (slug: string) => Promise<Omit<ProductOutcome, 'slug'>>): Promise<ProductOutcome[]> {
  const outcomes: ProductOutcome[] = []
  for (const slug of new Set(slugs)) outcomes.push({ slug, ...(await change(slug)) })
  return outcomes
}

/** The prices of a product as Set a sale shows them: now, and in the sale to come. */
function pricesNow(product: typeof products.$inferSelect) {
  const { price: regular, salePrice } = officePrices(product)
  const next: SaleToCome | null = product.nextSalePrice !== null && product.saleStartsAt ? { price: product.nextSalePrice, startsAt: product.saleStartsAt, endsAt: product.saleEndsAt } : null
  return {
    regular,
    price: salePrice ?? regular,
    onSale: salePrice !== null,
    endsAt: saleEnd(product),
    next,
  }
}

/**
 * Sets one sale on each product: at once, or ready to start at its time. `seen` is what the page showed of
 * each (`saleSeen`): one whose price or sale has changed since is refused, and the page shows it as it is now.
 */
export async function setSale(staff: Staff, slugs: readonly string[], { offer, startsAt, endsAt }: SaleInput, seen?: Readonly<Record<string, string>>): Promise<ProductOutcome[]> {
  return forEachProduct(slugs, (slug) =>
    db.transaction(async (tx) => {
      const product = await lockProduct(tx, slug)
      if (!product) return { name: slug, ok: false, message: 'It could not be found.' }
      const { name } = product
      if (!can(staff.role, 'products.price')) return { name, ok: false, message: MAY_NOT }
      const now = pricesNow(product)
      if (seen && seen[slug] !== saleSeen(now)) return { name, ok: false, message: 'Its price or sale has changed since you opened this page. Check the prices below, then set the sale again.' }
      const before = officePrices(product)
      const salePrice = salePriceOf(before.price, offer)
      const problem = saleProblem(now, salePrice, startsAt)
      if (problem) return { name, ok: false, message: problem }
      const dates = discountDates({ startsAt, endsAt }, new Date())
      if (startsAt) {
        await tx.update(products).set({ nextSalePrice: salePrice, saleStartsAt: startsAt, saleEndsAt: endsAt }).where(eq(products.id, product.id))
        await recordAction(tx, staff, 'product.sale_scheduled', 'product', slug, { productId: product.id, salePrice, startsAt, endsAt })
        return { name, ok: true, message: `${formatINR(salePrice)}: ${dates}.` }
      }
      await tx.update(products).set({ nextSalePrice: null, saleStartsAt: null, saleEndsAt: null }).where(eq(products.id, product.id))
      const reduction = await recordPrice(tx, product, storedPrices(before.price, salePrice))
      if (endsAt) await tx.update(products).set({ saleEndsAt: endsAt }).where(eq(products.id, product.id))
      await recordAction(tx, staff, 'product.price_changed', 'product', slug, {
        productId: product.id,
        from: { ...before, priorPrice: product.priorPrice },
        to: { price: before.price, salePrice, priorPrice: reduction?.priorPrice ?? null },
        ...(endsAt ? { endsAt } : {}),
      })
      return { name, ok: true, message: `Now ${formatINR(salePrice)}${reduction ? `, was ${formatINR(reduction.priorPrice)}` : ''}${endsAt ? `. ${dates}` : ''}.` }
    }),
  )
}

/** The refusal of a step whose page showed another price or sale of the product (`seen`: `saleSeen` of each, by address), or null. */
function saleChangedSince(product: typeof products.$inferSelect, seen: Readonly<Record<string, string>> | undefined): Omit<ProductOutcome, 'slug'> | null {
  if (!seen || seen[product.slug] === saleSeen(pricesNow(product))) return null
  return { name: product.name, ok: false, conflict: true, message: `The price or sale of ${inSentence(product.name)} has changed since you opened this page.` }
}

/** Ends the sale each product is in, at its regular price again. A sale to come stays set, and one a colleague has set since the page was opened (`seen`) goes on. */
export async function endSale(staff: Staff, slugs: readonly string[], seen?: Readonly<Record<string, string>>): Promise<ProductOutcome[]> {
  return forEachProduct(slugs, (slug) =>
    db.transaction(async (tx) => {
      const product = await lockProduct(tx, slug)
      if (!product) return { name: slug, ok: false, message: 'It could not be found.' }
      const { name } = product
      if (!can(staff.role, 'products.price')) return { name, ok: false, message: MAY_NOT }
      const changed = saleChangedSince(product, seen)
      if (changed) return changed
      const before = officePrices(product)
      if (before.salePrice === null) return { name, ok: true, message: 'It is not on sale.' }
      if (!product.saleStartsAt) await tx.update(products).set({ saleEndsAt: null }).where(eq(products.id, product.id))
      await recordPrice(tx, product, storedPrices(before.price, null))
      await recordAction(tx, staff, 'product.sale_ended', 'product', slug, { productId: product.id, from: { ...before, priorPrice: product.priorPrice }, to: { price: before.price, salePrice: null, priorPrice: null } })
      return { name, ok: true, message: `Now ${formatINR(before.price)}.` }
    }),
  )
}

/**
 * Cancels a sale that has not started, or removes the time a sale ends by itself. The price now stays.
 * Which of the two is the page's (`seen`): a sale that has started since is not left to go on without an end.
 */
export async function clearSaleDates(staff: Staff, slug: string, seen?: Readonly<Record<string, string>>): Promise<ProductOutcome> {
  const [outcome] = await forEachProduct([slug], () =>
    db.transaction(async (tx) => {
      const product = await lockProduct(tx, slug)
      if (!product) return { name: slug, ok: false, message: 'It could not be found.' }
      const { name } = product
      if (!can(staff.role, 'products.price')) return { name, ok: false, message: MAY_NOT }
      const changed = saleChangedSince(product, seen)
      if (changed) return changed
      const scheduled = product.saleStartsAt !== null
      if (!scheduled && !product.saleEndsAt) return { name, ok: true, message: `${name} has no sale dates.` }
      await tx.update(products).set({ nextSalePrice: null, saleStartsAt: null, saleEndsAt: null }).where(eq(products.id, product.id))
      await recordAction(tx, staff, scheduled ? 'product.sale_cancelled' : 'product.sale_end_removed', 'product', slug, { productId: product.id })
      return { name, ok: true, message: scheduled ? `The scheduled sale of ${inSentence(name)} is cancelled.` : `${name} stays on sale until you end it.` }
    }),
  )
  return outcome!
}

/* ───────────────────────── What the office shows ───────────────────────── */

/** A product as Set a sale and Change price list it. */
export interface SaleCandidate extends SaleProduct {
  slug: string
  name: string
  image: PickedProduct['image']
  status: ProductStatus
  /** Its category is hidden from the shop, and the product with it (STITCHFORD.md §4.6). */
  categoryHidden: boolean
  /** The sale to come it already has, which a new one replaces. */
  next: SaleToCome | null
  gstRule: GstRule
  history: OfferedPrice[]
}

/** The products chosen for a sale or a new price, in the order chosen. */
export async function saleCandidates(slugs: readonly string[]): Promise<SaleCandidate[]> {
  if (!slugs.length) return []
  await settleSales()
  const [rows, pictures] = await Promise.all([db.select().from(products).where(inArray(products.slug, [...new Set(slugs)])), pickedProducts(slugs)])
  const found = await Promise.all(
    rows.map(async (row): Promise<SaleCandidate> => {
      const picked = pictures.find((p) => p.slug === row.slug)
      return {
        slug: row.slug,
        name: row.name,
        image: picked?.image ?? null,
        status: row.status,
        categoryHidden: Boolean(picked?.hiddenWith),
        ...pricesNow(row),
        priorPrice: row.priorPrice,
        gstRule: row.gstRule,
        history: (await recordedPrices(db, row.id)).map(({ price, from, until }) => ({ price, from, until })),
      }
    }),
  )
  return slugs.flatMap((slug) => found.find((candidate) => candidate.slug === slug) ?? [])
}

/** A product with a sale price, or with one to come, for the Sale collection's editor. */
export interface SaleRow {
  slug: string
  name: string
  status: ProductStatus
  categoryHidden: boolean
  regular: Paise
  salePrice: Paise | null
  priorPrice: Paise | null
  next: SaleToCome | null
  endsAt: Date | null
  /** What its buttons send back (`saleSeen`). */
  seen: string
}

export async function listSales(): Promise<SaleRow[]> {
  await settleSales()
  const rows = await db
    .select({ product: products, categoryHidden: categories.hidden })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(or(isNotNull(products.compareAtPrice), isNotNull(products.saleStartsAt)))
    .orderBy(asc(products.name))
  return rows.map(({ product, categoryHidden }) => {
    const now = pricesNow(product)
    const { regular, price, onSale, next, endsAt } = now
    return { slug: product.slug, name: product.name, status: product.status, categoryHidden, regular, salePrice: onSale ? price : null, priorPrice: product.priorPrice, next, endsAt, seen: saleSeen(now) }
  })
}
