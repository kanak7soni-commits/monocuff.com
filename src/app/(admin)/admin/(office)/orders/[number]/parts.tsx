import Image from 'next/image'
import Link from 'next/link'
import { addNoteAction, addTrackingAction, cancelOrderAction, issueRefundAction, markDeliveredAction, markPackedAction, payRefundAction, shipOrderAction } from '@/app/actions/admin/orders'
import { sendMessageAction } from '@/app/actions/admin/messages'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { templateLabel, CHANNEL_LABELS, recipientLabel } from '@/lib/admin-messages'
import {
  carriers,
  REFUND_REASONS,
  TRACKING_KINDS,
  auditDetail,
  canCancelOrder,
  canMarkDelivered,
  daysBetween,
  inSentence,
  istDateValue,
  lineTitle,
  nextOrderStep,
  refundBackTo,
  refundReasonsFor,
} from '@/lib/admin-orders'
import { OWN_DELIVERY } from '@/lib/courier'
import { isInterState, orderSeller } from '@/lib/invoice'
import { formatINR } from '@/lib/money'
import { arrivalLabel, orderDiscountLabel, paymentChoice, paymentMethodDetail } from '@/lib/order-summary'
import { deliveryHeadline, isDispatched, timelineFor } from '@/lib/order-status'
import { refundRouteForStaff } from '@/lib/refunds'
import { offersWhatsapp } from '@/lib/site/settings'
import { stateByCode } from '@/lib/states'
import type { MessageRow } from '@/server/admin/messages'
import type { OrderDetail } from '@/server/admin/orders'
import { can, type StaffRole } from '@/server/admin/permissions'
import { paymentRefundDue, paymentTook } from '@/server/admin/refunds'
import { formatMobile } from '@/server/auth'
import type { AddressSnapshot, PaymentEvent } from '@/server/db/schema'
import { getSettings } from '@/server/site'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { CancelOrderDialog } from '@/ui/admin/CancelOrderDialog'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { MessageBody } from '@/ui/admin/MessageBody'
import { MessageStatus } from '@/ui/admin/MessageStatus'
import { NoteForm } from '@/ui/admin/NoteForm'
import { RefundDialog } from '@/ui/admin/RefundDialog'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { Timeline, TrackingTimeline } from '@/ui/admin/Timeline'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import { Typeset } from '@/ui/Typeset'
import styles from './order.module.css'

type Line = OrderDetail['lines'][number]
type Payment = OrderDetail['payments'][number]

/** An amount in a sentence or cell, in the shop font (never "Free" for nothing). */
function Amount({ value }: { value: number }) {
  return <span className="price">{formatINR(value)}</span>
}

/** The GST inside a fee, at the rate it was charged at (the highest among the order's lines): "GST ₹3.76 at 5%". */
function FeeGst({ tax, rate }: { tax: number; rate: number }) {
  return (
    <span className={styles.muted}>
      GST <Amount value={tax} /> at {rate}%
    </span>
  )
}

/** "Card ending 1111", "UPI, ananyarao@okicici": how the order's own payment was made. */
function paidWith(detail: OrderDetail): { method: Payment['method'] | null; words: string } {
  const own = detail.payments.find((p) => paymentTook(p) && !paymentRefundDue(p)) ?? detail.payments.at(-1)
  return own ? { method: own.method, words: paymentMethodDetail(own) } : { method: detail.order.paymentMethod, words: 'No payment' }
}

function ownPayment(detail: OrderDetail): Payment | null {
  return detail.payments.find((p) => paymentTook(p) && !paymentRefundDue(p)) ?? null
}

/** "₹68,500 paid; ₹12,800 refunded." (and what is recorded but not yet paid) */
function paidNote(detail: OrderDetail): string {
  const { paid, processed, pending } = detail.money
  // The fees were paid with the goods (STITCHFORD.md §5): a return refunds the goods only, so say what they were.
  const { deliveryFee, codFee } = detail.order
  const fees = [deliveryFee ? `${formatINR(deliveryFee)} for delivery` : null, codFee ? `${formatINR(codFee)} for cash on delivery` : null].filter(Boolean)
  const parts = [`${formatINR(paid)} paid${paid > 0 && fees.length ? `, including ${fees.join(' and ')}` : ''}`]
  if (processed > 0) parts.push(`${formatINR(processed)} refunded`)
  if (pending > 0) parts.push(`${formatINR(pending)} refund due`)
  return `${parts.join('; ')}.`
}

