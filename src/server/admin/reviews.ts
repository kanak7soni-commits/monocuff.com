import 'server-only'

import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm'
import { likePattern } from '@/lib/admin-orders'
import { pageWindow, type SortState } from '@/lib/admin-query'
import { refused, type AdminFailure } from '@/lib/admin-result'
import type { Fit } from '@/lib/review-words'
import { sentenceCase } from '@/lib/return-terms'
import { rejectionReason, type RejectionReason, type ReviewStatus } from '@/lib/reviews'
import { GONE_MESSAGE, whenPhrase } from '@/lib/site/versions'
import { db, type Tx } from '../db/client'
import { orderLines, orders, products, reviews, staff, users } from '../db/schema'
import { expireReviews, recountReviews } from '../reviews'
import { listActions, recordAction, type AuditEntry } from './audit'
import { can } from './permissions'
import { refusalFor } from './session'
import type { Actor, SiteResult } from './site/engine'

/*
 * Catalogue, Reviews (STITCHFORD.md §7): what customers wrote about the items they bought, waiting
 * to be read. Managers and owners publish a review or say why it is not published
 * (reviews.moderate); everyone in the office reads them. Nobody in the office can change a
 * customer's words, and a low rating is never a reason not to publish (E-Commerce Rules 2020).
 *
 * A decision is made on the review as it was read (`ReadAs`): when the customer changes it meanwhile,
 * or a colleague decides on it, it is refused and the latest version can be opened. Each decision writes an audit entry (entity `review`),
 * recounts the product's average and expires the pages that show it.
 */

export const REVIEW_PAGE_SIZE = 50
export const REVIEW_SORTS = ['written', 'rating'] as const
export type ReviewSort = (typeof REVIEW_SORTS)[number]

export interface ReviewFilter {
  /** A product, the customer, an order number or words in the review. */
  q?: string
  status?: ReviewStatus
  rating?: number
  sort?: SortState<ReviewSort>
  page?: number
  pageSize?: number
}

export interface ReviewRow {
  id: number
  status: ReviewStatus
  rating: number
  title: string | null
  body: string
  name: string
  city: string
  productName: string
  productSlug: string
  orderNumber: string
  writtenAt: Date
}

function conditions(filter: ReviewFilter): SQL | undefined {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    const like = likePattern(q)
    where.push(or(ilike(products.name, like), ilike(users.name, like), ilike(orders.number, like), ilike(reviews.title, like), ilike(reviews.body, like))!)
  }
  if (filter.status) where.push(eq(reviews.status, filter.status))
  if (filter.rating) where.push(eq(reviews.rating, filter.rating))
  return where.length ? and(...where) : undefined
}

/** Every review with what it is about; `conditions` may search any of the tables. */
const joined = () =>
  db
    .select({
      id: reviews.id,
      status: reviews.status,
      rating: reviews.rating,
      title: reviews.title,
      body: reviews.body,
      name: reviews.name,
      city: reviews.city,
      productName: products.name,
      productSlug: products.slug,
      orderNumber: orders.number,
      writtenAt: reviews.writtenAt,
    })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .innerJoin(orderLines, eq(orderLines.id, reviews.orderLineId))
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .innerJoin(users, eq(users.id, reviews.userId))

/** One page of reviews, those waiting first and then the newest, and how many match. */
export async function listReviews(filter: ReviewFilter = {}): Promise<{ rows: ReviewRow[]; total: number }> {
  const where = conditions(filter)
  const { offset, limit } = pageWindow(filter.page ?? 1, filter.pageSize ?? REVIEW_PAGE_SIZE)
  const direction = filter.sort?.dir === 'asc' ? asc : desc
  const order = filter.sort
    ? [direction(filter.sort.key === 'rating' ? reviews.rating : reviews.writtenAt), desc(reviews.id)]
    : [desc(sql`(${reviews.status} = 'pending')`), desc(reviews.writtenAt), desc(reviews.id)]
  const [rows, [counted]] = await Promise.all([
    joined().where(where).orderBy(...order).offset(offset).limit(limit),
    db.select({ total: count() }).from(joined().where(where).as('matching')),
  ])
  return { rows, total: counted?.total ?? 0 }
}

/** How many reviews wait to be read (the section's queue, and the overview's). */
export async function reviewsWaiting(): Promise<number> {
  const [row] = await db.select({ n: count() }).from(reviews).where(eq(reviews.status, 'pending'))
  return row?.n ?? 0
}

export interface ReviewDetail extends ReviewRow {
  version: number
  fit: Fit | null
  sizeLabel: string
  colourName: string
  rejection: RejectionReason | null
  decided: { at: Date; by: string | null } | null
  customer: { id: string; name: string | null }
  /** Whether customers can see the product now: a published review shows only on its page. */
  productActive: boolean
  history: AuditEntry[]
}

