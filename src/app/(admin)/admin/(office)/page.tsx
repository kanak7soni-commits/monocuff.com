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
import { getShopScope } from '@/server/site/sides'

/** A figure that adds up many orders, to the rupee. */
const rupees = (amount: number) => formatINR(nearestRupee(amount))

export const metadata: Metadata = { title: 'Overview' }

/**
 * /admin: the overview. Today and the last seven days (orders, sales including GST, net of GST,
 * the average order), from the orders' stored totals by the day in India, and the work waiting:
 * orders to pack, money owed back, returns to pick up and to receive, sizes running low and sold-out
 * sizes customers are waiting for, unpaid checkouts. Each list shows the first few and leads to its
 * filtered list (OVERVIEW_LINKS).
 */
export default function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="Today’s figures and the work waiting, as of when this page was opened." />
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
  await requireStaff('overview.view', '/admin')
  const now = new Date()
  const [figures, work, scope] = await Promise.all([overviewFigures(now), overviewWork(), getShopScope()])
  return (
    <>
      <div className={styles.periods}>
        <AdminSection
          title="Today"
          description={dayLabel(figures.today.day)}
          actions={
            <Link href={ordersPlacedHref(figures.today.day)} prefetch={false}>
              See today’s orders
            </Link>
          }
        >
          <FigureList figures={figures.today} label="today" />
        </AdminSection>
        <AdminSection
          title="Last 7 days"
          description={rangeLabel(figures.week.from, figures.week.to)}
          actions={
            <Link href={ordersPlacedHref(figures.week.from, figures.week.to)} prefetch={false}>
              See these orders
            </Link>
          }
        >
          <FigureList figures={figures.week} label="in these 7 days" />
        </AdminSection>
      </div>
      <DayByDay days={figures.days} today={figures.today.day} />
      <p className={styles.footnote}>
        Orders count on the day they were placed, in India, at the totals stored with them. Cancelled orders are left out; returns and refunds are not
        taken off.
      </p>

      <h2 className={styles.workTitle}>Needs doing</h2>
      <WorkLists work={work} now={now} closed={scope.closed} />
    </>
  )
}

/* ───────────────────────── Figures ───────────────────────── */