/* ───────────────────────── Actions ───────────────────────── */

/**
 * The order's steps, by its state: the next one as the primary button, the others outlined.
 * Cancelling and refunding appear for managers and owners only (the server checks again).
 */
export async function OrderActions({ detail, role, now }: { detail: OrderDetail; role: StaffRole; now: Date }) {
  const { couriers, deliveryCode } = (await getSettings()).delivery
  const { order, money } = detail
  const n = order.number
  const step = nextOrderStep(order.status)
  const today = istDateValue(now)
  const arrives = daysBetween(today, order.estimatedDelivery) >= 0 ? order.estimatedDelivery : today
  const pay = paidWith(detail)

  return (
    <>
      {step === 'pack' ? <ActionButton label="Mark as packed" pendingLabel="Marking as packed" action={markPackedAction} hidden={{ number: n }} /> : null}

      {step === 'ship' ? (
        <ConfirmDialog
          trigger={{ label: 'Mark as dispatched', variant: 'primary' }}
          title="Mark as dispatched"
          confirmLabel={`Mark order ${n} as dispatched`}
          pendingLabel="Saving"
          hidden={{ number: n }}
          action={shipOrderAction}
          fields={[
            { name: 'carrier', label: 'Courier', kind: 'select', options: carriers(couriers).map((c) => ({ value: c, label: c })), defaultValue: carriers(couriers)[0] },
            { name: 'awb', label: 'AWB', hint: `The tracking number on the courier’s label. Leave blank for ${OWN_DELIVERY}.`, autoComplete: 'off', maxLength: 40 },
            ...(deliveryCode === 'courier'
              ? [{ name: 'code', label: 'Delivery code', optional: true, hint: 'Enter only if the courier has provided one. It is sent to the customer’s mobile only.', autoComplete: 'off', maxLength: 10 } as const]
              : []),
            {
              name: 'arrives',
              label: 'Delivery date',
              kind: 'date',
              defaultValue: arrives,
              hint: `Estimated at checkout: ${arrivalLabel(order.estimatedDelivery)}. The customer receives this date in the dispatch message.`,
            },
          ]}
        >
          <p>The customer receives the tracking number and GST invoice by email{deliveryCode === 'none' ? '' : ', and the delivery code on their mobile'}.</p>
        </ConfirmDialog>
      ) : null}

      {canMarkDelivered(order.status) ? (
        <>
          <ConfirmDialog
            trigger={{ label: 'Add tracking update', variant: step === 'track' ? 'primary' : 'secondary' }}
            title="Add tracking update"
            confirmLabel="Add tracking update"
            pendingLabel="Saving"
            hidden={{ number: n }}
            action={addTrackingAction}
            fields={[
              { name: 'kind', label: 'Status', kind: 'select', options: TRACKING_KINDS, defaultValue: 'in_transit' },
              { name: 'place', label: 'Location', optional: true, hint: `As shown in the courier’s tracking. If left blank when out for delivery, ${order.shippingAddress.city} is shown.`, maxLength: 80 },
              { name: 'at', label: 'Date and time', kind: 'datetime-local', optional: true, hint: 'Leave blank to use the current time.' },
              { name: 'arrives', label: 'New delivery date', kind: 'date', optional: true, hint: 'Enter only if the date has changed. A message is queued for the customer.' },
            ]}
          >
            <p>The update appears in the customer’s order tracking. Out for delivery also sends the customer a message{detail.shipment?.deliveryCode ? ' with their delivery code' : ''}.</p>
          </ConfirmDialog>
          <ConfirmDialog
            trigger={{ label: 'Mark as delivered', variant: step === 'deliver' ? 'primary' : 'secondary' }}
            title="Mark as delivered"
            confirmLabel={`Mark order ${n} as delivered`}
            pendingLabel="Saving"
            hidden={{ number: n }}
            action={markDeliveredAction}
            fields={[{ name: 'at', label: 'Delivered at', kind: 'datetime-local', optional: true, hint: 'As confirmed by the courier. Leave blank to use the current time.' }]}
          >
            {order.paymentMethod === 'cod' ? (
              <p>
                <Amount value={order.total} /> will be recorded as collected in cash.
              </p>
            ) : null}
            <p>A message is queued for the customer, with the last date for returns.</p>
          </ConfirmDialog>
        </>
      ) : null}

      {can(role, 'orders.cancel') && canCancelOrder(order.status) ? (
        <CancelOrderDialog number={n} action={cancelOrderAction} lines={detail.lines.map((l) => ({ id: l.id, title: lineTitle(l), quantity: l.quantity }))}>
          <p>
            {money.refundable > 0 ? (
              <>
                A refund of <Amount value={money.refundable} />
                {order.deliveryFee || order.codFee ? ', including all fees,' : ''} will be due to {refundBackTo(ownPayment(detail))}.
              </>
            ) : (
              'No payment was taken, so no refund is due.'
            )}
          </p>
          <p>An email and a mobile message with the reason are queued for the customer. This cannot be undone.</p>
        </CancelOrderDialog>
      ) : null}

      {can(role, 'refunds.issue') && money.refundable > 0 && order.status !== 'pending_payment' ? (
        <RefundDialog
          title="Issue refund"
          confirmLabel={`Refund order ${n}`}
          trigger={{ label: 'Issue refund', variant: 'secondary' }}
          hidden={{ number: n }}
          action={issueRefundAction}
          amount={Math.max(0, money.refundable - money.due)}
          max={money.refundable}
          maxNote={paidNote(detail)}
          paidBy={pay.method}
          original={`${pay.words}, through the payment provider`}
          reasons={refundReasonsFor(order)}
          intro="The refund is processed immediately. A message is queued for the customer, with the amount and when to expect it."
        />
      ) : null}

      {isDispatched(order.status) ? (
        <Button href={`/admin/orders/${n}/invoice`} variant="secondary">
          GST invoice
        </Button>
      ) : null}
    </>
  )
}

