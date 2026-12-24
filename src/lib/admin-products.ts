/**
 * The office's products and stock: what staff type and how it is checked, as pure functions and
 * zod schemas (no request, no database), shared by the Server Actions, the server modules and the
 * forms. Prices are typed in rupees and kept in paise; a product's "price" in the office is its
 * full price and the "sale price" what customers pay while it is reduced. The database keeps the
 * price customers pay in `products.price` and the full price in `compare_at_price` while on sale.
 */

import { z } from 'zod'
import type { CareInstruction, NewProductDefaults } from '@/server/db/schema'
import { COLOUR_FAMILY_NAMES } from './colours'
import { compositionProblem } from './composition'
import { textFields } from './form-values'
import type { GstRule } from './gst'
import { withoutSeparators, type Paise } from './money'
import { listed } from './pay-methods'
import { garmentWord } from './product-page'
import type { BodyCharts } from './size-chart'
import { isSizeSystem, LONGEST_SIZE, SIZE_PATTERN, type SizeSystem } from './sizes'
import { NO_LINKS, whereWrittenAsLink } from './written-links'

/** How an item can be sent back, as staff choose it. A faulty, late or incorrect one always can be. */
export const PRODUCT_RETURNS = [
  { value: 'policy', label: 'Standard returns policy', summary: 'Standard returns policy' },
  { value: 'exchange', label: 'Exchange only', summary: 'Exchange only, unless faulty, delivered late or incorrect' },
  { value: 'none', label: 'Not returnable', summary: 'Cannot be returned or exchanged, unless faulty, delivered late or incorrect' },
] as const
export type ProductReturns = (typeof PRODUCT_RETURNS)[number]['value']

export function productReturns(details: { noReturns?: boolean; exchangeOnly?: boolean }): ProductReturns {
  return details.noReturns ? 'none' : details.exchangeOnly ? 'exchange' : 'policy'
}

/** The choice as a product keeps it: nothing for the standard policy. */
export function returnsKept(returns: ProductReturns): { noReturns: true | undefined; exchangeOnly: true | undefined } {
  return { noReturns: returns === 'none' || undefined, exchangeOnly: returns === 'exchange' || undefined }
}

/* ───────────────────────── Money ───────────────────────── */

/** The most a product can cost: ₹50,00,000. Anything above is almost certainly a typing mistake. */
export const MAX_PRICE: Paise = 50_00_000_00

/**
 * Rupees as staff type them ("1199", "1,199", "₹ 1,04,900") in paise, or null when it is not
 * a whole number of rupees. Retail prices carry no paise.
 */
export function parseRupees(text: unknown): Paise | null {
  if (typeof text !== 'string') return null
  const plain = withoutSeparators(text.replace(/[₹\s]/g, ''))?.replace(/\.0{1,2}$/, '')
  if (!plain || !/^\d{1,9}$/.test(plain)) return null
  return Number(plain) * 100
}

/** Paise as a rupee figure for a field: 1_199_00 → "1,199". */
export function rupeesForField(amount: Paise | null | undefined): string {
  if (amount == null) return ''
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(amount / 100))
}

/** The office's price and sale price from what the database keeps (price paid, full price while on sale). */
export function officePrices(row: { price: Paise; compareAtPrice: Paise | null }): { price: Paise; salePrice: Paise | null } {
  return row.compareAtPrice != null ? { price: row.compareAtPrice, salePrice: row.price } : { price: row.price, salePrice: null }
}

/**
 * What a form on a product's screen was opened with (a price, a colour, a photograph's details), as
 * one line it sends back as `seen`. The save compares it with what is stored by then, so a change
 * someone else has made since is never undone unseen (src/server/admin/product-changes.ts).
 */
export function asSeen(...values: readonly (string | number | null)[]): string {
  return JSON.stringify(values)
}

/** What the database keeps for a price and an optional sale price. */
export function storedPrices(price: Paise, salePrice: Paise | null): { price: Paise; compareAtPrice: Paise | null } {
  return salePrice != null ? { price: salePrice, compareAtPrice: price } : { price, compareAtPrice: null }
}

const priceField = (missing: string) =>
  z
    .string({ error: missing })
    .trim()
    .min(1, missing)
    .transform((value, ctx) => {
      const paise = parseRupees(value)
      if (paise == null) {
        ctx.addIssue({ code: 'custom', message: 'Enter a whole number of rupees, for example 1,199.' })
        return z.NEVER
      }
      if (paise < 100) {
        ctx.addIssue({ code: 'custom', message: 'Enter an amount of at least ₹1.' })
        return z.NEVER
      }
      if (paise > MAX_PRICE) {
        ctx.addIssue({ code: 'custom', message: 'Enter an amount of ₹50,00,000 or less.' })
        return z.NEVER
      }
      return paise
    })

/** Price and sale price, in rupees as typed; the sale price must be lower than the price. */
export const priceSchema = z
  .object({
    price: priceField('Enter the price, for example 1,199.'),
    salePrice: z
      .string()
      .trim()
      .optional()
      .transform((value, ctx) => {
        if (!value) return null
        const paise = parseRupees(value)
        if (paise == null) {
          ctx.addIssue({ code: 'custom', message: 'Enter a whole number of rupees, for example 899, or leave this field blank.' })
          return z.NEVER
        }
        if (paise < 100) {
          ctx.addIssue({ code: 'custom', message: 'Enter an amount of at least ₹1, or leave this field blank.' })
          return z.NEVER
        }
        return paise
      }),
  })
  .superRefine((value, ctx) => {
    if (value.salePrice != null && value.salePrice >= value.price) {
      ctx.addIssue({ code: 'custom', path: ['salePrice'], message: 'The sale price must be lower than the price.' })
    }
  })
export type PriceInput = z.output<typeof priceSchema>

/* ───────────────────────── Words ───────────────────────── */

/** "The Oxford Shirt" → "the-oxford-shirt": lower case, letters and digits joined by hyphens, accents dropped. */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Addresses a product cannot take: pages of the office's own under /admin/products. */
export const RESERVED_SLUGS: readonly string[] = ['new', 'sale', 'price', 'spreadsheet']

/** Paragraphs typed in one box, separated by an empty line; a line break inside one stays. */
export function paragraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, '\n').trim())
    .filter(Boolean)
}

/** One item a line ("Button-down collar"). */
export function lines(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean)
}

/* ───────────────────────── Sides ───────────────────────── */

/**
 * The side a product is stored with. The shop sells men's clothing (design/STITCHFORD.md §3): the
 * office writes 'men' and offers no other; the other values stay readable so older rows still load.
 */
