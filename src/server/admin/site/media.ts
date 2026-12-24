import 'server-only'

import { randomUUID } from 'node:crypto'
import { asc, desc, eq } from 'drizzle-orm'
import { IMAGE_ROLE_NAMES } from '@/lib/admin-products'
import { editorialImage, isBuiltInImage } from '@/lib/images'
import { refused, type AdminResult } from '@/lib/admin-result'
import { DEFAULT_SHARE_SRC } from '@/lib/metadata'
import { DOCUMENT_KEYS, documentTag, MEDIA_TAG, PAGES_TAG, SETTINGS_TAG, STORIES_TAG } from '@/lib/site/documents'
import { builtInPhotos, isProductPicture, matchesSearch, mediaDetailsSeen, mediaKey, withPhotographReplaced, type LibraryKind, type LibraryPhoto, type MediaDetails, type Replacement } from '@/lib/site/media'
import { stringsIn } from '@/lib/site/checks'
import { db } from '../../db/client'
import { fabrics, media, productColours, productImages, products } from '../../db/schema'
import { documentRows, pageRows, storyRows } from '../../site/rows'
import { fileMark, sentBefore, transactOnce } from '../../once'
import { fileStorage, storeFile } from '../../storage'
import { recordAction } from '../audit'
import { changedSince } from '../changed-since'
import { processPhotograph } from '../images'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { Refusal, transact } from '../tx'
import { staffNames, type Actor } from './engine'
import { rewriteContent } from './rewrite'
import { photographUsage, placesSentence, type Place } from './usage'

/*
 * The photographs library (Site, Photographs; CONTENT.md, Photographs): the built-in photographs
 * (src/data/images.json, read only) and those uploaded in the office (`media`). Uploads are made
 * a 2,000 px-wide JPEG by `processPhotograph` (as product photographs are) and stored through
 * src/server/storage. A photograph in use (in any document, page or story, published or in a draft)
 * cannot be removed; removing one keeps its file, so an older version that used it can still be
 * restored. Uploading, changing, replacing and removing need content.edit; reading needs content.view.
 */

export interface LibraryEntry extends LibraryPhoto {
  /** Where it is used, published or in a draft. */
  usedIn: Place[]
  createdAt: Date | null
  uploadedBy: string | null
}

/** Descriptions already written for each photograph in the site's content (the first one found), offered as a start when it is chosen. */
async function describedAlts(): Promise<Map<string, string>> {
  const [documents, pages, stories] = await Promise.all([
    documentRows(),
    pageRows(),
    storyRows(),
  ])
  const alts = new Map<string, string>()
  for (const { published } of [...documents, ...pages, ...stories]) {
    const strings = stringsIn(published)
    for (const { path, text } of strings) {
      if (!path.endsWith('.src') && path !== 'src') continue
      const alt = strings.find((s) => s.path === `${path.slice(0, -3)}alt`)?.text
      if (alt && !alts.has(text)) alts.set(text, alt)
    }
  }
  return alts
}

/** The products' own photographs, by product, then those that came with the shop for a product and are on none now. */
async function productPhotographs(usage: Map<string, Place[]>): Promise<LibraryEntry[]> {
  const rows = await db
    .select({ src: productImages.src, width: productImages.width, height: productImages.height, alt: productImages.alt, credit: productImages.credit, role: productImages.role, product: products.name, colour: productColours.name })
    .from(productImages)
    .innerJoin(products, eq(products.id, productImages.productId))
    .leftJoin(productColours, eq(productColours.id, productImages.colourId))
    .orderBy(asc(products.name), asc(productImages.sort), asc(productImages.id))
  const entries = new Map<string, LibraryEntry>()
  const add = (photo: Omit<LibraryPhoto, 'kind' | 'id'>) => {
    if (!entries.has(photo.src)) entries.set(photo.src, { kind: 'product', id: null, ...photo, usedIn: usage.get(photo.src) ?? [], createdAt: null, uploadedBy: null })
  }
  for (const { src, width, height, alt, credit, role, product, colour } of rows) {
    // A technical drawing is set apart on its product's page, and is of no use anywhere else.
    if (role === 'flat') continue
    add({ src, width, height, alt, credit, name: [product, colour, IMAGE_ROLE_NAMES[role].toLowerCase()].filter(Boolean).join(', ') })
  }
  for (const photo of builtInPhotos()) if (isProductPicture(photo.src)) add(photo)
  return [...entries.values()]
}

