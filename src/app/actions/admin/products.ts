'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import {
  colourSchema,
  detailsFieldName,
  detailsFromForm,
  duplicateSchema,
  firstColourSchema,
  imageDetailsSchema,
  openingStockFrom,
  priceSchema,
  productDetailsSchema,
  SLUG_PATTERN,
  sizeSchema,
  sizesField,
  skuSchema,
  slugField,
} from '@/lib/admin-products'
import { invalid, refused, type AdminFailure, type AdminResult } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { moveImage, removeImage, updateImage } from '@/server/admin/images'
import type { Permission } from '@/server/admin/permissions'
import type { ProductResult } from '@/server/admin/product-changes'
import {
  addColour,
  addSize,
  createProduct,
  deletePart,
  deleteProduct,
  duplicateProduct,
  moveColour,
  moveSize,
  newProductStart,
  previewProductDetails,
  renameSize,
  setOffered,
  setProductStatus,
  updateColour,
  updateProductDetails,
  updateProductPrice,
  updateSku,
} from '@/server/admin/products'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'
import { expireCatalogue } from '@/server/admin/shop-cache'
import { dateChangedPages } from '@/server/admin/site/page-dates'
import { lostAnswer, sameAnswer } from '@/server/once'
import { wordsOfDatedPages } from '@/server/site'

/*
 * The products section's Server Actions (ADMIN.md, screen 5). Each checks the staff member's
 * permission (and the server function checks it again), validates the form with zod, and on
 * success expires the shop's catalogue so collections, the product page, search and the home page
 * show the change at once (src/server/admin/shop-cache.ts), then refreshes the office page. The Terms
 * say whether any item is sold on other return terms, so a change that alters them dates them too.
 * A form sent again after a lost connection is given the answer it had (src/server/once.ts).
 * Photographs are uploaded through a route handler (products/[slug]/photographs/route.ts), since
 * a photograph is larger than a Server Action takes.
 */

type Form = Record<string, FormDataEntryValue>

/** The product the form is about: its current web address, sent as `product`. */
const productSlug = z.string({ error: 'Please reload the page.' }).trim().regex(SLUG_PATTERN, 'Please reload the page.')
const direction = z.enum(['up', 'down'], { error: 'Please reload the page.' })
const id = z.coerce.number({ error: 'Please reload the page.' }).int().positive('Please reload the page.')

/** What the form was opened with (`asSeen`), to refuse a save over a change someone else has made since. */
function seenIn(form: FormData): string | undefined {
  const seen = form.get('seen')
  return typeof seen === 'string' ? seen : undefined
}

