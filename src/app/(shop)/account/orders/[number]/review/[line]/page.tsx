import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { isOrderNumber } from '@/lib/ids'
import { pageMetadata } from '@/lib/metadata'
import { getReviewForm, reviewsOffered } from '@/server/reviews'
import { getSettings } from '@/server/site'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { Skeleton } from '@/ui/Skeleton'
import { requireAccount } from '../../../../shared'
import { ReviewEditor } from './ReviewEditor'
import styles from './review.module.css'

type Params = Promise<{ number: string; line: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number, line } = await params
  const { store } = await getSettings()
  return pageMetadata({
    store,
    title: 'Write a review',
    description: 'Review an item from your order: its fabric, its fit and its finish.',
    path: isOrderNumber(number) && /^\d{1,10}$/.test(line) ? `/account/orders/${number}/review/${line}` : '/account',
    noIndex: true,
  })
}

/**
 * Write a review (STITCHFORD.md §7): of an item delivered to the signed-in customer, from their
 * order. The same page changes a review already written, and says why one was not published. Any
 * other line answers with the 404 page.
 */
export default function ReviewPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <div className={styles.page}>
          <Skeleton lines={12} />
        </div>
      }
    >
      <Content params={params} />
    </Suspense>
  )
}

async function Content({ params }: { params: Params }) {
  const { number, line } = await params
  await requireAccount(`/account/orders/${encodeURIComponent(number)}/review/${encodeURIComponent(line)}`)
  const form = (await reviewsOffered()) && /^\d{1,10}$/.test(line) ? await getReviewForm(number, Number(line)) : null
  if (!form) notFound()
  // One name for the page whether the review is being changed or has just been sent, when the page still shows the thanks.
  const heading = form.existing ? 'Your review' : 'Write a review'
  return (
    <div className={styles.page}>
      <Breadcrumbs
        items={[
          { label: 'Orders & returns', href: '/account' },
          { label: `Order ${form.orderNumber}`, href: `/account/orders/${form.orderNumber}` },
          { label: heading },
        ]}
      />
      <h1 className={styles.title}>{heading}</h1>
      <ReviewEditor form={form} />
    </div>
  )
}
