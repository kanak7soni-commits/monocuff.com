import 'server-only'

import { randomUUID } from 'node:crypto'
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { refused, type AdminResult } from '@/lib/admin-result'
import {
  asSeen,
  IMAGE_MAX_BYTES,
  IMAGE_MIN_WIDTH,
  IMAGE_QUALITY,
  IMAGE_ROLE_NAMES,
  IMAGE_WIDTH,
  SINGLE_ROLES,
  sniffImageType,
  type ImageDetailsInput,
} from '@/lib/admin-products'
import { db, type Tx } from '../db/client'
import { productColours, productImages, products, staffActions } from '../db/schema'
import { colourOffered, photographOffered } from '../off-shop'
import { fileMark, sentBefore, transactOnce } from '../once'
import { fileStorage, storeFile } from '../storage'
import { recordAction } from './audit'
import { can } from './permissions'
import { changedSince, type ProductResult } from './product-changes'
import { refusalFor, type StaffViewer } from './session'

/*
 * A product's photographs (ADMIN.md, screen 5): upload, what each is for, its colour, the words
 * customers read (alt text, required, and the caption), the order, and removing one.
 *
 * Uploads are checked by their bytes (JPEG, PNG or WebP, at most 15 MB), turned the right way up,
 * made 2000 px wide (narrower photographs keep their width; under 1000 px is refused) and saved as
 * a JPEG at quality 86 with no camera metadata (no location), through the file storage
 * (src/server/storage). The width and height stored are the saved file's.
 *
 * Photographs belong to the colour they show (design/STITCHFORD.md §4.5), or to every colour. While
 * a product has one colour they are that colour's, whatever the form says, so a second colour never
 * shows them as its own; a technical drawing stays for every colour. Each
 * colour, and the product for every colour, has one main photograph (cards, the bag, and the first
 * of that colour's gallery) and one second view; choosing either for a photograph moves the previous
 * one of the same colour to the gallery. While a product is in the shop its last main photograph
 * cannot be removed, given another use or moved to a hidden colour without choosing another.
 */

type Staff = Pick<StaffViewer, 'id' | 'role'>

export interface ProcessedPhotograph {
  data: Buffer
  width: number
  height: number
}

/** The photograph as it is stored, or why it cannot be. */
export async function processPhotograph(bytes: Uint8Array): Promise<{ ok: true; photo: ProcessedPhotograph } | { ok: false; message: string }> {
  if (!bytes.byteLength) return { ok: false, message: 'Choose a photograph to upload.' }
  if (bytes.byteLength > IMAGE_MAX_BYTES) return { ok: false, message: 'The file is larger than 15 MB. Please upload a smaller photograph.' }
  if (!sniffImageType(bytes)) return { ok: false, message: 'Choose a JPEG, PNG or WebP photograph.' }
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: 120_000_000, failOn: 'error' })
      .autoOrient()
      .resize({ width: IMAGE_WIDTH, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: IMAGE_QUALITY, mozjpeg: true })
      .toBuffer({ resolveWithObject: true })
    if (info.width < IMAGE_MIN_WIDTH) {
      return { ok: false, message: `The photograph is ${info.width} pixels wide. Please upload one at least ${IMAGE_MIN_WIDTH.toLocaleString('en-IN')} pixels wide.` }
    }
    return { ok: true, photo: { data, width: info.width, height: info.height } }
  } catch {
    return { ok: false, message: 'The file could not be read. Please save it as a JPEG and try again.' }
  }
}

const NOT_FOUND = 'This product could not be found. Please go back to Products.'
const NO_PHOTO = 'This photograph could not be found. Please reload the page.'

async function lockProduct(tx: Tx, slug: string) {
  const [row] = await tx.select({ id: products.id, name: products.name, status: products.status }).from(products).where(eq(products.slug, slug)).for('update')
  return row ?? null
}

async function colourProblem(tx: Tx, productId: number, colourId: number | null): Promise<string | null> {
  if (colourId == null) return null
  const [colour] = await tx.select({ id: productColours.id }).from(productColours).where(and(eq(productColours.id, colourId), eq(productColours.productId, productId)))
  return colour ? null : 'Choose one of the product’s colours, or All colours.'
}

