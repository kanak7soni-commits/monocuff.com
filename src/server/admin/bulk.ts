import 'server-only'

import { eq } from 'drizzle-orm'
import type { ProductStatus } from '@/lib/admin-products'
import type { ProductOutcome } from '@/lib/admin-result'
import { queuedMessages } from '../back-in-stock'
import { db } from '../db/client'
import { categories, products } from '../db/schema'
import { recordAction } from './audit'
import { can } from './permissions'
import { lockProduct, recordCategoryChange, setProductStatus, type Staff } from './products'
import { forEachProduct } from './sales'

/*
 * One change to the products ticked in Catalogue, Products, each by the rules of its own screen and
 * reported by name: publishing needs what a product page needs, and a product moved to a category
 * hidden from the shop leaves it.
 */

export type BulkChange = { kind: 'status'; status: ProductStatus } | { kind: 'category'; categoryId: number } | { kind: 'new-in'; isNew: boolean }

export async function changeProducts(staff: Staff, slugs: readonly string[], change: BulkChange): Promise<ProductOutcome[]> {
  const names = new Map((await db.select({ slug: products.slug, name: products.name }).from(products)).map((p) => [p.slug, p.name]))
  return forEachProduct(slugs, async (slug) => {
    const name = names.get(slug) ?? slug
    const { ok, message = '' } = change.kind === 'status' ? await setProductStatus(staff, slug, change.status) : await saveOne(staff, slug, change)
    return { name, ok, message }
  })
}

/** Moves a product to a category, or puts it in New in or takes it out, as saving its details would. */
async function saveOne(staff: Staff, slug: string, change: Exclude<BulkChange, { kind: 'status' }>): Promise<{ ok: boolean; message: string }> {
  if (!can(staff.role, 'products.edit')) return { ok: false, message: 'Only managers and owners can change products.' }
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return { ok: false, message: 'It could not be found.' }
    const save = async (set: Partial<Pick<typeof product, 'categoryId' | 'isNew'>>) => {
      await tx.update(products).set({ ...set, version: product.version + 1 }).where(eq(products.id, product.id))
      const notified = set.categoryId === undefined ? 0 : await recordCategoryChange(tx, product, set.categoryId)
      await recordAction(tx, staff, 'product.updated', 'product', slug, { productId: product.id, changed: Object.keys(set), ...(notified ? { notified } : {}) })
      return notified
    }
    if (change.kind === 'new-in') {
      const { isNew } = change
      if (product.isNew === isNew) return { ok: true, message: isNew ? `${product.name} is already in New in.` : `${product.name} is not in New in.` }
      await save({ isNew })
      return { ok: true, message: isNew ? `${product.name} added to New in.` : `${product.name} removed from New in.` }
    }
    const [category] = await tx.select().from(categories).where(eq(categories.id, change.categoryId))
    if (!category) return { ok: false, message: 'The category could not be found. Please reload the page.' }
    if (product.categoryId === category.id) return { ok: true, message: `${product.name} is already in ${category.name}.` }
    const notified = await save({ categoryId: category.id })
    const told = notified ? ` ${queuedMessages(notified)} to say it is in stock.` : ''
    return { ok: true, message: `${product.name} moved to ${category.name}.${category.hidden ? ' The category is hidden from the shop, and the product with it.' : told}` }
  })
}
