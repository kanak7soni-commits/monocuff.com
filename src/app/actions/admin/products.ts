'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import {
  colourSchema,
  detailsFieldName,
  detailsFromForm,
  imageDetailsSchema,
  newProductSchema,
  priceSchema,
  productDetailsSchema,
  RESERVED_SLUGS,
  SLUG_PATTERN,
  sizeSchema,
  skuSchema,
} from '@/lib/admin-products'
import { invalid, refused, type AdminFailure, type AdminResult } from '@/lib/admin-result'
import { moveImage, removeImage, updateImage } from '@/server/admin/images'
import type { Permission } from '@/server/admin/permissions'
import {
  addColour,
  addSize,
  createProduct,
  moveColour,
  moveSize,
  renameSize,
  setProductStatus,
  updateColour,
  updateProductDetails,
  updateProductPrice,
  updateSku,
} from '@/server/admin/products'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'
import { expireCatalogue } from '@/server/admin/shop-cache'

/*
 * The products section's Server Actions (ADMIN.md, screen 5). Each checks the staff member's
 * permission (and the server function checks it again), validates the form with zod, and on
 * success expires the shop's catalogue so collections, the product page, search and the home page
 * show the change at once (src/server/admin/shop-cache.ts), then refreshes the office page.
 * Photographs are uploaded through a route handler (products/[slug]/photographs/route.ts), since
 * a photograph is larger than a Server Action takes.
 */

type Form = Record<string, FormDataEntryValue>

/** The product the form is about: its current web address, sent as `product`. */
const productSlug = z.string({ error: 'Please reload the page.' }).trim().regex(SLUG_PATTERN, 'Please reload the page.')
const direction = z.enum(['up', 'down'], { error: 'Please reload the page.' })
const id = z.coerce.number({ error: 'Please reload the page.' }).int().positive('Please reload the page.')

/** Runs `change` for the signed-in staff member allowed to do `permission`, then updates the shop and the page. */
async function change<Result extends AdminResult<object>>(permission: Permission, run: (staff: StaffViewer) => Promise<Result>): Promise<Result | AdminFailure> {
  const access = await authorizeStaff(permission)
  if (!access.ok) return refused(access.message)
  const result = await run(access.staff)
  if (result.ok) {
    expireCatalogue()
    refresh()
  }
  return result
}

/** A refusal for the details form, with each problem under the form field it belongs to. */
function detailsInvalid(error: z.ZodError, raw: Record<string, unknown>): AdminFailure {
  const fieldErrors: Record<string, string> = {}
  for (const issue of error.issues) fieldErrors[detailsFieldName(issue.path, raw)] ??= issue.message
  return { ok: false, message: 'Please check the details.', fieldErrors }
}

function fieldsOf(form: FormData): Form {
  return Object.fromEntries(form)
}

/* ───────────────────────── Adding a product ───────────────────────── */

/**
 * Adds a product as a draft with its first colour and sizes (no stock yet). Owners and managers
 * (products.create; its price needs products.price). Answers with the new product's address.
 */
export async function createProductAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult<{ slug?: string }>> {
  const access = await authorizeStaff('products.create')
  if (!access.ok) return refused(access.message)
  const raw = detailsFromForm(form)
  const details = productDetailsSchema.safeParse(raw)
  const fields = fieldsOf(form)
  const extra = newProductSchema.safeParse(fields)
  const prices = priceSchema.safeParse(fields)
  if (!details.success || !extra.success || !prices.success) {
    const fieldErrors: Record<string, string> = {
      ...(details.success ? {} : detailsInvalid(details.error, raw).fieldErrors),
      ...(extra.success ? {} : invalid(extra.error).fieldErrors),
      ...(prices.success ? {} : invalid(prices.error).fieldErrors),
    }
    return { ok: false, message: 'Please check the details.', fieldErrors }
  }
  const result = await createProduct(access.staff, {
    details: details.data,
    slug: extra.data.slug,
    prices: prices.data,
    colour: { name: extra.data.colourName, hex: extra.data.colourHex },
    sizes: extra.data.sizes,
  })
  if (result.ok) refresh()
  return result
}

/* ───────────────────────── Words, price, status ───────────────────────── */

const newSlug = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .transform((v) => v || undefined)
  .refine((v) => v === undefined || (SLUG_PATTERN.test(v) && v.length <= 80), 'Use lower-case letters, numbers and single hyphens, for example the-oxford-shirt.')
  .refine((v) => v === undefined || !RESERVED_SLUGS.includes(v), 'This web address is reserved. Please choose another, for example the product’s name.')

