import 'server-only'

import { and, avg, count, desc, eq, isNotNull, lt, or, sql } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { customersAddress } from '@/lib/given-name'
import { FITS, type Fit } from '@/lib/review-words'
import { fitSummary, rejectionReason, reviewerName, reviewSchema, REVIEWS_FIRST, REVIEWS_MORE, type ReviewInput, type ReviewStatus } from '@/lib/reviews'
import { isOrderNumber } from '@/lib/ids'
import { expireTags } from './admin/shop-cache'
import { db, type Tx } from './db/client'
import { orderLines, orders, products, reviews } from './db/schema'
import { getProduct } from './catalog'
import { takeRate, waitPhrase } from './rate-limit'
import { getSignedInUser } from './session'
import { getSettings } from './site'

/*
 * Customer reviews (STITCHFORD.md §7). Only a customer who bought a product and had it delivered may
 * review it, once, from their order in the account; what they write is published by staff in the
 * office (src/server/admin/reviews.ts), and a change goes back to staff. The product's average and
 * count are stored with it (`recountReviews`), so cards and listings read them without the reviews.
 */

/** The reviews on the shop. Publishing expires the 'catalog' tag too: cards show the average. */
export const REVIEWS_TAG = 'reviews'

/* ───────────────────────── On the shop ───────────────────────── */

export interface ReviewView {
  id: number
  rating: number
  title: string | null
  body: string
  fit: Fit | null
  sizeLabel: string
  colourName: string
  /** "Meera I." */
  name: string
  city: string
  writtenAt: Date
}

export interface ReviewPage {
  /** Newest first. */
  reviews: ReviewView[]
  /** Whether there are older ones. */
  more: boolean
}

export interface ProductReviews extends ReviewPage {
  /** "Most customers say it is true to size."; null while too few have said, or they differ. */
  fit: string | null
}

const VIEW = {
  id: reviews.id,
  rating: reviews.rating,
  title: reviews.title,
  body: reviews.body,
  fit: reviews.fit,
  sizeLabel: reviews.sizeLabel,
  colourName: reviews.colourName,
  name: reviews.name,
  city: reviews.city,
  writtenAt: reviews.writtenAt,
}

/** `limit` published reviews, newest first, older than `after`. */
async function publishedReviews(productId: number, limit: number, after: { writtenAt: Date; id: number } | null): Promise<ReviewPage> {
  const rows = await db
    .select(VIEW)
    .from(reviews)
    .where(
      and(
        eq(reviews.productId, productId),
        eq(reviews.status, 'published'),
        after ? or(lt(reviews.writtenAt, after.writtenAt), and(eq(reviews.writtenAt, after.writtenAt), lt(reviews.id, after.id))) : undefined,
      ),
    )
    .orderBy(desc(reviews.writtenAt), desc(reviews.id))
    .limit(limit + 1)
  return { reviews: rows.slice(0, limit), more: rows.length > limit }
}

/** What a product's page opens with: its newest reviews and what customers say of the fit. The average and count are the product's own. */
export async function getProductReviews(productId: number): Promise<ProductReviews> {
  'use cache'
  cacheLife('days')
  cacheTag('catalog', REVIEWS_TAG)
  const [page, fits] = await Promise.all([
    publishedReviews(productId, REVIEWS_FIRST, null),
    db
      .select({ fit: reviews.fit, n: count() })
      .from(reviews)
      .where(and(eq(reviews.productId, productId), eq(reviews.status, 'published')))
      .groupBy(reviews.fit),
  ])
  const counts = Object.fromEntries(FITS.map((fit) => [fit, fits.find((row) => row.fit === fit)?.n ?? 0])) as Record<Fit, number>
  return { ...page, fit: fitSummary(counts) }
}

/** The reviews of a product on the shop that come after one already shown. */
export async function moreReviews(slug: string, afterId: number): Promise<ReviewPage> {
  const product = await getProduct(slug)
  // None while the shop does not show reviews (src/server/catalog.ts).
  if (!product?.reviewCount) return { reviews: [], more: false }
  const [after] = await db
    .select({ id: reviews.id, writtenAt: reviews.writtenAt })
    .from(reviews)
    .where(and(eq(reviews.id, afterId), eq(reviews.productId, product.id)))
  return after ? publishedReviews(product.id, REVIEWS_MORE, after) : { reviews: [], more: false }
}

/** Whether the shop shows ratings and reviews, and asks for them (Settings, Policies). */
export async function reviewsOffered(): Promise<boolean> {
  return (await getSettings()).policies.reviewsOn
}

/* ───────────────────────── From the account ───────────────────────── */