/* ───────────────────────── Items ───────────────────────── */

export async function ItemsSection({ detail }: { detail: OrderDetail }) {
  const { order, lines, skus } = detail
  // CGST + SGST or IGST as the order was taxed (the seller kept with it; a GSTIN changed since applies to new orders only).
  const interState = isInterState(order, orderSeller(order))
  return (
    <AdminSection title="Items" description={countLabel(lines.reduce((t, l) => t + l.quantity, 0), 'item')}>
      <DataTable<Line>
        caption={`Items in order ${order.number}`}
        rows={lines}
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
                  {l.variantId && skus[l.variantId] ? (
                    <span className={styles.muted}>
                      SKU <span className="num">{skus[l.variantId]}</span>
                    </span>
                  ) : null}
                </span>
              </span>
            ),
          },
          { key: 'qty', header: 'Qty', align: 'end', width: '4rem', cell: (l) => <span className="num">{l.quantity}</span> },
          // Packing on a phone needs the item, its size and SKU, and how many: the tax columns wait for a wider screen.
          { key: 'hsn', header: 'HSN', width: '6.5rem', phone: 'hide', cell: (l) => <span className="num">{l.hsn}</span> },
          {
            key: 'gst',
            header: 'GST',
            align: 'end',
            phone: 'hide',
            cell: (l) => (
              <span className={styles.stack}>
                <Amount value={l.tax} />
                <span className={styles.muted}>
                  {l.gstRate}% {interState ? 'IGST' : 'CGST and SGST'}
                </span>
              </span>
            ),
          },
          { key: 'taxable', header: 'Taxable value', align: 'end', phone: 'hide', cell: (l) => <Amount value={l.taxable} /> },
          ...(order.discount
            ? [{ key: 'discount', header: 'Discount', align: 'end' as const, phone: 'hide' as const, cell: (l: Line) => (l.discount ? <Amount value={-l.discount} /> : 'None') }]
            : []),
          { key: 'total', header: 'Total', align: 'end', cell: (l) => <Amount value={l.unitPrice * l.quantity - l.discount} /> },
        ]}
      />
      <dl className={styles.totals}>
        <div>
          <dt>Subtotal</dt>
          <dd>
            <Amount value={order.subtotal} />
          </dd>
        </div>
        {order.discount ? (
          <div>
            <dt>
              <Typeset text={orderDiscountLabel(order) ?? 'Discount'} />
            </dt>
            <dd>
              <Amount value={-order.discount} />
              {order.discountCode && order.discountLabel ? (
                <span className={styles.muted}>
                  <Typeset text={order.discountLabel} />
                </span>
              ) : null}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{order.deliveryMethod === 'express' ? 'Express delivery' : 'Delivery'}</dt>
          <dd>
            {order.deliveryFee ? <Amount value={order.deliveryFee} /> : <span className="price">Free</span>}
            {order.deliveryFee ? <FeeGst tax={order.deliveryFeeTax} rate={order.feeGstRate} /> : null}
          </dd>
        </div>
        {order.codFee ? (
          <div>
            <dt>Cash on delivery fee</dt>
            <dd>
              <Amount value={order.codFee} />
              <FeeGst tax={order.codFeeTax} rate={order.feeGstRate} />
            </dd>
          </div>
        ) : null}
        <div className={styles.grand}>
          <dt>Total</dt>
          <dd>
            <Amount value={order.total} />
          </dd>
        </div>
        <div className={styles.gst}>
          <dt>GST included</dt>
          <dd>
            <Amount value={order.taxTotal} />
            <span className={styles.muted}>
              {interState ? (
                <>
                  IGST <Amount value={order.igst} />
                </>
              ) : (
                <>
                  CGST <Amount value={order.cgst} />, SGST <Amount value={order.sgst} />
                </>
              )}
            </span>
          </dd>
        </div>
      </dl>
    </AdminSection>
  )
}

