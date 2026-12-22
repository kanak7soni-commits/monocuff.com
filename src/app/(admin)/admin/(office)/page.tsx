import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { inSentence, istDateValue } from '@/lib/admin-orders'
import { OVERVIEW_LINKS, dayLabel, nearestRupee, ordersPlacedHref, rangeLabel, type Figures } from '@/lib/admin-overview'
import { variantTitle } from '@/lib/admin-products'
import { formatTime } from '@/lib/dates'
import { formatINR } from '@/lib/money'
import { overviewFigures, overviewWork, type DayFigures, type OverviewWork, type StockWorkRow } from '@/server/admin/overview'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { Icon } from '@/ui/Icon'
import styles from './overview.module.css'
import { waitingForLine } from '@/lib/admin-sides'
import type { Side } from '@/lib/sides'
import { TestModeNotice } from './_shell/TestModeNotice'
import { opensAtWords } from '@/lib/site/shop-status'
import { readShopStatus } from '@/server/shop-status'
import { getShopScope } from '@/server/site/sides'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { Notice } from '@/ui/Notice'
import { releaseUnpaidOrderAction } from '@/app/actions/admin/orders'

/** A figure that adds up many orders, to the rupee. */
const rupees = (amount: number) => formatINR(nearestRupee(amount))

export const metadata: Metadata = { title: 'Overview' }

/**
 * /admin: the overview. Today and the last seven days (orders, sales including and excluding GST,
 * the average order value), from the orders' stored totals by the day in India, and what needs
 * attention: orders to pack, refunds due, returns to pick up and to receive, low stock and
 * out-of-stock sizes with Notify me requests, unpaid orders, reviews to check. Each list shows the first few and leads to its
 * filtered list (OVERVIEW_LINKS).
 */
export default function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="Sales today, and the orders, returns and stock that need attention." />
      <Suspense fallback={<OverviewSkeleton />}>
        <Overview />
      </Suspense>
    </>
  )
}

function OverviewSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true">
      <Skeleton height={140} />
      <Skeleton height={140} />
      <Skeleton lines={6} />
      <Skeleton lines={6} />
    </div>
  )
}

async function Overview() {
  const staff = await requireStaff('overview.view', '/admin')
  const now = new Date()
  const [figures, work, scope, status] = await Promise.all([overviewFigures(now), overviewWork(), getShopScope(), readShopStatus(now)])
  return (
    <>
      <div className={styles.notices}>
        <TestModeNotice />
        {status.mode === 'open' ? null : (
          <Notice tone="info" title={status.mode === 'closed' ? 'The shop is closed.' : 'The shop is not taking orders.'}>
            {status.opensAt ? `It opens automatically on ${opensAtWords(status.opensAt)}. ` : 'This applies until you open it. '}
            <Link href="/admin/settings/status">Change the shop status</Link>
          </Notice>
        )}
      </div>
      <div className={styles.periods}>
        <AdminSection
          title="Today"
          description={dayLabel(figures.today.day)}
          actions={
            <Link href={ordersPlacedHref(figures.today.day)} prefetch={false}>
              View today’s orders
            </Link>
          }
        >
          <FigureList figures={figures.today} />
        </AdminSection>
        <AdminSection
          title="Last 7 days"
          description={rangeLabel(figures.week.from, figures.week.to)}
          actions={
            <Link href={ordersPlacedHref(figures.week.from, figures.week.to)} prefetch={false}>
              View these orders
            </Link>
          }
        >
          <FigureList figures={figures.week} />
        </AdminSection>
      </div>
      <DayByDay days={figures.days} today={figures.today.day} />
      <p className={styles.footnote}>
        Figures are based on the date an order was placed (IST). Cancelled orders are excluded; returns and refunds are not deducted.
      </p>

      <h2 className={styles.workTitle}>Needs attention</h2>
      <WorkLists work={work} now={now} closed={scope.closed} canRelease={can(staff.role, 'orders.cancel')} />
    </>
  )
}

/* ───────────────────────── Figures ───────────────────────── */