/** What became of the customer's review of a product. */
export interface OwnReview {
  status: ReviewStatus
  /** Why it was not published, for the customer; null unless it was not. */
  told: string | null
}

/** A product in the shop, or one the customer has already reviewed (in a query that joins their review). */
const reviewable = or(eq(products.status, 'active'), isNotNull(reviews.id))

const own = (row: { status: ReviewStatus; rejection: string | null }): OwnReview => ({ status: row.status, told: rejectionReason(row.rejection)?.told ?? null })

export interface ReviewableLine {
  orderLineId: number
  name: string
  /** The customer's review of the product, wherever they bought it; null before they write one. */
  review: OwnReview | null
}

/**
 * The items of a customer's delivered order they can review, one line for each product, with what
 * became of a review they wrote. A product no longer in the shop is left out, unless they have
 * reviewed it: their review can be changed or removed at any time, as the terms promise. None while
 * the shop does not show reviews (Settings, Policies).
 */
export async function reviewableLines(userId: string, orderNumber: string): Promise<ReviewableLine[]> {
  if (!(await reviewsOffered())) return []
  const rows = await db
    .select({ orderLineId: orderLines.id, productId: products.id, name: orderLines.name, status: reviews.status, rejection: reviews.rejection })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .innerJoin(products, eq(products.id, orderLines.productId))
    .leftJoin(reviews, and(eq(reviews.productId, products.id), eq(reviews.userId, userId)))
    .where(and(eq(orders.number, orderNumber), eq(orders.userId, userId), eq(orders.status, 'delivered'), reviewable))
    .orderBy(orderLines.id)
  const seen = new Set<number>()
  return rows
    .filter((row) => !seen.has(row.productId) && seen.add(row.productId))
    .map((row) => ({ orderLineId: row.orderLineId, name: row.name, review: row.status ? own({ status: row.status, rejection: row.rejection }) : null }))
}

export interface ReviewForm {
  orderNumber: string
  orderLineId: number
  productId: number
  productSlug: string
  name: string
  fabricLine: string
  colourName: string
  sizeLabel: string
  /** Whether it comes in sizes, so its fit is worth asking. */
  sized: boolean
  image: { src: string; alt: string }
  /** How it will be signed: "Meera I.", "Bengaluru". */
  signed: string
  city: string
  existing: (Pick<ReviewInput, 'rating' | 'body' | 'fit'> & { title: string } & OwnReview) | null
}

/** A delivered line of the signed-in customer's, with any review they wrote of that product; null when there is none to review. */
export async function getReviewForm(orderNumber: string, orderLineId: number): Promise<ReviewForm | null> {
  const user = await getSignedInUser()
  if (!user || !isOrderNumber(orderNumber) || !Number.isInteger(orderLineId) || orderLineId <= 0 || orderLineId > 2_147_483_647) return null
  const [row] = await db
    .select({ line: orderLines, order: orders, productId: products.id, sizeSystem: products.sizeSystem, review: reviews })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .innerJoin(products, eq(products.id, orderLines.productId))
    .leftJoin(reviews, and(eq(reviews.productId, products.id), eq(reviews.userId, user.id)))
    .where(and(eq(orderLines.id, orderLineId), eq(orders.number, orderNumber), eq(orders.userId, user.id), eq(orders.status, 'delivered'), reviewable))
  if (!row) return null
  const { line, order, review } = row
  return {
    orderNumber: order.number,
    orderLineId: line.id,
    productId: row.productId,
    productSlug: line.productSlug,
    name: line.name,
    fabricLine: line.fabricLine,
    colourName: line.colourName,
    sizeLabel: line.sizeLabel,
    sized: row.sizeSystem !== 'one-size',
    image: { src: line.imageSrc, alt: line.imageAlt },
    signed: reviewerName(user.name || customersAddress(order).fullName),
    city: customersAddress(order).city,
    existing: review ? { rating: review.rating, title: review.title ?? '', body: review.body, fit: review.fit, ...own(review) } : null,
  }
}

export type ReviewResult = { ok: true; message: string } | { ok: false; message: string; fieldErrors?: Partial<Record<keyof ReviewInput, string>> }

const THANKS = 'Thank you for your review. We will publish it once it has been checked.'
/** Sent again as it was, once staff have decided: there is nothing new to read. */
const UNCHANGED = {
  published: 'Your review is published, and you have not changed it. Please change it before submitting it again.',
  rejected: 'Your review was not published, and you have not changed it. Please change it before submitting it again.',
}
const DAY = 86_400