export type ProductSide = 'women' | 'men' | 'unisex'

/* ───────────────────────── Sizes, colours, care ───────────────────────── */

/**
 * The shop's own size systems: which chart a product's size guide, size finder and conversion line
 * use; the owner adds others as size charts (`sizeSystemOptions`). `sizes` are only what a new
 * product starts with. The labels name the system without a range, since the charts' sizes are edited in Catalogue,
 * Size guide and a product's own sizes on its page. One size is for a product with a single size.
 */
export const SIZE_SYSTEMS: readonly { value: SizeSystem; label: string; sizes: readonly string[] }[] = [
  { value: 'shirt', label: 'Shirt sizes', sizes: ['S', 'M', 'L', 'XL', 'XXL', '3XL'] },
  { value: 't-shirt', label: 'T-shirt sizes', sizes: ['S', 'M', 'L', 'XL', 'XXL', '3XL'] },
  { value: 'one-size', label: 'One size', sizes: ['One size'] },
]

/** The size systems to choose from: the shop's own, then the charts the owner added, by name. */
export function sizeSystemOptions(charts: Pick<BodyCharts, 'added'>): { value: SizeSystem; label: string }[] {
  return [...SIZE_SYSTEMS.map(({ value, label }) => ({ value, label })), ...(charts.added ?? []).map((chart) => ({ value: chart.key, label: chart.name }))]
}

/** A size system as a form sends it; the server checks that a chart named by its key is still there. */
export const SIZE_SYSTEM_PROBLEM = 'Choose a size system.'
const sizeSystemField = z.custom<SizeSystem>((value) => typeof value === 'string' && isSizeSystem(value), SIZE_SYSTEM_PROBLEM)

/** Why One size does not suit a product with several sizes, or null: the size a customer chooses would not be named. */
export function oneSizeProblem(system: SizeSystem, sizeCount: number): string | null {
  return system === 'one-size' && sizeCount > 1 ? `This product has ${sizeCount} sizes. Choose Shirt sizes, T-shirt sizes or another size chart.` : null
}

/** The sizes of each live size chart (Catalogue, Size guide), smallest first. */
export type ChartSizeNames = Partial<Record<SizeSystem, readonly string[]>>

/**
 * The sizes a new product starts with: the live chart's when the office has read it, so a size
 * added to the chart is offered to the next product, else the starting list above.
 */
export function sizesFor(system: SizeSystem, charts?: ChartSizeNames): readonly string[] {
  const live = charts?.[system]
  if (live?.length) return live
  return SIZE_SYSTEMS.find((s) => s.value === system)?.sizes ?? []
}

export { SIZE_PATTERN }

export const sizeSchema = z
  .string()
  .trim()
  .min(1, 'Enter the size, for example M or 3XL.')
  .max(LONGEST_SIZE, `Keep the size to ${LONGEST_SIZE} characters, for example XL or 3XL.`)
  .regex(SIZE_PATTERN, 'Use letters and numbers only, for example M, 3XL or 40.')

/** "S, M, L, XL" → ["S", "M", "L", "XL"]. */
export function sizeList(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** The swatch colour a new colour starts with when its name says none (`swatchFor`, src/lib/colours.ts): indigo, the house's ink. */
export const DEFAULT_SWATCH = '#22273A'
export const SWATCH_HINT = 'Shown beside the colour name in the shop. Match it to the fabric.'

/** "#22273A" (upper case, six digits). */
export const HEX_PATTERN = /^#[0-9A-Fa-f]{6}$/

export const colourSchema = z.object({
  name: z.string().trim().min(1, 'Enter the colour name, for example Sky.').max(30, 'Keep the colour name to 30 characters.'),
  hex: z
    .string()
    .trim()
    .regex(HEX_PATTERN, 'Choose a colour or enter its code, for example #BFD3E6.')
    .transform((v) => v.toUpperCase()),
  /** "Filter as": the family the shop's colour filter lists it under; blank lists its own name. */
  family: z
    .union([z.literal(''), z.enum(COLOUR_FAMILY_NAMES, { error: 'Choose a colour from the list.' })])
    .optional()
    .transform((v) => v || null),
})

/** A stock-keeping unit: "OX-101-02-M". */
export const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(3, 'Enter the SKU, for example OX-101-02-M.')
  .max(40, 'Keep the SKU to 40 characters.')
  .regex(/^[A-Z0-9][A-Z0-9._/-]*$/, 'Use capital letters, numbers and hyphens only, for example OX-101-02-M.')

/** The SKU the shop gives a new size: style code, the colour's place (01, 02…) and the size. */
export function skuFor(styleCode: string, colourIndex: number, size: string): string {
  const sizePart = size.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OS'
  return `${styleCode.toUpperCase()}-${String(colourIndex + 1).padStart(2, '0')}-${sizePart}`
}

export type CareSymbolKey = CareInstruction['symbol']

/**
 * The ISO care symbols the care label can show, with the words they usually take, in the order a
 * care label reads (wash, bleach, dry, iron, professional care). Hand washing, a cool iron, dry
 * cleaning and "do not wash" are there for the products that need them.
 */
export const CARE_SYMBOLS: readonly { symbol: CareSymbolKey; label: string }[] = [
  { symbol: 'machine-wash-30', label: 'Machine wash at 30 °C' },
  { symbol: 'machine-wash-30-gentle', label: 'Machine wash at 30 °C on a gentle cycle' },
  { symbol: 'machine-wash-40', label: 'Machine wash at 40 °C' },
  { symbol: 'hand-wash', label: 'Hand wash cold' },
  { symbol: 'do-not-wash', label: 'Do not wash' },
  { symbol: 'do-not-bleach', label: 'Do not bleach' },
  { symbol: 'do-not-tumble', label: 'Do not tumble dry' },
  { symbol: 'tumble-dry-low', label: 'Tumble dry low' },
  { symbol: 'line-dry-shade', label: 'Line dry in shade' },
  { symbol: 'dry-flat', label: 'Dry flat' },
  { symbol: 'iron-medium', label: 'Iron at medium heat' },
  { symbol: 'iron-low', label: 'Iron at low heat' },
  { symbol: 'do-not-iron', label: 'Do not iron' },
  { symbol: 'do-not-dry-clean', label: 'Do not dry clean' },
  { symbol: 'dry-clean', label: 'Dry clean only' },
]

/** Care symbols of which a label gives one at most: how to wash, tumble dry, iron and dry clean. */
const ONE_OF_THESE: readonly (readonly CareSymbolKey[])[] = [
  ['do-not-wash', 'hand-wash', 'machine-wash-30', 'machine-wash-30-gentle', 'machine-wash-40'],
  ['do-not-tumble', 'tumble-dry-low'],
  ['do-not-iron', 'iron-low', 'iron-medium'],
  ['do-not-dry-clean', 'dry-clean'],
  // "Dry clean only" beside washing; with "Do not wash" it says the same.
  ['dry-clean', 'hand-wash', 'machine-wash-30', 'machine-wash-30-gentle', 'machine-wash-40'],
]

/**
 * Care symbols that cannot both be true, a line for each contradiction: "Do not wash and Machine wash
 * at 40 °C contradict each other. Please keep one of them." A note for staff, which stops no save.
 */
export function careContradictions(symbols: readonly CareSymbolKey[]): string[] {
  const label = (key: CareSymbolKey) => CARE_SYMBOLS.find((c) => c.symbol === key)!.label
  const chosen = ONE_OF_THESE.map((group) => group.filter((key) => symbols.includes(key))).filter((keys) => keys.length > 1)
  // Symbols all named in another line need none of their own: two ways to wash beside "Dry clean only", for example.
  const named = (keys: CareSymbolKey[], index: number) => chosen.some((other, at) => at !== index && keys.every((key) => other.includes(key)) && (other.length > keys.length || at < index))
  return chosen.filter((keys, index) => !named(keys, index)).map((keys) => `${listed(keys.map(label), 'and')} contradict each other. Please keep one of them.`)
}

/** The badges suggested for a product's card; staff may write their own, up to 16 letters. */
export const PRODUCT_LABELS = ['New season', 'Bestseller'] as const
export const LABEL_LENGTH = 16

/** A badge in the owner's words: "Limited edition"; null for none. Sale, Low stock and Sold out are the shop's own. */
export const labelField = z
  .string()
  .trim()
  .max(LABEL_LENGTH, `Keep the badge to ${LABEL_LENGTH} characters.`)
  .regex(/^[^{}[\]!]*$/, 'Use letters and numbers only, for example Limited edition.')
  .refine((v) => !/^(sale|low stock|sold out)$/i.test(v), 'Sale, Low stock and Sold out badges are added automatically. Enter another badge.')
  .optional()
  .transform((v) => (v ? v.charAt(0).toUpperCase() + v.slice(1).replace(/\s+/g, ' ') : null))

/** The most products in Complete the look, and in You may also like when chosen by hand. */
export const LOOK_SLOTS = 4

/** The most facts a product may add to Product details, and the most pieces in a pack. */
export const FACT_ROWS = 6
const PIECES = 'Enter the number of pieces as a whole number, from 1 to 100.'

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December'

/** "September 2026", or nothing. */
const monthAndYear = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined)
  .refine((v) => v === undefined || new RegExp(`^(${MONTHS}) \\d{4}$`).test(v), 'Enter the month and year, for example September 2026.')

