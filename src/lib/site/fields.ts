/**
 * The building blocks of every site document's schema (src/lib/site/*): a line of text, a
 * paragraph, an address, a photograph, a count of days, an amount in paise. Each says what is wrong
 * in plain words, the way an editor reads it beside the field. Pure, so the office's forms, the
 * server and the unit tests share them.
 */

import { z } from 'zod'

/** One line, trimmed: a title, a label, a name. `what` names it in messages ("the title"). */
export function line(what: string, max: number, { min = 1 }: { min?: number } = {}) {
  const missing = `Write ${what}.`
  return z
    .string({ error: missing })
    .trim()
    .min(min, min > 1 ? `Write ${what} in at least ${min} characters.` : missing)
    .max(max, `Keep ${what} to ${max} characters.`)
    .refine((value) => !/[\r\n]/.test(value), `Keep ${what} on one line.`)
}

/** Running text, trimmed (a paragraph, an answer, a caption). Links are written [label](address). */
export function prose(what: string, max: number, { min = 1 }: { min?: number } = {}) {
  const missing = `Write ${what}.`
  return z
    .string({ error: missing })
    .trim()
    .min(min, missing)
    .max(max, `Keep ${what} to ${max.toLocaleString('en-IN')} characters.`)
}

/** Text that may be left empty: omitted when blank. */
export function optionalProse(what: string, max: number) {
  return z
    .string()
    .trim()
    .max(max, `Keep ${what} to ${max.toLocaleString('en-IN')} characters.`)
    .optional()
    .transform((value) => (value ? value : undefined))
}

/** A whole number in a range, for days, months, hours and counts. */
export function count(what: string, min: number, max: number) {
  return z
    .number({ error: `Enter ${what} as a number.` })
    .int(`Enter ${what} as a whole number.`)
    .min(min, `Enter ${what} of at least ${min}.`)
    .max(max, `Enter ${what} of ${max.toLocaleString('en-IN')} at most.`)
}

/** An amount of money in paise (entered in rupees in the office). */
export function paise(what: string, maxRupees: number) {
  return z
    .number({ error: `Enter ${what} in rupees.` })
    .int(`Enter ${what} in whole rupees.`)
    .min(0, `Enter ${what} of ₹0 or more.`)
    .max(maxRupees * 100, `Enter ${what} of ₹${maxRupees.toLocaleString('en-IN')} at most.`)
}

/** Addresses the shop links to: a page of this site, a full web address, a telephone number or an email address. */
export const LINK_KINDS = ['site', 'https', 'tel', 'mailto'] as const
export type LinkKind = (typeof LINK_KINDS)[number]

/** Facts written {{name}} inside an address are allowed (a telephone link that follows the store's number). */
const FACT = /\{\{\s*[a-zA-Z][a-zA-Z0-9]*\s*\}\}/

/**
 * A site path: one slash, then no whitespace and no backslash. Browsers read "/\\other.example" as
 * "//other.example", another site, so a backslash never makes a site address.
 */
const SITE_PATH = /^\/(?![/\\])[^\s\\]*$/

/** What kind of address this is, or null when it is none the shop can link to. */
export function linkKind(href: string): LinkKind | null {
  const value = href.trim()
  if (SITE_PATH.test(value)) return 'site'
  if (/^https:\/\/[^\s/]+\.[^\s]+$/i.test(value)) return 'https'
  if (/^tel:\+?[\d-]{3,20}$/.test(value)) return 'tel'
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'mailto'
  return null
}

export const HREF_PROBLEM = 'Use an address on this site, such as /help/returns, or one that starts with https://, tel: or mailto:.'

/**
 * Whether an address can be a link once its facts are filled in: without facts, one of LINK_KINDS;
 * with them, whatever comes before the first fact already starts like one ("{{whatsappHref}}",
 * "/help/…", "https://…", "tel:", "mailto:"), so a fact can never turn "javascript:" or "//other.site"
 * into a link. The copy checks then check the address with its facts filled in.
 */
export function hrefShapeAllowed(href: string): boolean {
  const value = href.trim()
  const at = value.search(FACT)
  if (at < 0) return linkKind(value) !== null
  const before = value.slice(0, at)
  if (before.includes('\\')) return false
  return before === '' || /^\/(?!\/)\S*$/.test(before) || /^https:\/\/\S*$/i.test(before) || /^(tel|mailto):\S*$/.test(before)
}