function FigureList({ figures }: { figures: Figures }) {
  return (
    <>
      <dl className={styles.figures}>
        <div className={styles.figure}>
          <dt>Orders</dt>
          <dd className={`${styles.value} num`}>{figures.orders.toLocaleString('en-IN')}</dd>
        </div>
        <div className={styles.figure}>
          <dt>Sales, including GST</dt>
          <dd className={`${styles.value} price`}>{rupees(figures.sales)}</dd>
        </div>
        <div className={styles.figure}>
          <dt>Sales, excluding GST</dt>
          <dd className={`${styles.value} price`}>{rupees(figures.net)}</dd>
        </div>
        <div className={styles.figure}>
          <dt>Average order value</dt>
          <dd className={`${styles.value} price`}>{figures.average === null ? <span className={styles.none}>None yet</span> : rupees(figures.average)}</dd>
        </div>
      </dl>
      {figures.cancelled ? (
        <p className={styles.cancelled}>Excludes {countLabel(figures.cancelled, 'cancelled order')}.</p>
      ) : null}
    </>
  )
}

function DayByDay({ days, today }: { days: DayFigures[]; today: string }) {
  const rows = [...days].reverse()
  return (
    <details className={styles.days}>
      <summary className={styles.daysSummary}>
        <Icon name="chevron-down" size={16} className={styles.daysMark} />
        Daily breakdown
      </summary>
      <DataTable<DayFigures>
        caption="Orders and sales by day, last 7 days"
        rows={rows}
        rowKey={(d) => d.day}
        columns={[
          {
            key: 'day',
            header: 'Date',
            phone: 'title',
            cell: (d) => (
              <Link href={ordersPlacedHref(d.day)} prefetch={false}>
                {d.day === today ? 'Today' : dayLabel(d.day)}
              </Link>
            ),
          },
          { key: 'orders', header: 'Orders', align: 'end', phone: 'title', cell: (d) => <span className="num">{d.orders.toLocaleString('en-IN')}</span> },
          { key: 'sales', header: 'Sales, including GST', align: 'end', cell: (d) => <span className="price">{rupees(d.sales)}</span> },
          { key: 'net', header: 'Sales, excluding GST', align: 'end', cell: (d) => <span className="price">{rupees(d.net)}</span> },
          {
            key: 'average',
            header: 'Average order value',
            align: 'end',
            phone: 'hide',
            cell: (d) => (d.average === null ? <span className={styles.none}>None</span> : <span className="price">{rupees(d.average)}</span>),
          },
        ]}
      />
    </details>
  )
}

/* ───────────────────────── Work waiting ───────────────────────── */

interface WorkSectionProps {
  title: string
  total: number
  /** How many of them are listed here. */
  shown: number
  /** A muted line under the heading. */
  description?: ReactNode
  /** The filtered list, and what its link says when there is more than is shown. */
  href: string
  noun: [string, string]
  /** Shown when there is nothing waiting. */
  empty: string
  children?: ReactNode
  /** Under the list, before the link. */
  footer?: ReactNode
}

function WorkSection({ title, total, shown, description, href, noun, empty, children, footer }: WorkSectionProps) {
  return (
    <AdminSection
      title={title}
      headingLevel={3}
      description={description}
      actions={
        <Chip tone={total ? 'attention' : 'neutral'}>
          <span className="num">{total.toLocaleString('en-IN')}</span>
          <span className="visually-hidden"> {total === 1 ? noun[0] : noun[1]}</span>
        </Chip>
      }
    >
      {total ? <ul className={styles.rows}>{children}</ul> : <p className={styles.empty}>{empty}</p>}
      {footer}
      {total ? (
        <p className={styles.seeAll}>
          <Link href={href} prefetch={false}>
            {total > shown ? `View all ${countLabel(total, noun[0], noun[1])}` : `View ${noun[1]}`}
          </Link>
        </p>
      ) : null}
    </AdminSection>
  )
}

/** One item in a list: what it is (a link), a muted line, a step to take there and a figure at the end. */
function WorkRow({ href, title, meta, end, chips, action }: { href: string; title: ReactNode; meta?: ReactNode; end?: ReactNode; chips?: ReactNode; action?: ReactNode }) {
  return (
    <li className={styles.row}>
      <div className={styles.rowText}>
        <p className={styles.rowTitle}>
          <Link href={href} prefetch={false} className={styles.rowLink}>
            {title}
          </Link>
          {chips}
        </p>
        {meta ? <p className={styles.rowMeta}>{meta}</p> : null}
        {action ? <div>{action}</div> : null}
      </div>
      {end ? <div className={styles.rowEnd}>{end}</div> : null}
    </li>
  )
}

