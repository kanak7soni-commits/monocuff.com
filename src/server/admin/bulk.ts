import 'server-only'

import { eq, inArray } from 'drizzle-orm'
import { asSeen, officePrices, productReturns, returnsKept, type ProductReturns, type ProductStatus } from '@/lib/admin-products'
import type { ProductOutcome } from '@/lib/admin-result'
import { formatINR } from '@/lib/money'
import { changedPrice, priceChangeProblem, type PriceChange } from '@/lib/price-change'
import { queuedMessages } from '../back-in-stock'
import { db } from '../db/client'
import { categories, products } from '../db/schema'
import { settleSales } from '../sale-dates'
import { recordAction } from './audit'
import { can } from './permissions'
import { lockProduct, recordCategoryChange, setProductStatus, updateProductPrice, type Staff } from './products'
import { forEachProduct } from './sales'

/*
 * One change to the products ticked in Catalogue, Products, each by the rules of its own screen and
 * reported by name: publishing needs what a product page needs, and a product moved to a category
 * hidden from the shop leaves it. (Add to a collection is ./site/picked-collections.ts, a sale ./sales.ts.)
 */

export type BulkChange =
  | { kind: 'status'; status: ProductStatus }
  | { kind: 'category'; categoryId: number }
  /** Taken out of New in, a product may lose the badge that said so ("New season"). */
  | { kind: 'new-in'; isNew: boolean; removeBadge?: boolean }
  /** The words on the product's card; null for none. */
  | { kind: 'badge'; badge: string | null }
  | { kind: 'returns'; returns: ProductReturns }

type Outcome = Omit<ProductOutcome, 'slug' | 'name'>

export async function changeProducts(staff: Staff, slugs: readonly string[], change: BulkChange): Promise<ProductOutcome[]> {
  const found = new Map((await db.select({ slug: products.slug, name: products.name, status: products.status }).from(products).where(inArray(products.slug, [...slugs]))).map((p) => [p.slug, p]))
  return forEachProduct(slugs, async (slug) => {
    const before = found.get(slug)
    const name = before?.name ?? slug
    if (change.kind !== 'status') return { name, ...(await saveOne(staff, slug, change)) }
    const { ok, message = '' } = await setProductStatus(staff, slug, change.status)
    return { name, ok, message, already: ok && before?.status === change.status }
  })
}

/** What each choice of returns makes of a product, after its name. */
const RETURNS_NOW: Record<ProductReturns, { is: string; already: string }> = {
  policy: { is: 'now follows the standard returns policy', already: 'already follows the standard returns policy' },
  exchange: { is: 'is now for exchange only', already: 'is already for exchange only' },
  none: { is: 'is now not returnable', already: 'is already not returnable' },
}

