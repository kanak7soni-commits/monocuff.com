'use server'

import { refused } from '@/lib/admin-result'
import { publishReview, rejectReview } from '@/server/admin/reviews'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { done, idField, RELOAD, versionField } from './site/shared'

/*
 * Catalogue, Reviews (src/server/admin/reviews.ts). Every action checks reviews.moderate here and
 * the server function checks it again. `version` is the one staff read: a review its customer
 * changed meanwhile is never published unread.
 */

export async function publishReviewAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const at = versionField.safeParse(form.get('version'))
  if (!id.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff('reviews.moderate')
  if (!access.ok) return refused(access.message)
  return done(await publishReview(access.staff, id.data, at.data))
}

/** Does not publish it, for the `reason` chosen. */
export async function rejectReviewAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const at = versionField.safeParse(form.get('version'))
  if (!id.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff('reviews.moderate')
  if (!access.ok) return refused(access.message)
  return done(await rejectReview(access.staff, id.data, at.data, form.get('reason')))
}
