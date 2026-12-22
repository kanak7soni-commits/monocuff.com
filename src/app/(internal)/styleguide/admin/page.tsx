import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { hrefWith, oneOf, pageParam, param, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import type { AdminResult } from '@/lib/admin-result'
import { orderNumberFor, returnNumberFor } from '@/lib/ids'
import { pageMetadata } from '@/lib/metadata'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterDate, FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { StatusChip, statusOptions, type StatusKind } from '@/ui/admin/StatusChip'
import { Timeline, TrackingTimeline } from '@/ui/admin/Timeline'
import { Button } from '@/ui/Button'
import { Price } from '@/ui/Price'
import { Skeleton } from '@/ui/Skeleton'
import { ToastRegion } from '@/ui/Toast'
import { PreviewBand } from '@/ui/admin/PreviewFrame'
import { getSettings } from '@/server/site'
import { commerceStyleguideAvailable } from '../commerce/available'
import { BlockEditorDemo } from './BlockEditorDemo'
import { EditorDemos } from './EditorDemos'
import styles from './admin-styleguide.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Office components',
    description: 'The staff office’s shared components, in each state.',
    path: '/styleguide/admin',
    noIndex: true,
    store: settings.store,
  })
}

/** 11 am IST on Thursday 29 October 2026. */
const NOW = new Date('2026-10-29T05:30:00Z')
const at = (iso: string) => new Date(iso)

interface DemoOrder {
  number: string
  customer: string
  status: string
  payment: string
  placedAt: Date
  total: number
  items: number
}

const ORDERS: DemoOrder[] = [
  { number: orderNumberFor(421), customer: 'Ananya Rao', status: 'confirmed', payment: 'paid', placedAt: at('2026-10-29T04:42:00Z'), total: 68_500_00, items: 1 },
  { number: orderNumberFor(420), customer: 'Kabir Mehta', status: 'packed', payment: 'cash_on_delivery', placedAt: at('2026-10-28T11:05:00Z'), total: 24_900_00, items: 2 },
  { number: orderNumberFor(419), customer: 'Meera Iyer', status: 'shipped', payment: 'paid', placedAt: at('2026-10-27T08:20:00Z'), total: 1_48_000_00, items: 3 },
  { number: orderNumberFor(418), customer: 'Rohan Kapoor', status: 'pending_payment', payment: 'pending', placedAt: at('2026-10-29T05:12:00Z'), total: 18_500_00, items: 1 },
  { number: orderNumberFor(417), customer: 'Ishita Banerjee', status: 'cancelled', payment: 'refunded', placedAt: at('2026-10-24T14:40:00Z'), total: 8_900_00, items: 1 },
  { number: orderNumberFor(416), customer: 'Aditya Menon', status: 'delivered', payment: 'paid', placedAt: at('2026-10-21T06:15:00Z'), total: 42_000_00, items: 2 },
]

const KINDS: StatusKind[] = ['order', 'payment', 'attempt', 'return', 'stock', 'product', 'refund', 'staff', 'message']

/** A stand-in for an office action: refuses an empty note, otherwise says what it did. */
async function demoCancelAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  'use server'
  const note = String(form.get('note') ?? '').trim()
  if (!note) return { ok: false, message: 'Please check the details.', fieldErrors: { note: 'Enter a reason for cancelling the order.' } }
  return { ok: true, message: `Order ${String(form.get('number'))} cancelled.` }
}

/** A stand-in for a site editor's action (restore, discard): says what it did. */
async function demoSiteAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  'use server'
  return { ok: true, message: form.get('revision') ? `Version ${String(form.get('revision'))} restored as the draft.` : 'Changes discarded.' }
}