/* ───────────────────────── The product's details ───────────────────────── */

/**
 * A number typed in a box ("177", "56.5", "56 cm"), or undefined when the box is empty: anything
 * else is refused with `message`, in words staff understand.
 */
export function typedNumber(text: unknown): number | null | undefined {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null
  if (typeof text !== 'string') return text == null ? undefined : null
  const plain = text.trim().replace(/\s*cm$/i, '').replace(',', '.')
  if (!plain) return undefined
  if (!/^\d+(?:\.\d+)?$/.test(plain)) return null
  return Number(plain)
}

const optionalNumber = (message: string) =>
  z
    .unknown()
    .optional()
    .transform((value, ctx) => {
    const n = typedNumber(value)
    if (n === null) {
      ctx.addIssue({ code: 'custom', message })
      return z.NEVER
    }
    return n
  })

/** A choice from a list sent as its id ("" for none): null for none, refused with `message` otherwise. */
const optionalId = (message: string) =>
  z
    .unknown()
    .optional()
    .transform((value, ctx) => {
    if (value === undefined || value === null || value === '') return null
    const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d{1,9}$/.test(value.trim()) ? Number(value.trim()) : NaN
    if (!Number.isSafeInteger(n) || n < 1) {
      ctx.addIssue({ code: 'custom', message })
      return z.NEVER
    }
    return n
  })

const optionalText = (max: number, what: string) =>
  z
    .string()
    .trim()
    .max(max, `Keep ${what} to ${max} characters.`)
    .optional()
    .transform((v) => v || undefined)

/** The words of an optional Search words field, tidied: "kurta,  collarless" → "kurta, collarless"; null when empty. */
export const searchWordsField = z
  .string()
  .trim()
  .max(200, 'Keep the search words to 200 characters.')
  .optional()
  .transform((value) => sizeList(value ?? '').map((word) => word.replace(/\s+/g, ' ')).join(', ') || null)

const requiredText = (min: number, max: number, missing: string, what: string) =>
  z.string({ error: missing }).trim().min(min, missing).max(max, `Keep ${what} to ${max} characters.`)

/** Words a draft may leave blank; `missingDetails` asks for them before the product is published. */
const draftText = (max: number, what: string) => z.string().trim().max(max, `Keep ${what} to ${max} characters.`).default('')

/** An HSN code as it is typed ("6205 20 00") without its spaces; blank or 4, 6 or 8 digits. */
export const hsnField = z
  .string()
  .default('')
  .transform((v) => v.replace(/\s+/g, ''))
  .refine((v) => v === '' || /^\d{4}(?:\d{2}){0,2}$/.test(v), 'Enter a 4, 6 or 8-digit HSN code, for example 62052000.')

export const careField = z
  .array(z.object({ symbol: z.enum(CARE_SYMBOLS.map((c) => c.symbol) as [CareSymbolKey, ...CareSymbolKey[]]), label: z.string().trim().min(2, 'Enter the care instruction.').max(80, 'Keep each instruction to 80 characters.') }))
  .max(CARE_SYMBOLS.length)

/** What one item is called: "Shirt", "Kurta"; null when left blank. Capitalised, as headings begin with it. */
export const itemNameField = z
  .string()
  .trim()
  .max(30, 'Keep the product type to 30 characters.')
  .regex(/^[^{}[\]]*$/, 'Use letters only, for example Kurta.')
  .default('')
  .transform((v) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : null))