/** Saves one of a product's details, as Edit details would: refused, or left as it is, or changed with its line in the product's history. */
async function saveOne(staff: Staff, slug: string, change: Exclude<BulkChange, { kind: 'status' }>): Promise<Outcome> {
  if (!can(staff.role, 'products.edit')) return { ok: false, message: 'Only managers and owners can change products.' }
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return { ok: false, message: 'It could not be found.' }
    const { name, label } = product
    /** `was` and `now` say in the history what each field held and holds. */
    const save = async (set: Partial<Pick<typeof product, 'categoryId' | 'isNew' | 'label' | 'details'>>, { changed = Object.keys(set), ...words }: { changed?: string[]; was?: object; now?: object } = {}) => {
      await tx.update(products).set({ ...set, version: product.version + 1 }).where(eq(products.id, product.id))
      const notified = set.categoryId === undefined ? 0 : await recordCategoryChange(tx, product, set.categoryId)
      await recordAction(tx, staff, 'product.updated', 'product', slug, { productId: product.id, changed, ...words, ...(notified ? { notified } : {}) })
      return notified
    }
    const already = (message: string): Outcome => ({ ok: true, already: true, message })

    if (change.kind === 'new-in') {
      const { isNew } = change
      if (product.isNew === isNew) return already(isNew ? `${name} is already in New in.` : `${name} is not in New in.`)
      const badgeToo = !isNew && Boolean(change.removeBadge) && label !== null
      await save(badgeToo ? { isNew, label: null } : { isNew }, { was: badgeToo ? { label } : {}, now: { isNew } })
      return { ok: true, message: isNew ? `${name} added to New in.` : badgeToo ? `${name} removed from New in. Its badge “${label}” has also been removed.` : `${name} removed from New in.` }
    }
    if (change.kind === 'badge') {
      const { badge } = change
      if (label === badge) return already(badge ? `${name} already has the badge “${badge}”.` : `${name} has no badge.`)
      await save({ label: badge }, { was: { label }, now: { label: badge } })
      return { ok: true, message: badge ? `${name} now has the badge “${badge}”.` : `${name} no longer has the badge “${label}”.` }
    }
    if (change.kind === 'returns') {
      const { returns } = change
      const was = productReturns(product.details)
      if (was === returns) return already(`${name} ${RETURNS_NOW[returns].already}.`)
      const kept = returnsKept(returns)
      const changed = (['noReturns', 'exchangeOnly'] as const).filter((key) => (product.details[key] ?? false) !== (kept[key] ?? false))
      await save({ details: { ...product.details, ...kept } }, { changed, was: { returns: was }, now: { returns } })
      return { ok: true, message: `${name} ${RETURNS_NOW[returns].is}.` }
    }
    const [category] = await tx.select().from(categories).where(eq(categories.id, change.categoryId))
    if (!category) return { ok: false, message: 'The category could not be found. Please reload the page.' }
    if (product.categoryId === category.id) return already(`${name} is already in ${category.name}.`)
    const notified = await save({ categoryId: category.id })
    const told = notified ? ` ${queuedMessages(notified)} to say it is in stock.` : ''
    return { ok: true, message: `${name} moved to ${category.name}.${category.hidden ? ' The category is hidden from the shop, and the product with it.' : told}` }
  })
}

/**
 * Raises or lowers the regular price of each product (Change price; src/lib/price-change.ts), through
 * the price form's own rules. A sale price, running or set to start, stays as it is. `seen` is what the
 * page showed of each product's price (`asSeen`), so a price changed since, by a colleague or by the
 * same button pressed twice, is refused rather than changed again.
 */
export async function changePrices(staff: Staff, slugs: readonly string[], change: PriceChange, seen: Readonly<Record<string, string>>): Promise<ProductOutcome[]> {
  await settleSales()
  const found = new Map((await db.select().from(products).where(inArray(products.slug, [...slugs]))).map((p) => [p.slug, p]))
  return forEachProduct(slugs, async (slug) => {
    const product = found.get(slug)
    if (!product) return { name: slug, ok: false, message: 'It could not be found.' }
    const { name } = product
    const { price: regular, salePrice } = officePrices(product)
    if (seen[slug] !== asSeen(regular, salePrice)) return { name, ok: false, message: 'Its price has changed since you opened this page. Check the prices below, then change them again.' }
    const price = changedPrice(regular, change)
    const next = product.nextSalePrice === null ? null : { price: product.nextSalePrice }
    const problem = priceChangeProblem({ regular, price: salePrice ?? regular, onSale: salePrice !== null, next }, price)
    if (problem) return { name, ok: false, message: problem }
    const saved = await updateProductPrice(staff, slug, { price, salePrice }, seen[slug])
    if (!saved.ok) return { name, ok: false, message: Object.values(saved.fieldErrors ?? {})[0] ?? saved.message }
    return { name, ok: true, message: salePrice === null ? `Now ${formatINR(price)}.` : `Its price is now ${formatINR(price)}, and it stays on sale at ${formatINR(salePrice)}.` }
  })
}