/* ───────────────────────── Delivery ───────────────────────── */

export async function DeliverySection({ detail, now }: { detail: OrderDetail; now: Date }) {
  const { order, shipment } = detail
  const delivered = shipment?.events.find((e) => e.label === 'Delivered')
  const headline = deliveryHeadline({ status: order.status, estimatedDelivery: order.estimatedDelivery, deliveredAt: delivered ? new Date(delivered.at) : null }, now)
  const timeline = timelineFor({
    status: order.status,
    placedAt: order.placedAt,
    createdAt: order.createdAt,
    estimatedDelivery: order.estimatedDelivery,
    shipmentEvents: shipment?.events,
    packedAt: order.updatedAt,
  })
  return (
    <AdminSection title="Delivery" description={order.status === 'cancelled' ? 'Cancelled before dispatch.' : headline}>
      <div className={styles.split}>
        <KeyValue
          items={[
            { label: 'Method', value: order.deliveryMethod === 'express' ? 'Express' : 'Standard', hint: order.deliveryFee ? formatINR(order.deliveryFee) : 'Free' },
            { label: 'Delivery date', value: arrivalLabel(order.estimatedDelivery) },
            { label: 'Courier', value: shipment?.carrier ?? null },
            { label: 'AWB', value: shipment?.awb ? <span className="num">{shipment.awb}</span> : null },
            {
              label: 'Delivery code',
              value: shipment?.deliveryCode ? <span className="num">{shipment.deliveryCode}</span> : null,
              hint: shipment?.deliveryCode ? 'In the customer’s dispatch message, for the courier to verify on delivery.' : undefined,
            },
          ]}
          empty={shipment ? 'None' : 'Not yet available'}
        />
        <div>
          <p className={styles.address}>
            <strong>Deliver to</strong>
            <AddressLines address={order.shippingAddress} />
          </p>
          {order.deliveryInstructions ? (
            <p className={styles.address}>
              <strong>Delivery instructions</strong>
              <span className={styles.instructions}>{order.deliveryInstructions}</span>
            </p>
          ) : null}
        </div>
      </div>
      {timeline ? (
        <div className={styles.tracking}>
          <TrackingTimeline events={timeline.events} upcoming={timeline.upcoming} heading="Tracking shown to the customer" headingLevel={3} now={now} />
        </div>
      ) : null}
    </AdminSection>
  )
}

