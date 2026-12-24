import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { publishReviewAction } from '@/app/actions/admin/reviews'
import { nameAndCity } from '@/lib/address'
import { rowIdIn } from '@/lib/ids'
import { FIT_LABELS, RATING_WORDS, type Rating } from '@/lib/review-words'
import { rejectionReason } from '@/lib/reviews'
import { can } from '@/server/admin/permissions'
import { getReviewDetail, type ReviewDetail } from '@/server/admin/reviews'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { ActionButton } from '@/ui/admin/ActionButton'
import { KeyValue } from '@/ui/admin/KeyValue'
import { Stamp } from '@/ui/admin/Stamp'
import { Timeline } from '@/ui/admin/Timeline'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Skeleton } from '@/ui/Skeleton'
import { Stars } from '@/ui/Stars'
import { Typeset } from '@/ui/Typeset'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import styles from '../../_catalogue/catalogue.module.css'
import own from '../reviews.module.css'
import { ReviewStateChip } from '../ReviewState'
import { RejectReview } from './RejectReview'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return titleOf('review', (await params).id, 'Review', (name) => `Review of ${inSentence(name)}`)
}

/**
 * /admin/reviews/<id>: one review as its customer wrote it, what they bought, and the decision:
 * publish it, or say why it is not published. Nobody in the office can change the words.
 */
export default function ReviewScreen({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Screen params={params} />
    </Suspense>
  )
}

/** Where it stands, in a sentence under the title. */
function standing(review: ReviewDetail): string {
  switch (review.status) {
    case 'pending':
      return 'This review is waiting to be checked. Customers cannot see it yet.'
    case 'published':
      return review.productActive ? 'This review is on the product’s page and counts towards its rating.' : 'This review is published, but its product is not visible in the shop.'
    case 'rejected':
      return `This review is not published. Reason: ${(rejectionReason(review.rejection)?.label ?? 'not given').toLowerCase()}. The customer can see this in their account.`
  }
}

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const staff = await requireStaff('reviews.view', `/admin/reviews/${encodeURIComponent(raw)}`)
  const id = rowIdIn(raw)
  if (id === null) notFound()
  const review = await getReviewDetail(id)
  if (!review) notFound()
  const now = new Date()
  const hidden = { id: String(review.id), version: String(review.version), status: review.status }

  return (
    <>
      <SiteScreenHeader
        section="reviews"
        title={<Typeset text={review.productName} />}
        trail={[{ label: 'Reviews', href: '/admin/reviews' }, { label: `Review by ${review.name}` }]}
        status={<ReviewStateChip status={review.status} />}
        shopHref={review.status === 'published' && review.productActive ? `/products/${review.productSlug}#reviews` : null}
        noLastChange
      />
      <p className={`${styles.note} ${own.standing}`}>{standing(review)}</p>
      <div className={own.layout}>
        <div className={styles.fields}>
          <section aria-label="Review" className={own.words}>
            <p className={own.rating}>
              <span className="visually-hidden">
                {review.rating} out of 5, {RATING_WORDS[review.rating as Rating]}
              </span>
              <Stars tenths={review.rating * 10} size={18} />
            </p>
            {review.title ? (
              <h2 className={own.title}>
                <Typeset text={review.title} />
              </h2>
            ) : null}
            <p className={own.body}>
              <Typeset text={review.body} />
            </p>
          </section>
          {can(staff.role, 'reviews.moderate') ? (
            <div className={own.decide}>
              {review.status === 'published' ? null : <ActionButton label="Publish review" pendingLabel="Publishing" action={publishReviewAction} hidden={hidden} />}
              {review.status === 'rejected' ? null : <RejectReview hidden={hidden} published={review.status === 'published'} />}
            </div>
          ) : (
            <p className={styles.note}>You can view this review. Only managers and owners can publish it.</p>
          )}
        </div>
        <KeyValue
          items={[
            { label: 'Signed', value: nameAndCity(review.name, review.city) },
            { label: 'Customer', value: <Link href={`/admin/customers/${review.customer.id}`}>{review.customer.name ?? 'No name given'}</Link> },
            {
              label: 'Order',
              value: (
                <Link href={`/admin/orders/${review.orderNumber}`}>
                  <span className="num">{review.orderNumber}</span>
                </Link>
              ),
            },
            { label: 'Product', value: <Link href={`/admin/products/${review.productSlug}`}>{review.productName}</Link>, hint: `${review.colourName}, ${review.sizeLabel}` },
            { label: 'Fit', value: review.fit ? FIT_LABELS[review.fit] : null },
            { label: 'Written', value: <Stamp at={review.writtenAt} now={now} /> },
            {
              label: 'Decision',
              value: review.decided ? (
                <>
                  <Stamp at={review.decided.at} now={now} />
                  {review.decided.by ? ` by ${review.decided.by}` : null}
                </>
              ) : null,
            },
          ]}
          empty="Not given"
        />
      </div>
      <div className={styles.history}>
        <Timeline
          heading="History"
          entries={review.history.map((entry) => ({
            id: entry.id,
            at: entry.createdAt,
            title: entry.label,
            by: entry.staff.name,
            detail: typeof entry.detail.reason === 'string' ? entry.detail.reason : undefined,
          }))}
          empty="No decisions yet."
        />
      </div>
    </>
  )
}