const GST_RATE = 'Enter the GST rate as a whole number, for example 18.'
const gstRateMissing = (v: { gstKind: string; gstRate?: number }) => v.gstKind === 'fixed' && (v.gstRate === undefined || !Number.isInteger(v.gstRate) || v.gstRate < 0 || v.gstRate > 40)
export const gstRuleOf = (v: { gstKind: 'apparel' | 'fixed'; gstRate?: number; piecesInPack?: number }): GstRule =>
  v.gstKind === 'fixed' ? { kind: 'fixed', ratePercent: v.gstRate ?? 18 } : { kind: 'apparel', ...(v.piecesInPack ? { pieces: v.piecesInPack } : {}) }

/**
 * A product's words and settings as the office saves them. A draft needs a name and a category
 * only: what is still to come may be blank, and `missingDetails` names what a published product needs.
 */
export const productDetailsSchema = z
  .object({
    name: requiredText(2, 80, 'Enter the product name, for example The Oxford Shirt.', 'the name'),
    fabricLine: draftText(80, 'the fabric line'),
    // Every product is men's clothing: the form sends no side, and nothing else is accepted.
    side: z.literal('men', { error: 'Products can only be added to the men’s range.' }).default('men'),
    categoryId: z.coerce.number({ error: 'Choose a category.' }).int().positive('Choose a category.'),
    fabricId: optionalId('Choose a fabric from the list, or None.'),
    summary: draftText(300, 'the summary'),
    searchWords: searchWordsField,
    description: z
      .array(z.string().max(1200, 'Keep each paragraph to 1,200 characters.'))
      .max(6, 'Keep the description to 6 paragraphs.'),
    features: z.array(z.string().max(160, 'Keep each feature to 160 characters.')).max(10, 'Enter up to 10 features.'),
    composition: draftText(200, 'the composition'),
    outer: optionalText(200, 'the fabric details'),
    lining: optionalText(120, 'the lining'),
    care: careField,
    careNote: optionalText(400, 'the care note'),
    countryOfOrigin: draftText(60, 'the country'),
    manufactureMonth: monthAndYear,
    importMonth: monthAndYear,
    // Blank on a new product: the office makes one from its name (styleCodeFor).
    styleCode: z
      .string()
      .trim()
      .toUpperCase()
      .max(20, 'Keep the style code to 20 characters.')
      .default('')
      .refine((v) => v === '' || /^[A-Z0-9][A-Z0-9-]+$/.test(v), 'Use capital letters, numbers and hyphens only, for example OX-101.'),
    sizeSystem: sizeSystemField,
    fit: optionalText(300, 'the fit note'),
    guideNote: optionalText(300, 'the size guide note'),
    modelHeight: optionalNumber('Enter the height in whole centimetres, for example 177.').refine(
      (v) => v === undefined || (Number.isInteger(v) && v >= 140 && v <= 210),
      'Enter the height in whole centimetres, between 140 and 210.',
    ),
    modelSize: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || undefined),
    modelNote: optionalText(200, 'the note'),
    measurements: z
      .array(
        z.object({
          label: z.string().trim().min(2, 'Enter the name of the measurement, for example Chest, laid flat.').max(60, 'Keep the name to 60 characters.'),
          point: z
            .string()
            .trim()
            .toUpperCase()
            .regex(/^[A-Z]$/, 'Enter the letter shown on the technical drawing, A to Z.'),
          bySize: z.record(
            z.string(),
            z
              .number({ error: 'Enter the measurement in centimetres, for example 56 or 56.5.' })
              .positive('Enter a measurement of more than 0 cm.')
              .max(300, 'Enter a measurement of 300 cm or less.'),
          ),
        })
        // A named row with no measurements would show an empty line in the size guide.
        .refine((m) => Object.keys(m.bySize).length > 0, { path: ['label'], message: 'Enter the measurement for at least one size, or clear the row.' }),
      )
      .max(6, 'Enter up to 6 measurements.'),
    hsn: hsnField,
    gstKind: z.enum(['apparel', 'fixed'], { error: 'Choose a GST rate.' }),
    gstRate: optionalNumber(GST_RATE),
    genericName: itemNameField,
    label: labelField,
    isNew: z.boolean(),
    completeTheLook: z.array(z.string().regex(SLUG_PATTERN, 'Choose a product from the list.')).max(LOOK_SLOTS, `Choose up to ${LOOK_SLOTS} products.`),
    alsoLike: z.array(z.string().regex(SLUG_PATTERN, 'Choose a product from the list.')).max(LOOK_SLOTS, `Choose up to ${LOOK_SLOTS} products.`).default([]),
    piecesInPack: optionalNumber(PIECES)
      .refine((v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 100), PIECES)
      .transform((v) => (v === 1 ? undefined : v)),
    makerName: optionalText(120, 'the name'),
    makerAddress: optionalText(300, 'the address'),
    facts: z
      .array(
        z.object({
          label: z.string().trim().min(2, 'Enter a name for the detail, for example Collar, or remove the row.').max(40, 'Keep the name to 40 characters.'),
          text: z.string().trim().min(1, 'Enter the detail, or remove the row.').max(200, 'Keep the detail to 200 characters.'),
        }),
      )
      .max(FACT_ROWS, `Enter up to ${FACT_ROWS} details.`)
      .default([]),
    /** How it can be sent back: as Settings, Policies says, for another size only, or not at all. */
    returns: z.enum(PRODUCT_RETURNS.map((r) => r.value) as ['policy', 'exchange', 'none']).default('policy'),
    shareTitle: optionalText(70, 'the title'),
    shareDescription: optionalText(200, 'the description'),
    shareImageId: optionalId('Choose one of the product’s photographs.'),
  })
  .superRefine((value, ctx) => {
    if (gstRateMissing(value)) ctx.addIssue({ code: 'custom', path: ['gstRate'], message: GST_RATE })
    // The composition is a declared fact: Fabric details, which customers read in its place, never gives another.
    const composition = compositionProblem(value)
    if (composition) ctx.addIssue({ code: 'custom', path: ['outer'], message: composition })
    if (value.modelSize && value.modelHeight === undefined) {
      ctx.addIssue({ code: 'custom', path: ['modelHeight'], message: 'Enter the model’s height, or clear the size.' })
    }
    if (value.modelHeight !== undefined && !value.modelSize) {
      ctx.addIssue({ code: 'custom', path: ['modelSize'], message: 'Choose the size the model wears.' })
    }
    const points = value.measurements.map((m) => m.point)
    points.forEach((point, index) => {
      if (points.indexOf(point) !== index) ctx.addIssue({ code: 'custom', path: ['measurements', index, 'point'], message: `Letter ${point} is used twice. Use each letter only once.` })
    })
    for (const field of ['completeTheLook', 'alsoLike'] as const) {
      if (new Set(value[field]).size !== value[field].length) ctx.addIssue({ code: 'custom', path: [field], message: 'Choose each product only once.' })
    }
    if (value.makerName && !value.makerAddress) ctx.addIssue({ code: 'custom', path: ['makerAddress'], message: 'Enter the address, or clear the name.' })
    if (value.makerAddress && !value.makerName) ctx.addIssue({ code: 'custom', path: ['makerName'], message: 'Enter the name, or clear the address.' })
    // Legal Metrology: goods made in India declare the month of manufacture, imported goods the
    // month of import; one product is one or the other.
    if (value.manufactureMonth && value.importMonth) {
      ctx.addIssue({ code: 'custom', path: ['importMonth'], message: 'Enter either the month of manufacture or the month of import, not both.' })
    }
    for (const path of whereWrittenAsLink(value)) ctx.addIssue({ code: 'custom', path, message: NO_LINKS })
  })
