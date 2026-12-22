'use server'

import { refresh } from 'next/cache'
import { moreReviews, removeOwnReview, submitReview, type ReviewPage, type ReviewResult } from '@/server/reviews'

/** The signed-in customer's review of an item from their order, sent to staff to check. */
export async function submitReviewAction(orderNumber: unknown, orderLineId: unknown, review: unknown): Promise<ReviewResult> {
  const result = await submitReview(orderNumber, orderLineId, review)
  if (result.ok) refresh()
  return result
}

/** Takes the signed-in customer's own review away, published or not. */
export async function removeReviewAction(orderNumber: unknown, orderLineId: unknown): Promise<ReviewResult> {
  const result = await removeOwnReview(orderNumber, orderLineId)
  if (result.ok) refresh()
  return result
}

/** Older reviews of a product, after the last one shown. */
export async function moreReviewsAction(slug: unknown, afterId: unknown): Promise<ReviewPage> {
  if (typeof slug !== 'string' || slug.length > 200 || typeof afterId !== 'number' || !Number.isInteger(afterId) || afterId <= 0 || afterId > 2_147_483_647) return { reviews: [], more: false }
  return moreReviews(slug, afterId)
}
