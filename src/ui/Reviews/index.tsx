import { ratingSentence, ratingText } from '@/lib/reviews'
import type { ProductReviews } from '@/server/reviews'
import { Stars } from '@/ui/Stars'
import { ReviewList } from './ReviewList'
import styles from './Reviews.module.css'

export interface ReviewsProps {
  slug: string
  /** The product's average in tenths and its number of published reviews. */
  rating: number
  count: number
  reviews: ProductReviews
}

/**
 * Customer reviews on a product's page (STITCHFORD.md §7): the average and what customers say of
 * the fit, then the newest reviews, with older ones a button away. Drawn only when there is a
 * published review; the page's rating link leads here (#reviews).
 */
export function Reviews({ slug, rating, count, reviews }: ReviewsProps) {
  return (
    <section id="reviews" aria-labelledby="reviews-title" className={styles.section}>
      <div className={styles.head}>
        <h2 id="reviews-title" className={styles.title}>
          Customer reviews
        </h2>
        <p className={styles.average}>
          <span className="visually-hidden">{ratingSentence(rating, count)}</span>
          <span aria-hidden="true" className={`${styles.figure} num`}>
            {ratingText(rating)}
          </span>
          <span aria-hidden="true" className={styles.averageText}>
            <Stars tenths={rating} size={18} />
            <span>
              <span className="num">{count.toLocaleString('en-IN')}</span> {count === 1 ? 'review' : 'reviews'}
            </span>
          </span>
        </p>
        {reviews.fit ? <p className={styles.fit}>{reviews.fit}</p> : null}
        <p className={styles.note}>Reviews are written by customers who bought this item. We publish every review that follows our guidelines, whatever its rating.</p>
      </div>
      <ReviewList slug={slug} first={{ reviews: reviews.reviews, more: reviews.more }} />
    </section>
  )
}

/** Under a product's name and price: its stars and count, a link to the reviews below. */
export function RatingLink({ rating, count, className }: { rating: number; count: number; className?: string }) {
  return (
    <a href="#reviews" className={className ? `${styles.link} ${className}` : styles.link}>
      <span className="visually-hidden">{ratingSentence(rating, count)}</span>
      <Stars tenths={rating} />
      <span aria-hidden="true">
        <span className="num">{ratingText(rating)}</span>{' '}
        <span className={styles.linkCount}>
          (<span className="num">{count.toLocaleString('en-IN')}</span>)
        </span>
      </span>
    </a>
  )
}