function AddressLines({ address, gstin }: { address: AddressSnapshot; gstin?: string | null }) {
  return (
    <>
      <span>{address.fullName}</span>
      <span>{address.line1}</span>
      <span>{address.line2}</span>
      {address.landmark ? <span>Landmark: {address.landmark}</span> : null}
      <span>
        {address.city}, {address.stateName} <span className="num">{address.pin}</span>
      </span>
      <span>
        Mobile <span className="num">{formatMobile(address.mobile)}</span>
      </span>
      {gstin ? <span>GSTIN {gstin}</span> : null}
    </>
  )
}

/* ───────────────────────── Payment and refunds ───────────────────────── */

const EVENT_TITLES: Record<string, string> = {
  created: 'Started',
  started: 'Awaiting customer',
  captured: 'Paid',
  failed: 'Declined',
  cancelled: 'Cancelled',
  expired: 'Expired',
  refund_due: 'Refund due',
}

const STARTED: Record<string, string> = {
  collect: 'Payment request sent to the customer’s UPI app.',
  qr: 'QR code displayed.',
  redirect: 'Customer redirected to the payment page.',
  complete: 'Cash on delivery.',
}

function eventDetail(event: PaymentEvent): string | null {
  if (event.type === 'started') return STARTED[event.detail ?? ''] ?? null
  return event.detail ?? null
}

