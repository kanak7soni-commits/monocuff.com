import 'server-only'

import { randomUUID } from 'node:crypto'
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { refused, type AdminResult } from '@/lib/admin-result'
import {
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
import { productColours, productImages, products } from '../db/schema'
import { fileStorage } from '../storage'
import { recordAction } from './audit'
import { can } from './permissions'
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
 * Photographs belong to the colour they show (design/STITCHFORD.md §4.5), or to every colour. Each
 * colour, and the product for every colour, has one main photograph (cards, the bag, and the first
 * of that colour's gallery) and one second view; choosing either for a photograph moves the previous
 * one of the same colour to the gallery. While a product is in the shop its last main photograph
 * cannot be removed or changed without choosing another.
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
  if (bytes.byteLength > IMAGE_MAX_BYTES) return { ok: false, message: 'That file is larger than 15 MB. Export the photograph at a smaller size and try again.' }
  if (!sniffImageType(bytes)) return { ok: false, message: 'Choose a JPEG, PNG or WebP photograph.' }
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: 120_000_000, failOn: 'error' })
      .autoOrient()
      .resize({ width: IMAGE_WIDTH, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: IMAGE_QUALITY, mozjpeg: true })
      .toBuffer({ resolveWithObject: true })
    if (info.width < IMAGE_MIN_WIDTH) {
      return { ok: false, message: `That photograph is ${info.width} pixels wide. Upload one at least ${IMAGE_MIN_WIDTH.toLocaleString('en-IN')} pixels wide, so it stays sharp on large screens.` }
    }
    return { ok: true, photo: { data, width: info.width, height: info.height } }
  } catch {
    return { ok: false, message: 'We could not read that file as a photograph. Export it again as a JPEG and try once more.' }
  }
}

const NOT_FOUND = 'We could not find that product. Please go back to Products.'
const NO_PHOTO = 'We could not find that photograph. Please reload the page.'

async function lockProduct(tx: Tx, slug: string) {
  const [row] = await tx.select({ id: products.id, name: products.name, status: products.status }).from(products).where(eq(products.slug, slug)).for('update')
  return row ?? null
}

async function colourProblem(tx: Tx, productId: number, colourId: number | null): Promise<string | null> {
  if (colourId == null) return null
  const [colour] = await tx.select({ id: productColours.id }).from(productColours).where(and(eq(productColours.id, colourId), eq(productColours.productId, productId)))
  return colour ? null : 'Choose one of the product’s colours, or All colours.'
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

/** Whether the product has a main photograph besides this one (another colour's counts): it then stays on its cards. */
async function hasOtherMain(tx: Tx, productId: number, imageId: number): Promise<boolean> {
  const [other] = await tx
    .select({ id: productImages.id })
    .from(productImages)
    .where(and(eq(productImages.productId, productId), eq(productImages.role, 'main'), ne(productImages.id, imageId)))
    .limit(1)
  return Boolean(other)
}

/**
 * Adds a photograph to a product: processes it, stores the file and records it, last in the
 * order. Needs products.edit.
 */
export async function addImage(staff: Staff, slug: string, bytes: Uint8Array, details: ImageDetailsInput): Promise<AdminResult<{ id: number }>> {
  if (!can(staff.role, 'products.edit')) return refused(refusalFor('products.edit'))
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug))
  if (!product) return refused(NOT_FOUND)
  const processed = await processPhotograph(bytes)
  if (!processed.ok) return { ok: false, message: processed.message, fieldErrors: { file: processed.message } }
  const key = `products/${product.id}/${randomUUID()}.jpg`
  const { url } = await fileStorage().put(key, processed.photo.data, 'image/jpeg')
  // Nothing points at the file unless the photograph is recorded: take it away again.
  const discard = () =>
    fileStorage()
      .remove(key)
      .catch(() => {})
  let result: AdminResult<{ id: number }>
  try {
    result = await db.transaction(async (tx) => {
      const locked = await lockProduct(tx, slug)
      if (!locked) return refused(NOT_FOUND)
      const problem = await colourProblem(tx, locked.id, details.colourId)
      if (problem) return { ok: false as const, message: 'Please check the details.', fieldErrors: { colourId: problem } }
      await freeRole(tx, locked.id, details.role, details.colourId, null)
      const [{ next } = { next: 0 }] = await tx
        .select({ next: sql<number>`coalesce(max(${productImages.sort}), -1)::int + 1` })
        .from(productImages)
        .where(eq(productImages.productId, locked.id))
      const [row] = await tx
        .insert(productImages)
        .values({
          productId: locked.id,
          colourId: details.colourId,
          role: details.role,
          src: url,
          width: processed.photo.width,
          height: processed.photo.height,
          alt: details.alt,
          caption: details.caption,
          sort: next,
        })
        .returning({ id: productImages.id })
      if (details.role === 'main') await putFirst(tx, locked.id, row!.id)
      await touch(tx, locked.id)
      await recordAction(tx, staff, 'product.image_added', 'product', slug, { productId: locked.id, imageId: row!.id, role: details.role, src: url })
      return { ok: true as const, id: row!.id, message: addedMessage(details.role) }
    })
  } catch (error) {
    await discard()
    throw error
  }
  if (!result.ok) await discard()
  return result
}

