'use server'

import { detailsFromForm } from '@/lib/admin-products'
import { refused } from '@/lib/admin-result'
import { textFields } from '@/lib/form-values'
import { addCategory, addCategoryLink, moveCategory, removeCategory, setCategoryHidden, updateCategory } from '@/server/admin/site/categories'
import type { SiteResult } from '@/server/admin/site/engine'
import { authorizeStaff } from '@/server/admin/session'
import { done, idField, RELOAD, versionIn } from './shared'

/*
 * Catalogue, Categories (src/server/admin/site/categories.ts). Every action checks content.edit
 * here and the server function checks it again; each takes the category's `id` and the `version`
 * its form was opened at (a newer one is refused with who saved it), except adding.
 */

const text = (form: FormData, name: string) => textFields(form)[name] ?? ''
const ticked = (form: FormData, name: string) => form.get(name) === 'on' || form.get(name) === 'true'

/** Adds a category: `name`, `slug` (its address), `description`, `itemName`, `addToMenu`, `hidden`. Always for men (the shop sells men's clothing only). The result carries its `id` and `path`. */
export async function addCategoryAction(_previous: unknown, form: FormData): Promise<SiteResult<{ id?: number; path?: string }>> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const category = {
    side: 'men',
    name: text(form, 'name'),
    slug: text(form, 'slug'),
    description: text(form, 'description'),
    itemName: text(form, 'itemName'),
    addToMenu: ticked(form, 'addToMenu'),
    hidden: !ticked(form, 'shown'),
  }
  return done(form, () => addCategory(access.staff, category), { adds: true })
}

/** Saves a category: `name`, `inSentence`, `description`, `searchWords`, `itemName`, and what it gives new products, named as in a product's details (`hsn`, `gstKind`, `sizeSystem`, `fabricId`, `care.*`…). */
export async function updateCategoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const at = await versionIn(form)
  if (!id.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const words = { name: text(form, 'name'), inSentence: text(form, 'inSentence'), description: text(form, 'description'), searchWords: text(form, 'searchWords'), itemName: text(form, 'itemName') }
  return done(form, () => updateCategory(access.staff, id.data, words, form.has('sizeSystem') ? detailsFromForm(form) : null, at.data))
}

/** Adds a category (`id`) to the menu or the footer (`where`). */
export async function addCategoryLinkAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const where = form.get('where')
  if (!id.success || (where !== 'menu' && where !== 'footer')) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => addCategoryLink(access.staff, id.data, where))
}

/** Shows (`hidden` = false) or hides (`hidden` = true) a category on the shop. */
export async function setCategoryHiddenAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const hidden = form.get('hidden')
  if (!id.success || (hidden !== 'true' && hidden !== 'false')) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => setCategoryHidden(access.staff, id.data, hidden === 'true'))
}

/** Moves a category one place `up` or `down` the list. */
export async function moveCategoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const direction = form.get('direction')
  if (!id.success || (direction !== 'up' && direction !== 'down')) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => moveCategory(access.staff, id.data, direction))
}

/** Removes a category no product uses (asked first on the screen). */
export async function removeCategoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const at = await versionIn(form)
  if (!id.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => removeCategory(access.staff, id.data, at.data))
}
