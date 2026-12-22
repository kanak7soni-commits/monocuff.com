/**
 * Customer reviews (STITCHFORD.md §7): what a review holds and what is asked of it, the average and
 * the fit in words, how a reviewer is named, and why a review may not be published. Pure: used by
 * the shop, the account, the office and their tests. Who may review what is src/server/reviews.ts.
 */

import { z } from 'zod'

/** From best to worst, as the form offers them. */
export const RATINGS = [5, 4, 3, 2, 1] as const
export type Rating = (typeof RATINGS)[number]

export const RATING_WORDS: Record<Rating, string> = { 5: 'Excellent', 4: 'Good', 3: 'Average', 2: 'Poor', 1: 'Very poor' }

export const FITS = ['small', 'true', 'large'] as const
export type Fit = (typeof FITS)[number]

export const FIT_LABELS: Record<Fit, string> = { small: 'Runs small', true: 'True to size', large: 'Runs large' }

export const REVIEW_STATUSES = ['pending', 'published', 'rejected'] as const
export type ReviewStatus = (typeof REVIEW_STATUSES)[number]

export const TITLE_MAX = 80
export const BODY_MIN = 20
export const BODY_MAX = 1_500

/** How many reviews a product page opens with, and how many more it shows at a time. */
export const REVIEWS_FIRST = 5
export const REVIEWS_MORE = 10

/**
 * Why staff did not publish a review, and what its writer is told. Only what breaks the guidelines:
 * a low rating or an unfavourable view is never a reason (E-Commerce Rules 2020; IS 19000:2022).
 */
export const REJECTION_REASONS = [
  { value: 'personal', label: 'Contains personal information', told: 'It contains personal information, such as a telephone number or an address.' },
  { value: 'language', label: 'Contains offensive language', told: 'It contains language that we do not publish.' },
  { value: 'unrelated', label: 'Is not about the product', told: 'It is not about the product. For questions about an order or its delivery, please contact customer care.' },
  { value: 'advertising', label: 'Contains advertising or links', told: 'It contains advertising or links.' },
  { value: 'request', label: 'The customer asked for its removal', told: 'We removed it at your request.' },
] as const
export type RejectionReason = (typeof REJECTION_REASONS)[number]['value']

export function rejectionReason(value: unknown): (typeof REJECTION_REASONS)[number] | null {
  return REJECTION_REASONS.find((reason) => reason.value === value) ?? null
}

/* ───────────────────────── What a customer writes ───────────────────────── */

/** One line: no line breaks, single spaces. */
const line = (value: string) => value.replace(/\s+/g, ' ').trim()

/** Paragraphs as typed: spaces tidied, no more than one blank line together. */
const paragraphs = (value: string) =>
  value
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/** Characters that draw nothing or turn the text round: never part of a review. */
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g

const typed = z.string().max(20_000).transform((value) => value.replace(HIDDEN, ''))

export const reviewSchema = z.object({
  rating: z.coerce.number({ error: 'Please choose a rating.' }).int('Please choose a rating.').min(1, 'Please choose a rating.').max(5, 'Please choose a rating.'),
  title: typed.transform(line).pipe(z.string().max(TITLE_MAX, `Please keep the title to ${TITLE_MAX} characters.`)).default(''),
  body: typed
    .transform(paragraphs)
    .pipe(z.string().min(BODY_MIN, `Please write at least ${BODY_MIN} characters.`).max(BODY_MAX, `Please keep your review to ${BODY_MAX.toLocaleString('en-IN')} characters.`)),
  /** Asked only of an item sold in sizes; left out when the customer did not say. */
  fit: z.enum(FITS).nullable().default(null),
})
export type ReviewInput = z.output<typeof reviewSchema>

/* ───────────────────────── What the shop shows ───────────────────────── */

/** An average as stored, in tenths ("46" is 4.6 out of 5); null without reviews. */
export function averageTenths(ratings: readonly number[]): number | null {
  if (!ratings.length) return null
  return Math.round((ratings.reduce((sum, rating) => sum + rating, 0) * 10) / ratings.length)
}

/** "4.6" */
export function ratingText(tenths: number): string {
  return (tenths / 10).toFixed(1)
}

/** "Rated 4.6 out of 5 from 12 reviews": what a screen reader hears for the stars and the figures. */
export function ratingSentence(tenths: number, count: number): string {
  return `Rated ${ratingText(tenths)} out of 5 from ${count.toLocaleString('en-IN')} ${count === 1 ? 'review' : 'reviews'}`
}

/** At least this many customers must have said how it fits before the page says so for them. */
const FIT_VOICES = 3

/** What the customers who said how it fits agree on: "Most customers say it is true to size."; null while too few have, or they differ. */
export function fitSummary(counts: Record<Fit, number>): string | null {
  const voices = FITS.reduce((sum, fit) => sum + counts[fit], 0)
  if (voices < FIT_VOICES) return null
  const agreed = FITS.find((fit) => counts[fit] * 2 > voices)
  if (!agreed) return null
  const who = counts[agreed] === voices ? 'Customers' : 'Most customers'
  if (agreed === 'true') return `${who} say it is true to size.`
  return `${who} say it runs ${agreed}. Please consider a size ${agreed === 'small' ? 'up' : 'down'}.`
}

const HONORIFICS = /^(mr|mrs|ms|miss|dr|prof|shri|sri|smt|kum)\.?$/i

/** How a review is signed: a first name and an initial, "Meera I."; never the whole name. */
export function reviewerName(fullName: string): string {
  const words = line(fullName).split(' ').filter(Boolean)
  while (words.length > 1 && HONORIFICS.test(words[0]!)) words.shift()
  const [first, ...rest] = words
  if (!first) return 'Customer'
  const last = rest.at(-1)
  const initial = last ? [...last.replace(/[^\p{L}\p{M}]/gu, '')][0] : undefined
  return initial ? `${first} ${initial.toUpperCase()}.` : first
}
