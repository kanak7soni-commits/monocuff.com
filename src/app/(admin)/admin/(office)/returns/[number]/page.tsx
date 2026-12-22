import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { payRefundAction } from '@/app/actions/admin/orders'
import { cancelReturnAction, markExchangedAction, markPickedUpAction, markReceivedAction, refundReturnAction } from '@/app/actions/admin/returns'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { RETURN_CANCEL_REASONS, auditDetail, canCancelReturn, capitalise, inSentence, isReturnNumber, lineTitle, nextReturnStep } from '@/lib/admin-orders'
import { formatWeekdayDate } from '@/lib/dates'
import { formatINR } from '@/lib/money'
import { feesToRefundByHand, refundRouteForStaff, refundSpeed, refundWindow } from '@/lib/refunds'
import { can, type StaffRole } from '@/server/admin/permissions'
import { getReturnDetail, type ReturnDetail, type ReturnLineView } from '@/server/admin/returns'
import { requireStaff } from '@/server/admin/session'
import { formatMobile } from '@/server/auth'
import { getSettings } from '@/server/site'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { ReceiveReturnDialog } from '@/ui/admin/ReceiveReturnDialog'
import { RefundDialog } from '@/ui/admin/RefundDialog'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { Timeline } from '@/ui/admin/Timeline'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import styles from '../../orders/[number]/order.module.css'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isReturnNumber(number) ? `Return ${number}` : 'Return' }
}

/**
 * /admin/returns/RT-0120: one return. The next step is the primary action (Mark picked up, Mark
 * received, Refund, Mark exchanged); cancelling (before pickup) and refunding are for managers and
 * owners. Below: the items with the customer's reasons and what came back, the pickup, the refund
 * and the audit trail.
 */
export default function ReturnPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Return" breadcrumbs={[{ label: 'Returns', href: '/admin/returns' }, { label: 'Return' }]} />
          <Skeleton lines={10} />
        </>
      }
    >
      <ReturnOffice params={params} />
    </Suspense>
  )
}

function Amount({ value }: { value: number }) {
  return <span className="price">{formatINR(value)}</span>
}

const pickupDay = (date: string) => formatWeekdayDate(new Date(`${date}T12:00:00+05:30`))

