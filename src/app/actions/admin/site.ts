'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { refused, type AdminResult } from '@/lib/admin-result'
import { DOCUMENTS, isDocumentKey, type DocumentKey } from '@/lib/site/documents'
import { mediaDetailsSchema, type LibraryPhoto } from '@/lib/site/media'
import { announcementFromForm } from '@/lib/site/settings'
import { invalid } from '@/lib/admin-result'
import { discardDocumentDraft, publishDocument, restoreDocument, saveDocument } from '@/server/admin/site/documents'
import type { SiteResult } from '@/server/admin/site/engine'
import { listLibrary, removePhotograph, updatePhotograph } from '@/server/admin/site/media'
import { searchShopProducts, type PickedProduct } from '@/server/admin/site/products'
import { authorizeStaff } from '@/server/admin/session'

/*
 * The site's Server Actions (CONTENT.md; src/server/admin/site). Each checks the staff member's
 * permission here (the server function checks it again), reads its form, and on success refreshes
 * the office page; the server functions expire the shop's cache tags themselves, so a change shows
 * on the shop at once whichever way it was made.
 *
 * Documents have generic actions (save with the document as JSON in `value`, publish, discard,
 * restore) that every editor can use, and the announcement has its own form-field action (the
 * worked example in src/server/site/README.md).
 */

type Form = Record<string, FormDataEntryValue>

const version = z.coerce.number({ error: 'Please reload the page.' }).int().min(0, 'Please reload the page.')
const id = z.coerce.number({ error: 'Please reload the page.' }).int().positive('Please reload the page.')
const documentKey = z.string().refine((key): key is DocumentKey => isDocumentKey(key), 'Please reload the page.')

/** The signed-in staff member who may edit the document, or the refusal. */
async function editorOf(key: DocumentKey) {
  return authorizeStaff(DOCUMENTS[key].edit)
}

function done<T extends SiteResult | AdminResult>(result: T): T {
  if (result.ok) refresh()
  return result
}

/** Saves the announcement (Site, Announcement): on or off, the long and short lines, the link. Publishes at once. */
export async function saveAnnouncementAction(_previous: SiteResult | null, form: FormData): Promise<SiteResult> {
  const access = await editorOf('settings.announcement')
  if (!access.ok) return refused(access.message)
  const fields = Object.fromEntries(form) as Form
  const at = version.safeParse(fields.version)
  if (!at.success) return refused('Please reload the page.')
  return done(await saveDocument(access.staff, 'settings.announcement', announcementFromForm(fields), at.data, { publish: true }))
}

/**
 * Saves any document from an editor that sends it whole as JSON in `value` (with `key`, `version`
 * and `publish` = "1" to put it on the shop at once). Problems come back by the document's field
 * paths ("headline.text", "lookRows.0.title").
 */
export async function saveDocumentAction(_previous: SiteResult | null, form: FormData): Promise<SiteResult> {
  const key = documentKey.safeParse(form.get('key'))
  const at = version.safeParse(form.get('version'))
  if (!key.success || !at.success) return refused('Please reload the page.')
  const access = await editorOf(key.data)
  if (!access.ok) return refused(access.message)
  let value: unknown
  try {
    value = JSON.parse(String(form.get('value') ?? ''))
  } catch {
    return refused('The form did not arrive whole. Please try again.')
  }
  return done(await saveDocument(access.staff, key.data, value, at.data, { publish: form.get('publish') === '1' }))
}

/** Publishes a document's waiting draft. */
export async function publishDocumentAction(_previous: SiteResult | null, form: FormData): Promise<SiteResult> {
  const key = documentKey.safeParse(form.get('key'))
  const at = version.safeParse(form.get('version'))
  if (!key.success || !at.success) return refused('Please reload the page.')
  const access = await editorOf(key.data)
  if (!access.ok) return refused(access.message)
  return done(await publishDocument(access.staff, key.data, at.data))
}

/** Discards a document's waiting draft. */
export async function discardDocumentDraftAction(_previous: SiteResult | null, form: FormData): Promise<SiteResult> {
  const key = documentKey.safeParse(form.get('key'))
  const at = version.safeParse(form.get('version'))
  if (!key.success || !at.success) return refused('Please reload the page.')
  const access = await editorOf(key.data)
  if (!access.ok) return refused(access.message)
  return done(await discardDocumentDraft(access.staff, key.data, at.data))
}

/** Restores an earlier version of a document (`revision`), as a new version. */
export async function restoreDocumentAction(_previous: SiteResult | null, form: FormData): Promise<SiteResult> {
  const key = documentKey.safeParse(form.get('key'))
  const at = version.safeParse(form.get('version'))
  const revision = id.safeParse(form.get('revision'))
  if (!key.success || !at.success || !revision.success) return refused('Please reload the page.')
  const access = await editorOf(key.data)
  if (!access.ok) return refused(access.message)
  return done(await restoreDocument(access.staff, key.data, revision.data, at.data))
}

/* ───────────────────────── Photographs ───────────────────────── */

/** Changes an uploaded photograph's name, suggested description and credit. */
export async function updatePhotographAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const photo = id.safeParse(form.get('id'))
  if (!photo.success) return refused('Please reload the page.')
  const details = mediaDetailsSchema.safeParse({ name: form.get('name') ?? '', alt: form.get('alt') ?? '', credit: form.get('credit') ?? undefined })
  if (!details.success) return invalid(details.error)
  return done(await updatePhotograph(access.staff, photo.data, details.data))
}

/** Removes an uploaded photograph from the library (refused while it is used). */
export async function removePhotographAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const photo = id.safeParse(form.get('id'))
  if (!photo.success) return refused('Please reload the page.')
  return done(await removePhotograph(access.staff, photo.data))
}

/** The library for the photograph picker: up to 60 photographs matching `q`, uploaded ones first. */
export async function pickerPhotographsAction(q: string): Promise<{ ok: true; photos: LibraryPhoto[] } | { ok: false; message: string }> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return { ok: false, message: access.message }
  const query = typeof q === 'string' ? q.slice(0, 80) : ''
  const photos = await listLibrary({ q: query })
  return { ok: true, photos: photos.slice(0, 60).map(({ kind, id: photoId, src, width, height, name, alt, credit }) => ({ kind, id: photoId, src, width, height, name, alt, credit })) }
}

/** Products in the shop matching `q`, for the product picker (at most 20). */
export async function pickerProductsAction(q: string): Promise<{ ok: true; products: PickedProduct[] } | { ok: false; message: string }> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return { ok: false, message: access.message }
  return { ok: true, products: await searchShopProducts(typeof q === 'string' ? q.slice(0, 80) : '') }
}
