import 'server-only'

import { refresh } from 'next/cache'
import { z } from 'zod'
import type { AdminFailure, AdminResult } from '@/lib/admin-result'
import { isDocumentKey, type DocumentKey } from '@/lib/site/documents'
import { istDateTimeFrom } from '@/lib/site/shop-status'
import type { Publication, SiteFailure, SiteResult } from '@/server/admin/site/engine'
import { lostAnswer, sameAnswer } from '@/server/once'

/*
 * What the site's Server Actions share (not itself a Server Action module): reading the version a
 * form was opened at, a document key, an id, and running a step once for its form. The
 * server functions in src/server/admin/site expire the shop's cache tags themselves, so a change
 * shows on the shop at once however it was made.
 */

export const versionField = z.coerce.number({ error: 'Please reload the page.' }).int().min(0, 'Please reload the page.')
export const idField = z.coerce.number({ error: 'Please reload the page.' }).int().positive('Please reload the page.')
export const documentKeyField = z.string().refine((key): key is DocumentKey => isDocumentKey(key), 'Please reload the page.')

export const RELOAD = 'This page is out of date. Please reload it and try again.'

/**
 * Runs a step for its form, which gets the same answer when it is sent again (src/server/once.ts), and refreshes
 * the office page (its version, history and last change) after a success. `adds` for a step that adds something.
 */
export async function done<T extends SiteResult | AdminResult>(form: FormData, step: () => Promise<T>, options?: { adds?: boolean }): Promise<T | AdminFailure> {
  const result = await sameAnswer(form, step, options)
  if (result.ok) refresh()
  return result
}

/**
 * The version a form was opened at. When it was saved and only the answer was lost, the version it was saved as, so
 * that what has been typed since can be saved too: a form's own change is not someone else's.
 */
export async function versionIn(form: FormData) {
  const at = versionField.safeParse(form.get('version'))
  const saved = (await lostAnswer(form))?.version
  return at.success && typeof saved === 'number' && saved > at.data ? { ...at, data: saved } : at
}

/** The `id` and the version of a page or a story; null when the form does not have them. */
export async function idAndVersion(form: FormData): Promise<{ id: number; version: number } | null> {
  const id = idField.safeParse(form.get('id'))
  const at = await versionIn(form)
  return id.success && at.success ? { id: id.data, version: at.data } : null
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