export function PaymentSection({ detail, role, now }: { detail: OrderDetail; role: StaffRole; now: Date }) {
  const { order, payments, refunds, money } = detail
  const manager = can(role, 'refunds.issue')
  const pending = refunds.filter((r) => r.status === 'pending')
  // One primary button per view: paying a refund leads only when the order has no next step.
  const payVariant = nextOrderStep(order.status) ? 'secondary' : 'primary'
  return (
    <AdminSection title="Payment and refunds" description={order.paymentMethod ? `Payment method: ${paymentChoice(order.paymentMethod)}` : undefined}>
      <KeyValue
        columns={2}
        items={[
          { label: 'Paid', value: <Amount value={money.paid} />, hint: order.paymentMethod === 'cod' && order.status !== 'delivered' ? 'Cash to be collected on delivery.' : undefined },
          { label: 'Refunded', value: <Amount value={money.processed} />, hint: money.pending ? `${formatINR(money.pending)} refund due` : undefined },
          { label: 'Available to refund', value: <Amount value={money.refundable} /> },
          { label: 'Order total', value: <Amount value={order.total} /> },
        ]}
      />

      {pending.length ? (
        <div className={styles.owed}>
          {pending.map((refund, index) => (
            <Notice key={refund.id} tone="error" title="Refund due.">
              <Amount value={refund.amount} /> recorded {inSentence(formatStamp(refund.createdAt, now))} by {refund.staffName} ({refund.reasonLabel.toLowerCase()}). Not yet paid.{' '}
              {manager ? null : 'A manager or owner can pay this refund.'}
              {manager ? (
                <span className={styles.noticeAction}>
                  <ConfirmDialog
                    trigger={{ label: `Pay refund of ${formatINR(refund.amount)}`, variant: index === 0 ? payVariant : 'secondary' }}
                    title="Pay this refund?"
                    confirmLabel={`Pay refund of ${formatINR(refund.amount)}`}
                    pendingLabel="Paying refund"
                    hidden={{ refundId: refund.id }}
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
                      <Amount value={refund.amount} /> will be paid to {refundBackTo(detail.payments.find((p) => p.id === refund.paymentId) ?? ownPayment(detail))} through the payment
                      provider, and a message will be queued for the customer.
                    </p>
                  </ConfirmDialog>
                </span>
              ) : null}
            </Notice>
          ))}
        </div>
      ) : null}

      <h3 className={styles.subheading}>Payment attempts</h3>
      {payments.length === 0 ? <p className={styles.muted}>No payments yet.</p> : null}
      <ol className={styles.attempts}>
        {payments.map((payment) => {
          const due = paymentRefundDue(payment)
          const owed = money.payments.find((p) => p.id === payment.id)?.owed ?? 0
          return (
            <li key={payment.id} className={styles.attempt}>
              <p className={styles.attemptHead}>
                <StatusChip kind="attempt" status={payment.status} />
                {due ? <StatusChip kind="attempt" status={owed > 0 ? 'refund_due' : 'captured'} /> : null}
                {payment.provider === 'test' && payment.method !== 'cod' ? <Chip>Test</Chip> : null}
                <span>{paymentMethodDetail(payment)}</span>
                <Amount value={payment.amount} />
                {payment.providerRef ? <span className={styles.muted}>Reference {payment.providerRef}</span> : null}
              </p>
              {due && owed > 0 ? (
                <div className={styles.dueNote}>
                  <p>
                    This payment was received after the order was closed. <Amount value={owed} /> is due to the customer.
                  </p>
                  {manager ? (
                    <RefundDialog
                      title="Refund late payment"
                      confirmLabel={`Refund ${formatINR(owed)}`}
                      trigger={{ label: `Refund ${formatINR(owed)}`, variant: 'secondary' }}
                      hidden={{ number: order.number, paymentId: payment.id }}
                      action={issueRefundAction}
                      amount={owed}
                      max={owed}
                      maxNote="Received after the order was closed."
                      paidBy={payment.method}
                      original={`${paymentMethodDetail(payment)}, through the payment provider`}
                      reasons={REFUND_REASONS.filter((r) => r.value === 'duplicate_payment' || r.value === 'cancelled' || r.value === 'other')}
                    />
                  ) : (
                    <p className={styles.muted}>A manager or owner can refund it.</p>
                  )}
                </div>
              ) : null}
              <Timeline
                entries={payment.events.map((event, index) => ({
                  id: `${payment.id}-${index}`,
                  at: event.at,
                  title: EVENT_TITLES[event.type] ?? event.type,
                  detail: eventDetail(event),
                }))}
                now={now}
                className={styles.events}
              />
            </li>
          )
        })}
      </ol>

      <h3 className={styles.subheading}>Refunds</h3>
      {refunds.length === 0 ? (
        <p className={styles.muted}>No refunds.</p>
      ) : (
        <DataTable
          caption={`Refunds for order ${order.number}`}
          rows={refunds}
          rowKey={(r) => r.id}
          columns={[
            { key: 'amount', header: 'Amount', phone: 'title', cell: (r) => <Amount value={r.amount} /> },
            { key: 'status', header: 'Status', phone: 'title', cell: (r) => <StatusChip kind="refund" status={r.status} /> },
            { key: 'to', header: 'Refund to', cell: (r) => refundRouteForStaff(r.method, r.payee) },
            { key: 'why', header: 'Reason', cell: (r) => (r.returnNumber ? <Link href={`/admin/returns/${r.returnNumber}`}>Return {r.returnNumber}</Link> : r.reasonLabel) },
            { key: 'recorded', header: 'Recorded', cell: (r) => `${formatStamp(r.createdAt, now)} by ${r.staffName}` },
            {
              key: 'paid',
              header: 'Paid',
              cell: (r) => (r.processedAt ? `${formatStamp(r.processedAt, now)}${r.providerRef ? `, reference ${r.providerRef}` : ''}` : 'Not yet paid'),
            },
          ]}
        />
      )}
    </AdminSection>
  )
}

/* ───────────────────────── Returns ───────────────────────── */