/**
 * The library: uploaded photographs (newest first), then the built-in ones; the products' own only
 * when they are asked for (`kind: 'product'`), and those still without a description likewise
 * (`undescribed`). `q` searches names, descriptions and credits.
 */
export async function listLibrary({ q = '', kind = 'all' }: { q?: string; kind?: 'all' | LibraryKind } = {}): Promise<LibraryEntry[]> {
  const usage = await photographUsage()
  if (kind === 'product') return (await productPhotographs(usage)).filter((p) => matchesSearch(p, q))
  const [rows, alts] = await Promise.all([
    db
      .select({ id: media.id, src: media.url, width: media.width, height: media.height, name: media.name, alt: media.alt, credit: media.credit, createdAt: media.createdAt, uploadedBy: media.uploadedBy })
      .from(media)
      .orderBy(desc(media.createdAt), desc(media.id)),
    describedAlts(),
  ])
  const names = await staffNamesFor(rows.map((r) => r.uploadedBy))
  const uploaded: LibraryEntry[] = rows.map((r) => ({
    kind: 'uploaded',
    id: r.id,
    src: r.src,
    width: r.width,
    height: r.height,
    name: r.name,
    alt: r.alt,
    credit: r.credit,
    usedIn: usage.get(r.src) ?? [],
    createdAt: r.createdAt,
    uploadedBy: r.uploadedBy ? (names.get(r.uploadedBy) ?? null) : null,
  }))
  const builtIn: LibraryEntry[] = builtInPhotos(alts)
    .filter((p) => !isProductPicture(p.src))
    .map((p) => ({ ...p, usedIn: usage.get(p.src) ?? [], createdAt: null, uploadedBy: null }))
  const all = kind === 'uploaded' ? uploaded : kind === 'built-in' ? builtIn : kind === 'undescribed' ? uploaded.filter((p) => !p.alt) : [...uploaded, ...builtIn]
  return all.filter((p) => matchesSearch(p, q))
}

/** How many of the pictures that came with the shop are on the site: neither a product's own, nor the standard picture for shared links. */
export async function builtInPicturesInUse(): Promise<number> {
  const usage = await photographUsage()
  return builtInPhotos().filter(({ src }) => !isProductPicture(src) && src !== DEFAULT_SHARE_SRC && usage.has(src)).length
}

/** A photograph that came with the shop, by its address, with where it is used; null when there is none, or it is a product's. */
export async function getBuiltInPhotograph(src: string): Promise<LibraryEntry | null> {
  return (await listLibrary({ kind: 'built-in' })).find((photo) => photo.src === src) ?? null
}

const staffNamesFor = (ids: (string | null)[]) => staffNames(ids)

/** One uploaded photograph with where it is used, or null. */
export async function getUploadedPhotograph(id: number): Promise<LibraryEntry | null> {
  const [row] = await db.select().from(media).where(eq(media.id, id))
  if (!row) return null
  const [usage, names] = await Promise.all([photographUsage(), staffNamesFor([row.uploadedBy])])
  return {
    kind: 'uploaded',
    id: row.id,
    src: row.url,
    width: row.width,
    height: row.height,
    name: row.name,
    alt: row.alt,
    credit: row.credit,
    usedIn: usage.get(row.url) ?? [],
    createdAt: row.createdAt,
    uploadedBy: row.uploadedBy ? (names.get(row.uploadedBy) ?? null) : null,
  }
}

