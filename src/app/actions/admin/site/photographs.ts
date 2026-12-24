'use server'

import { z } from 'zod'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { textFields } from '@/lib/form-values'
import { typedSearch } from '@/lib/search-words'
import { photoSrcSchema } from '@/lib/site/fields'
import { LIBRARY_PAGE, mediaDetailsSchema, replacementSchema, type LibraryPhoto } from '@/lib/site/media'
import { listLibrary, removePhotograph, replacePhotograph, updatePhotographs } from '@/server/admin/site/media'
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
  const { name = '', alt = '', credit, seen } = textFields(form)
  const details = mediaDetailsSchema.safeParse({ name, alt, credit })
  if (!details.success) return invalid(details.error)
  return done(form, () => updatePhotographs(access.staff, [{ id: photo.data, details: details.data, seen }]))
}

/** Removes an uploaded photograph from the library: refused while it is used anywhere (the refusal says where). */
export async function removePhotographAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const photo = idField.safeParse(form.get('id'))
  if (!photo.success) return refused(RELOAD)
  return done(form, () => removePhotograph(access.staff, photo.data))
}

/** Saves the details of several photographs just uploaded, all or none: `photos` as JSON, each problem under `<id>.<field>`. Managers and owners. */
export async function savePhotographDetailsAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  let sent: unknown
  try {
    sent = JSON.parse(String(form.get('photos') ?? ''))
  } catch {
    return refused(RELOAD)
  }
  const list = z.array(z.object({ id: idField, name: z.string(), alt: z.string(), credit: z.string(), seen: z.string().optional() })).min(1).max(100).safeParse(sent)
  if (!list.success) return refused(RELOAD)
  const fieldErrors: Record<string, string> = {}
  const ready = list.data.flatMap(({ id, seen, ...details }) => {
    const parsed = mediaDetailsSchema.safeParse(details)
    if (parsed.success) return [{ id, details: parsed.data, seen }]
    for (const issue of parsed.error.issues) fieldErrors[`${id}.${issue.path.join('.')}`] ??= issue.message
    return []
  })
  if (Object.keys(fieldErrors).length) return { ok: false, message: 'Please check the highlighted fields. The details have not been saved.', fieldErrors }
  return done(form, () => updatePhotographs(access.staff, ready))
}

/** The problems of a replacement, under the names the picker's fields have in the form. */
const atPhoto = (result: AdminResult): AdminResult => (result.ok || !result.fieldErrors ? result : { ...result, fieldErrors: Object.fromEntries(Object.entries(result.fieldErrors).map(([name, problem]) => [`photo.${name}`, problem])) })

/** Puts the photograph chosen (`photo.src`, `.width`, `.height`, `.alt`) in place of `from` everywhere the site uses it. Managers and owners. */
export async function replacePhotographAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const from = photoSrcSchema.safeParse(form.get('from'))
  if (!from.success) return refused(RELOAD)
  const size = (name: string) => (form.get(name) ? Number(form.get(name)) : undefined)
  const to = replacementSchema.safeParse({ src: form.get('photo.src') ?? '', width: size('photo.width'), height: size('photo.height'), alt: form.get('photo.alt') ?? '' })
  if (!to.success) return atPhoto(invalid(to.error))
  return done(form, async () => atPhoto(await replacePhotograph(access.staff, from.data, to.data)))
}

/** The library for PhotoPicker, a page at a time: the photographs matching `q`, uploaded ones first, or the products' own. Everyone in the office. */
export async function pickerPhotographsAction(q: string, { products = false, from = 0 }: { products?: boolean; from?: number } = {}): Promise<{ ok: true; photos: LibraryPhoto[]; total: number } | { ok: false; message: string }> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return { ok: false, message: access.message }
  const photos = await listLibrary({ q: typedSearch(q), kind: products === true ? 'product' : 'all' })
  const start = Number.isInteger(from) && from > 0 ? from : 0
  return { ok: true, total: photos.length, photos: photos.slice(start, start + LIBRARY_PAGE).map(({ kind, id, src, width, height, name, alt, credit }) => ({ kind, id, src, width, height, name, alt, credit })) }
}