async function ReturnOffice({ params }: { params: Params }) {
  const { number } = await params
  const staff = await requireStaff('returns.view', `/admin/returns/${encodeURIComponent(number)}`)
  const [detail, settings] = await Promise.all([isReturnNumber(number) ? getReturnDetail(number) : null, getSettings()])
  // The promises staff repeat to the customer are the store's now (Settings, Policies).
  const { promises } = settings.policies
  if (!detail) notFound()
  const { ret, order } = detail
  const now = new Date()
  const exchanges = detail.lines.filter((l) => l.exchangeSize)
  const kind = exchanges.length === detail.lines.length ? 'exchange' : 'return'
  // A return refunds the items only. When the fault is ours (damaged, not as described, the wrong
  // item) the help page and the terms promise the fees back too, and staff refund them by hand.
  const feesToo =
    ret.status !== 'cancelled' && detail.money.refundable > 0
      ? feesToRefundByHand(order.fees, detail.lines.map((l) => ({ reason: l.reason, exchange: !!l.exchangeSize })))
      : null

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Returns', href: '/admin/returns' }, { label: ret.number }]}
        title={
          <>
            Return <span className="num">{ret.number}</span>
          </>
        }
        status={
          <>
            <StatusChip kind="return" status={ret.status} />
            <Chip tone="neutral">{kind === 'exchange' ? 'Exchange' : exchanges.length ? 'Refund and exchange' : 'Refund'}</Chip>
          </>
        }
        description={`Requested ${inSentence(formatStamp(ret.createdAt, now))} by ${order.customer} for order ${order.number}`}
        actions={<ReturnActions detail={detail} role={staff.role} />}
      />

      <div className={styles.grid}>
        <div className={styles.main}>
          <AdminSection title="Items" description={countLabel(detail.lines.reduce((t, l) => t + l.quantity, 0), 'item')}>
            {exchanges.length && (ret.status === 'requested' || ret.status === 'pickup_scheduled') ? (
              <Notice tone="info" title="Exchange at pickup.">
                The courier delivers {exchanges.map((l) => `size ${l.exchangeSize}`).join(' and ')} when collecting the return. Stock is deducted when you mark the
                return as picked up.
              </Notice>
            ) : null}
            <DataTable<ReturnLineView>
              caption={`Items in return ${ret.number}`}
              rows={detail.lines}
              rowKey={(l) => l.id}
              columns={[
                {
                  key: 'item',
                  header: 'Item',
                  phone: 'title',
                  cell: (l) => (
                    <span className={styles.item}>
                      <Image src={l.imageSrc} alt={l.imageAlt} width={48} height={60} sizes="48px" quality={60} className={styles.thumb} />
                      <span className={styles.itemText}>
                        <span className={styles.itemName}>{l.name}</span>
                        <span className={styles.muted}>
                          {l.colourName}, {l.sizeLabel.charAt(0).toLowerCase()}
                          {l.sizeLabel.slice(1)}
                        </span>
                      </span>
                    </span>
                  ),
                },
                { key: 'qty', header: 'Qty', align: 'end', width: '4rem', cell: (l) => <span className="num">{l.quantity}</span> },
                {
                  key: 'reason',
                  header: 'Reason',
                  cell: (l) => (
                    <span className={styles.itemText}>
                      <span>{l.reason}</span>
                      {l.comment ? <span className={styles.muted}>“{l.comment}”</span> : null}
                    </span>
                  ),
                },
                {
                  key: 'for',
                  header: 'Outcome',
                  cell: (l) =>
                    l.exchangeSize ? (
                      <span className={styles.itemText}>
                        <span>Exchange for size {l.exchangeSize}</span>
                        {l.exchangeStock !== null && (ret.status === 'requested' || ret.status === 'pickup_scheduled') ? (
                          <span className={styles.muted}>{l.exchangeStock > 0 ? `${l.exchangeStock} in stock` : 'Out of stock'}</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className={styles.itemText}>
                        <span>Refund</span>
                        <Amount value={l.unitPrice * l.quantity} />
                      </span>
                    ),
                },
                {
                  key: 'received',
                  header: 'Received',
                  cell: (l) =>
                    l.received ? (
                      <span className={styles.itemText}>
                        <span>{l.received.restocked ? 'Returned to stock' : 'Not returned to stock'}</span>
                        {l.received.note ? <span className={styles.muted}>{l.received.note}</span> : null}
                      </span>
                    ) : (
                      'Not yet'
                    ),
                },
              ]}
            />
          </AdminSection>

          {ret.refundAmount > 0 || detail.refunds.length ? (
            <AdminSection title="Refund">
              {feesToo ? (
                <Notice tone="info" title="Refund the fees separately.">
                  Return reason: {feesToo.reasons.map((r) => `“${r}”`).join(' and ')}. After checking the item, refund {feesToo.words} with Issue refund
                  on order{' '}
                  <Link href={`/admin/orders/${order.number}`}>
                    <span className="num">{order.number}</span>
                  </Link>
                  . The refund for this return covers the items only.
                </Notice>
              ) : null}
              <KeyValue
                items={[
                  { label: 'Refund amount', value: ret.refundAmount ? <Amount value={ret.refundAmount} /> : 'None, exchange only' },
                  {
                    label: 'Refund to',
                    value: ret.refundAmount ? capitalise(order.refundsTo) : null,
                  },
                  { label: 'Expected by', value: ret.refundExpectedBy ? pickupDay(ret.refundExpectedBy) : null, hint: ret.status === 'refunded' ? undefined : `Within ${refundWindow(refundSpeed('original', order.paymentMethod), promises)} of the refund` },
                ]}
                empty="Not yet"
              />
              {detail.refunds.length ? (
                <DataTable
                  caption={`Refunds for return ${ret.number}`}
                  rows={detail.refunds}
                  rowKey={(r) => r.id}
                  columns={[
                    { key: 'amount', header: 'Amount', phone: 'title', cell: (r) => <Amount value={r.amount} /> },
                    { key: 'status', header: 'Status', phone: 'title', cell: (r) => <StatusChip kind="refund" status={r.status} /> },
                    { key: 'to', header: 'To', cell: (r) => refundRouteForStaff(r.method, r.payee) },
                    { key: 'by', header: 'Recorded', cell: (r) => `${formatStamp(r.createdAt, now)} by ${r.staffName}` },
                    { key: 'ref', header: 'Reference', cell: (r) => r.providerRef ?? 'None' },
                  ]}
                />
              ) : null}
            </AdminSection>
          ) : null}

          <AdminSection title="History" description="Changes made by staff, newest first.">
            <Timeline
              entries={detail.history.map((entry) => ({
                id: entry.id,
                at: entry.createdAt,
                title: entry.label,
                by: entry.staff.name,
                detail: auditDetail(entry.action, entry.detail),
              }))}
              empty="No changes yet."
              now={now}
            />
          </AdminSection>
        </div>

        <aside className={styles.side} aria-label="Pickup and order">
          <AdminSection title="Pickup">
            <KeyValue
              layout="stacked"
              items={[
                { label: 'Day', value: ret.pickupDate ? pickupDay(ret.pickupDate) : null, hint: ret.pickupDate ? promises.pickupHours.replace(/^between/, 'Between') : undefined },
                {
                  label: 'From',
                  value: (
                    <span className={styles.addressLines}>
                      <span>{ret.pickupAddress.fullName}</span>
                      <span>{ret.pickupAddress.line1}</span>
                      <span>{ret.pickupAddress.line2}</span>
                      {ret.pickupAddress.landmark ? <span>Landmark: {ret.pickupAddress.landmark}</span> : null}
                      <span>
                        {ret.pickupAddress.city}, {ret.pickupAddress.stateName} <span className="num">{ret.pickupAddress.pin}</span>
                      </span>
                      <span>
                        Mobile <span className="num">{formatMobile(ret.pickupAddress.mobile)}</span>
                      </span>
                    </span>
                  ),
                },
              ]}
              empty="Not scheduled"
            />
          </AdminSection>
          <AdminSection title="Order">
            <KeyValue
              layout="stacked"
              items={[
                {
                  label: 'Order',
                  value: (
                    <Link href={`/admin/orders/${order.number}`}>
                      <span className="num">{order.number}</span>
                    </Link>
                  ),
                },
                { label: 'Customer', value: order.customer, hint: order.email },
                { label: 'Returns until', value: order.returnUntil ? formatWeekdayDate(order.returnUntil) : null },
              ]}
            />
          </AdminSection>
        </aside>
      </div>
    </>
  )
}

/** The return's steps, by its state: the next one as the primary button. */
function ReturnActions({ detail, role }: { detail: ReturnDetail; role: StaffRole }) {
  const { ret, order } = detail
  const step = nextReturnStep(ret.status, ret.refundAmount)
  const n = ret.number
  const money = detail.money
  // A refund the payment provider did not answer is paid as it stands, never recorded a second time.
  const waiting = detail.refunds.find((r) => r.status === 'pending') ?? null
  const handOver = detail.lines.filter((l) => l.exchangeSize)
  return (
    <>
      {step === 'pick_up' ? (
        <ConfirmDialog
          trigger={{ label: 'Mark as picked up', variant: 'primary' }}
          title={`Mark return ${n} as picked up?`}
          confirmLabel={`Mark return ${n} as picked up`}
          pendingLabel="Saving"
          hidden={{ number: n }}
          action={markPickedUpAction}
        >
          <p>
            Confirm only after the courier has collected the return.
            {handOver.length
              ? ` ${handOver.map((l) => `Size ${l.exchangeSize}`).join(' and ')}, delivered at pickup, ${handOver.length === 1 ? 'is' : 'are'} deducted from stock.`
              : ''}{' '}
            An email and an SMS are queued for the customer.
          </p>
        </ConfirmDialog>
      ) : null}
      {step === 'receive' ? (
        <ReceiveReturnDialog
          number={n}
          action={markReceivedAction}
          lines={detail.lines.map((l) => ({
            id: l.id,
            title: lineTitle(l),
            quantity: l.quantity,
            reason: l.reason,
            exchange: l.exchangeSize ? `Exchanged for size ${l.exchangeSize}` : null,
          }))}
        />
      ) : null}
      {step === 'refund' ? (
        can(role, 'refunds.issue') ? (
          waiting ? (
            <ConfirmDialog
              trigger={{ label: `Pay refund of ${formatINR(waiting.amount)}`, variant: 'primary' }}
              title="Pay this refund?"
              confirmLabel={`Pay refund of ${formatINR(waiting.amount)}`}
              pendingLabel="Paying refund"
              hidden={{ refundId: waiting.id }}
              action={payRefundAction}
              fields={[
                {
                  name: 'reference',
                  label: 'Refund reference',
                  optional: true,
                  hint: 'Enter only if you have already made this refund in the payment provider’s dashboard. It will be recorded as paid.',
                  autoComplete: 'off',
                  maxLength: 64,
                },
              ]}
            >
              <p>
                This refund was recorded {inSentence(formatStamp(waiting.createdAt, new Date()))}, but the payment provider did not respond. The refund will be paid to{' '}
                {order.refundsTo} through the payment provider. The return is then marked as refunded, and a message is queued for the customer with the amount and when to expect it.
              </p>
            </ConfirmDialog>
          ) : (
            <RefundDialog
              title="Refund return"
              confirmLabel={`Refund return ${n}`}
              trigger={{ label: `Refund ${formatINR(Math.min(ret.refundAmount, money.refundable))}`, variant: 'primary' }}
              hidden={{ number: n }}
              action={refundReturnAction}
              amount={Math.min(ret.refundAmount, money.refundable)}
              max={Math.min(ret.refundAmount, money.refundable)}
              maxNote="This is the value of the items returned for a refund, excluding delivery and cash on delivery fees. If an item was faulty or incorrect, also refund the fees with Issue refund on the order. If an item was returned damaged, refund less and give the reason in the note."
              paidBy={order.paymentMethod}
              original={`${capitalise(order.refundsTo)}, through the payment provider`}
              intro="The refund is processed immediately. The return is marked as refunded, and a message is queued for the customer with the amount, where it will be paid and when to expect it."
            />
          )
        ) : (
          <p className={styles.muted}>A manager or owner can issue this refund.</p>
        )
      ) : null}
      {step === 'exchange' ? <ActionButton label="Mark as exchanged" pendingLabel="Marking as exchanged" action={markExchangedAction} hidden={{ number: n }} /> : null}
      {can(role, 'returns.cancel') && canCancelReturn(ret.status) ? (
        <ConfirmDialog
          trigger={{ label: 'Cancel return', variant: 'secondary' }}
          title={`Cancel return ${n}?`}
          confirmLabel={`Cancel return ${n}`}
          pendingLabel="Cancelling return"
          cancelLabel="Keep return"
          hidden={{ number: n }}
          action={cancelReturnAction}
          fields={[
            { name: 'reason', label: 'Reason', kind: 'select', options: RETURN_CANCEL_REASONS },
            { name: 'note', label: 'Note', kind: 'textarea', optional: true, hint: 'Visible to staff only.', maxLength: 500 },
          ]}
        >
          <p>The pickup is cancelled and a message is queued for the customer. They can return the items again within the return window.</p>
        </ConfirmDialog>
      ) : null}
    </>
  )
}