function FigureList({ figures, label }: { figures: Figures; label: string }) {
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
          <dt>Net of GST</dt>
          <dd className={`${styles.value} price`}>{rupees(figures.net)}</dd>
        </div>
        <div className={styles.figure}>
          <dt>Average order</dt>
          <dd className={`${styles.value} price`}>{figures.average === null ? <span className={styles.none}>None yet</span> : rupees(figures.average)}</dd>
        </div>
      </dl>
      {figures.cancelled ? (
        <p className={styles.cancelled}>
          {figures.cancelled === 1 ? 'One order' : `${countLabel(figures.cancelled, 'order')}`} placed {label} {figures.cancelled === 1 ? 'was' : 'were'} cancelled
          and {figures.cancelled === 1 ? 'is' : 'are'} not counted.
        </p>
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
        Day by day
      </summary>
      <DataTable<DayFigures>
        caption="Orders placed each day of the last 7 days"
        rows={rows}
        rowKey={(d) => d.day}
        columns={[
          {
            key: 'day',
            header: 'Day',
            phone: 'title',
            cell: (d) => (
              <Link href={ordersPlacedHref(d.day)} prefetch={false}>
                {d.day === today ? 'Today' : dayLabel(d.day)}
              </Link>
            ),
          },
          { key: 'orders', header: 'Orders', align: 'end', phone: 'title', cell: (d) => <span className="num">{d.orders.toLocaleString('en-IN')}</span> },
          { key: 'sales', header: 'Sales, including GST', align: 'end', cell: (d) => <span className="price">{rupees(d.sales)}</span> },
          { key: 'net', header: 'Net of GST', align: 'end', cell: (d) => <span className="price">{rupees(d.net)}</span> },
          {
            key: 'average',
            header: 'Average order',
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
            {total > shown ? `See all ${countLabel(total, noun[0], noun[1])}` : `See the list of ${noun[1]}`}
          </Link>
        </p>
      ) : null}
    </AdminSection>
  )
}

/** One item in a list: what it is (a link), a muted line, and a figure at the end. */
function WorkRow({ href, title, meta, end, chips }: { href: string; title: ReactNode; meta?: ReactNode; end?: ReactNode; chips?: ReactNode }) {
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
      </div>
      {end ? <div className={styles.rowEnd}>{end}</div> : null}
    </li>
  )
}

function stockTitle(row: StockWorkRow): string {
  return variantTitle(row.productName, row.size, row.colours > 1 ? row.colourName : null)
}

function WorkLists({ work, now, closed }: { work: OverviewWork; now: Date; closed: Side | null }) {
  const today = istDateValue(now)
  const stamp = (at: Date) => inSentence(formatStamp(at, now))
  return (
    <div className={styles.work}>
      <WorkSection
        title="Orders to pack"
        total={work.toPack.total}
        shown={work.toPack.rows.length}
        description="Paid or cash on delivery, oldest first."
        href={OVERVIEW_LINKS.toPack}
        noun={['order to pack', 'orders to pack']}
        empty="Nothing to pack."
        footer={
          work.toShip ? (
            <p className={styles.note}>
              <Link href={OVERVIEW_LINKS.toShip} prefetch={false}>
                {countLabel(work.toShip, 'packed order')} waiting for the courier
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
            chips={
              <>
                {o.deliveryMethod === 'express' ? <Chip tone="attention">Express</Chip> : null}
                {o.giftWrap ? <Chip tone="neutral">Gift wrap</Chip> : null}
              </>
            }
            meta={`${o.customer}, ${o.city}. ${countLabel(o.items, 'item')}, placed ${stamp(o.placedAt)}.`}
            end={<span className="price">{formatINR(o.total)}</span>}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Refunds owed"
        total={work.refundsOwed.total}
        shown={work.refundsOwed.rows.length}
        description={work.refundsOwed.total ? `${rupees(work.refundsOwed.amount)} owed back in all, oldest first.` : 'Refunds to pay, and payments marked refund due.'}
        href={OVERVIEW_LINKS.refundDue}
        noun={['refund owed', 'refunds owed']}
        empty="No money is owed back."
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
                ? `Refund recorded ${stamp(r.since)}, not paid yet.`
                : `Paid after the order had closed; marked refund due ${stamp(r.since)}.`
            }
            end={<span className="price">{formatINR(r.amount)}</span>}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Returns to pick up"
        total={work.toPickUp.total}
        shown={work.toPickUp.rows.length}
        description="Pickup booked, earliest first."
        href={OVERVIEW_LINKS.toPickUp}
        noun={['return to pick up', 'returns to pick up']}
        empty="No pickups waiting."
        footer={
          work.requested ? (
            <p className={styles.note}>
              <Link href={OVERVIEW_LINKS.requested} prefetch={false}>
                {countLabel(work.requested, 'return')} asked for without a pickup booked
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
              chips={late ? <Chip tone="negative">Pickup late</Chip> : null}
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
        description="Picked up and on their way back."
        href={OVERVIEW_LINKS.toReceive}
        noun={['return to receive', 'returns to receive']}
        empty="Nothing on its way back."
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
        description="Sizes in the shop with 3 or fewer left, fewest first."
        href={OVERVIEW_LINKS.lowStock}
        noun={['size low in stock', 'sizes low in stock']}
        empty="No sizes are running low."
      >
        {work.lowStock.rows.map((s) => (
          <WorkRow
            key={s.variantId}
            href={`/admin/stock/${s.variantId}`}
            title={stockTitle(s)}
            meta={s.waiting ? `${countLabel(s.waiting, 'Notify me request')} waiting.` : undefined}
            end={
              <>
                <span className="num">{s.stock}</span> left
              </>
            }
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Sold out, with Notify me requests"
        total={work.soldOutWaiting.total}
        shown={work.soldOutWaiting.rows.length}
        description="Customers waiting for these sizes, most requests first. They are told as soon as stock is added."
        href={OVERVIEW_LINKS.waiting}
        noun={['sold-out size waited for', 'sold-out sizes waited for']}
        empty="No one is waiting for a sold-out size."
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
        description="Checkouts waiting for their payment; the items are held until the time to pay runs out."
        href={OVERVIEW_LINKS.unpaid}
        noun={['unpaid order', 'unpaid orders']}
        empty="No checkouts are waiting for payment."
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
              meta={`${o.customer}, ${o.city}. Started ${stamp(o.startedAt)}. ${
                due ? (open ? `Items held until ${due.replace(/^at /, '')}.` : `The time to pay ran out ${due}.`) : 'No time to pay was set.'
              }`}
              end={<span className="price">{formatINR(o.total)}</span>}
            />
          )
        })}
      </WorkSection>
    </div>
  )
}