/** Runs `change` for the signed-in staff member allowed to do `permission`, then updates the shop and the page. */
async function change<Result extends AdminResult<object>>(permission: Permission, form: FormData, run: (staff: StaffViewer) => Promise<Result>, options?: { adds?: boolean }): Promise<Result | AdminFailure> {
  const access = await authorizeStaff(permission)
  if (!access.ok) return refused(access.message)
  const words = await wordsOfDatedPages()
  const result = await sameAnswer(form, () => run(access.staff), options)
  if (result.ok) {
    expireCatalogue()
    await dateChangedPages(words)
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
  return formValues(form)
}

/* ───────────────────────── Adding a product ───────────────────────── */

/**
 * Adds a product as a draft. A name, a category and its web address are enough; a price, and a first
 * colour with its sizes, are saved when they are typed. Any detail not sent starts as the category
 * says (Catalogue, Categories). Owners and managers (products.create; its price needs
 * products.price). Answers with the new product's address.
 */
export async function createProductAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult<{ slug?: string }>> {
  const access = await authorizeStaff('products.create')
  if (!access.ok) return refused(access.message)
  const fields = fieldsOf(form)
  const typed = detailsFromForm(form)
  // The category's care is taken as it was saved there: this form does not show it, so nothing in it could be corrected here.
  const { care, careNote, ...start } = (await newProductStart(Number(typed.categoryId))) ?? {}
  const raw: Record<string, unknown> = { countryOfOrigin: 'India', ...start, ...Object.fromEntries(Object.entries(typed).filter(([, value]) => value !== undefined)) }
  const details = productDetailsSchema.safeParse(raw)
  const slug = slugField.safeParse(fields.slug)
  const prices = fields.price || fields.salePrice ? priceSchema.safeParse(fields) : null
  const colour = fields.colourName ? firstColourSchema.safeParse(fields) : null
  const opening = openingStockFrom(form)
  const problems = {
    ...(details.success ? {} : detailsInvalid(details.error, raw).fieldErrors),
    ...(slug.success ? {} : { slug: slug.error.issues[0]?.message ?? 'Please check the web address.' }),
    ...(!prices || prices.success ? {} : invalid(prices.error).fieldErrors),
    ...(!colour || colour.success ? {} : invalid(colour.error).fieldErrors),
    ...opening.errors,
  }
  if (!details.success || !slug.success || prices?.success === false || colour?.success === false || Object.keys(opening.errors).length) return { ok: false, message: 'Please check the details.', fieldErrors: problems }
  const product = {
    details: { ...details.data, care: details.data.care.length ? details.data.care : (care ?? []), careNote: details.data.careNote ?? careNote },
    slug: slug.data,
    prices: prices?.data ?? null,
    colour: colour ? { name: colour.data.colourName, hex: colour.data.colourHex, sizes: colour.data.sizes, stock: opening.stock } : null,
  }
  const result = await sameAnswer(form, () => createProduct(access.staff, product), { adds: true })
  if (result.ok) refresh()
  return result
}

/** Copies a product into a new draft: `product`, `name`, `slug`, `styleCode`, `photographs` (ticked). Owners and managers (products.create). Answers with the copy's address. */
export async function duplicateProductAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult<{ slug?: string }>> {
  const parsed = duplicateSchema.extend({ product: productSlug }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the details.')
  const { product, ...input } = parsed.data
  return change('products.create', form, (staff) => duplicateProduct(staff, product, input), { adds: true })
}

/** Deletes a product never published or ordered: `product`. Owners and managers (products.create). */
export async function deleteProductAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const product = productSlug.safeParse(form.get('product'))
  if (!product.success) return refused('Please reload the page.')
  return change('products.create', form, (staff) => deleteProduct(staff, product.data))
}

/* ───────────────────────── Words, price, status ───────────────────────── */

/** Saves a product's words and settings. Owners and managers (products.edit). Answers with its address, which can change while it is a draft. */
export async function updateDetailsAction(_previous: AdminResult | null, form: FormData): Promise<ProductResult<{ slug?: string; version?: number }>> {
  const fields = fieldsOf(form)
  const product = productSlug.safeParse(fields.product)
  if (!product.success) return refused('Please reload the page.')
  const raw = detailsFromForm(form)
  const details = productDetailsSchema.safeParse(raw)
  // Sent while the address can still change.
  const slug = slugField.optional().safeParse(fields.slug)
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
  // Saved, and only the answer lost: what has been typed since is saved to the version, and the address, it has now.
  const { slug: address = product.data, version = Number(fields.version) } = ((await lostAnswer(form)) ?? {}) as { slug?: string; version?: number }
  return change('products.edit', form, (staff) => updateProductDetails(staff, address, { ...details.data, newSlug: slug.data }, version))
}

/** Keeps the details as typed for Preview changes; nothing in the shop or on the office page changes. Owners and managers (products.edit). */
export async function previewDetailsAction(form: FormData): Promise<AdminResult> {
  const product = productSlug.safeParse(form.get('product'))
  if (!product.success) return refused('Please reload the page.')
  const access = await authorizeStaff('products.edit')
  if (!access.ok) return refused(access.message)
  const raw = detailsFromForm(form)
  const details = productDetailsSchema.safeParse(raw)
  if (!details.success) return detailsInvalid(details.error, raw)
  return previewProductDetails(access.staff, product.data, details.data)
}

/** Sets the price and the sale price, typed in rupees. Owners and managers (products.price). */
export async function updatePriceAction(_previous: AdminResult | null, form: FormData): Promise<ProductResult> {
  const fields = fieldsOf(form)
  const product = productSlug.safeParse(fields.product)
  if (!product.success) return refused('Please reload the page.')
  const prices = priceSchema.safeParse(fields)
  if (!prices.success) return invalid(prices.error, 'Please check the price.')
  const until = z.iso.datetime().safeParse(fields.seenUntil)
  return change('products.price', form, (staff) => updateProductPrice(staff, product.data, prices.data, seenIn(form), until.success ? new Date(until.data) : null))
}

const statusSchema = z.object({ product: productSlug, status: z.enum(['draft', 'active', 'archived'], { error: 'Please reload the page.' }) })

/** Publishes a product, moves it to draft or archives it. Owners and managers (products.publish). */
export async function setStatusAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = statusSchema.safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.publish', form, (staff) => setProductStatus(staff, parsed.data.product, parsed.data.status))
}

/* ───────────────────────── Colours ───────────────────────── */

const colourForm = colourSchema.extend({ product: productSlug })

/** Adds a colour in every size, with the stock typed for each (`stock.<size>`); the first brings the sizes typed with it. Owners and managers (products.edit). */
export async function addColourAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = colourForm.extend({ sizes: sizesField.optional() }).safeParse(fieldsOf(form))
  const { stock, errors } = openingStockFrom(form)
  if (!parsed.success) return invalid(parsed.error, 'Please check the colour.')
  if (Object.keys(errors).length) return { ok: false, message: 'Please check the stock.', fieldErrors: errors }
  return change('products.edit', form, (staff) => addColour(staff, parsed.data.product, { ...parsed.data, stock }), { adds: true })
}