export type UploadResult = AdminResult<{ photo: LibraryPhoto }>

/** Uploads a photograph to the library: checked, made 2,000 px wide, stored, recorded; once for its `form`, however often it is sent (../../once.ts). Needs content.edit. */
export async function uploadPhotograph(actor: Actor, bytes: Uint8Array, details: MediaDetails, form?: unknown): Promise<UploadResult> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const entered = { ...details, file: fileMark(bytes) }
  const before = await sentBefore<{ photo: LibraryPhoto }>(form, entered)
  if (before) return before
  const processed = await processPhotograph(bytes)
  if (!processed.ok) return { ok: false, message: processed.message, fieldErrors: { file: processed.message } }
  const key = mediaKey(randomUUID())
  const stored = await storeFile(key, processed.photo.data, 'image/jpeg')
  if (!stored.ok) return stored
  const { url } = stored
  // Nothing points at the file unless it is recorded: take it away again.
  const discard = () =>
    fileStorage()
      .remove(key)
      .catch(() => {})
  try {
    const result = await transactOnce(form, entered, async (tx): Promise<UploadResult> => {
      const [row] = await tx
        .insert(media)
        .values({ key, url, width: processed.photo.width, height: processed.photo.height, bytes: processed.photo.data.byteLength, name: details.name, alt: details.alt, credit: details.credit, uploadedBy: actor.id })
        .returning()
      const photo = row!
      await recordAction(tx, actor, 'media.uploaded', 'media', photo.id, { name: details.name, src: url })
      return {
        ok: true,
        message: `${details.name} added to the library.`,
        photo: { kind: 'uploaded', id: photo.id, src: photo.url, width: photo.width, height: photo.height, name: photo.name, alt: photo.alt, credit: photo.credit },
      }
    })
    // Refused, or answered for the same form that was still being saved.
    if (!result.ok || result.photo.src !== url) await discard()
    if (result.ok) expireSiteContent([MEDIA_TAG])
    return result
  } catch (error) {
    await discard()
    throw error
  }
}

/** The details typed for an uploaded photograph, and those its form was opened with (`mediaDetailsSeen`). */
export interface PhotographChange {
  id: number
  details: MediaDetails
  seen?: string
}

/**
 * Changes uploaded photographs' names, suggested descriptions and credits (each use keeps its own description): all of
 * them, or none when one has been removed or changed by someone else since its form was opened.
 */
export async function updatePhotographs(actor: Actor, changes: readonly PhotographChange[]): Promise<AdminResult> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const several = changes.length > 1
  const result = await transact(async (tx): Promise<AdminResult> => {
    for (const { id, details, seen } of [...changes].sort((a, b) => a.id - b.id)) {
      const [row] = await tx.select().from(media).where(eq(media.id, id)).for('update')
      if (!row) throw new Refusal(refused(`${several ? 'One of these photographs' : 'This photograph'} could not be found. It may have been removed. Please go back to Photographs.`))
      const now = mediaDetailsSeen(row)
      if (now === mediaDetailsSeen(details)) continue
      if (seen !== undefined && seen !== now) {
        const changed = await changedSince(tx, actor, 'media', String(id), ['media.changed'])
        throw new Refusal(several ? { ...changed, message: `${row.name}: ${changed.message}` } : changed)
      }
      await tx.update(media).set({ name: details.name, alt: details.alt, credit: details.credit, updatedAt: new Date() }).where(eq(media.id, id))
      await recordAction(tx, actor, 'media.changed', 'media', id, {
        ...(row.name !== details.name ? { name: { from: row.name, to: details.name } } : {}),
        ...(row.alt !== details.alt ? { alt: true } : {}),
        ...(row.credit !== details.credit ? { credit: { from: row.credit, to: details.credit } } : {}),
      })
    }
    return { ok: true, message: several ? `Details of ${changes.length} photographs saved.` : 'Photograph details saved.' }
  })
  if (result.ok) expireSiteContent([MEDIA_TAG])
  return result
}

