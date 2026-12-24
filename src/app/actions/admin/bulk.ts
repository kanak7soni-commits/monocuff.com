'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { countLabel } from '@/lib/admin-format'
import { labelField, PRODUCT_RETURNS, SLUG_PATTERN, type ProductReturns } from '@/lib/admin-products'
import { outcomeLine, refused, type AdminFailure, type AdminResult, type ProductOutcome } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { priceChangeSchema, readPriceChange } from '@/lib/price-change'
import { readSale, saleFormSchema } from '@/lib/sale'
import { changePrices, changeProducts, type BulkChange } from '@/server/admin/bulk'
import type { Permission } from '@/server/admin/permissions'
import { clearSaleDates, endSale, setSale } from '@/server/admin/sales'
import { seenOfEach } from '@/server/admin/seen-of-each'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'
import { expireCatalogue } from '@/server/admin/shop-cache'
import { dateChangedPages } from '@/server/admin/site/page-dates'
import { addToPickedCollection } from '@/server/admin/site/picked-collections'
import { sameAnswer } from '@/server/once'
import { wordsOfDatedPages } from '@/server/site'

/*
 * One change to several products (Catalogue, Products; Set a sale; Change price; the Sale and New in
 * collections). `products` holds their addresses, separated by commas. Each product is changed or
 * refused on its own, so an action answers with what became of each (`outcomes`), and with ok: false
 * only when nothing was tried. The same form sent again after a lost connection is given that answer
 * (src/server/once.ts): done once more, it would raise a price twice.
 */

export type BulkResult = AdminResult<{ outcomes?: ProductOutcome[] }>

/** What became of the products, and how several are counted: "3 products `done`. 2 were `already`." With `named`, those refused are named after them. */
type Changed = AdminFailure | { ok: true; outcomes: ProductOutcome[]; done: string; already?: string; named?: true }

const RELOAD = 'Please reload the page.'
const productsField = z
  .string()
  .transform((value) => value.split(',').filter(Boolean))
  .pipe(z.array(z.string().regex(SLUG_PATTERN)).min(1).max(200))

/** Runs `change` for a staff member allowed to do `permission`, then updates the shop and the page. */
async function run(permission: Permission, form: FormData, change: (staff: StaffViewer, slugs: string[]) => Promise<Changed>): Promise<BulkResult> {
  const slugs = productsField.safeParse(form.get('products'))
  if (!slugs.success) return refused(RELOAD)
  const access = await authorizeStaff(permission)
  if (!access.ok) return refused(access.message)
  const words = await wordsOfDatedPages()
  const result = await sameAnswer(form, async () => told(await change(access.staff, slugs.data)))
  if (!result.ok) return result
  expireCatalogue()
  await dateChangedPages(words)
  refresh()
  return result
}

/** What the page is told of it. */
function told(result: Changed): BulkResult {
  if (!result.ok) return result
  const { outcomes, done, already, named } = result
  // One product says exactly what happened; several are counted, the ones that were so already apart.
  if (outcomes.length === 1 && outcomes[0]!.ok) return { ok: true, outcomes, message: outcomeLine(outcomes[0]!) }
  // With every one refused, their reasons say it all.
  const same = already ? outcomes.filter((outcome) => outcome.already).length : 0
  const changed = outcomes.filter((outcome) => outcome.ok).length - same
  if (!changed && !same) return { ok: true, outcomes }
  const refusals = named ? outcomes.filter((outcome) => !outcome.ok).map((outcome) => ` ${outcomeLine(outcome)}`) : []
  return { ok: true, outcomes, message: `${countLabel(changed, 'product')} ${done}.${same ? ` ${same} ${same === 1 ? 'was' : 'were'} ${already}.` : ''}${refusals.join('')}` }
}

/** The same for a button or a dialog, which has no list to show what became of each: with every one refused nothing has changed, and the reasons are the answer. */
function answerOf(outcomes: ProductOutcome[], done: string): Changed {
  if (outcomes.some((outcome) => outcome.ok)) return { ok: true, outcomes, done, named: true }
  return { ok: false, message: outcomes.map(outcomeLine).join(' '), ...(outcomes.some((outcome) => outcome.conflict) ? { conflict: true } : {}) }
}

const CHANGES: Record<string, { permission: Permission; done: string; already: string; change: BulkChange }> = {
  publish: { permission: 'products.publish', done: 'published', already: 'published already', change: { kind: 'status', status: 'active' } },
  draft: { permission: 'products.publish', done: 'moved to draft', already: 'in draft already', change: { kind: 'status', status: 'draft' } },
  archive: { permission: 'products.publish', done: 'archived', already: 'archived already', change: { kind: 'status', status: 'archived' } },
  'new-in': { permission: 'products.edit', done: 'added to New in', already: 'in New in already', change: { kind: 'new-in', isNew: true } },
}

const RETURNS_DONE: Record<ProductReturns, { done: string; already: string }> = {
  policy: { done: 'now under the standard returns policy', already: 'under it already' },
  exchange: { done: 'now for exchange only', already: 'for exchange only already' },
  none: { done: 'now not returnable', already: 'not returnable already' },
}

