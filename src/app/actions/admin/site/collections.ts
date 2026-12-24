'use server'

import { z } from 'zod'
import { refused } from '@/lib/admin-result'
import { textFields } from '@/lib/form-values'
import { moveProductInCollection, renameCollection, restoreAutomaticOrder, setCollectionHidden } from '@/server/admin/site/collections'
import { addPickedCollection, movePickedCollection, removePickedCollection, setPickedProducts } from '@/server/admin/site/picked-collections'
import type { SiteResult } from '@/server/admin/site/engine'
import { authorizeStaff } from '@/server/admin/session'
import { done, RELOAD, versionIn } from './shared'

/*
 * The collections besides the categories, and the order of the products in every collection
 * (src/server/admin/site/collections.ts and picked-collections.ts). Every action checks content.edit here and the server
 * function checks it again; `slug` is the collection's address part.
 */

const addressField = z.string().regex(/^[a-z0-9-]{1,80}$/)
const addressesField = z.array(addressField).max(500)

/** Renames a collection: `slug`, `name`, `inSentence`, `version`. */
export async function renameCollectionAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const slug = addressField.safeParse(form.get('slug'))
  const version = await versionIn(form)
  if (!slug.success || !version.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => renameCollection(access.staff, slug.data, { name: form.get('name'), inSentence: form.get('inSentence') ?? '' }, version.data))
}

/** Shows (`hidden` = false) or hides (`hidden` = true) a collection. */
export async function setCollectionHiddenAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const slug = addressField.safeParse(form.get('slug'))
  const hidden = form.get('hidden')
  if (!slug.success || (hidden !== 'true' && hidden !== 'false')) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => setCollectionHidden(access.staff, slug.data, hidden === 'true'))
}

/** Moves a product (`product`, its address) in the collection at `slug`: `direction` is first, up or down, or `to` with its `position`, counted from 1. */
export async function moveProductAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const slug = addressField.safeParse(form.get('slug'))
  const product = addressField.safeParse(form.get('product'))
  const direction = form.get('direction')
  const place = direction === 'to' ? z.coerce.number().int().min(1).max(100_000).safeParse(form.get('position')) : z.enum(['first', 'up', 'down']).safeParse(direction)
  if (!slug.success || !product.success || !place.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => moveProductInCollection(access.staff, slug.data, product.data, place.data))
}

/** Returns New in to newest first, or Sale to largest reduction first. */
export async function restoreAutomaticOrderAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const slug = z.enum(['new-in', 'sale']).safeParse(form.get('slug'))
  if (!slug.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => restoreAutomaticOrder(access.staff, slug.data))
}

/** Adds a hand-picked collection: `name`, `slug` (its address), `introduction`, `shown`, `addToMenu`. */
export async function addCollectionAction(_previous: unknown, form: FormData): Promise<SiteResult<{ slug?: string }>> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const ticked = (name: string) => form.get(name) === 'on'
  const { name, slug, introduction = '' } = textFields(form)
  return done(form, () => addPickedCollection(access.staff, { name, slug, introduction, addToMenu: ticked('addToMenu'), hidden: !ticked('shown') }), { adds: true })
}

/** Saves the products of a hand-picked collection: `product` once for each, in order, and `was`, the list the form was opened with. */
export async function saveCollectionProductsAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const slug = addressField.safeParse(form.get('slug'))
  const chosen = addressesField.safeParse(form.getAll('product'))
  const was = addressesField.safeParse(String(form.get('was') ?? '').split(',').filter(Boolean))
  if (!slug.success || !chosen.success || !was.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => setPickedProducts(access.staff, slug.data, chosen.data, was.data))
}

/** Moves a hand-picked collection one place `up` or `down`. */
export async function moveCollectionAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const slug = addressField.safeParse(form.get('slug'))
  const direction = z.enum(['up', 'down']).safeParse(form.get('direction'))
  if (!slug.success || !direction.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => movePickedCollection(access.staff, slug.data, direction.data))
}

/** Removes a hand-picked collection (asked first on the screen). */
export async function removeCollectionAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const slug = addressField.safeParse(form.get('slug'))
  const version = await versionIn(form)
  if (!slug.success || !version.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => removePickedCollection(access.staff, slug.data, version.data))
}