/** Changes a colour's name, swatch or filter family. Owners and managers (products.edit). */
export async function updateColourAction(_previous: AdminResult | null, form: FormData): Promise<ProductResult> {
  const parsed = colourForm.extend({ colourId: id }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the colour.')
  return change('products.edit', form, (staff) => updateColour(staff, parsed.data.product, parsed.data.colourId, { name: parsed.data.name, hex: parsed.data.hex, family: parsed.data.family }, seenIn(form)))
}

/** Moves a colour one place earlier or later. Owners and managers (products.edit). */
export async function moveColourAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, colourId: id, direction }).safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.edit', form, (staff) => moveColour(staff, parsed.data.product, parsed.data.colourId, parsed.data.direction))
}

/* ───────────────────────── Sizes and SKUs ───────────────────────── */

/** Adds a size in every colour, with the stock typed for each (`stock.<colour id>`). Owners and managers (products.edit). */
export async function addSizeAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, size: sizeSchema }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the size.')
  const { stock, errors } = openingStockFrom(form)
  if (Object.keys(errors).length) return { ok: false, message: 'Please check the stock.', fieldErrors: errors }
  return change('products.edit', form, (staff) => addSize(staff, parsed.data.product, parsed.data.size, stock), { adds: true })
}

/** The part of a product a button is about: `colourId`, `size` or `variantId` (one colour in one size). */
const partSchema = z.object({ product: productSlug, colourId: id.optional(), size: z.string().min(1).optional(), variantId: id.optional(), offered: z.enum(['1', '0']).optional() })

/** Shows or hides (`offered` 1 or 0) a colour, a size in every colour, or one colour in one size. Owners and managers (products.edit). */
export async function setOfferedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = partSchema.safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  const { product, colourId, size, variantId, offered } = parsed.data
  const part = colourId ? { colourId } : variantId ? { variantId } : size ? { size } : null
  if (!part || !offered) return refused('Please reload the page.')
  return change('products.edit', form, (staff) => setOffered(staff, product, part, offered === '1'))
}

/** Deletes a colour or a size never sold and with no stock. Owners and managers (products.edit). */
export async function deletePartAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = partSchema.safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  const { product, colourId, size } = parsed.data
  const part = colourId ? { colourId } : size ? { size } : null
  if (!part) return refused('Please reload the page.')
  return change('products.edit', form, (staff) => deletePart(staff, product, part))
}

/** Renames a size in every colour (its stock and requests stay with it). Owners and managers (products.edit). */
export async function renameSizeAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, from: z.string().min(1), size: sizeSchema }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the size.')
  return change('products.edit', form, (staff) => renameSize(staff, parsed.data.product, parsed.data.from, parsed.data.size))
}

/** Moves a size one place earlier or later. Owners and managers (products.edit). */
export async function moveSizeAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, size: z.string().min(1), direction }).safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.edit', form, (staff) => moveSize(staff, parsed.data.product, parsed.data.size, parsed.data.direction))
}

/** Changes one size's SKU. Owners and managers (products.edit). */
export async function updateSkuAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, variantId: id, sku: skuSchema }).safeParse(fieldsOf(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the SKU.')
  return change('products.edit', form, (staff) => updateSku(staff, parsed.data.product, parsed.data.variantId, parsed.data.sku))
}

/* ───────────────────────── Photographs ───────────────────────── */

/** Changes what a photograph is for, its colour, alt text and caption. Owners and managers (products.edit). */
export async function updateImageAction(_previous: AdminResult | null, form: FormData): Promise<ProductResult> {
  const fields = fieldsOf(form)
  const target = z.object({ product: productSlug, imageId: id }).safeParse(fields)
  if (!target.success) return refused('Please reload the page.')
  const details = imageDetailsSchema.safeParse(fields)
  if (!details.success) return invalid(details.error, 'Please check the photograph’s details.')
  return change('products.edit', form, (staff) => updateImage(staff, target.data.product, target.data.imageId, details.data, seenIn(form)))
}

/** Moves a photograph one place earlier or later in the gallery. Owners and managers (products.edit). */
export async function moveImageAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, imageId: id, direction }).safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.edit', form, (staff) => moveImage(staff, parsed.data.product, parsed.data.imageId, parsed.data.direction))
}

/** Takes a photograph off a product. Owners and managers (products.edit). */
export async function removeImageAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = z.object({ product: productSlug, imageId: id }).safeParse(fieldsOf(form))
  if (!parsed.success) return refused('Please reload the page.')
  return change('products.edit', form, (staff) => removeImage(staff, parsed.data.product, parsed.data.imageId))
}
