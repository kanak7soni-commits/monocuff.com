import 'server-only'

import { refresh } from 'next/cache'
import { z } from 'zod'
import type { AdminResult } from '@/lib/admin-result'
import { isDocumentKey, type DocumentKey } from '@/lib/site/documents'
import { istDateTimeFrom } from '@/lib/site/shop-status'
import type { Publication, SiteFailure, SiteResult } from '@/server/admin/site/engine'

/*
 * What the site's Server Actions share (not itself a Server Action module): reading the version a
 * form was opened at, a document key, an id, and refreshing the office page after a success. The
 * server functions in src/server/admin/site expire the shop's cache tags themselves, so a change
 * shows on the shop at once however it was made.
 */

export const versionField = z.coerce.number({ error: 'Please reload the page.' }).int().min(0, 'Please reload the page.')
export const idField = z.coerce.number({ error: 'Please reload the page.' }).int().positive('Please reload the page.')
export const documentKeyField = z.string().refine((key): key is DocumentKey => isDocumentKey(key), 'Please reload the page.')

export const RELOAD = 'This page is out of date. Please reload it and try again.'

/** Refreshes the office page (its version, history and last change) after a success. */
export function done<T extends SiteResult | AdminResult>(result: T): T {
  if (result.ok) refresh()
  return result
}

/** Whether the button pressed was Publish (DraftBar sends intent=publish; older forms publish=1). */
export function wantsPublish(form: FormData): boolean {
  return form.get('intent') === 'publish' || form.get('publish') === '1'
}

/**
 * What the button pressed asks for: the draft, the shop now, or the shop at the date and time in
 * `publishAt`, typed in Indian time (Schedule, intent=schedule).
 */
export function publicationOf(form: FormData): { ok: true; publication: Publication } | SiteFailure {
  if (form.get('intent') !== 'schedule') return { ok: true, publication: { publish: wantsPublish(form) } }
  const at = new Date(istDateTimeFrom(String(form.get('publishAt') ?? '')) ?? NaN)
  if (Number.isNaN(at.getTime())) return { ok: false, message: 'Enter the date and time to publish on.', fieldErrors: { publishAt: 'Enter a date and time.' } }
  return { ok: true, publication: { publish: false, at } }
}
