'use server'

import { refresh } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import { confirmOpening, hideOpening, reopenOpening, showOpening } from '@/server/admin/before-opening'
import { authorizeStaff } from '@/server/admin/session'
import { sameAnswer } from '@/server/once'

/** Confirms a line of Before you open by hand (`line`); its own permission is checked with it. */
export async function confirmOpeningAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('settings.policies')
  if (!access.ok) return access
  const result = await sameAnswer(form, () => confirmOpening(access.staff, form.get('line')))
  if (result.ok) refresh()
  return result
}

/** Takes a confirmation back, so the line is to do again. */
export async function reopenOpeningAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('settings.policies')
  if (!access.ok) return access
  const result = await sameAnswer(form, () => reopenOpening(access.staff, form.get('line')))
  if (result.ok) refresh()
  return result
}

/** Takes the list off Overview (settings.edit). */
export async function hideOpeningAction(): Promise<AdminResult> {
  const access = await authorizeStaff('settings.edit')
  if (!access.ok) return access
  const result = await hideOpening(access.staff)
  if (result.ok) refresh()
  return result
}

/** Puts it back (settings.edit). */
export async function showOpeningAction(): Promise<AdminResult> {
  const access = await authorizeStaff('settings.edit')
  if (!access.ok) return access
  const result = await showOpening(access.staff)
  if (result.ok) refresh()
  return result
}
