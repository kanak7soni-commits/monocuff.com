'use server'

import { z } from 'zod'
import { refused } from '@/lib/admin-result'
import { REVIEW_STATUSES } from '@/lib/reviews'
import { publishReview, rejectReview } from '@/server/admin/reviews'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { done, idField, RELOAD, versionField } from './site/shared'

/*
 * Catalogue, Reviews (src/server/admin/reviews.ts). Every action checks reviews.moderate here and
 * the server function checks it again. `version` and `status` are what staff read: a review its
 * customer changed meanwhile is never published unread, nor a colleague's decision undone unseen.
 */

const readField = z.object({ version: versionField, status: z.enum(REVIEW_STATUSES) })
const readIn = (form: FormData) => readField.safeParse({ version: form.get('version'), status: form.get('status') })

export async function publishReviewAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const read = readIn(form)
  if (!id.success || !read.success) return refused(RELOAD)
  const access = await authorizeStaff('reviews.moderate')
  if (!access.ok) return refused(access.message)
  return done(form, () => publishReview(access.staff, id.data, read.data))
}

/** Does not publish it, for the `reason` chosen. */
export async function rejectReviewAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const id = idField.safeParse(form.get('id'))
  const read = readIn(form)
  if (!id.success || !read.success) return refused(RELOAD)
  const access = await authorizeStaff('reviews.moderate')
  if (!access.ok) return refused(access.message)
  return done(form, () => rejectReview(access.staff, id.data, read.data, form.get('reason')))
}