/** /styleguide/admin: the office's components, for development only (as the commerce style guide). */
export default function AdminStyleguidePage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  if (!commerceStyleguideAvailable()) notFound()
  return (
    <div className={styles.page}>
      <PageHeader
        breadcrumbs={[{ label: 'Orders', href: '/styleguide/admin' }, { label: orderNumberFor(421) }]}
        title={
          <>
            Order <span className="num">{orderNumberFor(421)}</span>
          </>
        }
        status={
          <>
            <StatusChip kind="order" status="confirmed" />
            <StatusChip kind="payment" status="paid" />
          </>
        }
        description="Placed Thursday 29 October, 10:12 am by Ananya Rao"
        actions={
          <>
            <ConfirmDialog
              trigger={{ label: 'Cancel order' }}
              title={`Cancel order ${orderNumberFor(421)}?`}
              confirmLabel={`Cancel order ${orderNumberFor(421)}`}
              pendingLabel="Cancelling the order"
              cancelLabel="Keep the order"
              hidden={{ number: orderNumberFor(421) }}
              fields={[
                { name: 'reason', label: 'Reason', kind: 'select', options: [{ value: 'customer', label: 'Customer request' }, { value: 'stock', label: 'Out of stock' }] },
                { name: 'note', label: 'Note for the order', kind: 'textarea', hint: 'Visible to staff only.', maxLength: 200 },
              ]}
              action={demoCancelAction}
            >
              <p>1 item will be returned to stock. The customer is refunded ₹68,500, and a message is queued for them.</p>
            </ConfirmDialog>
            <Button>Mark packed</Button>
          </>
        }
      />

      <AdminSection title="Status chips">
        <div className={styles.chips}>
          {KINDS.map((kind) => (
            <div key={kind} className={styles.chipRow}>
              <span className={styles.kind}>{kind}</span>
              {statusOptions(kind).map((option) => (
                <StatusChip key={option.value} kind={kind} status={option.value} />
              ))}
            </div>
          ))}
        </div>
      </AdminSection>

      <AdminSection title="Working buttons" description="A button keeps its width while it works. Its label is always shown in full; the spinner stands beside it where there is room.">
        <div className={styles.chipRow}>
          <Button loading loadingLabel="Publishing">
            Publish
          </Button>
          <Button loading loadingLabel="Saving changes">
            Save changes
          </Button>
          <Button variant="secondary" loading loadingLabel="Adding">
            Add
          </Button>
          <Button variant="text" loading loadingLabel="Restoring">
            Restore
          </Button>
        </div>
      </AdminSection>

      <AdminSection title="Orders table" description="Sortable headings are links; the address holds the filters, sort and page.">
        <Suspense fallback={<Skeleton lines={6} />}>
          <OrdersDemo searchParams={searchParams} />
        </Suspense>
      </AdminSection>

      <AdminSection title="Empty table">
        <DataTable
          caption="Returns to receive"
          showCaption
          rows={[] as DemoOrder[]}
          rowKey={(o) => o.number}
          columns={[
            { key: 'number', header: 'Return', cell: (o) => o.number },
            { key: 'customer', header: 'Customer', cell: (o) => o.customer },
          ]}
          empty={<>No returns are waiting to be received.</>}
        />
      </AdminSection>

      <AdminSection title="Customer">
        <KeyValue
          columns={2}
          items={[
            { label: 'Name', value: 'Ananya Rao' },
            { label: 'Mobile', value: <span className="num">+91 98200 41873</span> },
            { label: 'Email', value: 'ananya.rao@gmail.com' },
            { label: 'GSTIN', value: null },
            { label: 'Delivery address', value: 'Flat 12B, Sea Breeze Apartments, Carter Road, Bandra West, Mumbai 400050', hint: 'Maharashtra' },
            { label: 'Total', value: <Price amount={68_500_00} size="sm" /> },
          ]}
        />
      </AdminSection>

      <div className={styles.columns}>
        <AdminSection title="History">
          <Timeline
            now={NOW}
            entries={[
              { id: 1, at: at('2026-10-29T04:42:00Z'), title: 'Order placed', detail: 'Paid by UPI' },
              { id: 2, at: at('2026-10-29T05:20:00Z'), title: 'Note added', by: 'Arjun Shah', detail: 'Customer asked for delivery after 6 pm.' },
              { id: 3, at: at('2026-10-29T05:28:00Z'), title: 'Marked packed', by: 'Neha Kulkarni' },
            ]}
          />
        </AdminSection>
        <AdminSection title="Tracking">
          <TrackingTimeline
            now={NOW}
            heading={null}
            events={[
              { at: '2026-10-27T08:20:00Z', label: 'Order placed' },
              { at: '2026-10-28T06:00:00Z', label: 'Dispatched with Delhivery', location: 'Mumbai' },
              { at: '2026-10-29T03:10:00Z', label: 'Arrived at the Delhi hub', location: 'Okhla' },
            ]}
          />
        </AdminSection>
      </div>
      <h2 className={styles.groupTitle}>Site editors</h2>
      <EditorDemos demoAction={demoSiteAction} />
      <BlockEditorDemo />
      <AdminSection title="PreviewFrame" description="The band above a staff-only preview of a draft (/admin/preview/…), over the shop's own frame.">
        <PreviewBand what="the draft of Delivery" backHref="/styleguide/admin" shopHref="/help/delivery" />
      </AdminSection>
      <p className={styles.note}>
        Returns use the same parts, for example <Link href="/styleguide/admin?q=RT">{returnNumberFor(121)}</Link>.
      </p>
      <ToastRegion />
    </div>
  )
}