/**
 * Changes the products ticked in the list. `change` is publish, draft, archive, new-in, not-new-in
 * (with `removeBadge`), category (`categoryId`), collection (`collection`, the address of one picked by
 * hand), badge (`label`, blank for none) or returns (`returns`).
 */
export async function changeProductsAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  const kind = String(form.get('change'))
  const changed = (permission: Permission, change: BulkChange, words: { done: string; already: string }) =>
    run(permission, form, async (staff, slugs) => ({ ok: true, outcomes: await changeProducts(staff, slugs, change), ...words }))

  if (kind === 'category') {
    const categoryId = z.coerce.number().int().positive().safeParse(form.get('categoryId'))
    if (!categoryId.success) return { ok: false, message: 'Please choose a category.', fieldErrors: { categoryId: 'Choose a category.' } }
    return changed('products.edit', { kind: 'category', categoryId: categoryId.data }, { done: 'moved', already: 'in it already' })
  }
  if (kind === 'collection') {
    const slug = z.string().regex(SLUG_PATTERN).safeParse(form.get('collection'))
    if (!slug.success) return { ok: false, message: 'Please choose a collection.', fieldErrors: { collection: 'Choose a collection.' } }
    return run('content.edit', form, async (staff, slugs) => {
      const added = await addToPickedCollection(staff, slug.data, slugs)
      return added.ok ? { ...added, done: `added to ${added.name}`, already: 'in it already' } : added
    })
  }
  if (kind === 'not-new-in') {
    return changed('products.edit', { kind: 'new-in', isNew: false, removeBadge: form.get('removeBadge') === 'on' }, { done: 'removed from New in', already: 'not in New in' })
  }
  if (kind === 'badge') {
    const badge = labelField.safeParse(form.get('label') ?? '')
    if (!badge.success) return { ok: false, message: 'Please check the badge.', fieldErrors: { label: badge.error.issues[0]!.message } }
    return changed('products.edit', { kind: 'badge', badge: badge.data }, badge.data ? { done: `given the badge “${badge.data}”`, already: 'marked with it already' } : { done: 'now without a badge', already: 'without one already' })
  }
  if (kind === 'returns') {
    const returns = PRODUCT_RETURNS.find((option) => option.value === form.get('returns'))?.value
    if (!returns) return { ok: false, message: 'Please choose how the products can be returned.', fieldErrors: { returns: 'Choose how the products can be returned.' } }
    return changed('products.edit', { kind: 'returns', returns }, RETURNS_DONE[returns])
  }
  const chosen = CHANGES[kind]
  return chosen ? changed(chosen.permission, chosen.change, chosen) : refused(RELOAD)
}

/** Sets a sale on the products: `kind` with `percent` or `price`, `startDate`, `startTime`, `endDate` and `endTime` in Indian time, or blank, and `seen`, the prices and sales the page was opened with. */
export async function setSaleAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  const seen = seenOfEach.safeParse(form.get('seen'))
  if (!seen.success) return refused(RELOAD)
  return run('products.price', form, async (staff, slugs) => {
    const read = readSale(saleFormSchema.parse(formValues(form)), new Date())
    if (!read.ok) return { ok: false, message: 'Please check the details.', fieldErrors: read.errors }
    return { ok: true, outcomes: await setSale(staff, slugs, read.sale, seen.data), done: read.sale.startsAt ? 'set to go on sale' : 'now on sale' }
  })
}

/** Raises or lowers the prices of the products: `direction`, `kind` with `percent` or `amount`, `ending`, and `seen`, the prices the page was opened with. */
export async function changePricesAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  const { change, errors } = readPriceChange(priceChangeSchema.parse(formValues(form)))
  if (!change) return { ok: false, message: 'Please check the details.', fieldErrors: errors }
  const seen = seenOfEach.safeParse(form.get('seen'))
  if (!seen.success) return refused(RELOAD)
  return run('products.price', form, async (staff, slugs) => ({ ok: true, outcomes: await changePrices(staff, slugs, change, seen.data), done: 'given a new price' }))
}

/** Ends the sale the products are in, as the page showed it (`seen`). */
export async function endSaleAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  const seen = seenOfEach.safeParse(form.get('seen'))
  if (!seen.success) return refused(RELOAD)
  return run('products.price', form, async (staff, slugs) => answerOf(await endSale(staff, slugs, seen.data), 'no longer on sale'))
}

/** Cancels a product's scheduled sale, or removes the date its sale ends, as the page showed it (`seen`). */
export async function clearSaleDatesAction(_previous: unknown, form: FormData): Promise<BulkResult> {
  const seen = seenOfEach.safeParse(form.get('seen'))
  if (!seen.success) return refused(RELOAD)
  return run('products.price', form, async (staff, slugs) => answerOf(await Promise.all(slugs.map((slug) => clearSaleDates(staff, slug, seen.data))), 'changed'))
}
