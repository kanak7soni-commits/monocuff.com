import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { dateParam, hrefWith, oneOf, pageParam, param, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import { formatINR } from '@/lib/money'
import { formatMobile } from '@/server/auth'
import { ORDER_PAGE_SIZE, ORDER_SORTS, ORDER_STATUSES, PAYMENT_FILTERS, listOrders, orderQueueCounts, type OrderListRow } from '@/server/admin/orders'
import { requireStaff } from '@/server/admin/session'
import { Chip, StatusChip, statusOptions } from '@/ui/admin/StatusChip'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterDate, FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { QueueLinks } from '@/ui/admin/QueueLinks'
import { Price } from '@/ui/Price'
import { Stamp } from '@/ui/admin/Stamp'
import { Skeleton } from '@/ui/Skeleton'
import { TestModeNotice } from '../_shell/TestModeNotice'
import styles from './orders.module.css'

export const metadata: Metadata = { title: 'Orders' }

const PATH = '/admin/orders'

/**
 * /admin/orders: every order, newest first, with a link and a count for each stage that needs work
 * (to pack, packed, shipped, out for delivery, refund due), filters by status, payment and day
 * placed, and a search by order number, name, mobile or email. The address holds the view, so it can be bookmarked.
 */
export default function OrdersPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="Orders" description="All orders, newest first." />
      <TestModeNotice spaced />
      <Suspense fallback={<Skeleton lines={10} />}>
        <OrdersList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function OrdersList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('orders.view', PATH)
  const params = await searchParams
  const q = param(params, 'q')
  const status = oneOf(params, 'status', ORDER_STATUSES)
  const payment = oneOf(params, 'payment', PAYMENT_FILTERS)
  const from = dateParam(params, 'from')
  const to = dateParam(params, 'to')
  const sort = sortParam(params, ORDER_SORTS, { key: 'placed', dir: 'desc' })
  const page = pageParam(params)
  const [{ rows, total }, queues] = await Promise.all([listOrders({ q, status, payment, from, to, sort, page }), orderQueueCounts()])
  const now = new Date()
  const active = [q, status, payment, from, to].filter(Boolean).length
  const only = (changes: Record<string, string | null>) => hrefWith(PATH, {}, changes)

  return (
    <>
      <QueueLinks
        label="Orders by status"
        links={[
          { label: 'To pack', href: only({ status: 'confirmed' }), count: queues.confirmed, current: status === 'confirmed' && !payment && active === 1 },
          { label: 'Packed', href: only({ status: 'packed' }), count: queues.packed, current: status === 'packed' && !payment && active === 1 },
          { label: 'Dispatched', href: only({ status: 'shipped' }), count: queues.shipped, current: status === 'shipped' && !payment && active === 1 },
          { label: 'Out for delivery', href: only({ status: 'out_for_delivery' }), count: queues.outForDelivery, current: status === 'out_for_delivery' && !payment && active === 1 },
          { label: 'Refund due', href: only({ payment: 'refund_due' }), count: queues.refundOwed, current: payment === 'refund_due' && active === 1 },
        ]}
      />

      <FiltersBar action={PATH} label="Filter orders" keep={{ sort: params.sort ? sort.key : undefined, dir: params.sort ? sort.dir : undefined }} active={active}>
        <FilterSearch name="q" label="Search" hint="Order number, name, mobile or email" defaultValue={q} />
        <FilterSelect name="status" label="Status" options={statusOptions('order')} defaultValue={status} />
        <FilterSelect name="payment" label="Payment" options={statusOptions('payment')} defaultValue={payment} />
        <FilterDate name="from" label="Placed from" defaultValue={from} />
        <FilterDate name="to" label="Placed to" defaultValue={to} />
      </FiltersBar>

      <DataTable<OrderListRow>
        caption={active ? 'Orders matching the filters' : 'Orders'}
        rows={rows}
        rowKey={(o) => o.id}
        sort={{ state: sort, path: PATH, params }}
        isMuted={(o) => o.status === 'cancelled'}
        columns={[
          {
            key: 'number',
            header: 'Order',
            phone: 'title',
            width: '8rem',
            cell: (o) => (
              <Link href={`${PATH}/${o.number}`} className={styles.number}>
                <span className="num">{o.number}</span>
              </Link>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            phone: 'title',
            cell: (o) => (
              <span className={styles.chips}>
                <StatusChip kind="order" status={o.status} />
                {o.deliveryMethod === 'express' ? <Chip tone="attention">Express</Chip> : null}
              </span>
            ),
          },
          {
            key: 'customer',
            header: 'Customer',
            cell: (o) => (
              <span className={styles.customer}>
                <span>{o.customer}</span>
                <span className={styles.muted}>
                  {o.city}, <span className={`num ${styles.nowrap}`}>{formatMobile(o.mobile)}</span>
                </span>
              </span>
            ),
          },
          { key: 'placed', header: 'Placed', sort: 'placed', firstDir: 'desc', cell: (o) => <Stamp at={o.placedAt} now={now} /> },
          {
            key: 'payment',
            header: 'Payment',
            cell: (o) => (
              <span className={styles.chips}>
                <StatusChip kind="payment" status={o.paymentStatus} />
                {o.refundOwed ? <StatusChip kind="payment" status="refund_due" /> : null}
              </span>
            ),
          },
          { key: 'items', header: 'Items', align: 'end', width: '5rem', phone: 'hide', cell: (o) => <span className="num">{o.items}</span> },
          {
            key: 'total',
            header: 'Total',
            sort: 'total',
            firstDir: 'desc',
            align: 'end',
            width: '8rem',
            // The fees inside it (delivery, cash on delivery), under the total.
            cell: (o) => (
              <span className={styles.total}>
                <Price amount={o.total} size="sm" />
                {o.deliveryFee + o.codFee > 0 ? (
                  <span className={styles.muted}>
                    Fees <span className="price">{formatINR(o.deliveryFee + o.codFee)}</span>
                  </span>
                ) : null}
              </span>
            ),
          },
        ]}
        empty={
          active ? (
            <>
              No orders match these filters. <Link href={PATH}>Show all orders</Link>
            </>
          ) : (
            'No orders yet.'
          )
        }
      />
      <Pagination page={page} pageSize={ORDER_PAGE_SIZE} total={total} path={PATH} params={params} noun={['order', 'orders']} />
    </>
  )
}
