'use server'

import { refused } from '@/lib/admin-result'
import { addDiscount, removeDiscount, setDiscountActive, updateDiscount } from '@/server/admin/discounts'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { done, idField, RELOAD, versionIn } from './site/shared'

/*
 * Shop, Discounts (src/server/admin/discounts.ts). Every action checks discounts.edit here and the
 * server function checks it again. A discount is sent whole as JSON in `value` (the form as typed);
 * problems come back by its fields' names.
 */

function valueOf(form: FormData): unknown {
  try {
    return JSON.parse(String(form.get('value') ?? ''))
  } catch {
    return null
  }
}

/** Adds a code or an offer. The result carries its `id`. */
export async function addDiscountAction(_previous: unknown, form: FormData): Promise<SiteResult<{ id?: number }>> {
  const access = await authorizeStaff('discounts.edit')
  if (!access.ok) return refused(access.message)
  const value = valueOf(form)
  if (!value) return refused('The form was not submitted completely. Please try again.')
  return done(form, () => addDiscount(access.staff, value, new Date(), form))
}

/** Saves a discount (`id`, `version`, `value`). */
export async function updateDiscountAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const at = await versionIn(form)
  if (!id.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff('discounts.edit')
  if (!access.ok) return refused(access.message)
  const value = valueOf(form)
  if (!value) return refused('The form was not submitted completely. Please try again.')
  return done(form, () => updateDiscount(access.staff, id.data, value, at.data))
}

/** Pauses (`active` "false") or resumes a discount. */
export async function setDiscountActiveAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const active = form.get('active')
  if (!id.success || (active !== 'true' && active !== 'false')) return refused(RELOAD)
  const access = await authorizeStaff('discounts.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => setDiscountActive(access.staff, id.data, active === 'true'))
}

/** Removes a discount no order used (asked first on the screen). */
export async function removeDiscountAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const at = await versionIn(form)
  if (!id.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff('discounts.edit')
  if (!access.ok) return refused(access.message)
  return done(form, () => removeDiscount(access.staff, id.data, at.data))
}
