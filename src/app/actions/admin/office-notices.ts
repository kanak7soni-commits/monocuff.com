'use server'

import { refresh } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { removeOfficeAddress, saveOfficeAddress } from '@/server/admin/office-notices'
import { authorizeStaff } from '@/server/admin/session'
import { sameAnswer } from '@/server/once'

/** Adds an address for notices, or changes one (`was`), with a tick for each notice (settings.edit). */
export async function saveOfficeAddressAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('settings.edit')
  if (!access.ok) return access
  const result = await sameAnswer(form, () => saveOfficeAddress(access.staff, formValues(form)))
  if (result.ok) refresh()
  return result
}

/** Takes an address off the list (settings.edit). */
export async function removeOfficeAddressAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('settings.edit')
  if (!access.ok) return access
  const result = await sameAnswer(form, () => removeOfficeAddress(access.staff, formValues(form)))
  if (result.ok) refresh()
  return result
}
