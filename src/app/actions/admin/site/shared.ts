import 'server-only'

import { refresh } from 'next/cache'
import { z } from 'zod'
import type { AdminResult } from '@/lib/admin-result'
import { isDocumentKey, type DocumentKey } from '@/lib/site/documents'
import type { SiteResult } from '@/server/admin/site/engine'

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