export type ProductDetailsInput = z.output<typeof productDetailsSchema>

/** The settings a category gives its new products (Catalogue, Categories, New products), named in the form as in a product's details. */
export const newProductSchema = z
  .object({
    hsn: hsnField,
    gstKind: z.enum(['apparel', 'fixed'], { error: 'Choose a GST rate.' }),
    gstRate: optionalNumber(GST_RATE),
    sizeSystem: sizeSystemField,
    fabricId: optionalId('Choose a fabric from the list, or None.'),
    countryOfOrigin: draftText(60, 'the country'),
    care: careField,
    careNote: optionalText(400, 'the care note'),
  })
  .superRefine((value, ctx) => {
    if (gstRateMissing(value)) ctx.addIssue({ code: 'custom', path: ['gstRate'], message: GST_RATE })
    for (const path of whereWrittenAsLink(value)) ctx.addIssue({ code: 'custom', path, message: NO_LINKS })
  })
  .transform(
    (value): NewProductDefaults => ({
      ...(value.hsn ? { hsn: value.hsn } : {}),
      gstRule: gstRuleOf(value),
      sizeSystem: value.sizeSystem,
      ...(value.fabricId ? { fabricId: value.fabricId } : {}),
      ...(value.countryOfOrigin ? { countryOfOrigin: value.countryOfOrigin } : {}),
      ...(value.care.length ? { care: value.care } : {}),
      ...(value.careNote ? { careNote: value.careNote } : {}),
    }),
  )

/** Something a product still needs before it can be published: its name in the checklist, and what to enter. */
export interface MissingDetail {
  field: 'fabricLine' | 'summary' | 'description' | 'composition' | 'countryOfOrigin' | 'hsn'
  label: string
  message: string
}

/** The details a published product needs and this one does not have yet, in the order of the form. */
export function missingDetails(d: Pick<ProductDetailsInput, 'fabricLine' | 'summary' | 'description' | 'composition' | 'countryOfOrigin' | 'hsn'>): MissingDetail[] {
  const missing: (MissingDetail | false)[] = [
    d.fabricLine.length < 2 && { field: 'fabricLine', label: 'Fabric line', message: 'Enter the fabric line, for example in Oxford cotton.' },
    d.summary.length < 20 && { field: 'summary', label: 'Summary', message: 'Enter a summary of at least 20 characters.' },
    !d.description.length && { field: 'description', label: 'Description', message: 'Enter a description.' },
    d.composition.length < 3 && { field: 'composition', label: 'Composition', message: 'Enter the composition, for example 100% cotton.' },
    d.countryOfOrigin.length < 2 && { field: 'countryOfOrigin', label: 'Country of origin', message: 'Enter the country of origin, for example India.' },
    !d.hsn && { field: 'hsn', label: 'HSN code', message: 'Enter the HSN code, for example 62052000.' },
  ]
  return missing.filter((m) => m !== false)
}

/**
 * What a new product in a category starts with: the category's own settings (Catalogue, Categories,
 * New products), and for any it does not have, the range's: shirt or T-shirt sizes, the clothing rate
 * of GST, the HSN code of cotton shirts or T-shirts, and made in India. Each may be changed on the product.
 */
export function newProductValues(category: { slug: string; newProduct: NewProductDefaults | null }) {
  const tShirt = garmentWord(category.slug, 'shirt') === 'T-shirt'
  const own = category.newProduct ?? {}
  const gst: GstRule = own.gstRule ?? { kind: 'apparel' }
  return {
    hsn: own.hsn ?? (tShirt ? '61091000' : '62052000'),
    gstKind: gst.kind,
    gstRate: gst.kind === 'fixed' ? gst.ratePercent : undefined,
    sizeSystem: own.sizeSystem ?? (tShirt ? 't-shirt' : 'shirt'),
    fabricId: own.fabricId ?? null,
    countryOfOrigin: own.countryOfOrigin ?? 'India',
    care: own.care ?? [],
    careNote: own.careNote,
  } satisfies Partial<ProductDetailsInput>
}

/** A style code made from a product's name when staff leave it blank: "The Oxford Shirt", 14 → "OS-14". */
export function styleCodeFor(name: string, n: number): string {
  const words = name
    .normalize('NFKD')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((word) => word && word !== 'THE')
  const letters = words.length > 1 ? words.map((word) => word[0]).join('').slice(0, 4) : (words[0] ?? 'P').slice(0, 2)
  return `${letters}-${n}`
}

export const MEASUREMENT_ROWS = 6

/**
 * The details form's fields as the schema reads them. The form names its fields after the
 * schema (name, fabricLine…) with these exceptions: `care.<symbol>` (ticked) and
 * `careLabel.<symbol>`, `measurements.<n>.label|point|size.<size>`, `facts.<n>.label|text`, `look` and
 * `alsoLike` (one for each product, in order), `isNew` (ticked).
 */