/**
 * Removes an uploaded photograph from the library, refused while it is used anywhere (the refusal
 * says where). The file is kept, so an older version that used it can still be restored, and a use
 * saved by someone else at the same moment still shows (its size is kept with it).
 */
export async function removePhotograph(actor: Actor, id: number): Promise<AdminResult> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const [row] = await db.select().from(media).where(eq(media.id, id))
  if (!row) return refused('This photograph could not be found. It may already have been removed.')
  const usedIn = (await photographUsage()).get(row.url) ?? []
  if (usedIn.length) return refused(`${row.name} is used in ${placesSentence(usedIn)}. Replace it there before removing it.`)
  const result = await db.transaction(async (tx) => {
    const deleted = await tx.delete(media).where(eq(media.id, id)).returning({ id: media.id })
    if (!deleted.length) return refused('This photograph could not be found. It may already have been removed.')
    await recordAction(tx, actor, 'media.removed', 'media', id, { name: row.name, src: row.url })
    return { ok: true as const, message: `${row.name} removed from the library.` }
  })
  if (result.ok) expireSiteContent([MEDIA_TAG])
  return result
}

/**
 * Puts another photograph in place of one wherever the site uses it: every document, page and
 * story, on the shop and in drafts, and the fabrics' swatches, each kept as a version. Its
 * description goes with it; titles and captions stay as written. A product's own photographs are
 * changed on the product, and the picture for shared links in Store details.
 */
export async function replacePhotograph(actor: Actor, from: string, to: Replacement): Promise<AdminResult> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  if (from === to.src) return { ok: false, message: 'Choose a different photograph.', fieldErrors: { src: 'This is the photograph being replaced. Choose another.' } }
  if (!isBuiltInImage(to.src) && !(to.width && to.height)) return { ok: false, message: 'Choose the photograph again.', fieldErrors: { src: 'This photograph could not be read. Choose it again.' } }
  const places = replaceable((await photographUsage()).get(from) ?? [])
  if (!places.length) return refused('This photograph is no longer used on the site. Please reload the page.')
  await db.transaction(async (tx) => {
    // The fabrics first, as when the address of one changes: two such steps at the same moment wait for one another.
    const swatches = await tx.select().from(fabrics).where(eq(fabrics.swatchImage, from)).for('update')
    // The picture for shared links is a file made from its photograph, so Store details makes it again.
    await rewriteContent(tx, actor, (value, _, item) => (item.ref === 'settings.store' ? value : withPhotographReplaced(value, from, to)), { action: 'photograph_replaced', note: 'Photograph replaced', detail: { from, to: to.src } })
    for (const fabric of swatches) {
      const { width, height } = editorialImage(to)
      await tx.update(fabrics).set({ swatchImage: to.src, swatchWidth: width, swatchHeight: height, swatchAlt: to.alt, version: fabric.version + 1, updatedAt: new Date(), updatedBy: actor.id }).where(eq(fabrics.id, fabric.id))
      await recordAction(tx, actor, 'fabric.updated', 'fabric', fabric.slug, { id: fabric.id, name: fabric.name, changed: ['swatchImage'] })
    }
    await recordAction(tx, actor, 'media.replaced', 'media', from, { from, to: to.src })
  })
  expireSiteContent([SETTINGS_TAG, PAGES_TAG, STORIES_TAG, 'catalog', ...DOCUMENT_KEYS.map(documentTag)], ['editorial'])
  return { ok: true, message: `Photograph replaced in ${placesSentence(places)}.` }
}

/** The uses of a photograph that Replace changes: all but a product's own and the picture for shared links. */
export function replaceable(usedIn: readonly Place[]): Place[] {
  return usedIn.filter((place) => !place.officeHref.startsWith('/admin/products/') && !place.officeHref.startsWith('/admin/settings/'))
}
