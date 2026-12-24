'use client'

import { useEffect, useRef, useState } from 'react'
import { moreReviewsAction } from '@/app/actions/reviews'
import { formatFullDate } from '@/lib/dates'
import { FIT_LABELS } from '@/lib/review-words'
import { sizeAfterColour } from '@/lib/sizes'
import type { ReviewPage, ReviewView } from '@/server/reviews'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { sentFrom } from '@/ui/still-there'
import { Stars } from '@/ui/Stars'
import { Typeset } from '@/ui/Typeset'
import { useSending } from '@/ui/useSending'
import styles from './Reviews.module.css'

/** The reviews shown and "Show more reviews": each press adds older ones, and focus moves to the first of them, unless the customer has gone on. */
export function ReviewList({ slug, first }: { slug: string; first: ReviewPage }) {
  const [older, setOlder] = useState<ReviewPage | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [pending, startLoading] = useSending()
  const [focus, setFocus] = useState<number | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const there = useRef<() => boolean>(() => true)
  const shown = [...first.reviews, ...(older?.reviews ?? [])]
  const more = older ? older.more : first.more

  // A review published or withdrawn since moves the newest ones on: the older ones are asked for again.
  const newest = first.reviews.map((review) => review.id).join()
  const [listed, setListed] = useState(newest)
  if (newest !== listed) {
    setListed(newest)
    setOlder(null)
  }

  useEffect(() => {
    if (focus !== null && there.current()) list.current?.querySelector<HTMLElement>(`[data-review="${focus}"]`)?.focus()
  }, [focus])

  function showMore() {
    const last = shown.at(-1)
    if (pending || !last) return
    setFailed(null)
    there.current = sentFrom()
    startLoading(async () => {
      try {
        const next = await moreReviewsAction(slug, last.id)
        setOlder({ reviews: [...(older?.reviews ?? []), ...next.reviews], more: next.more })
        if (next.reviews[0]) setFocus(next.reviews[0].id)
      } catch (error) {
        setFailed(oldPage(error) ?? 'Something went wrong. Please try again.')
      }
    })
  }

  return (
    <div className={styles.body}>
      <ul ref={list} className={styles.list}>
        {shown.map((review) => (
          <li key={review.id}>
            <Review review={review} />
          </li>
        ))}
      </ul>
      {more ? (
        <Button variant="secondary" loading={pending} loadingLabel="Loading more reviews" onClick={showMore} className={styles.more}>
          Show more reviews
        </Button>
      ) : null}
      {failed ? (
        <p role="alert" className={styles.failed}>
          {failed}
        </p>
      ) : null}
    </div>
  )
}

function Review({ review }: { review: ReviewView }) {
  const bought = [`${review.colourName}, ${sizeAfterColour(review.sizeLabel)}`, review.fit ? FIT_LABELS[review.fit] : null].filter(Boolean)
  return (
    <article tabIndex={-1} data-review={review.id} className={styles.review}>
      <div className={styles.about}>
        <p className={styles.stars}>
          <span className="visually-hidden">Rated {review.rating} out of 5</span>
          <Stars tenths={review.rating * 10} />
        </p>
        <p className={styles.name}>{review.name}</p>
        {review.city ? <p className={`${styles.small} ${styles.city}`}>{review.city}</p> : null}
        <p className={styles.verified}>
          <Icon name="check" size={14} />
          Verified buyer
        </p>
      </div>
      <div className={styles.words}>
        {review.title ? (
          <h3 className={styles.reviewTitle}>
            <Typeset text={review.title} />
          </h3>
        ) : null}
        {review.body.split(/\n{2,}/).map((paragraph, index) => (
          <p key={index} className={styles.paragraph}>
            <Typeset text={paragraph} />
          </p>
        ))}
        <p className={styles.small}>
          <time dateTime={new Date(review.writtenAt).toISOString()}>{formatFullDate(new Date(review.writtenAt))}</time>. Bought in {bought.join('. ')}.
        </p>
      </div>
    </article>
  )
}