export function detailsFromForm(form: FormData): Record<string, unknown> {
  const fields = textFields(form)
  const text = (name: string): string | undefined => fields[name]
  const care = CARE_SYMBOLS.filter((c) => form.get(`care.${c.symbol}`) != null).map((c) => ({
    symbol: c.symbol,
    label: text(`careLabel.${c.symbol}`)?.trim() || c.label,
  }))
  // Each with its row in the form, where a problem with it is named: one left blank is no measurement.
  const measurements: { row: number; label: string; point: string; bySize: Record<string, number> }[] = []
  for (let index = 0; index < MEASUREMENT_ROWS; index++) {
    const label = text(`measurements.${index}.label`)?.trim() ?? ''
    const point = text(`measurements.${index}.point`)?.trim() ?? ''
    const bySize: Record<string, number> = {}
    for (const [key, value] of form.entries()) {
      const prefix = `measurements.${index}.size.`
      if (!key.startsWith(prefix) || typeof value !== 'string' || !value.trim()) continue
      // "56 cm" and "56,5" are read as 56 and 56.5; anything else is refused beside the box.
      bySize[key.slice(prefix.length)] = typedNumber(value) ?? Number.NaN
    }
    if (!label && !point && !Object.keys(bySize).length) continue
    measurements.push({ row: index, label, point, bySize })
  }
  const chosen = (name: string) => form.getAll(name).filter((slug): slug is string => typeof slug === 'string' && slug.trim() !== '')
  const facts = Array.from({ length: FACT_ROWS + 1 }, (_, index) => ({ label: text(`facts.${index}.label`), text: text(`facts.${index}.text`) })).filter((f) => f.label !== undefined)
  return {
    name: text('name'),
    fabricLine: text('fabricLine'),
    side: text('side'),
    categoryId: text('categoryId'),
    fabricId: text('fabricId'),
    summary: text('summary'),
    searchWords: text('searchWords'),
    description: paragraphs(text('description') ?? ''),
    features: lines(text('features') ?? ''),
    composition: text('composition'),
    outer: text('outer'),
    lining: text('lining'),
    care,
    careNote: text('careNote'),
    countryOfOrigin: text('countryOfOrigin'),
    manufactureMonth: text('manufactureMonth'),
    importMonth: text('importMonth'),
    styleCode: text('styleCode'),
    sizeSystem: text('sizeSystem'),
    fit: text('fit'),
    guideNote: text('guideNote'),
    modelHeight: text('modelHeight'),
    modelSize: text('modelSize'),
    modelNote: text('modelNote'),
    measurements,
    hsn: text('hsn'),
    gstKind: text('gstKind'),
    gstRate: text('gstRate'),
    genericName: text('genericName'),
    label: text('label') ?? '',
    isNew: form.get('isNew') != null,
    completeTheLook: chosen('look'),
    alsoLike: chosen('alsoLike'),
    piecesInPack: text('piecesInPack'),
    makerName: text('makerName'),
    makerAddress: text('makerAddress'),
    facts,
    returns: text('returns'),
    shareTitle: text('shareTitle'),
    shareDescription: text('shareDescription'),
    shareImageId: text('shareImageId'),
  }
}

/**
 * The form field a problem belongs to, from its path in the schema: the care instructions and the
 * measurements are named in the form as `detailsFromForm` reads them.
 */
export function detailsFieldName(path: readonly PropertyKey[], raw: Record<string, unknown>): string {
  const [head, index, key] = path
  if (head === 'care' && typeof index === 'number') {
    const symbol = (raw.care as { symbol: string }[] | undefined)?.[index]?.symbol
    return symbol ? `careLabel.${symbol}` : 'care'
  }
  if (head === 'measurements' && typeof index === 'number') {
    const row = (raw.measurements as { row: number }[] | undefined)?.[index]?.row ?? index
    if (key === 'bySize') return `measurements.${row}.size.${String(path[3] ?? '')}`
    return `measurements.${row}.${String(key ?? 'label')}`
  }
  if (head === 'completeTheLook') return typeof index === 'number' ? `look.${index}` : 'look.0'
  if (head === 'alsoLike' && typeof index === 'number') return `alsoLike.${index}`
  if (head === 'facts' && typeof index === 'number') return `facts.${index}.${String(key ?? 'label')}`
  if (head === 'description' || head === 'features') return head
  return String(head ?? 'form')
}

const MISSING_SIZES = 'Enter the sizes, separated by commas, for example S, M, L, XL, XXL, 3XL.'

/** The sizes of a product's first colour, typed in one box: "S, M, L, XL". */
export const sizesField = z
  .string({ error: MISSING_SIZES })
  .trim()
  .min(1, MISSING_SIZES)
  .transform((text, ctx) => {
    const list = sizeList(text)
    for (const size of list) {
      const checked = sizeSchema.safeParse(size)
      if (!checked.success) {
        ctx.addIssue({ code: 'custom', message: `${size}: ${checked.error.issues[0]?.message ?? 'Enter a valid size.'}` })
        return z.NEVER
      }
    }
    if (new Set(list.map((s) => s.toUpperCase())).size !== list.length) {
      ctx.addIssue({ code: 'custom', message: 'Enter each size only once.' })
      return z.NEVER
    }
    if (list.length > 12) {
      ctx.addIssue({ code: 'custom', message: 'Enter up to 12 sizes.' })
      return z.NEVER
    }
    return list
  })

/**
 * The opening stock typed with new sizes, from fields named `stock.<size or colour id>`: blank is
 * none. `errors` names the fields that are not whole numbers.
 */
export function openingStockFrom(form: FormData): { stock: Record<string, number>; errors: Record<string, string> } {
  const stock: Record<string, number> = {}
  const errors: Record<string, string> = {}
  for (const [field, value] of form.entries()) {
    if (!field.startsWith('stock.') || typeof value !== 'string' || !value.trim()) continue
    if (/^\d{1,4}$/.test(value.trim())) stock[field.slice('stock.'.length)] = Number(value.trim())
    else errors[field] = 'Enter a whole number, for example 3.'
  }
  return { stock, errors }
}

/** The address of a product never published. */
export const slugField = z
  .string({ error: 'Enter the web address, for example the-oxford-shirt.' })
  .trim()
  .toLowerCase()
  .min(2, 'Enter the web address, for example the-oxford-shirt.')
  .max(80, 'Keep the web address to 80 characters.')
  .regex(SLUG_PATTERN, 'Use lower-case letters, numbers and single hyphens, for example the-oxford-shirt.')
  .refine((slug) => !RESERVED_SLUGS.includes(slug), 'This web address is reserved. Please choose another, for example the product’s name.')

/** A copy of a product: the name, address and style code that must be its own. */
export const duplicateSchema = z.object({
  name: productDetailsSchema.shape.name,
  slug: slugField,
  styleCode: productDetailsSchema.shape.styleCode,
  photographs: z
    .string()
    .optional()
    .transform((v) => v != null),
})
export type DuplicateInput = z.output<typeof duplicateSchema>

/** A new product's first colour and its sizes. */
export const firstColourSchema = z.object({ colourName: colourSchema.shape.name, colourHex: colourSchema.shape.hex, sizes: sizesField })