/** Saves the signed-in customer's review of an item delivered to them, and sends it to staff to check. */
export async function submitReview(orderNumber: unknown, orderLineId: unknown, raw: unknown, now = new Date()): Promise<ReviewResult> {
  const user = await getSignedInUser()
  if (!user) return { ok: false, message: 'Please sign in to write a review.' }
  if (!(await reviewsOffered())) return { ok: false, message: 'Reviews are currently unavailable.' }
  const form = await getReviewForm(typeof orderNumber === 'string' ? orderNumber : '', Number(orderLineId))
  if (!form) return { ok: false, message: 'This item can no longer be reviewed.' }
  const parsed = reviewSchema.safeParse(raw)
  if (!parsed.success) {
    const fieldErrors: Partial<Record<keyof ReviewInput, string>> = {}
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as keyof ReviewInput | undefined
      if (field) fieldErrors[field] ??= issue.message
    }
    return { ok: false, message: Object.values(fieldErrors)[0] ?? 'Please check your review and try again.', fieldErrors }
  }
  const allowed = await takeRate([{ bucket: 'review:customer', key: user.id, max: 20, windowSeconds: DAY }], now)
  if (!allowed.ok) return { ok: false, message: `Too many attempts. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }

  const { rating, title, body, fit } = parsed.data
  const words = { rating, title: title || null, body, fit: form.sized ? fit : null }
  const facts = { name: form.signed, city: form.city, sizeLabel: form.sizeLabel, colourName: form.colourName, orderLineId: form.orderLineId }
  const saved = await db.transaction(async (tx): Promise<'waiting' | 'unpublished' | keyof typeof UNCHANGED> => {
    const [before] = await tx
      .select()
      .from(reviews)
      .where(and(eq(reviews.productId, form.productId), eq(reviews.userId, user.id)))
      .for('update')
    if (!before) {
      // Sent twice at the same moment (a double click): the second finds the first and adds nothing.
      await tx.insert(reviews).values({ productId: form.productId, userId: user.id, ...words, ...facts, writtenAt: now }).onConflictDoNothing()
      return 'waiting'
    }
    // Sent again with nothing changed: it keeps its place, and the customer reads which that is.
    if ((Object.keys(words) as (keyof typeof words)[]).every((key) => before[key] === words[key])) return before.status === 'pending' ? 'waiting' : before.status
    await tx
      .update(reviews)
      .set({ ...words, ...facts, status: 'pending', rejection: null, decidedAt: null, decidedBy: null, writtenAt: now, version: before.version + 1 })
      .where(eq(reviews.id, before.id))
    if (before.status === 'published') await recountReviews(tx, form.productId)
    return before.status === 'published' ? 'unpublished' : 'waiting'
  })
  if (saved === 'published' || saved === 'rejected') return { ok: false, message: UNCHANGED[saved] }
  // A published review that was changed leaves the shop until staff have read it again.
  if (saved === 'unpublished') expireReviews()
  return { ok: true, message: THANKS }
}

/** Takes away the signed-in customer's review of an item delivered to them: the words are theirs. */
export async function removeOwnReview(orderNumber: unknown, orderLineId: unknown): Promise<ReviewResult> {
  const user = await getSignedInUser()
  if (!user) return { ok: false, message: 'Please sign in to change your review.' }
  const form = await getReviewForm(typeof orderNumber === 'string' ? orderNumber : '', Number(orderLineId))
  if (!form) return { ok: false, message: 'We could not find this review.' }
  const published = await db.transaction(async (tx) => {
    const [gone] = await tx
      .delete(reviews)
      .where(and(eq(reviews.productId, form.productId), eq(reviews.userId, user.id)))
      .returning({ status: reviews.status })
    if (gone?.status !== 'published') return false
    await recountReviews(tx, form.productId)
    return true
  })
  if (published) expireReviews()
  return { ok: true, message: 'It will not be shown on our website.' }
}

/* ───────────────────────── The product's average ───────────────────────── */

/**
 * Works out a product's average and count again from its published reviews, in the transaction that
 * changed one. Two changes at once wait for each other on the product's row, so neither is lost.
 * Call it wherever a published review appears, changes or goes.
 */
export async function recountReviews(tx: Tx, productId: number): Promise<void> {
  await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for('update')
  const [row] = await tx
    .select({ average: avg(reviews.rating), n: count() })
    .from(reviews)
    .where(and(eq(reviews.productId, productId), eq(reviews.status, 'published')))
  await tx
    .update(products)
    // Staff who have the product open have not had it changed under them: its own words are as they were.
    .set({ rating: row?.average ? Math.round(Number(row.average) * 10) : null, reviewCount: row?.n ?? 0, updatedAt: sql`${products.updatedAt}` })
    .where(eq(products.id, productId))
}

/** Every page with a review or an average on it is drawn again. */
export function expireReviews(): void {
  expireTags([REVIEWS_TAG, 'catalog'])
}