/** Saves a product's words and settings. Owners and managers (products.edit). Answers with its address, which can change while it is a draft. */
export async function updateDetailsAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult<{ slug?: string }>> {
  const fields = fieldsOf(form)
  const product = productSlug.safeParse(fields.product)
  if (!product.success) return refused('Please reload the page.')
  const raw = detailsFromForm(form)
  const details = productDetailsSchema.safeParse(raw)
  const slug = newSlug.safeParse(fields.slug)
  if (!details.success || !slug.success) {
    return {
      ok: false,
      message: 'Please check the details.',
      fieldErrors: {
        ...(details.success ? {} : detailsInvalid(details.error, raw).fieldErrors),
        ...(slug.success ? {} : { slug: slug.error.issues[0]?.message ?? 'Please check the web address.' }),
      },
    }
  }
  return change('products.edit', (staff) => updateProductDetails(staff, product.data, { ...details.data, newSlug: slug.data }))
}

/** Sets the price and the sale price, typed in rupees. Owners and managers (products.price). */
export async function updatePriceAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const fields = fieldsOf(form)
  const product = productSlug.safeParse(fields.product)
  if (!product.success) return refused('Please reload the page.')
  const prices = priceSchema.safeParse(fields)
  if (!prices.success) return invalid(prices.error, 'Please check the price.')
  return change('products.price', (staff) => updateProductPrice(staff, product.data, prices.data))
}

const statusSchema = z.object({ product: productSlug, status: z.enum(['draft', 'active', 'archived'], { error: 'Please reload the page.' }) })

/** Publishes a product, moves it to draft or archives it. Owners and managers (products.publish). */
export async function setStatusAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = statusSchema.safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.publish', (staff) => setProductStatus(staff, parsed.data.product, parsed.data.status))
}

/* ───────────────────────── Colours ───────────────────────── */

const colourForm = colourSchema.extend({ product: productSlug })

/** Adds a colour, with every size at no stock. Owners and managers (products.edit). */
export async function addColourAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = colourForm.safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the colour.')
  return change('products.edit', (staff) => addColour(staff, parsed.data.product, { name: parsed.data.name, hex: parsed.data.hex }))
}

/** Renames a colour or changes its swatch. Owners and managers (products.edit). */
export async function updateColourAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = colourForm.extend({ colourId: id }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the colour.')
  return change('products.edit', (staff) => updateColour(staff, parsed.data.product, parsed.data.colourId, { name: parsed.data.name, hex: parsed.data.hex }))
}

/** Moves a colour one place earlier or later. Owners and managers (products.edit). */
export async function moveColourAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, colourId: id, direction }).safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.edit', (staff) => moveColour(staff, parsed.data.product, parsed.data.colourId, parsed.data.direction))
}

/* ───────────────────────── Sizes and SKUs ───────────────────────── */

/** Adds a size in every colour, at no stock. Owners and managers (products.edit). */
export async function addSizeAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, size: sizeSchema }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the size.')
  return change('products.edit', (staff) => addSize(staff, parsed.data.product, parsed.data.size))
}

/** Renames a size in every colour (its stock and requests stay with it). Owners and managers (products.edit). */
export async function renameSizeAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, from: z.string().min(1), size: sizeSchema }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the size.')
  return change('products.edit', (staff) => renameSize(staff, parsed.data.product, parsed.data.from, parsed.data.size))
}

/** Moves a size one place earlier or later. Owners and managers (products.edit). */
export async function moveSizeAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, size: z.string().min(1), direction }).safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.edit', (staff) => moveSize(staff, parsed.data.product, parsed.data.size, parsed.data.direction))
}

/** Changes one size's SKU. Owners and managers (products.edit). */
export async function updateSkuAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, variantId: id, sku: skuSchema }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the SKU.')
  return change('products.edit', (staff) => updateSku(staff, parsed.data.product, parsed.data.variantId, parsed.data.sku))
}

/* ───────────────────────── Photographs ───────────────────────── */

/** Changes what a photograph is for, its colour, alt text and caption. Owners and managers (products.edit). */
export async function updateImageAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const fields = fieldsOf(form)
  const target = z.object({ product: productSlug, imageId: id }).safeParse(fields)
  if (!target.success) return refused('Please reload the page.')
  const details = imageDetailsSchema.safeParse(fields)
  if (!details.success) return invalid(details.error, 'Please check the photograph’s details.')
  return change('products.edit', (staff) => updateImage(staff, target.data.product, target.data.imageId, details.data))
}

/** Moves a photograph one place earlier or later in the gallery. Owners and managers (products.edit). */
export async function moveImageAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, imageId: id, direction }).safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.edit', (staff) => moveImage(staff, parsed.data.product, parsed.data.imageId, parsed.data.direction))
}

/** Takes a photograph off a product. Owners and managers (products.edit). */
export async function removeImageAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, imageId: id }).safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.edit', (staff) => removeImage(staff, parsed.data.product, parsed.data.imageId))
}