/* ───────────────────────── Photographs ───────────────────────── */

export const IMAGE_ROLES = ['main', 'alternate', 'gallery', 'detail', 'flat'] as const
export type ImageRole = (typeof IMAGE_ROLES)[number]

/** What each photograph is for, in the words staff choose from. */
export const IMAGE_ROLE_LABELS: Record<ImageRole, string> = {
  main: 'Main photograph (product cards and first in the gallery)',
  alternate: 'Second view (shown when hovering over a product card)',
  gallery: 'Gallery',
  detail: 'Close-up (collar, cuff or fabric)',
  flat: 'Technical drawing',
}

/** Short names for lists ("Main", "Second view"). */
export const IMAGE_ROLE_NAMES: Record<ImageRole, string> = {
  main: 'Main',
  alternate: 'Second view',
  gallery: 'Gallery',
  detail: 'Close-up',
  flat: 'Technical drawing',
}

/**
 * Roles each colour has one of (and the product has one of among the photographs for every
 * colour): choosing one for a photograph moves the previous one of that colour to the gallery.
 */
export const SINGLE_ROLES: readonly ImageRole[] = ['main', 'alternate']

/** The largest photograph accepted: 15 MB. */
export const IMAGE_MAX_BYTES = 15 * 1024 * 1024
/** The narrowest photograph accepted, in pixels: the gallery shows photographs about 700 px wide on a high-density screen. */
export const IMAGE_MIN_WIDTH = 1000
/** Photographs are stored this wide (narrower ones keep their width). */
export const IMAGE_WIDTH = 2000
export const IMAGE_QUALITY = 86
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

/** The image type from a file's first bytes, whatever its name or declared type says. */
export function sniffImageType(bytes: Uint8Array): (typeof IMAGE_TYPES)[number] | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return 'image/png'
  if (
    bytes.length >= 12 &&
    String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!) === 'RIFF' &&
    String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!) === 'WEBP'
  ) {
    return 'image/webp'
  }
  return null
}

/**
 * Why alt text would not do, or null. It must say what the photograph shows, for customers who
 * cannot see it: not a file name, not "image" or "photo", and long enough to describe something.
 */
export function altTextProblem(alt: string): string | null {
  const text = alt.trim()
  if (!text) return 'Describe what the photograph shows, for example: The Oxford Shirt in sky, laid flat, seen from the front.'
  if (/\.(jpe?g|png|webp|gif|heic)$/i.test(text) || /^(img|dsc|pxl|photo|image)[\s_-]*\d+/i.test(text)) {
    return 'Enter a description of the photograph, not its file name.'
  }
  if (/^(an? )?(image|photo|photograph|picture|product( image| photo)?)( of)?\.?$/i.test(text)) {
    return 'Describe the product, its colour and the view.'
  }
  if (text.length < 15) return 'Add more detail, such as the product, its colour and the view.'
  if (text.length > 300) return 'Keep the description to 300 characters.'
  return null
}

export const imageDetailsSchema = z.object({
  alt: z
    .string({ error: 'Describe what the photograph shows.' })
    .trim()
    .superRefine((value, ctx) => {
      const problem = altTextProblem(value)
      if (problem) ctx.addIssue({ code: 'custom', message: problem })
    }),
  caption: z
    .string()
    .trim()
    .max(200, 'Keep the caption to 200 characters.')
    .optional()
    .transform((v) => v || null),
  role: z.enum(IMAGE_ROLES, { error: 'Choose how the photograph is used.' }),
  colourId: optionalId('Choose one of the product’s colours, or All colours.'),
  /** The point kept in view where the shop crops it ("50% 20%"); the centre is stored as none. */
  position: z
    .union([z.literal(''), z.string().regex(/^(100|\d{1,2})% (100|\d{1,2})%$/, 'Choose the position again.')])
    .optional()
    .transform((v) => (!v || v === '50% 50%' ? null : v)),
  /** Its place among the product's photographs, from 1; left out to keep it. */
  place: z.coerce.number().int().min(1).optional().catch(undefined),
  /** The place the page showed. */
  seenPlace: z.coerce.number().int().min(1).optional().catch(undefined),
})
export type ImageDetailsInput = Omit<z.output<typeof imageDetailsSchema>, 'position'> & { position?: string | null }

/* ───────────────────────── Publishing ───────────────────────── */

export type ProductStatus = 'draft' | 'active' | 'archived'

/** A line of the checklist: what is missing, and where in the office it is added (after /admin/products/<slug>). */
export interface PublishProblem {
  label: string
  at: string
}

/**
 * What a product needs before it can be published; empty when it can be: a main photograph of a
 * colour offered in the shop, and at least one size offered. Stock is not among them: a
 * product with none is published as sold out, with Notify me, and the office says so.
 */
export function publishProblems(product: { details: Parameters<typeof missingDetails>[0]; price: Paise; hasMainImage: boolean; sizes: number }): PublishProblem[] {
  return [
    ...missingDetails(product.details).map((m) => ({ label: m.label, at: `/details#${DETAILS_FORM}-${m.field}` })),
    ...(product.price > 0 ? [] : [{ label: 'Price', at: '#price' }]),
    ...(product.sizes ? [] : [{ label: 'Colour with sizes', at: '#colours' }]),
    ...(product.hasMainImage ? [] : [{ label: 'Main photograph', at: '#photographs' }]),
  ]
}

/** What the details form's fields are named after, so that the checklist can lead to each: "product-summary". */
export const DETAILS_FORM = 'product'