function stockTitle(row: StockWorkRow): string {
  return variantTitle(row.productName, row.size, row.colours > 1 ? row.colourName : null)
}

function WorkLists({ work, now, closed, canRelease }: { work: OverviewWork; now: Date; closed: Side | null; canRelease: boolean }) {
  const today = istDateValue(now)
  const stamp = (at: Date) => inSentence(formatStamp(at, now))
  return (
    <div className={styles.work}>
      <WorkSection
        title="Orders to pack"
        total={work.toPack.total}
        shown={work.toPack.rows.length}
        description="Paid and cash on delivery orders, oldest first."
        href={OVERVIEW_LINKS.toPack}
        noun={['order to pack', 'orders to pack']}
        empty="No orders to pack."
        footer={
          work.toShip ? (
            <p className={styles.note}>
              <Link href={OVERVIEW_LINKS.toShip} prefetch={false}>
                {countLabel(work.toShip, 'packed order')} awaiting dispatch
              </Link>
            </p>
          ) : null
        }
      >
        {work.toPack.rows.map((o) => (
          <WorkRow
            key={o.id}
            href={`/admin/orders/${o.number}`}
            title={<span className="num">{o.number}</span>}
            chips={o.deliveryMethod === 'express' ? <Chip tone="attention">Express</Chip> : null}
            meta={`${o.customer}, ${o.city}. ${countLabel(o.items, 'item')}, placed ${stamp(o.placedAt)}.`}
            end={<span className="price">{formatINR(o.total)}</span>}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Refunds due"
        total={work.refundsOwed.total}
        shown={work.refundsOwed.rows.length}
        description={work.refundsOwed.total ? `${rupees(work.refundsOwed.amount)} due in total, oldest first.` : 'Refunds that have not been paid yet.'}
        href={OVERVIEW_LINKS.refundDue}
        noun={['refund due', 'refunds due']}
        empty="No refunds due."
      >
        {work.refundsOwed.rows.map((r) => (
          <WorkRow
            key={r.refundId ?? r.paymentId ?? r.orderNumber}
            href={`/admin/orders/${r.orderNumber}`}
            title={
              <>
                Order <span className="num">{r.orderNumber}</span>
              </>
            }
            meta={
              r.kind === 'pending'
                ? `Refund recorded ${stamp(r.since)}, not yet paid.`
                : `Payment received after the order was closed. Refund due since ${stamp(r.since)}.`
            }
            end={<span className="price">{formatINR(r.amount)}</span>}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Returns to pick up"
        total={work.toPickUp.total}
        shown={work.toPickUp.rows.length}
        description="Pickup scheduled, earliest first."
        href={OVERVIEW_LINKS.toPickUp}
        noun={['return to pick up', 'returns to pick up']}
        empty="No returns to pick up."
        footer={
          work.requested ? (
            <p className={styles.note}>
              <Link href={OVERVIEW_LINKS.requested} prefetch={false}>
                {countLabel(work.requested, 'return')} without a scheduled pickup
              </Link>
            </p>
          ) : null
        }
      >
        {work.toPickUp.rows.map((r) => {
          const late = Boolean(r.pickupDate && r.pickupDate < today)
          return (
            <WorkRow
              key={r.id}
              href={`/admin/returns/${r.number}`}
              title={
                <>
                  Return <span className="num">{r.number}</span>
                </>
              }
              chips={late ? <Chip tone="negative">Pickup overdue</Chip> : null}
              meta={`${r.customer}, ${r.city}. ${countLabel(r.items, 'item')} from order ${r.orderNumber}.`}
              end={r.pickupDate ? <span className={late ? styles.late : undefined}>{r.pickupDate === today ? 'Today' : dayLabel(r.pickupDate)}</span> : null}
            />
          )
        })}
      </WorkSection>

      <WorkSection
        title="Returns to receive"
        total={work.toReceive.total}
        shown={work.toReceive.rows.length}
        description="Picked up and in transit."
        href={OVERVIEW_LINKS.toReceive}
        noun={['return to receive', 'returns to receive']}
        empty="No returns to receive."
      >
        {work.toReceive.rows.map((r) => (
          <WorkRow
            key={r.id}
            href={`/admin/returns/${r.number}`}
            title={
              <>
                Return <span className="num">{r.number}</span>
              </>
            }
            chips={r.resolution === 'exchange' ? <Chip tone="neutral">Exchange</Chip> : null}
            meta={`${r.customer}, ${r.city}. ${countLabel(r.items, 'item')} from order ${r.orderNumber}.`}
            end={r.resolution === 'refund' ? <span className="price">{formatINR(r.refundAmount)}</span> : null}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Low stock"
        total={work.lowStock.total}
        shown={work.lowStock.rows.length}
        description={`Sizes with ${work.lowStockAt} or fewer in stock, lowest first.`}
        href={OVERVIEW_LINKS.lowStock}
        noun={['low-stock size', 'low-stock sizes']}
        empty="No low-stock sizes."
      >
        {work.lowStock.rows.map((s) => (
          <WorkRow
            key={s.variantId}
            href={`/admin/stock/${s.variantId}`}
            title={stockTitle(s)}
            meta={s.waiting ? `${countLabel(s.waiting, 'Notify me request')}.` : undefined}
            end={
              <>
                <span className="num">{s.stock}</span> left
              </>
            }
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Out of stock, with Notify me requests"
        total={work.soldOutWaiting.total}
        shown={work.soldOutWaiting.rows.length}
        description="Most requested first. A message is queued for each customer when stock is added."
        href={OVERVIEW_LINKS.waiting}
        noun={['requested size', 'requested sizes']}
        empty="No requests for out-of-stock sizes."
      >
        {work.soldOutWaiting.rows.map((s) => (
          <WorkRow
            key={s.variantId}
            href={`/admin/stock/${s.variantId}`}
            title={stockTitle(s)}
            // A size of a side that is off waits for the side, whatever its stock (spec/SIDES.md §20.7).
            meta={closed && s.side === closed ? waitingForLine(closed) : undefined}
            end={countLabel(s.waiting, 'request')}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Unpaid orders"
        total={work.unpaid.total}
        shown={work.unpaid.rows.length}
        description="Orders awaiting payment. Items are reserved until the payment deadline."
        href={OVERVIEW_LINKS.unpaid}
        noun={['unpaid order', 'unpaid orders']}
        empty="No unpaid orders."
      >
        {work.unpaid.rows.map((o) => {
          const open = o.dueBy ? o.dueBy.getTime() > now.getTime() : false
          const sameDay = o.dueBy ? istDateValue(o.dueBy) === today : false
          const due = o.dueBy ? (sameDay ? `at ${formatTime(o.dueBy)}` : inSentence(formatStamp(o.dueBy, now))) : null
          return (
            <WorkRow
              key={o.number}
              href={`/admin/orders/${o.number}`}
              title={<span className="num">{o.number}</span>}
              meta={`${o.customer}, ${o.city}. Checkout started ${stamp(o.startedAt)}. ${
                due ? (open ? `Items reserved until ${due.replace(/^at /, '')}.` : `Payment deadline passed ${due}.`) : 'No payment deadline.'
              }`}
              end={<span className="price">{formatINR(o.total)}</span>}
              action={
                canRelease ? (
                  <ConfirmDialog
                    trigger={{ label: 'Release the items', variant: 'text', hiddenText: ` of order ${o.number}` }}
                    title={`Release the items of order ${o.number}?`}
                    confirmLabel="Release the items"
                    pendingLabel="Releasing the items"
                    hidden={{ number: o.number }}
                    action={releaseUnpaidOrderAction}
                  >
                    <p>
                      The order is cancelled and its items return to stock.
                      {open ? ' The customer may still be paying.' : null} A payment that arrives later is marked as a refund due.
                    </p>
                  </ConfirmDialog>
                ) : null
              }
            />
          )
        })}
      </WorkSection>

      <WorkSection
        title="Reviews to check"
        total={work.reviews.total}
        shown={work.reviews.rows.length}
        description="Customer reviews waiting to be published, oldest first."
        href={OVERVIEW_LINKS.reviews}
        noun={['review to check', 'reviews to check']}
        empty="No reviews to check."
      >
        {work.reviews.rows.map((r) => (
          <WorkRow
            key={r.id}
            href={`/admin/reviews/${r.id}`}
            title={r.productName}
            meta={`${r.name}, ${r.city}. Written ${stamp(r.writtenAt)}.`}
            end={
              <>
                <span className="num">{r.rating}</span> out of 5
              </>
            }
          />
        ))}
      </WorkSection>
    </div>
  )
}
