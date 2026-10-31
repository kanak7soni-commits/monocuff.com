'use server'

import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { mediaDetailsSchema, type LibraryPhoto } from '@/lib/site/media'
import { listLibrary, removePhotograph, updatePhotograph } from '@/server/admin/site/media'
import { authorizeStaff } from '@/server/admin/session'
import { done, idField, RELOAD } from './shared'

/*
 * The photographs library (Site, Photographs). Uploading is a route handler
 * (/admin/site/photographs/upload: a photograph can be up to 15 MB, more than a Server Action takes).
 */

/** Changes an uploaded photograph's name, suggested description and credit. Managers and owners. */
export async function updatePhotographAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const photo = idField.safeParse(form.get('id'))
  if (!photo.success) return refused(RELOAD)
  const details = mediaDetailsSchema.safeParse({ name: form.get('name') ?? '', alt: form.get('alt') ?? '', credit: form.get('credit') ?? undefined })
  if (!details.success) return invalid(details.error)
  return done(await updatePhotograph(access.staff, photo.data, details.data))
}

/** Removes an uploaded photograph from the library: refused while it is used anywhere (the refusal says where). */
export async function removePhotographAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const photo = idField.safeParse(form.get('id'))
  if (!photo.success) return refused(RELOAD)
  return done(await removePhotograph(access.staff, photo.data))
}

/** The library for PhotoPicker: up to 60 photographs matching `q`, uploaded ones first. Everyone in the office. */
export async function pickerPhotographsAction(q: string): Promise<{ ok: true; photos: LibraryPhoto[] } | { ok: false; message: string }> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return { ok: false, message: access.message }
  const photos = await listLibrary({ q: typeof q === 'string' ? q.slice(0, 80) : '' })
  return { ok: true, photos: photos.slice(0, 60).map(({ kind, id, src, width, height, name, alt, credit }) => ({ kind, id, src, width, height, name, alt, credit })) }
}