/** The colour a photograph is saved with: the product's only colour, when it has one (a technical drawing stays for every colour), else the colour chosen. */
async function colourToSave(tx: Tx, productId: number, { role, colourId }: Pick<ImageDetailsInput, 'role' | 'colourId'>): Promise<number | null> {
  if (role === 'flat' || colourId != null) return colourId
  const colours = await tx.select({ id: productColours.id }).from(productColours).where(eq(productColours.productId, productId)).limit(2)
  return colours.length === 1 ? colours[0]!.id : null
}

/**
 * Gives a product's photographs without a colour to one of its colours, before a second colour is
 * added (./products.ts): they show the colour there was. A technical drawing stays for every colour.
 * Answers how many.
 */
export async function givePhotographsTo(tx: Tx, productId: number, colourId: number): Promise<number> {
  const unassigned = and(eq(productImages.productId, productId), isNull(productImages.colourId), ne(productImages.role, 'flat'))
  const rows = await tx.select({ role: productImages.role }).from(productImages).where(unassigned)
  // Product cards show the main photograph for every colour first: it stays the main one.
  for (const role of SINGLE_ROLES) if (rows.some((r) => r.role === role)) await freeRole(tx, productId, role, colourId, null)
  if (rows.length) await tx.update(productImages).set({ colourId }).where(unassigned)
  return rows.length
}

/**
 * Moves the colour's other photographs out of a role each colour has only one of (main, second
 * view); `colourId` null is the photographs for every colour.
 */
async function freeRole(tx: Tx, productId: number, role: ImageDetailsInput['role'], colourId: number | null, exceptId: number | null) {
  if (!SINGLE_ROLES.includes(role)) return
  await tx
    .update(productImages)
    .set({ role: 'gallery' })
    .where(
      and(
        eq(productImages.productId, productId),
        eq(productImages.role, role),
        colourId == null ? isNull(productImages.colourId) : eq(productImages.colourId, colourId),
        exceptId ? ne(productImages.id, exceptId) : undefined,
      ),
    )
}

/** Whether the product has a main photograph besides this one (that of another colour in the shop counts): it then stays on its cards. */
async function hasOtherMain(tx: Tx, productId: number, imageId: number): Promise<boolean> {
  const [other] = await tx
    .select({ id: productImages.id })
    .from(productImages)
    .where(and(eq(productImages.productId, productId), eq(productImages.role, 'main'), ne(productImages.id, imageId), photographOffered))
    .limit(1)
  return Boolean(other)
}

/** Whether the shop shows photographs of this colour (null is every colour). */
async function colourInShop(tx: Tx, colourId: number | null): Promise<boolean> {
  if (colourId == null) return true
  return (await tx.select({ id: productColours.id }).from(productColours).where(and(eq(productColours.id, colourId), colourOffered))).length > 0
}

/**
 * Adds a photograph to a product: processes it, stores the file and records it, last in the
 * order; once for its `form`, however often it is sent (../once.ts). Needs products.edit.
 */
export async function addImage(staff: Staff, slug: string, bytes: Uint8Array, details: ImageDetailsInput, form?: unknown): Promise<AdminResult<{ id: number }>> {
  if (!can(staff.role, 'products.edit')) return refused(refusalFor('products.edit'))
  const entered = { slug, ...details, file: fileMark(bytes) }
  const before = await sentBefore<{ id: number }>(form, entered)
  if (before) return before
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug))
  if (!product) return refused(NOT_FOUND)
  const processed = await processPhotograph(bytes)
  if (!processed.ok) return { ok: false, message: processed.message, fieldErrors: { file: processed.message } }
  const key = `products/${product.id}/${randomUUID()}.jpg`
  const stored = await storeFile(key, processed.photo.data, 'image/jpeg')
  if (!stored.ok) return stored
  const { url } = stored
  // Nothing points at the file unless the photograph is recorded: take it away again.
  const discard = () =>
    fileStorage()
      .remove(key)
      .catch(() => {})
  let result: AdminResult<{ id: number }>
  let added: number | null = null
  try {
    result = await transactOnce(form, entered, async (tx): Promise<AdminResult<{ id: number }>> => {
      const locked = await lockProduct(tx, slug)
      if (!locked) return refused(NOT_FOUND)
      const problem = await colourProblem(tx, locked.id, details.colourId)
      if (problem) return { ok: false as const, message: 'Please check the details.', fieldErrors: { colourId: problem } }
      const colourId = await colourToSave(tx, locked.id, details)
      await freeRole(tx, locked.id, details.role, colourId, null)
      const [{ next } = { next: 0 }] = await tx
        .select({ next: sql<number>`coalesce(max(${productImages.sort}), -1)::int + 1` })
        .from(productImages)
        .where(eq(productImages.productId, locked.id))
      const [row] = await tx
        .insert(productImages)
        .values({
          productId: locked.id,
          colourId,
          role: details.role,
          src: url,
          width: processed.photo.width,
          height: processed.photo.height,
          alt: details.alt,
          caption: details.caption,
          sort: next,
        })
        .returning({ id: productImages.id })
      // The main photograph leads the gallery.
      if (details.role === 'main') await putAt(tx, await placesOf(tx, locked.id), row!.id, 1)
      await touch(tx, locked.id)
      await recordAction(tx, staff, 'product.image_added', 'product', slug, { productId: locked.id, imageId: row!.id, role: details.role, src: url })
      added = row!.id
      return { ok: true as const, id: row!.id, message: addedMessage(details.role) }
    })
  } catch (error) {
    await discard()
    throw error
  }
  // Refused, or answered for the same form that was still being saved.
  if (!result.ok || result.id !== added) await discard()
  return result
}

