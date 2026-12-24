'use server'

import { refused } from '@/lib/admin-result'
import { authorizeStaff } from '@/server/admin/session'
import { changeProductAddress } from '@/server/admin/products'
import { addOldAddress, changeCategoryAddress, changeCollectionAddress, changeFabricAddress, changePageAddress, changeStoryAddress, removeOldAddress } from '@/server/admin/site/addresses'
import type { SiteResult } from '@/server/admin/site/engine'
import { sameAnswer } from '@/server/once'
import { done, idField, RELOAD, versionIn } from './shared'

/*
 * The Server Actions of "Change address" (a page, a story, a category, a hand-picked
 * collection, a fabric, a product) and of
 * Site, Old addresses. Each checks the permission here, and the server function checks it again.
 */

const text = (form: FormData, name: string) => String(form.get(name) ?? '')

/** Gives `kind` (page, story, category or fabric) `id` the address `slug` (for a page, in `section`). */
export async function changeAddressAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const id = idField.safeParse(form.get('id'))
  const version = await versionIn(form)
  if (!id.success || !version.success) return refused(RELOAD)
  const slug = text(form, 'slug')
  switch (text(form, 'kind')) {
    case 'page':
      return done(form, () => changePageAddress(access.staff, id.data, { section: text(form, 'section'), slug }, version.data))
    case 'story':
      return done(form, () => changeStoryAddress(access.staff, id.data, slug, version.data))
    case 'category':
      return done(form, () => changeCategoryAddress(access.staff, id.data, slug, version.data))
    case 'fabric':
      return done(form, () => changeFabricAddress(access.staff, id.data, slug, version.data))
    default:
      return refused(RELOAD)
  }
}

/** Gives a product that has been in the shop another address; the result carries it, so the screen can move to it. */
export async function changeProductAddressAction(_previous: unknown, form: FormData): Promise<SiteResult<{ slug?: string }>> {
  const access = await authorizeStaff('products.edit')
  if (!access.ok) return refused(access.message)
  const version = await versionIn(form)
  if (!version.success) return refused(RELOAD)
  // The screen itself moves to the new address: refreshing the old one would show Page not found.
  return sameAnswer(form, async (): Promise<SiteResult<{ slug?: string }>> => {
    const result = await changeProductAddress(access.staff, text(form, 'product'), text(form, 'slug'), version.data)
    return result.ok ? { ...result, version: version.data + 1 } : result
  })
}

/** Gives a hand-picked collection (`collection`, its address part) another address; the result carries it, so the screen can move to it. */
export async function changeCollectionAddressAction(_previous: unknown, form: FormData): Promise<SiteResult<{ slug?: string }>> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const version = await versionIn(form)
  if (!version.success) return refused(RELOAD)
  return sameAnswer(form, () => changeCollectionAddress(access.staff, text(form, 'collection'), text(form, 'slug'), version.data))
}

/** Sends an old address (`from`) to a page of the shop (`to`). */
export async function addOldAddressAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => addOldAddress(access.staff, { from: text(form, 'from'), to: text(form, 'to') }))
}

/** Takes an old address (`path`) off the list. */
export async function removeOldAddressAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => removeOldAddress(access.staff, text(form, 'path')))
}
