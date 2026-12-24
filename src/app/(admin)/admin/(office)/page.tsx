import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { nameAndCity } from '@/lib/address'
import { countLabel, formatDay, formatStamp } from '@/lib/admin-format'
import { inSentence, istDateValue, newSizeShort, sentenceOf } from '@/lib/admin-orders'
import { recipientLabel, templateLabel } from '@/lib/admin-messages'
import { OVERVIEW_LINKS, dayLabel, ordersPlacedHref, rangeLabel } from '@/lib/admin-overview'
import { complaintDue } from '@/lib/complaints'
import { variantTitle } from '@/lib/admin-products'
import { formatTime } from '@/lib/dates'
import { formatINR } from '@/lib/money'
import { arrivalDate } from '@/lib/order-summary'
import { whyRefundDue } from '@/lib/refunds'
import { FIGURES_COUNT, excludedLine, nearestRupee, type Figures } from '@/lib/sales-figures'
import { addWorkingDays, workingDaysLeft, type WorkingCalendar } from '@/lib/working-days'
import { openingList } from '@/server/admin/before-opening'
import { FAILED_DAYS } from '@/server/admin/messages'
import { overviewFigures, overviewWork, type DayFigures, type OverviewFigures, type OverviewWork, type StockWorkRow } from '@/server/admin/overview'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { formatMobile } from '@/server/auth'
import { Count } from '@/ui/Count'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { FigureList } from '@/ui/admin/FigureList'
import { OrderChips } from '@/ui/admin/OrderChips'
import { PageHeader } from '@/ui/admin/PageHeader'
import { RefreshEachMinute } from '@/ui/admin/RefreshEachMinute'
import { Chip, ReturnChip, StatusChip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { Icon } from '@/ui/Icon'
import styles from './overview.module.css'
import { waitingForLine } from '@/lib/admin-sides'
import type { Side } from '@/lib/sides'
import { BeforeYouOpen } from './_shell/BeforeYouOpen'
import { TestModeNotice } from './_shell/TestModeNotice'
import { opensAtWords, plannedLine } from '@/lib/site/shop-status'
import { readShopStatus } from '@/server/shop-status'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { ReleaseOrderDialog } from '@/ui/admin/ReleaseOrderDialog'
import { Notice } from '@/ui/Notice'

/** A figure that adds up many orders, to the rupee. */
const rupees = (amount: number) => formatINR(nearestRupee(amount))

/** Whose order, return or review a line is about, as its first sentence: "Ananya Rao, Mumbai.", "Rohan M." (a sale at a stall has no city). */
const whose = (name: string, city: string) => `${nameAndCity(name, city).replace(/\.$/, '')}.`

export const metadata: Metadata = { title: 'Overview' }

/**
 * /admin: the overview. For managers and owners, Before you open until its list is done or hidden. For
 * the same (figures.view), today and the last seven days: orders,
 * sales including and excluding GST and the average order value, counted as Sales figures counts them.
 * For everyone, what needs attention: orders to pack, parcels coming back, deliveries running late, refunds due, returns to
 * pick up, to receive and to complete, low stock and out-of-stock sizes with Notify me requests,
 * unpaid orders, reviews to check, messages that could not be sent, drafts of the site. Each list shows
 * the first few and leads to its filtered list (OVERVIEW_LINKS). Read again each minute while it is in view.
 */
export default function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="The orders, returns and stock that need attention." />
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
  const [opening, figures, work, scope, status, settings] = await Promise.all([
    can(staff.role, 'settings.policies') ? openingList() : null,
    can(staff.role, 'figures.view') ? overviewFigures(now) : null,
    overviewWork(),
    getShopScope(),
    readShopStatus(now),
    getSettings(),
  ])
  return (
    <>
      <RefreshEachMinute />
      <div className={styles.notices}>
        <TestModeNotice />
        {status.planned ? (
          <Notice tone="info" title={plannedLine(status)!}>
            {status.opensAt ? `It ${status.planned === 'closed' ? 'opens again' : 'takes orders again'} automatically on ${opensAtWords(status.opensAt)}. ` : status.planned === 'closed' ? 'It then stays closed until you open it. ' : 'After that, no orders are taken until you open it. '}
            <Link href="/admin/settings/status">Change the shop status</Link>
          </Notice>
        ) : null}
        {status.mode === 'open' ? null : (
          <Notice tone="info" title={status.mode === 'closed' ? 'The shop is closed.' : 'The shop is not taking orders.'}>
            {status.opensAt ? `It opens automatically on ${opensAtWords(status.opensAt)}. ` : 'This applies until you open it. '}
            <Link href="/admin/settings/status">Change the shop status</Link>
          </Notice>
        )}
        {work.held ? (
          <Notice tone="info" title={`${countLabel(work.held.messages, 'message')} ${work.held.messages === 1 ? 'has' : 'have'} not been sent yet.`}>
            {work.held.problem} The next attempt is automatic.{' '}
            <Link href={OVERVIEW_LINKS.waitingMessages} prefetch={false}>
              View messages
            </Link>
          </Notice>
        ) : null}
      </div>
      {opening ? <BeforeYouOpen lines={opening} role={staff.role} now={now} /> : null}
      {figures ? <RecentSales figures={figures} /> : null}

      <h2 className={styles.workTitle}>Needs attention</h2>
      <WorkLists work={work} now={now} closed={scope.closed} canRelease={can(staff.role, 'orders.cancel')} checkDays={settings.policies.promises.returnCheckDays} calendar={settings.delivery} />
    </>
  )
}