function addedMessage(role: ImageDetailsInput['role']): string {
  if (role === 'main') return 'Main photograph added.'
  if (role === 'gallery') return 'Photograph added to the gallery.'
  return `${IMAGE_ROLE_NAMES[role]} added.`
}

/** The ids of a product's photographs in the order the shop shows them. */
async function placesOf(tx: Tx, productId: number): Promise<number[]> {
  const images = await tx.select({ id: productImages.id }).from(productImages).where(eq(productImages.productId, productId)).orderBy(asc(productImages.sort), asc(productImages.id))
  return images.map((i) => i.id)
}

/** Puts a photograph at a place, from 1, and the others round it. */
async function putAt(tx: Tx, places: readonly number[], imageId: number, place: number) {
  const order = places.filter((id) => id !== imageId)
  order.splice(place - 1, 0, imageId)
  for (const [sort, id] of order.entries()) await tx.update(productImages).set({ sort }).where(eq(productImages.id, id))
}

/**
 * Puts another file in a photograph's place: its use, colour, description, caption and order stay,
 * and it is cropped at the centre again, as the old position was chosen for the old file. That file
 * is kept: orders and copies of the product still show it. Needs products.edit.
 */
export async function replaceImage(staff: Staff, slug: string, imageId: number, bytes: Uint8Array): Promise<AdminResult> {
  if (!can(staff.role, 'products.edit')) return refused(refusalFor('products.edit'))
  const [found] = await db.select({ productId: products.id }).from(productImages).innerJoin(products, eq(products.id, productImages.productId)).where(and(eq(products.slug, slug), eq(productImages.id, imageId)))
  if (!found) return refused(NO_PHOTO)
  const processed = await processPhotograph(bytes)
  if (!processed.ok) return refused(processed.message)
  const { data, width, height } = processed.photo
  const key = `products/${found.productId}/${randomUUID()}.jpg`
  const stored = await storeFile(key, data, 'image/jpeg')
  if (!stored.ok) return stored
  const { url } = stored
  const result = await db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    const [image] = product ? await tx.select().from(productImages).where(and(eq(productImages.id, imageId), eq(productImages.productId, product.id))) : []
    if (!product || !image) return refused(NO_PHOTO)
    await tx.update(productImages).set({ src: url, width, height, credit: null, position: null }).where(eq(productImages.id, image.id))
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.image_replaced', 'product', slug, { productId: product.id, imageId, from: image.src, to: url })
    return { ok: true as const, message: image.position ? 'Photograph replaced. Its position in the frame has been reset to the centre.' : 'Photograph replaced.' }
  })
  if (!result.ok)
    await fileStorage()
      .remove(key)
      .catch(() => {})
  return result
}

/**
 * Changes what a photograph is for, its colour, its words, its position in the frame and its place.
 * `seen` is what the form was opened with (`asSeen`: use, colour, description, caption, position):
 * refused when someone has changed them, or replaced the file, since. Needs products.edit.
 */
