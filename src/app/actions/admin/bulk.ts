'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { countLabel } from '@/lib/admin-format'
import { SLUG_PATTERN } from '@/lib/admin-products'
import { outcomeLine, refused, type AdminResult, type ProductOutcome } from '@/lib/admin-result'
import { readSale, saleFormSchema } from '@/lib/sale'
import { changeProducts, type BulkChange } from '@/server/admin/bulk'
import type { Permission } from '@/server/admin/permissions'
import { clearSaleDates, endSale, setSale } from '@/server/admin/sales'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'
import { expireCatalogue } from '@/server/admin/shop-cache'

/*
 * One change to several products (Catalogue, Products; Set a sale; the Sale collection). `products`
 * holds their addresses, separated by commas. Each product is changed or refused on its own, so an
 * action answers with what became of each (`outcomes`), and with ok: false only when nothing was tried.
 */

export type BulkResult = AdminResult<{ outcomes?: ProductOutcome[] }>

const RELOAD = 'Please reload the page.'
const productsField = z
  .string()
  .transform((value) => value.split(',').filter(Boolean))
  .pipe(z.array(z.string().regex(SLUG_PATTERN)).min(1).max(200))

/** Runs `change` for a staff member allowed to do `permission`, then updates the shop and the page. */
async function run(permission: Permission, form: FormData, done: string, change: (staff: StaffViewer, slugs: string[]) => Promise<ProductOutcome[]>): Promise<BulkResult> {
  const slugs = productsField.safeParse(form.get('products'))
  if (!slugs.success) return refused(RELOAD)
  const access = await authorizeStaff(permission)
  if (!access.ok) return refused(access.message)
  const outcomes = await change(access.staff, slugs.data)
  expireCatalogue()
  refresh()
  const changed = outcomes.filter((outcome) => outcome.ok)
  // One product says exactly what happened; several are counted.
  return { ok: true, outcomes, message: outcomes.length === 1 && changed.length === 1 ? outcomeLine(changed[0]!) : `${countLabel(changed.length, 'product')} ${done}.` }
}

const CHANGES: Record<string, { permission: Permission; done: string; change: BulkChange }> = {
  publish: { permission: 'products.publish', done: 'published', change: { kind: 'status', status: 'active' } },
  draft: { permission: 'products.publish', done: 'moved to draft', change: { kind: 'status', status: 'draft' } },
  archive: { permission: 'products.publish', done: 'archived', change: { kind: 'status', status: 'archived' } },
  'new-in': { permission: 'products.edit', done: 'added to New in', change: { kind: 'new-in', isNew: true } },
  'not-new-in': { permission: 'products.edit', done: 'removed from New in', change: { kind: 'new-in', isNew: false } },
}

/** Changes the products ticked in the list: `change` is publish, draft, archive, new-in, not-new-in or category (with `categoryId`). */
export async function changeProductsAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  if (form.get('change') === 'category') {
    const categoryId = z.coerce.number().int().positive().safeParse(form.get('categoryId'))
    if (!categoryId.success) return { ok: false, message: 'Please choose a category.', fieldErrors: { categoryId: 'Choose a category.' } }
    return run('products.edit', form, 'moved', (staff, slugs) => changeProducts(staff, slugs, { kind: 'category', categoryId: categoryId.data }))
  }
  const chosen = CHANGES[String(form.get('change'))]
  if (!chosen) return refused(RELOAD)
  return run(chosen.permission, form, chosen.done, (staff, slugs) => changeProducts(staff, slugs, chosen.change))
}

/** Sets a sale on the products: `kind` with `percent` or `price`, and `startDate`, `startTime`, `endDate` and `endTime` in Indian time, or blank. */
export async function setSaleAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  const read = readSale(saleFormSchema.parse(Object.fromEntries(form)), new Date())
  if (!read.ok) return { ok: false, message: 'Please check the details.', fieldErrors: read.errors }
  return run('products.price', form, read.sale.startsAt ? 'ready for the sale' : 'now on sale', (staff, slugs) => setSale(staff, slugs, read.sale))
}

/** Ends the sale the products are in. */
export async function endSaleAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  return run('products.price', form, 'no longer on sale', endSale)
}

/** Cancels a product's scheduled sale, or removes the date its sale ends. */
export async function clearSaleDatesAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  return run('products.price', form, 'changed', (staff, slugs) => Promise.all(slugs.map((slug) => clearSaleDates(staff, slug))))
}