/* ───────────────────────── Figures ───────────────────────── */

function RecentSales({ figures }: { figures: OverviewFigures }) {
  return (
    <>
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
          <PeriodFigures figures={figures.today} />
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
          <PeriodFigures figures={figures.week} />
        </AdminSection>
      </div>
      <DayByDay days={figures.days} today={figures.today.day} />
      <p className={styles.footnote}>
        {FIGURES_COUNT} Refunds are not deducted here. For refunds, other dates and sales by product, see <Link href="/admin/sales">Sales figures</Link>.
      </p>
    </>
  )
}

function PeriodFigures({ figures }: { figures: Figures }) {
  const excluded = excludedLine(figures)
  return (
    <>
      <FigureList
        items={[
          { label: 'Orders', count: figures.orders },
          { label: 'Sales, including GST', amount: figures.sales },
          { label: 'Sales, excluding GST', amount: figures.net },
          { label: 'Average order value', amount: figures.average },
        ]}
      />
      {excluded ? <p className={styles.cancelled}>{excluded}</p> : null}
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
          { key: 'orders', header: 'Orders', align: 'end', phone: 'title', cell: (d) => <Count n={d.orders} /> },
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
          <Count n={total} />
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

function WorkLists({ work, now, closed, canRelease, checkDays, calendar }: { work: OverviewWork; now: Date; closed: Side | null; canRelease: boolean; checkDays: number; calendar: WorkingCalendar }) {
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
            chips={<OrderChips order={o} />}
            meta={`${whose(o.customer, o.city)} ${countLabel(o.items, 'item')}, placed ${stamp(o.placedAt)}.`}
            end={<span className="price">{formatINR(o.total)}</span>}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Orders on hold"
        total={work.onHold.total}
        shown={work.onHold.rows.length}
        description="Not packed or dispatched until they are released."
        href={OVERVIEW_LINKS.onHold}
        noun={['order on hold', 'orders on hold']}
        empty="No orders on hold."
      >
        {work.onHold.rows.map((o) => (
          <WorkRow
            key={o.id}
            href={`/admin/orders/${o.number}`}
            title={<span className="num">{o.number}</span>}
            meta={`${sentenceOf(o.holdReason ?? '')} ${o.customer}, ${formatMobile(o.mobile)}. Placed ${stamp(o.placedAt)}.`}
            end={<span className="price">{formatINR(o.total)}</span>}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Parcels returning to us"
        total={work.comingBack.total}
        shown={work.comingBack.rows.length}
        description="Orders that could not be delivered, and are returning or have returned to us. Send them again, or cancel them."
        href={OVERVIEW_LINKS.comingBack}
        noun={['returning parcel', 'returning parcels']}
        empty="No parcels returning to us."
      >
        {work.comingBack.rows.map((o) => (
          <WorkRow
            key={o.id}
            href={`/admin/orders/${o.number}`}
            title={<span className="num">{o.number}</span>}
            chips={<OrderChips order={o} />}
            meta={`${whose(o.customer, o.city)} ${countLabel(o.items, 'item')}, placed ${stamp(o.placedAt)}.`}
            end={<span className="price">{formatINR(o.total)}</span>}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Deliveries running late"
        total={work.late.total}
        shown={work.late.rows.length}
        description="Past the delivery date given to the customer, the longest overdue first."
        href={OVERVIEW_LINKS.late}
        noun={['late delivery', 'late deliveries']}
        empty="No deliveries running late."
      >
        {work.late.rows.map((o) => (
          <WorkRow
            key={o.id}
            href={`/admin/orders/${o.number}`}
            title={<span className="num">{o.number}</span>}
            chips={
              <>
                <StatusChip kind="order" status={o.status} />
                <OrderChips order={o} />
              </>
            }
            meta={`${whose(o.customer, o.city)} ${countLabel(o.items, 'item')}, placed ${stamp(o.placedAt)}.`}
            end={<span className={styles.late}>Due {inSentence(formatDay(arrivalDate(o.estimatedDelivery), now))}</span>}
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
                : `Payment received ${whyRefundDue(r.placed)}. Refund due since ${stamp(r.since)}.`
            }
            end={<span className="price">{formatINR(r.amount)}</span>}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Complaints to answer"
        total={work.complaints.total}
        shown={work.complaints.rows.length}
        description="Longest waiting first."
        href={OVERVIEW_LINKS.complaints}
        noun={['complaint to answer', 'complaints to answer']}
        empty="No complaints to answer."
      >
        {work.complaints.rows.map((c) => (
          <WorkRow
            key={c.number}
            href={`/admin/complaints/${c.number}`}
            title={<span className="num">{c.number}</span>}
            meta={`${c.name}. ${complaintDue(c, now)!.text}.`}
            chips={complaintDue(c, now)!.late ? <Chip tone="negative">Overdue</Chip> : undefined}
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
              chips={
                <>
                  {late ? <Chip tone="negative">Pickup overdue</Chip> : null}
                  {r.short ? <Chip tone="negative">{newSizeShort(r.short)}</Chip> : null}
                </>
              }
              meta={`${whose(r.customer, r.city)} ${countLabel(r.items, 'item')} from order ${r.orderNumber}.`}
              end={r.pickupDate ? <span className={late ? styles.late : undefined}>{r.pickupDate === today ? 'Today' : dayLabel(r.pickupDate)}</span> : null}
            />
          )
        })}
      </WorkSection>

      <WorkSection
        title="Returns to receive"
        total={work.toReceive.total}
        shown={work.toReceive.rows.length}
        description="Picked up, or sent by the customer, oldest first."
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
            chips={
              <>
                {r.sentBy === 'customer' ? <ReturnChip ret={r} /> : null}
                {r.resolution === 'exchange' ? <Chip tone="neutral">Exchange</Chip> : null}
                {r.short ? <Chip tone="negative">{newSizeShort(r.short)}</Chip> : null}
              </>
            }
            meta={`${whose(r.customer, r.city)} ${countLabel(r.items, 'item')} from order ${r.orderNumber}.`}
            end={r.resolution === 'refund' ? <span className="price">{formatINR(r.refundAmount)}</span> : null}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Returns to complete"
        total={work.toClose.total}
        shown={work.toClose.rows.length}
        description={`Received, or refunded with a parcel still to send, oldest first. Customers are told that returns are checked within ${countLabel(checkDays, 'working day')}.`}
        href={OVERVIEW_LINKS.toClose}
        noun={['return to complete', 'returns to complete']}
        empty="No returns to complete."
      >
        {work.toClose.rows.map((r) => {
          const left = r.receivedAt ? workingDaysLeft(now, addWorkingDays(r.receivedAt, checkDays, 'shop', calendar), 'shop', calendar) : null
          const refunded = r.status === 'refunded'
          return (
            <WorkRow
              key={r.id}
              href={`/admin/returns/${r.number}`}
              title={
                <>
                  Return <span className="num">{r.number}</span>
                </>
              }
              chips={
                <>
                  {r.resolution === 'exchange' ? <Chip tone="neutral">Exchange</Chip> : null}
                  {refunded ? (
                    <Chip tone="attention">Parcel to send</Chip>
                  ) : left === null ? (
                    <Chip tone="negative">Overdue</Chip>
                  ) : (
                    <Chip tone={left ? 'neutral' : 'attention'}>{left ? `${countLabel(left, 'working day')} left` : 'Due today'}</Chip>
                  )}
                  {r.short ? <Chip tone="negative">{newSizeShort(r.short)}</Chip> : null}
                </>
              }
              meta={`${whose(r.customer, r.city)} ${countLabel(r.items, 'item')} from order ${r.orderNumber}${r.receivedAt ? `, received ${stamp(r.receivedAt)}` : ''}.`}
              end={r.refundAmount && !refunded ? <span className="price">{formatINR(r.refundAmount)}</span> : null}
            />
          )
        })}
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
              meta={`${whose(o.customer, o.city)} Checkout started ${stamp(o.startedAt)}. ${
                due ? (open ? `Items reserved until ${due.replace(/^at /, '')}.` : `Payment deadline passed ${due}.`) : 'No payment deadline.'
              }`}
              end={<span className="price">{formatINR(o.total)}</span>}
              action={
                canRelease ? <ReleaseOrderDialog number={o.number} payable={open} variant="text" /> : null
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
            meta={`${whose(r.name, r.city)} Written ${stamp(r.writtenAt)}.`}
            end={
              <>
                <span className="num">{r.rating}</span> out of 5
              </>
            }
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Messages not sent"
        total={work.failed.total}
        shown={work.failed.rows.length}
        description={`Could not be sent in the last ${FAILED_DAYS} days, latest first. Check the address with the customer, or send the message again.`}
        href={OVERVIEW_LINKS.failedMessages}
        noun={['failed message', 'failed messages']}
        empty="No failed messages."
      >
        {work.failed.rows.map((m) => (
          <WorkRow
            key={m.id}
            href={`/admin/messages?state=failed&q=${encodeURIComponent(m.recipient)}`}
            title={templateLabel(m.template)}
            meta={`To ${recipientLabel(m.recipient)}, ${stamp(m.createdAt)}.${m.problem ? ` ${m.problem}` : ''}`}
          />
        ))}
      </WorkSection>

      <WorkSection
        title="Drafts waiting"
        total={work.drafts.total}
        shown={work.drafts.rows.length}
        description="Changes to the site that are not in the shop yet, latest first."
        href="/admin/site"
        noun={['draft', 'drafts']}
        empty="No drafts waiting."
      >
        {work.drafts.rows.map((d) => (
          <WorkRow
            key={d.officeHref}
            href={d.officeHref}
            title={d.label}
            meta={`Saved ${stamp(d.updatedAt)}${d.updatedBy ? ` by ${d.updatedBy}` : ''}.`}
            end={
              d.previewHref ? (
                <a href={d.previewHref} target="_blank" rel="noopener" className={styles.preview}>
                  Preview<span className="visually-hidden"> {d.label}</span>
                </a>
              ) : null
            }
          />
        ))}
      </WorkSection>
    </div>
  )
}