/** An address, checked for its kind (the office also checks that a site address exists, see links.ts). */
export const hrefSchema = z
  .string({ error: 'Enter the address the link opens.' })
  .trim()
  .min(1, 'Enter the address the link opens.')
  .max(300, 'Keep the address to 300 characters.')
  .refine(hrefShapeAllowed, HREF_PROBLEM)

/** A link shown as words: a menu item, a button. */
export const linkSchema = z.object({
  label: line('the link’s words', 60),
  href: hrefSchema,
})
export type SiteLink = z.output<typeof linkSchema>

/** A page address of this site only ("/help/returns", "/services/fittings#book"). */
export const sitePathSchema = z
  .string({ error: 'Enter an address on this site, such as /help/returns.' })
  .trim()
  .refine((value) => linkKind(value) === 'site', 'Enter an address on this site, such as /help/returns.')

/** A web address part: lower-case letters, digits and hyphens ("winter-city-break"). */
export const ADDRESS_PART = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export function addressPart(what = 'the address') {
  return z
    .string({ error: `Enter ${what}.` })
    .trim()
    .min(2, `Enter ${what}.`)
    .max(80, `Keep ${what} to 80 characters.`)
    .regex(ADDRESS_PART, `Write ${what} in lower-case letters, numbers and hyphens, for example winter-city-break.`)
}

/** An ISO calendar date ("2026-10-26"). */
export const isoDateSchema = z
  .string({ error: 'Enter the date.' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date as a day, month and year.')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Enter a real date.')

/**
 * Where a photograph can be: this site's own files (a built-in photograph, "/images/editorial/…", or
 * one uploaded to the library on the local disk, "/uploads/site/…") or Vercel Blob, where the library
 * keeps uploads on Vercel (src/server/storage). The same hosts as next.config.ts's
 * `images.remotePatterns` and the Content-Security-Policy's img-src: a photograph anywhere else
 * could not be shown. Adding another storage means adding its host here too.
 */
export function isPhotoAddress(value: string): boolean {
  if (/[\s\\]/.test(value) || value.includes('..')) return false
  return /^\/(images|uploads)\/[^/]\S*$/.test(value) || /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/\S+$/i.test(value)
}

/**
 * A photograph: a built-in one (a key of src/data/images.json, "/images/editorial/…") or one
 * uploaded to the library (its URL, "/uploads/site/…" or the storage's https address).
 */
export const photoSrcSchema = z
  .string({ error: 'Choose a photograph.' })
  .trim()
  .min(1, 'Choose a photograph.')
  .max(500, 'Choose a photograph from the library.')
  .refine(isPhotoAddress, 'Choose a photograph from the library.')

/** What the photograph shows, for customers who cannot see it (as product photographs). */
export const altSchema = z
  .string({ error: 'Describe what the photograph shows.' })
  .trim()
  .superRefine((value, ctx) => {
    const problem = altProblem(value)
    if (problem) ctx.addIssue({ code: 'custom', message: problem })
  })

/** The same rules as a product photograph's description (src/lib/admin-products.ts altTextProblem). */
export function altProblem(alt: string): string | null {
  const text = alt.trim()
  if (!text) return 'Describe what the photograph shows, for example: A tailor threads a needle at a work table.'
  if (/\.(jpe?g|png|webp|gif|heic)$/i.test(text) || /^(img|dsc|pxl|photo|image)[\s_-]*\d+/i.test(text)) return 'Describe what the photograph shows rather than its file name.'
  if (/^(an? )?(image|photo|photograph|picture)( of)?\.?$/i.test(text)) return 'Say what is in the photograph: who or what, the colour and the view.'
  if (text.length < 15) return 'Describe the photograph in a little more detail: who or what, the colour and the view.'
  if (text.length > 300) return 'Keep the description to 300 characters.'
  return null
}

/** CSS object-position for a crop ("50% 60%"). */
export const cropSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}% \d{1,3}%$/, 'Choose where the photograph is cropped.')
  .optional()

/** A catalogue product's address ("the-ink-coat"); the office checks it exists. */
export const productSlugSchema = z.string({ error: 'Choose a product.' }).trim().regex(ADDRESS_PART, 'Choose a product from the list.')

/** A colour in the dye book: #rrggbb. */
export const hexSchema = z
  .string({ error: 'Enter the colour as # and six letters or numbers, for example #1a2238.' })
  .trim()
  .regex(/^#[0-9a-f]{6}$/i, 'Enter the colour as # and six letters or numbers, for example #1a2238.')
  .transform((value) => value.toLowerCase())