/** "The Resort Shirt cannot be published yet. Please add its summary, price and main photograph." */
export function notReadyLine(name: string, problems: readonly PublishProblem[]): string {
  const words = problems.map((p) => (p.label === 'HSN code' ? p.label : p.label.charAt(0).toLowerCase() + p.label.slice(1)))
  return `${name} cannot be published yet. Please add its ${words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`}.`
}

/* ───────────────────────── Stock ───────────────────────── */

/** Why stock changed, in the words of the movement history. */
export const STOCK_REASON_LABELS: Record<string, string> = {
  received: 'Received',
  correction: 'Stock count',
  damaged: 'Damaged or lost',
  given_out: 'Sold elsewhere or given away',
  returned: 'Customer return',
  exchange: 'Exchange',
  order: 'Sold',
  order_cancelled: 'Order cancelled',
  order_expired: 'Unpaid order expired',
}

/** The changes staff make by hand. Each says which way the stock goes, so a sign can never be typed wrong. */
export const ADJUST_REASONS = [
  { value: 'received', label: 'Received', quantityLabel: 'Quantity received', hint: 'Added to the current stock.' },
  { value: 'damaged', label: 'Damaged or lost', quantityLabel: 'Quantity damaged or lost', hint: 'Removed from the current stock.' },
  { value: 'given_out', label: 'Sold elsewhere or given away', quantityLabel: 'Quantity sold or given away', hint: 'Removed from the current stock.' },
  { value: 'count', label: 'Stock count', quantityLabel: 'Quantity on the shelf', hint: 'Count every item on the shelf, including any sold and not yet packed.' },
] as const
export type AdjustReason = (typeof ADJUST_REASONS)[number]['value']

export const MAX_STOCK = 9999

const adjustReason = z.enum(ADJUST_REASONS.map((r) => r.value) as [AdjustReason, ...AdjustReason[]], { error: 'Choose a reason.' })
const adjustNote = z
  .string()
  .trim()
  .max(300, 'Keep the note to 300 characters.')
  .optional()
  .transform((v) => v || null)

export const stockAdjustSchema = z
  .object({
    variantId: z.coerce.number({ error: 'Please reload the page.' }).int('Please reload the page.').positive('Please reload the page.'),
    reason: adjustReason,
    quantity: z
      .string({ error: 'Enter the quantity.' })
      .trim()
      .min(1, 'Enter the quantity.')
      .regex(/^\d{1,4}$/, 'Enter a whole number, for example 3.')
      .transform(Number),
    /** The stock the form showed, for a count: refused if it has changed since (an order came in). */
    expected: z
      .union([z.literal(''), z.coerce.number().int().min(0)])
      .optional()
      .transform((v) => (typeof v === 'number' ? v : null)),
    /** The pieces sold and not yet packed the form showed, for a count: refused if some have been packed since. */
    toPack: z
      .union([z.literal(''), z.coerce.number().int().min(0)])
      .optional()
      .transform((v) => (typeof v === 'number' ? v : null)),
    note: adjustNote,
  })
  .superRefine((value, ctx) => {
    if (value.reason !== 'count' && value.quantity < 1) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Enter a quantity of 1 or more.' })
    if (value.quantity > MAX_STOCK) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Enter a quantity of 9,999 or less.' })
  })
export type StockAdjustInput = Omit<z.output<typeof stockAdjustSchema>, 'toPack'> & { toPack?: number | null }

export interface ProductStockInput {
  reason: AdjustReason
  note: string | null
  /** The sizes with a quantity typed, each with the stock and the pieces to pack its form showed. */
  sizes: { variantId: number; quantity: number; expected: number | null; toPack: number | null }[]
}

/**
 * Stock for a whole product at once: one reason and one note for every size with a quantity typed
 * (`quantity.<variant id>`, with `expected.` and `toPack.` as the form showed them). Blank sizes
 * are left as they are. Errors are by field name.
 */
export function productStockFrom(form: FormData): { ok: true; input: ProductStockInput } | { ok: false; errors: Record<string, string> } {
  const fields = textFields(form)
  const text = (name: string) => (fields[name] ?? '').trim()
  const whole = (name: string) => (/^\d+$/.test(text(name)) ? Number(text(name)) : null)
  const errors: Record<string, string> = {}
  const reason = adjustReason.safeParse(form.get('reason'))
  if (!reason.success) errors.reason = 'Choose a reason.'
  const note = adjustNote.safeParse(text('note'))
  if (!note.success) errors.note = 'Keep the note to 300 characters.'
  const sizes: ProductStockInput['sizes'] = []
  for (const name of form.keys()) {
    const [, id] = /^quantity\.(\d{1,9})$/.exec(name) ?? []
    if (!id || !text(name)) continue
    if (!/^\d{1,4}$/.test(text(name))) errors[name] = 'Enter a whole number.'
    else if (Number(text(name)) > 0 || reason.data === 'count') sizes.push({ variantId: Number(id), quantity: Number(text(name)), expected: whole(`expected.${id}`), toPack: whole(`toPack.${id}`) })
  }
  if (!reason.success || !note.success || Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, input: { reason: reason.data, note: note.data, sizes } }
}

/**
 * The change in stock an adjustment makes, from the stock now. Stock is what can still be sold: it
 * falls when an order is placed, while the piece stays on the shelf until it is packed. So a count
 * of the shelf sets the stock to the number counted less the pieces sold and still to be packed.
 */
export function stockDelta(reason: AdjustReason, quantity: number, current: number, toPack = 0): number {
  if (reason === 'received') return quantity
  if (reason !== 'count') return -quantity
  return Math.max(0, quantity - toPack) - current
}

/** Pieces of a size sold and still on the shelf: how many, and the orders they are for, oldest first. */
export interface ToPack {
  quantity: number
  orders: string[]
}

/** "SF-0421", "SF-0421 and SF-0424", "SF-0421, SF-0424 and 5 more orders". */
export function orderNumbers(orders: readonly string[]): string {
  if (orders.length <= 3) return orders.length < 2 ? orders.join('') : `${orders.slice(0, -1).join(', ')} and ${orders.at(-1)}`
  return `${orders.slice(0, 2).join(', ')} and ${orders.length - 2} more orders`
}

/** "3 sold and not yet packed (SF-0421 and SF-0424)"; null when there are none. */
export function toPackLine(toPack: ToPack): string | null {
  return toPack.quantity > 0 ? `${toPack.quantity.toLocaleString('en-IN')} sold and not yet packed (${orderNumbers(toPack.orders)})` : null
}

/** What a count finds when fewer pieces are on the shelf than are sold: some orders cannot be packed. Null otherwise. */
export function shortShelfLine(counted: number, toPack: ToPack): string | null {
  const missing = toPack.quantity - counted
  if (missing <= 0) return null
  const orders = toPack.orders.length === 1 ? `order ${toPack.orders[0]}` : `orders ${orderNumbers(toPack.orders)}`
  return `${missing.toLocaleString('en-IN')} of the items sold and not yet packed ${missing === 1 ? 'was' : 'were'} not counted. Please check ${orders}.`
}

/** The ledger reason an adjustment is written with. */
export function ledgerReason(reason: AdjustReason): 'received' | 'damaged' | 'given_out' | 'correction' {
  return reason === 'count' ? 'correction' : reason
}

/** "The Oxford Shirt in Sky, size M" (the colour left out when the product comes in one). */
export function variantTitle(productName: string, size: string, colourName: string | null): string {
  return `${productName}${colourName ? ` in ${colourName}` : ''}, ${size === 'One size' ? 'one size' : `size ${size}`}`
}
