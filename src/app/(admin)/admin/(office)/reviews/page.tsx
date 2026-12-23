import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { hrefWith, oneOf, pageParam, param, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import { RATINGS, RATING_WORDS } from '@/lib/review-words'
import { REVIEW_STATUSES } from '@/lib/reviews'
import { can } from '@/server/admin/permissions'
import { listReviews, REVIEW_PAGE_SIZE, REVIEW_SORTS, reviewsWaiting, type ReviewRow } from '@/server/admin/reviews'
import { requireStaff } from '@/server/admin/session'
import { reviewsOffered } from '@/server/reviews'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { Pagination } from '@/ui/admin/Pagination'
import { QueueLinks } from '@/ui/admin/QueueLinks'
import { Stamp } from '@/ui/admin/Stamp'
import { Skeleton } from '@/ui/Skeleton'
import { Stars } from '@/ui/Stars'
import { Typeset } from '@/ui/Typeset'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import styles from '../_catalogue/catalogue.module.css'
import own from './reviews.module.css'
import { REVIEW_STATES, ReviewStateChip } from './ReviewState'

export const metadata: Metadata = { title: 'Reviews' }

const PATH = '/admin/reviews'

/**
 * /admin/reviews: what customers wrote about the items they bought, those waiting to be checked
 * first, found by product, customer, order number or words. Everyone in the office reads them;
 * managers and owners publish them.
 */
export default function ReviewsScreen({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <SiteScreenHeader section="reviews" noLastChange />
      <Suspense fallback={<Skeleton lines={10} />}>
        <ReviewsList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function ReviewsList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  const staff = await requireStaff('reviews.view', hrefWith(PATH, params, {}))
  const q = param(params, 'q')
  const status = oneOf(params, 'status', REVIEW_STATUSES)
  const rating = oneOf(params, 'rating', RATINGS.map(String))
  const sort = params.sort ? sortParam(params, REVIEW_SORTS, { key: 'written', dir: 'desc' }) : undefined
  const page = pageParam(params)
  const [{ rows, total }, waiting, offered] = await Promise.all([listReviews({ q, status, rating: rating ? Number(rating) : undefined, sort, page }), reviewsWaiting(), reviewsOffered()])
  const now = new Date()
  const active = [q, status, rating].filter(Boolean).length

  return (
    <>
      <p className={`${styles.note} ${own.standing}`}>
        {offered ? (
          'Reviews appear in the shop once you publish them.'
        ) : (
          <>
            Ratings and reviews are not shown in the shop. Everything here is kept, and appears again when you show them in <Link href="/admin/settings/policies#policies-reviews">Settings, Policies</Link>.
          </>
        )}{' '}
        Please publish every genuine review, favourable or not.
        {can(staff.role, 'reviews.moderate') ? null : ' You can view reviews. Only managers and owners can publish them.'}
      </p>
      <QueueLinks label="Reviews by status" links={[{ label: 'To check', href: hrefWith(PATH, {}, { status: 'pending' }), count: waiting, current: status === 'pending' && active === 1 }]} />
      <FiltersBar action={PATH} label="Filter reviews" keep={{ sort: sort?.key, dir: sort?.dir }} active={active}>
        <FilterSearch name="q" label="Search" hint="Product, customer, order number or words in the review" defaultValue={q} />
        <FilterSelect name="status" label="Status" options={REVIEW_STATUSES.map((value) => ({ value, label: REVIEW_STATES[value][0] }))} defaultValue={status} />
        <FilterSelect name="rating" label="Rating" options={RATINGS.map((value) => ({ value: String(value), label: `${value} out of 5, ${RATING_WORDS[value].toLowerCase()}` }))} defaultValue={rating} />
      </FiltersBar>
      <DataTable<ReviewRow>
        caption={active ? 'Reviews matching the filters' : 'Reviews'}
        rows={rows}
        rowKey={(row) => row.id}
        sort={{ state: sort ?? { key: 'written', dir: 'desc' }, path: PATH, params }}
        columns={[
          {
            key: 'review',
            header: 'Review',
            width: '46%',
            phone: 'title',
            cell: (row) => (
              <span className={own.review}>
                <Link href={`${PATH}/${row.id}`} className={styles.name}>
                  <Typeset text={row.productName} />
                  <span className="visually-hidden"> reviewed by {row.name}</span>
                </Link>
                <span className={own.excerpt}>
                  <Typeset text={row.title ? `${row.title}. ${row.body}` : row.body} />
                </span>
              </span>
            ),
          },
          { key: 'status', header: 'Status', width: '9rem', phone: 'title', cell: (row) => <ReviewStateChip status={row.status} /> },
          {
            key: 'rating',
            header: 'Rating',
            sort: 'rating',
            firstDir: 'desc',
            cell: (row) => (
              <span className={own.rating}>
                <span className="visually-hidden">{row.rating} out of 5</span>
                <Stars tenths={row.rating * 10} size={14} />
              </span>
            ),
          },
          {
            key: 'customer',
            header: 'Customer',
            cell: (row) => (
              <span className={own.review}>
                <span>
                  {row.name} <span className={styles.muted}>{row.city}</span>
                </span>
                <span className={styles.muted}>
                  Order <span className="num">{row.orderNumber}</span>
                </span>
              </span>
            ),
          },
          { key: 'written', header: 'Written', sort: 'written', firstDir: 'desc', cell: (row) => <Stamp at={row.writtenAt} now={now} /> },
        ]}
        empty={
          active ? (
            <>
              No reviews match these filters. <Link href={PATH}>Show all reviews</Link>
            </>
          ) : (
            'No reviews yet. Customers can review an item from their order once it has been delivered.'
          )
        }
      />
      <Pagination page={page} pageSize={REVIEW_PAGE_SIZE} total={total} path={PATH} params={params} noun={['review', 'reviews']} />
    </>
  )
}