export async function updateImage(staff: Staff, slug: string, imageId: number, details: ImageDetailsInput, seen?: string): Promise<ProductResult> {
  if (!can(staff.role, 'products.edit')) return refused(refusalFor('products.edit'))
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const [image] = await tx.select().from(productImages).where(and(eq(productImages.id, imageId), eq(productImages.productId, product.id)))
    if (!image) return refused(NO_PHOTO)
    if (seen !== undefined && seen !== asSeen(image.role, image.colourId, image.alt, image.caption, image.position)) {
      return changedSince(tx, staff, product.id, sql`${staffActions.action} like 'product.image%' and ${staffActions.detail}->>'imageId' = ${String(image.id)}`)
    }
    const problem = await colourProblem(tx, product.id, details.colourId)
    if (problem) return { ok: false as const, message: 'Please check the details.', fieldErrors: { colourId: problem } }
    const colourId = await colourToSave(tx, product.id, details)
    if (image.role === 'main' && product.status === 'active' && !(await hasOtherMain(tx, product.id, image.id))) {
      const message = `${product.name} is published and needs a main photograph of a colour in the shop.`
      if (details.role !== 'main') return { ok: false as const, message, fieldErrors: { role: 'Set another photograph as the main one first.' } }
      if (!(await colourInShop(tx, colourId))) return { ok: false as const, message, fieldErrors: { colourId: 'This colour is hidden from the shop. Set another photograph as the main one first.' } }
    }
    const position = details.position ?? null
    await freeRole(tx, product.id, details.role, colourId, image.id)
    await tx
      .update(productImages)
      .set({ role: details.role, colourId, alt: details.alt, caption: details.caption, position })
      .where(eq(productImages.id, image.id))
    const order = await placesOf(tx, product.id)
    const from = order.indexOf(image.id) + 1
    // A new main photograph leads the gallery, unless another place was chosen for it. The place the page showed is no choice: it may have been moved since.
    const chosen = details.place !== undefined && details.place !== (details.seenPlace ?? from)
    const to = chosen ? Math.min(details.place!, order.length) : details.role === 'main' && image.role !== 'main' ? 1 : from
    if (to !== from) await putAt(tx, order, image.id, to)
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.image_changed', 'product', slug, {
      productId: product.id,
      imageId: image.id,
      ...(image.role !== details.role ? { role: { from: image.role, to: details.role } } : {}),
      ...(image.alt !== details.alt ? { alt: true } : {}),
      ...(image.caption !== details.caption ? { caption: true } : {}),
      ...(image.colourId !== colourId ? { colourId: { from: image.colourId, to: colourId } } : {}),
      ...(image.position !== position ? { position: true } : {}),
      ...(to !== from ? { place: { from, to } } : {}),
    })
    return { ok: true as const, message: !chosen || to === from ? 'Photograph saved.' : `Photograph saved and moved to position ${to} of ${order.length}.` }
  })
}

/** Moves a photograph one place earlier or later in the gallery. Needs products.edit. */
export async function moveImage(staff: Staff, slug: string, imageId: number, direction: 'up' | 'down'): Promise<AdminResult> {
  if (!can(staff.role, 'products.edit')) return refused(refusalFor('products.edit'))
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const images = await placesOf(tx, product.id)
    const index = images.indexOf(imageId)
    if (index < 0) return refused(NO_PHOTO)
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= images.length) return { ok: true as const, message: `This photograph is already ${direction === 'up' ? 'first' : 'last'}.` }
    await putAt(tx, images, imageId, target + 1)
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.images_reordered', 'product', slug, { productId: product.id, moved: { from: index + 1, to: target + 1 } })
    return { ok: true as const, message: `Photograph moved to position ${target + 1} of ${images.length}.` }
  })
}

/**
 * Takes a photograph off a product. The file is kept: orders placed with it still show it. While
 * the product is in the shop, its last main photograph cannot go. Needs products.edit.
 */
export async function removeImage(staff: Staff, slug: string, imageId: number): Promise<AdminResult> {
  if (!can(staff.role, 'products.edit')) return refused(refusalFor('products.edit'))
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const [image] = await tx.select().from(productImages).where(and(eq(productImages.id, imageId), eq(productImages.productId, product.id)))
    if (!image) return refused(NO_PHOTO)
    if (image.role === 'main' && product.status === 'active' && !(await hasOtherMain(tx, product.id, image.id))) {
      return refused(`${product.name} is published and needs a main photograph. Set another photograph as the main one first, or unpublish the product.`)
    }
    await tx.delete(productImages).where(eq(productImages.id, image.id))
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.image_removed', 'product', slug, { productId: product.id, imageId: image.id, role: image.role, src: image.src, alt: image.alt })
    return { ok: true as const, message: 'Photograph removed.' }
  })
}

async function touch(tx: Tx, productId: number) {
  await tx.update(products).set({ updatedAt: new Date() }).where(eq(products.id, productId))
}
