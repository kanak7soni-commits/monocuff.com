import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatDay } from '@/lib/admin-format'
import { hrefWith, pageParam, type SearchParamsRecord } from '@/lib/admin-query'
import { formatINR } from '@/lib/money'
import { ORDER_SOURCES } from '@/lib/office-orders'
import { isComingBack } from '@/lib/order-status'
import { arrivalDate, paymentChoice } from '@/lib/order-summary'
import { formatMobile } from '@/server/auth'
import { ORDER_PAGE_SIZE, ORDER_PAYMENT_METHODS, couriersUsed, listOrders, orderFilterFrom, orderQueueCounts, type OrderListRow } from '@/server/admin/orders'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { Chip, StatusChip, statusOptions } from '@/ui/admin/StatusChip'
import { DataTable } from '@/ui/admin/DataTable'
import { OrderChips, OrderPaymentChip } from '@/ui/admin/OrderChips'
import { OrderTick, OrderTicks } from '@/ui/admin/OrderTicks'
import { FilterDate, FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { QueueLinks } from '@/ui/admin/QueueLinks'
import { Button } from '@/ui/Button'
import { Price } from '@/ui/Price'
import { Stamp } from '@/ui/admin/Stamp'
import { Skeleton } from '@/ui/Skeleton'
import { TestModeNotice } from '../_shell/TestModeNotice'
import styles from './orders.module.css'

export const metadata: Metadata = { title: 'Orders' }

const PATH = '/admin/orders'

/** The chip's words, but where such an order stands is said in full: "Cash on delivery" is also a way to pay. */
const PAYMENT_OPTIONS = [
  ...statusOptions('payment').map((o) => (o.value === 'cash_on_delivery' ? { ...o, label: 'To be collected on delivery' } : o)),
  { value: 'with_courier', label: 'Cash with the courier' },
]

/**
 * /admin/orders: every order, newest first, with a link and a count for each stage that needs work
 * (to pack, packed, dispatched, out for delivery), and for those set apart (running late, on hold, parcels coming
 * back, cash with the courier, refund due), and filters and a search over everything that tells an order
 * apart (orderFilterFrom). Ticked orders are packed, dispatched, printed and downloaded together. The
 * address holds the view, so it can be bookmarked.
 */
export default function OrdersPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader
        title="Orders"
        description="All orders, newest first."
        actions={
          <Suspense>
            <NewOrder />
          </Suspense>
        }
      />
      <TestModeNotice spaced />
      <Suspense fallback={<Skeleton lines={10} />}>
        <OrdersList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

/** New order, for those who may take one. */
async function NewOrder() {
  const staff = await requireStaff('orders.view', PATH)
  return can(staff.role, 'orders.edit') ? <Button href={`${PATH}/new`}>New order</Button> : null
}

async function OrdersList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const staff = await requireStaff('orders.view', PATH)
  const params = await searchParams
  const filter = orderFilterFrom(params)
  const { q, status, payment, method, delivery, courier, view, source, from, to, numbers, sort } = filter
  const page = pageParam(params)
  const [{ rows, total }, queues, couriers] = await Promise.all([listOrders({ ...filter, page }), orderQueueCounts(), couriersUsed()])
  const now = new Date()
  const more = [payment, method, delivery, courier, source].filter(Boolean).length
  const active = [q, status, view, from, to, numbers].filter(Boolean).length + more
  const only = (changes: Record<string, string | null>) => hrefWith(PATH, {}, changes)
  const mayDownload = can(staff.role, 'orders.export')

  return (
    <>
      <QueueLinks
        label="Orders by status"
        links={[
          { label: 'To pack', href: only({ status: 'confirmed' }), count: queues.confirmed, current: status === 'confirmed' && !payment && active === 1 },
          { label: 'Packed', href: only({ status: 'packed' }), count: queues.packed, current: status === 'packed' && !payment && active === 1 },
          { label: 'Dispatched', href: only({ status: 'shipped' }), count: queues.shipped, current: status === 'shipped' && !payment && active === 1 },
          { label: 'Out for delivery', href: only({ status: 'out_for_delivery' }), count: queues.outForDelivery, current: status === 'out_for_delivery' && !payment && active === 1 },
          { label: 'Running late', href: only({ view: 'late' }), count: queues.late, current: view === 'late' && active === 1 },
          { label: 'On hold', href: only({ view: 'on_hold' }), count: queues.onHold, current: view === 'on_hold' && active === 1 },
          { label: 'Returning to us', href: only({ view: 'coming_back' }), count: queues.comingBack, current: view === 'coming_back' && active === 1 },
          { label: 'Cash with the courier', href: `${PATH}/cash`, count: queues.withCourier },
          { label: 'Refund due', href: only({ payment: 'refund_due' }), count: queues.refundOwed, current: payment === 'refund_due' && active === 1 },
        ]}
      />

      <FiltersBar
        action={PATH}
        label="Filter orders"
        keep={{ sort: params.sort ? sort.key : undefined, dir: params.sort ? sort.dir : undefined }}
        active={active}
        moreActive={more}
        more={
          <>
            <FilterSelect name="payment" label="Payment status" options={PAYMENT_OPTIONS} defaultValue={payment} />
            <FilterSelect name="method" label="Payment method" options={ORDER_PAYMENT_METHODS.map((m) => ({ value: m, label: paymentChoice(m) }))} defaultValue={method} />
            <FilterSelect
              name="delivery"
              label="Delivery method"
              options={[
                { value: 'standard', label: 'Standard' },
                { value: 'express', label: 'Express' },
              ]}
              defaultValue={delivery}
            />
            <FilterSelect name="courier" label="Courier" options={couriers.map((c) => ({ value: c, label: c }))} defaultValue={courier} />
            <FilterSelect name="source" label="Source" options={ORDER_SOURCES} defaultValue={source} />
          </>
        }
      >
        <FilterSearch name="q" label="Search" hint="Order number, customer, AWB, product, SKU, city or PIN code" defaultValue={q} />
        <FilterSelect name="status" label="Status" options={statusOptions('order')} defaultValue={status} />
        <FilterSelect
          name="view"
          label="Needs attention"
          options={[
            { value: 'late', label: 'Running late' },
            { value: 'on_hold', label: 'On hold' },
            { value: 'coming_back', label: 'Returning to us' },
          ]}
          defaultValue={view}
        />
        <FilterDate name="from" label="Placed from" defaultValue={from} />
        <FilterDate name="to" label="Placed to" defaultValue={to} />
      </FiltersBar>

      {payment === 'with_courier' ? (
        <p className={styles.lead}>
          <Link href={`${PATH}/cash`}>Record the courier’s payment</Link>
        </p>
      ) : null}

      {status === 'confirmed' && queues.confirmed > 0 ? (
        <p className={styles.lead}>
          <Link href={`${PATH}/picking-list`}>Print the picking list</Link>
        </p>
      ) : null}

      <OrderTicks
        key={hrefWith(PATH, params, {})}
        orders={rows.map((o) => ({ number: o.number, status: o.status, ready: !o.held && !isComingBack(o), seenParcel: o.seenParcel }))}
        canFulfil={can(staff.role, 'orders.fulfil')}
        canDownload={mayDownload}
      >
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
              <span className={styles.pick}>
                <OrderTick number={o.number} />
                <Link href={`${PATH}/${o.number}`} className={styles.number}>
                  <span className="num">{o.number}</span>
                </Link>
              </span>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            phone: 'title',
            cell: (o) => (
              <span className={styles.chips}>
                <StatusChip kind="order" status={o.status} />
                <OrderChips order={o} />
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
                  {o.city ? `${o.city}, ` : ''}
                  <span className={`num ${styles.nowrap}`}>{formatMobile(o.mobile)}</span>
                </span>
              </span>
            ),
          },
          { key: 'placed', header: 'Placed', sort: 'placed', firstDir: 'desc', cell: (o) => <span className={styles.nowrap}><Stamp at={o.placedAt} now={now} /></span> },
          {
            key: 'arrives',
            header: 'Delivery date',
            sort: 'arrives',
            firstDir: 'asc',
            cell: (o) =>
              o.status === 'cancelled' ? (
                <span className={styles.muted}>None</span>
              ) : (
                <span className={styles.chips}>
                  <span className={styles.nowrap}>{formatDay(arrivalDate(o.estimatedDelivery), now)}</span>
                  {o.late ? <Chip tone="negative">Running late</Chip> : null}
                </span>
              ),
          },
          {
            key: 'payment',
            header: 'Payment',
            cell: (o) => (
              <span className={styles.chips}>
                <OrderPaymentChip source={o.source} status={o.paymentStatus} />
                {o.refundOwed ? <StatusChip kind="payment" status="refund_due" /> : null}
              </span>
            ),
          },
          { key: 'items', header: 'Items', align: 'end', width: '5rem', phone: 'hide', narrow: 'hide', cell: (o) => <span className="num">{o.items}</span> },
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
      </OrderTicks>
      <Pagination page={page} pageSize={ORDER_PAGE_SIZE} total={total} path={PATH} params={params} noun={['order', 'orders']} />
      {mayDownload ? (
        <p className={styles.downloads}>
          {total ? (
            <a href={hrefWith(`${PATH}/export`, params, { page: null })}>
              Download {active ? 'these' : 'all'} orders as a spreadsheet
            </a>
          ) : null}
          <Link href={`${PATH}/gst`}>GST for a month</Link>
        </p>
      ) : null}
    </>
  )
}