function addedMessage(role: ImageDetailsInput['role']): string {
  if (role === 'main') return 'The photograph is added as the main photograph, first in the gallery.'
  if (role === 'alternate') return 'The photograph is added as the second view.'
  if (role === 'gallery') return 'The photograph is added to the end of the gallery.'
  return `The photograph is added as the ${IMAGE_ROLE_NAMES[role].toLowerCase()}.`
}

/** The main photograph leads the gallery (the shop shows photographs in this order). */
async function putFirst(tx: Tx, productId: number, imageId: number) {
  const images = await tx
    .select({ id: productImages.id })
    .from(productImages)
    .where(eq(productImages.productId, productId))
    .orderBy(asc(productImages.sort), asc(productImages.id))
  const order = [imageId, ...images.map((i) => i.id).filter((id) => id !== imageId)]
  for (const [sort, id] of order.entries()) await tx.update(productImages).set({ sort }).where(eq(productImages.id, id))
}

/** Changes what a photograph is for, its colour and its words. Needs products.edit. */
export async function updateImage(staff: Staff, slug: string, imageId: number, details: ImageDetailsInput): Promise<AdminResult> {
  if (!can(staff.role, 'products.edit')) return refused(refusalFor('products.edit'))
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const [image] = await tx.select().from(productImages).where(and(eq(productImages.id, imageId), eq(productImages.productId, product.id)))
    if (!image) return refused(NO_PHOTO)
    const problem = await colourProblem(tx, product.id, details.colourId)
    if (problem) return { ok: false as const, message: 'Please check the details.', fieldErrors: { colourId: problem } }
    if (image.role === 'main' && details.role !== 'main' && product.status === 'active' && !(await hasOtherMain(tx, product.id, image.id))) {
      return {
        ok: false as const,
        message: `${product.name} is in the shop, so it needs a main photograph. Make another photograph the main one first.`,
        fieldErrors: { role: 'Make another photograph the main one first.' },
      }
    }
    await freeRole(tx, product.id, details.role, details.colourId, image.id)
    await tx
      .update(productImages)
      .set({ role: details.role, colourId: details.colourId, alt: details.alt, caption: details.caption })
      .where(eq(productImages.id, image.id))
    if (details.role === 'main' && image.role !== 'main') await putFirst(tx, product.id, image.id)
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.image_changed', 'product', slug, {
      productId: product.id,
      imageId: image.id,
      ...(image.role !== details.role ? { role: { from: image.role, to: details.role } } : {}),
      ...(image.alt !== details.alt ? { alt: true } : {}),
      ...(image.caption !== details.caption ? { caption: true } : {}),
      ...(image.colourId !== details.colourId ? { colourId: { from: image.colourId, to: details.colourId } } : {}),
    })
    return { ok: true as const, message: 'The photograph is saved.' }
  })
}

/** Moves a photograph one place earlier or later in the gallery. Needs products.edit. */
export async function moveImage(staff: Staff, slug: string, imageId: number, direction: 'up' | 'down'): Promise<AdminResult> {
  if (!can(staff.role, 'products.edit')) return refused(refusalFor('products.edit'))
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, slug)
    if (!product) return refused(NOT_FOUND)
    const images = await tx
      .select({ id: productImages.id })
      .from(productImages)
      .where(eq(productImages.productId, product.id))
      .orderBy(asc(productImages.sort), asc(productImages.id))
    const index = images.findIndex((i) => i.id === imageId)
    if (index < 0) return refused(NO_PHOTO)
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= images.length) return { ok: true as const, message: `The photograph is already ${direction === 'up' ? 'first' : 'last'}.` }
    const order = [...images]
    ;[order[index], order[target]] = [order[target]!, order[index]!]
    for (const [sort, image] of order.entries()) await tx.update(productImages).set({ sort }).where(eq(productImages.id, image.id))
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.images_reordered', 'product', slug, { productId: product.id, order: order.map((i) => i.id) })
    return { ok: true as const, message: `The photograph is now ${target + 1} of ${images.length}.` }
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
      return refused(`${product.name} is in the shop, so it needs its main photograph. Make another photograph the main one first, or move the product to draft.`)
    }
    await tx.delete(productImages).where(eq(productImages.id, image.id))
    await touch(tx, product.id)
    await recordAction(tx, staff, 'product.image_removed', 'product', slug, { productId: product.id, imageId: image.id, role: image.role, src: image.src, alt: image.alt })
    return { ok: true as const, message: 'The photograph is removed from the product.' }
  })
}

async function touch(tx: Tx, productId: number) {
  await tx.update(products).set({ updatedAt: new Date() }).where(eq(products.id, productId))
}