export async function getReviewDetail(id: number): Promise<ReviewDetail | null> {
  const [[row], history] = await Promise.all([
    db
      .select({
        review: reviews,
        productName: products.name,
        productSlug: products.slug,
        productStatus: products.status,
        orderNumber: orders.number,
        customer: { id: users.id, name: users.name },
        decidedBy: staff.name,
      })
      .from(reviews)
      .innerJoin(products, eq(products.id, reviews.productId))
      .innerJoin(orderLines, eq(orderLines.id, reviews.orderLineId))
      .innerJoin(orders, eq(orders.id, orderLines.orderId))
      .innerJoin(users, eq(users.id, reviews.userId))
      .leftJoin(staff, eq(staff.id, reviews.decidedBy))
      .where(eq(reviews.id, id)),
    listActions({ entity: 'review', entityId: String(id) }, { limit: 30 }),
  ])
  if (!row) return null
  const { review } = row
  return {
    id: review.id,
    status: review.status,
    rating: review.rating,
    title: review.title,
    body: review.body,
    name: review.name,
    city: review.city,
    fit: review.fit,
    sizeLabel: review.sizeLabel,
    colourName: review.colourName,
    writtenAt: review.writtenAt,
    version: review.version,
    rejection: review.rejection,
    decided: review.decidedAt ? { at: review.decidedAt, by: row.decidedBy } : null,
    productName: row.productName,
    productSlug: row.productSlug,
    productActive: row.productStatus === 'active',
    orderNumber: row.orderNumber,
    customer: row.customer,
    history,
  }
}

/* ───────────────────────── Decisions ───────────────────────── */

function permitted(actor: Actor): AdminFailure | null {
  return can(actor.role, 'reviews.moderate') ? null : refused(refusalFor('reviews.moderate'))
}

const CHANGED = 'The customer has changed this review since you opened it. Open the latest version to read it again.'

/** The review as the page showed it: the version of its words, and whether it was waiting, published or refused. */
export interface ReadAs {
  version: number
  status: ReviewStatus
}

/** The refusal for a page opened before a colleague's decision, or one's own in another tab: "At 2:05 pm, Arjun Shah chose not to publish this review. …" */
async function decidedSince(tx: Tx, row: Row, actor: Actor): Promise<SiteResult> {
  const [by] = row.decidedBy ? await tx.select({ name: staff.name }).from(staff).where(eq(staff.id, row.decidedBy)) : []
  const [did, see] = row.status === 'published' ? ['published this review', 'it'] : ['chose not to publish this review', 'the reason']
  return { ok: false, conflict: true, message: `${sentenceCase(whenPhrase(row.decidedAt ?? row.writtenAt))}, ${row.decidedBy === actor.id ? 'you' : (by?.name ?? 'another member of staff')} ${did}. Open the latest version to see ${see}.` }
}

type Row = typeof reviews.$inferSelect

/** Decides on the version that was read, in one transaction with the audit entry and the product's new average. */
async function decide(actor: Actor, id: number, read: ReadAs, next: { status: ReviewStatus; rejection: RejectionReason | null }, record: (tx: Tx, row: Row, product: string) => Promise<void>, done: string): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult & { shown?: boolean }> => {
    const [row] = await tx.select().from(reviews).where(eq(reviews.id, id)).for('update')
    if (!row) return refused(GONE_MESSAGE)
    if (row.version !== read.version) return { ok: false, conflict: true, message: CHANGED }
    if (row.status === next.status && row.rejection === next.rejection) return { ok: true, version: row.version, message: 'No changes to save.' }
    if (row.status !== read.status) return decidedSince(tx, row, actor)
    // The decision is not the customer's change, so the version they wrote stays as it is.
    await tx.update(reviews).set({ ...next, decidedAt: new Date(), decidedBy: actor.id }).where(eq(reviews.id, id))
    const [product] = await tx.select({ name: products.name }).from(products).where(eq(products.id, row.productId))
    await record(tx, row, product?.name ?? '')
    const shown = row.status === 'published' || next.status === 'published'
    if (shown) await recountReviews(tx, row.productId)
    return { ok: true, version: row.version, message: done, shown }
  })
  if (!result.ok) return result
  if (result.shown) expireReviews()
  return { ok: true, version: result.version, message: result.message }
}

/** Publishes a review as it was read: it shows on the product's page and counts in its average at once. */
export function publishReview(actor: Actor, id: number, read: ReadAs): Promise<SiteResult> {
  return decide(
    actor,
    id,
    read,
    { status: 'published', rejection: null },
    (tx, row, product) => recordAction(tx, actor, 'review.published', 'review', id, { name: product, rating: row.rating }),
    'Review published.',
  )
}

/** Does not publish a review, or takes a published one off the shop, for a reason its writer is told. */
export async function rejectReview(actor: Actor, id: number, read: ReadAs, reason: unknown): Promise<SiteResult> {
  const chosen = rejectionReason(reason)
  if (!chosen) return { ok: false, message: 'Choose a reason.', fieldErrors: { reason: 'Choose a reason.' } }
  return decide(
    actor,
    id,
    read,
    { status: 'rejected', rejection: chosen.value },
    (tx, row, product) => recordAction(tx, actor, 'review.rejected', 'review', id, { name: product, rating: row.rating, reason: chosen.label, from: row.status }),
    'Review not published. The customer can see the reason in their account.',
  )
}
