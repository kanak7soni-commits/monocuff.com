'use server'

import { refused } from '@/lib/admin-result'
import type { SiteResult } from '@/server/admin/site/engine'
import { addFabric, moveFabric, removeFabric, setFabricHidden, updateFabric } from '@/server/admin/site/fabrics'
import { authorizeStaff } from '@/server/admin/session'
import { done, idField, RELOAD, versionField } from './shared'

/*
 * Catalogue, Fabrics (src/server/admin/site/fabrics.ts). Every action checks content.edit here and
 * the server function checks it again. A fabric is sent whole as JSON in `value` (name, origin,
 * weight, description, usedFor, swatch, oneSide); problems come back by its field paths
 * ("swatch.alt", "oneSide.usedFor.men").
 */

function valueOf(form: FormData): unknown {
  try {
    return JSON.parse(String(form.get('value') ?? ''))
  } catch {
    return null
  }
}

/** Adds a fabric: `value` with its `slug` (the address). The result carries its `id` and `path`. */
export async function addFabricAction(_previous: unknown, form: FormData): Promise<SiteResult<{ id?: number; path?: string }>> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const value = valueOf(form)
  if (!value) return refused('The form was not submitted completely. Please try again.')
  return done(await addFabric(access.staff, value))
}

/** Saves a fabric (`id`, `version`, `value`). The result carries how many products to check, when what they say of it may be out of date. */
export async function updateFabricAction(_previous: unknown, form: FormData): Promise<SiteResult<{ productsToCheck?: number }>> {
  const id = idField.safeParse(form.get('id'))
  const at = versionField.safeParse(form.get('version'))
  if (!id.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const value = valueOf(form)
  if (!value) return refused('The form was not submitted completely. Please try again.')
  return done(await updateFabric(access.staff, id.data, value, at.data))
}

/** Shows a fabric in the shop (`hidden` "false") or hides it ("true"). */
export async function setFabricHiddenAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const hidden = form.get('hidden')
  if (!id.success || (hidden !== 'true' && hidden !== 'false')) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(await setFabricHidden(access.staff, id.data, hidden === 'true'))
}

/** Moves a fabric one place `up` or `down`. */
export async function moveFabricAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const direction = form.get('direction')
  if (!id.success || (direction !== 'up' && direction !== 'down')) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(await moveFabric(access.staff, id.data, direction))
}

/** Removes a fabric no product is made in (asked first on the screen). */
export async function removeFabricAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const at = versionField.safeParse(form.get('version'))
  if (!id.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  return done(await removeFabric(access.staff, id.data, at.data))
}