export function ReturnsSection({ detail, now }: { detail: OrderDetail; now: Date }) {
  return (
    <AdminSection title="Returns">
      <DataTable
        caption={`Returns for order ${detail.order.number}`}
        rows={detail.returns}
        rowKey={(r) => r.id}
        columns={[
          {
            key: 'number',
            header: 'Return',
            phone: 'title',
            cell: (r) => (
              <Link href={`/admin/returns/${r.number}`}>
                <span className="num">{r.number}</span>
              </Link>
            ),
          },
          { key: 'status', header: 'Status', phone: 'title', cell: (r) => <StatusChip kind="return" status={r.status} /> },
          { key: 'type', header: 'Type', cell: (r) => (r.resolution === 'exchange' ? 'Exchange' : 'Refund') },
          { key: 'items', header: 'Items', align: 'end', cell: (r) => <span className="num">{r.items}</span> },
          { key: 'value', header: 'Refund amount', align: 'end', cell: (r) => <Amount value={r.refundAmount} /> },
          { key: 'requested', header: 'Requested', cell: (r) => formatStamp(r.createdAt, now) },
        ]}
      />
    </AdminSection>
  )
}

/* ───────────────────────── Customer and notes ───────────────────────── */

export async function CustomerSection({ detail }: { detail: OrderDetail }) {
  const { order, account } = detail
  const byWhatsapp = order.whatsappUpdates && offersWhatsapp(await getSettings())
  const billing = order.billingAddress
  const supply = stateByCode(order.placeOfSupply)
  return (
    <AdminSection title="Customer">
      <KeyValue
        layout="stacked"
        items={[
          { label: 'Name', value: order.shippingAddress.fullName },
          { label: 'Email', value: <a href={`mailto:${order.email}`}>{order.email}</a> },
          { label: 'Mobile', value: <a href={`tel:${order.mobile}`} className="num">{formatMobile(order.mobile)}</a> },
          { label: 'Order updates', value: byWhatsapp ? 'Email and WhatsApp' : 'Email and SMS' },
          {
            label: 'Account',
            value: account ? <Link href={`/admin/customers/${account.id}`}>{account.name ?? account.email ?? 'View customer'}</Link> : 'Guest checkout',
            hint: account ? countLabel(account.orders, 'order') : undefined,
          },
          {
            label: 'Billing address',
            value: billing ? (
              <span className={styles.addressLines}>
                <AddressLines address={billing} gstin={order.gstin} />
              </span>
            ) : (
              `Same as delivery address${order.gstin ? `, GSTIN ${order.gstin}` : ''}`
            ),
          },
          { label: 'Place of supply', value: `${supply?.name ?? order.shippingAddress.stateName}, code ${order.placeOfSupply}` },
        ]}
      />
    </AdminSection>
  )
}

export function NotesSection({ detail, role, now }: { detail: OrderDetail; role: StaffRole; now: Date }) {
  return (
    <AdminSection title="Internal notes" description="Never shown to the customer.">
      {detail.notes.length ? (
        <ul className={styles.notes}>
          {detail.notes.map((note) => (
            <li key={note.id} className={styles.note}>
              <p className={styles.noteBody}>{note.body}</p>
              <p className={styles.muted}>
                {note.staffName}, {formatStamp(note.createdAt, now)}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>No notes yet.</p>
      )}
      {can(role, 'orders.note') ? <NoteForm number={detail.order.number} action={addNoteAction} /> : null}
    </AdminSection>
  )
}

/* ───────────────────────── Messages and history ───────────────────────── */

export function MessagesSection({ messages, role, now }: { messages: readonly MessageRow[]; role: StaffRole; now: Date }) {
  const send = can(role, 'messages.send') ? sendMessageAction : undefined
  return (
    <AdminSection title="Messages to the customer" description="All messages about this order, newest first.">
      {messages.length ? (
        <ul className={styles.messages}>
          {messages.map((m) => (
            <li key={m.id} className={styles.message}>
              <p className={styles.messageHead}>
                <span className={styles.messageTitle}>{templateLabel(m.template)}</span>
                <Chip tone="neutral">{CHANNEL_LABELS[m.channel]}</Chip>
                <span className={styles.muted}>
                  {recipientLabel(m.recipient)}, {inSentence(formatStamp(m.createdAt, now))}
                </span>
              </p>
              {m.subject ? <p className={styles.messageSubject}>{m.subject}</p> : null}
              <MessageBody body={m.body} />
              <MessageStatus message={m} now={now} send={send} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>No messages yet.</p>
      )}
    </AdminSection>
  )
}

export function HistorySection({ detail, now }: { detail: OrderDetail; now: Date }) {
  return (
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
  )
}