const SORTS = ['placed', 'total'] as const

async function OrdersDemo({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  const q = param(params, 'q')?.toLowerCase()
  const status = oneOf(params, 'status', statusOptions('order').map((o) => o.value))
  const sort = sortParam(params, SORTS, { key: 'placed', dir: 'desc' })
  const page = pageParam(params)
  const pageSize = 4
  const rows = ORDERS.filter((o) => (!q || `${o.number} ${o.customer}`.toLowerCase().includes(q)) && (!status || o.status === status)).sort((a, b) => {
    const diff = sort.key === 'total' ? a.total - b.total : a.placedAt.getTime() - b.placedAt.getTime()
    return sort.dir === 'asc' ? diff : -diff
  })
  const shown = rows.slice((page - 1) * pageSize, page * pageSize)
  const active = [q, status].filter(Boolean).length
  return (
    <>
      <FiltersBar action="/styleguide/admin" label="Filter orders" keep={{ sort: param(params, 'sort'), dir: param(params, 'dir') }} active={active}>
        <FilterSearch name="q" label="Search" hint="Order number or name" defaultValue={param(params, 'q')} />
        <FilterSelect name="status" label="Status" options={statusOptions('order')} defaultValue={status} />
        <FilterDate name="from" label="Placed from" defaultValue={param(params, 'from')} />
      </FiltersBar>
      <DataTable
        caption="Orders"
        rows={shown}
        rowKey={(o) => o.number}
        sort={{ state: sort, path: '/styleguide/admin', params }}
        isMuted={(o) => o.status === 'cancelled'}
        columns={[
          { key: 'number', header: 'Order', phone: 'title', cell: (o) => <Link href={hrefWith('/styleguide/admin', {}, { q: o.number })} className="num">{o.number}</Link> },
          { key: 'status', header: 'Status', phone: 'title', cell: (o) => <StatusChip kind="order" status={o.status} /> },
          { key: 'customer', header: 'Customer', cell: (o) => o.customer },
          { key: 'payment', header: 'Payment', cell: (o) => <StatusChip kind="payment" status={o.payment} /> },
          { key: 'placed', header: 'Placed', sort: 'placed', firstDir: 'desc', cell: (o) => formatStamp(o.placedAt, NOW) },
          { key: 'items', header: 'Items', align: 'end', phone: 'hide', cell: (o) => <span className="num">{o.items}</span> },
          { key: 'total', header: 'Total', sort: 'total', firstDir: 'desc', align: 'end', cell: (o) => <Price amount={o.total} size="sm" /> },
        ]}
        empty={
          <>
            No orders match these filters. <Link href="/styleguide/admin">Clear filters</Link>
          </>
        }
      />
      <Pagination page={page} pageSize={pageSize} total={rows.length} path="/styleguide/admin" params={params} noun={['order', 'orders']} />
    </>
  )
}
