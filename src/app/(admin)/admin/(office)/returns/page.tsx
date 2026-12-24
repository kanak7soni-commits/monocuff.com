import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatDay, formatStamp } from '@/lib/admin-format'
import { formatINR } from '@/lib/money'
import { newSizeShort, returnOutcome } from '@/lib/admin-orders'
import { OVERVIEW_LINKS } from '@/lib/admin-overview'
import { hrefWith, pageParam, type SearchParamsRecord } from '@/lib/admin-query'
import { can } from '@/server/admin/permissions'
import { RETURN_PAGE_SIZE, listReturns, returnFilterFrom, returnQueueCounts, type ReturnListRow } from '@/server/admin/returns'
import { requireStaff } from '@/server/admin/session'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterDate, FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { QueueLinks } from '@/ui/admin/QueueLinks'
import { Chip, ReturnChip, statusOptions } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import styles from '../orders/orders.module.css'

export const metadata: Metadata = { title: 'Returns' }

const PATH = '/admin/returns'

/** Where a return waits, or its status, as its chip says it. */
const STATUSES = [
  { value: 'to_receive', label: 'To receive' },
  { value: 'to_complete', label: 'To complete' },
  ...statusOptions('return').flatMap((status) => (status.value === 'pickup_scheduled' ? [status, { value: 'awaiting_parcel', label: 'Awaiting the parcel' }] : [status])),
]

/** /admin/returns: every return, newest first, with the queues (to pick up, to receive, to complete) and filters. */
export default function ReturnsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="Returns" description="Returns and exchanges requested by customers, newest first." />
      <Suspense fallback={<Skeleton lines={10} />}>
        <ReturnsList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function ReturnsList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const staff = await requireStaff('returns.view', PATH)
  const params = await searchParams
  const filter = returnFilterFrom(params)
  const { q, status, from, to, sort } = filter
  const page = pageParam(params)
  const [{ rows, total }, queues] = await Promise.all([listReturns({ ...filter, page }), returnQueueCounts()])
  const now = new Date()
  const active = [q, status, from, to].filter(Boolean).length
  const only = (s: string) => hrefWith(PATH, {}, { status: s })

  return (
    <>
      <QueueLinks
        label="Returns by status"
        links={[
          { label: 'Pickup scheduled', href: only('pickup_scheduled'), count: queues.toPickUp, current: status === 'pickup_scheduled' && active === 1 },
          { label: 'To receive', href: OVERVIEW_LINKS.toReceive, count: queues.toReceive, current: status === 'to_receive' && active === 1 },
          { label: 'To complete', href: OVERVIEW_LINKS.toClose, count: queues.toClose, current: status === 'to_complete' && active === 1 },
        ]}
      />
      <FiltersBar action={PATH} label="Filter returns" keep={{ sort: params.sort ? sort.key : undefined, dir: params.sort ? sort.dir : undefined }} active={active}>
        <FilterSearch name="q" label="Search" hint="Return or order number, name, mobile or email" defaultValue={q} />
        <FilterSelect name="status" label="Status" options={STATUSES} defaultValue={status} />
        <FilterDate name="from" label="Requested from" defaultValue={from} />
        <FilterDate name="to" label="Requested to" defaultValue={to} />
      </FiltersBar>
      <DataTable<ReturnListRow>
        caption={active ? 'Returns matching the filters' : 'Returns'}
        rows={rows}
        rowKey={(r) => r.id}
        sort={{ state: sort, path: PATH, params }}
        isMuted={(r) => r.status === 'cancelled'}
        columns={[
          {
            key: 'number',
            header: 'Return',
            phone: 'title',
            width: '8rem',
            cell: (r) => (
              <Link href={`${PATH}/${r.number}`} className={styles.number}>
                <span className="num">{r.number}</span>
              </Link>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            phone: 'title',
            cell: (r) => (
              <span className={styles.chips}>
                <ReturnChip ret={r} />
                {r.status === 'refunded' && r.toSend ? <Chip tone="attention">Parcel to send</Chip> : null}
                {r.short ? <Chip tone="negative">{newSizeShort(r.short)}</Chip> : null}
              </span>
            ),
          },
          {
            key: 'order',
            header: 'Order',
            cell: (r) => (
              <Link href={`/admin/orders/${r.orderNumber}`}>
                <span className="num">{r.orderNumber}</span>
              </Link>
            ),
          },
          {
            key: 'customer',
            header: 'Customer',
            cell: (r) => (
              <span className={styles.customer}>
                <span>{r.customer}</span>
                <span className={styles.muted}>{r.city}</span>
              </span>
            ),
          },
          { key: 'for', header: 'Outcome', cell: returnOutcome },
          { key: 'items', header: 'Items', align: 'end', width: '5rem', cell: (r) => <span className="num">{r.items}</span> },
          {
            key: 'pickup',
            header: 'Pickup',
            sort: 'pickup',
            firstDir: 'asc',
            cell: (r) => (r.pickupDate ? formatDay(new Date(`${r.pickupDate}T12:00:00+05:30`), now) : r.sentBy === 'customer' ? 'Sent by the customer' : 'Not scheduled'),
          },
          { key: 'requested', header: 'Requested', sort: 'requested', firstDir: 'desc', cell: (r) => formatStamp(r.createdAt, now) },
          {
            key: 'amount',
            header: 'Refund amount',
            sort: 'amount',
            firstDir: 'desc',
            align: 'end',
            cell: (r) => (r.refundAmount ? <span className="price">{formatINR(r.refundAmount)}</span> : 'None'),
          },
        ]}
        empty={
          active ? (
            <>
              No returns match these filters. <Link href={PATH}>Show all returns</Link>
            </>
          ) : (
            'No returns yet.'
          )
        }
      />
      <Pagination page={page} pageSize={RETURN_PAGE_SIZE} total={total} path={PATH} params={params} noun={['return', 'returns']} />
      {can(staff.role, 'orders.export') ? (
        <p className={styles.downloads}>
          {total ? (
            <a href={hrefWith(`${PATH}/export`, params, { page: null })}>
              Download {active ? 'these' : 'all'} returns as a spreadsheet
            </a>
          ) : null}
          <Link href="/admin/orders/gst">Credit notes and GST for a month</Link>
        </p>
      ) : null}
    </>
  )
}
