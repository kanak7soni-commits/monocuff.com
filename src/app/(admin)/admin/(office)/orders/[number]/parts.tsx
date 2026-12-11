import Image from 'next/image'
import Link from 'next/link'
import { addNoteAction, addTrackingAction, cancelOrderAction, issueRefundAction, markDeliveredAction, markPackedAction, payRefundAction, shipOrderAction } from '@/app/actions/admin/orders'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { templateLabel, CHANNEL_LABELS, recipientLabel } from '@/lib/admin-messages'
import {
  CANCEL_REASONS,
  carriers,
  REFUND_REASONS,
  TRACKING_KINDS,
  auditDetail,
  canCancelOrder,
  canMarkDelivered,
  daysBetween,
  inSentence,
  istDateValue,
  nextOrderStep,
  refundBackTo,
} from '@/lib/admin-orders'
import { isInterState, orderSeller } from '@/lib/invoice'
import { formatINR } from '@/lib/money'
import { arrivalLabel, paymentMethodDetail } from '@/lib/order-summary'
import { deliveryHeadline, isDispatched, timelineFor } from '@/lib/order-status'
import { refundRouteForStaff } from '@/lib/refunds'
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
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { MessageBody } from '@/ui/admin/MessageBody'
import { NoteForm } from '@/ui/admin/NoteForm'
import { RefundDialog } from '@/ui/admin/RefundDialog'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { Timeline, TrackingTimeline } from '@/ui/admin/Timeline'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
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

/** "₹68,500 was paid; ₹12,800 has been refunded." (and what is recorded but not yet paid back) */
function paidNote(detail: OrderDetail): string {
  const { paid, processed, pending } = detail.money
  // The fees were paid with the goods (MONOCUFF.md §5): a return refunds the goods only, so say what they were.
  const { deliveryFee, codFee } = detail.order
  const fees = [deliveryFee ? `${formatINR(deliveryFee)} for delivery` : null, codFee ? `${formatINR(codFee)} for cash on delivery` : null].filter(Boolean)
  const parts = [`${formatINR(paid)} was paid${paid > 0 && fees.length ? `, including ${fees.join(' and ')}` : ''}`]
  if (processed > 0) parts.push(`${formatINR(processed)} has been refunded`)
  if (pending > 0) parts.push(`${formatINR(pending)} is waiting to be paid back`)
  return `${parts.join('; ')}.`
}

/* ───────────────────────── Actions ───────────────────────── */

/**
 * The order's steps, by its state: the next one as the primary button, the others outlined.
 * Cancelling and refunding appear for managers and owners only (the server checks again).
 */
export async function OrderActions({ detail, role, now }: { detail: OrderDetail; role: StaffRole; now: Date }) {
  // The store's own courier first (Settings, Delivery), then the others it can use.
  const storeCarrier = (await getSettings()).delivery.carrier
  const { order, money } = detail
  const n = order.number
  const step = nextOrderStep(order.status)
  const today = istDateValue(now)
  const arrives = daysBetween(today, order.estimatedDelivery) >= 0 ? order.estimatedDelivery : today
  const lines = detail.lines.reduce((t, l) => t + l.quantity, 0)
  const pay = paidWith(detail)

  return (
    <>
      {step === 'pack' ? <ActionButton label="Mark packed" pendingLabel="Marking packed" action={markPackedAction} hidden={{ number: n }} /> : null}

      {step === 'ship' ? (
        <ConfirmDialog
          trigger={{ label: 'Mark shipped', variant: 'primary' }}
          title="Mark shipped"
          confirmLabel={`Mark order ${n} shipped`}
          pendingLabel="Saving"
          hidden={{ number: n }}
          action={shipOrderAction}
          fields={[
            { name: 'carrier', label: 'Courier', kind: 'select', options: carriers(storeCarrier).map((c) => ({ value: c, label: c })), defaultValue: storeCarrier },
            { name: 'awb', label: 'AWB', hint: 'The tracking number on the courier’s label.', autoComplete: 'off', maxLength: 30 },
            {
              name: 'arrives',
              label: 'Delivery date',
              kind: 'date',
              defaultValue: arrives,
              hint: `Given at checkout: ${arrivalLabel(order.estimatedDelivery)}. Change it if the courier gives another; the customer is told.`,
            },
          ]}
        >
          <p>The customer is sent the tracking number and the GST invoice by email, and the delivery code to their mobile.</p>
        </ConfirmDialog>
      ) : null}

      {canMarkDelivered(order.status) ? (
        <>
          <ConfirmDialog
            trigger={{ label: 'Add tracking update', variant: step === 'track' ? 'primary' : 'secondary' }}
            title="Add a tracking update"
            confirmLabel="Add tracking update"
            pendingLabel="Saving"
            hidden={{ number: n }}
            action={addTrackingAction}
            fields={[
              { name: 'kind', label: 'Update', kind: 'select', options: TRACKING_KINDS, defaultValue: 'in_transit' },
              { name: 'place', label: 'Where', optional: true, hint: `Where the parcel is, as the courier’s tracking shows it. Out for delivery: ${order.shippingAddress.city} if left empty.`, maxLength: 80 },
              { name: 'at', label: 'When', kind: 'datetime-local', optional: true, hint: 'Leave empty if it happened just now.' },
              { name: 'arrives', label: 'New delivery date', kind: 'date', optional: true, hint: 'Only if the courier gives a new date. The customer is told.' },
            ]}
          >
            <p>The customer sees it on Track an order and in their account. Out for delivery also sends them the delivery code again.</p>
          </ConfirmDialog>
          <ConfirmDialog
            trigger={{ label: 'Mark delivered', variant: step === 'deliver' ? 'primary' : 'secondary' }}
            title="Mark delivered"
            confirmLabel={`Mark order ${n} delivered`}
            pendingLabel="Saving"
            hidden={{ number: n }}
            action={markDeliveredAction}
            fields={[{ name: 'at', label: 'Delivered at', kind: 'datetime-local', optional: true, hint: 'As the courier gives it. Leave empty if it was delivered just now.' }]}
          >
            {order.paymentMethod === 'cod' ? (
              <p>
                <Amount value={order.total} /> is recorded as collected in cash.
              </p>
            ) : null}
            <p>The customer is told, with the last day they can return it.</p>
          </ConfirmDialog>
        </>
      ) : null}

      {can(role, 'orders.cancel') && canCancelOrder(order.status) ? (
        <ConfirmDialog
          trigger={{ label: 'Cancel order', variant: 'secondary' }}
          title={`Cancel order ${n}?`}
          confirmLabel={`Cancel order ${n}`}
          pendingLabel="Cancelling the order"
          cancelLabel="Keep the order"
          hidden={{ number: n }}
          action={cancelOrderAction}
          fields={[
            { name: 'reason', label: 'Reason', kind: 'select', options: CANCEL_REASONS },
            { name: 'note', label: 'Note', kind: 'textarea', optional: true, hint: 'Seen by staff only.', maxLength: 500 },
          ]}
        >
          <p>
            {countLabel(lines, 'item')} {lines === 1 ? 'goes' : 'go'} back into stock.{' '}
            {money.refundable > 0 ? (
              <>
                <Amount value={money.refundable} /> is recorded as a refund to pay back to {refundBackTo(ownPayment(detail))}
                {order.deliveryFee || order.codFee ? ': everything paid, the fees included' : ''}.
              </>
            ) : (
              'Nothing was paid, so there is nothing to refund.'
            )}
          </p>
          <p>The customer is told why, by email and on their mobile. This cannot be undone.</p>
        </ConfirmDialog>
      ) : null}

      {can(role, 'refunds.issue') && money.refundable > 0 && order.status !== 'pending_payment' ? (
        <RefundDialog
          title="Issue a refund"
          confirmLabel={`Refund order ${n}`}
          trigger={{ label: 'Issue refund', variant: 'secondary' }}
          hidden={{ number: n }}
          action={issueRefundAction}
          amount={Math.max(0, money.refundable - money.due)}
          max={money.refundable}
          maxNote={paidNote(detail)}
          paidBy={pay.method}
          original={`${pay.words}, through the payment provider`}
          reasons={REFUND_REASONS.filter((r) => r.value !== 'cancelled' || order.status === 'cancelled')}
          intro="The money is sent at once and the customer is told how much, where it goes and when to expect it."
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
          { key: 'hsn', header: 'HSN', width: '5rem', phone: 'hide', cell: (l) => <span className="num">{l.hsn}</span> },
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
          { key: 'total', header: 'Total', align: 'end', cell: (l) => <Amount value={l.unitPrice * l.quantity} /> },
        ]}
      />
      <dl className={styles.totals}>
        <div>
          <dt>Subtotal</dt>
          <dd>
            <Amount value={order.subtotal} />
          </dd>
        </div>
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
  const { contact } = await getSettings()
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
    atelierCity: contact.atelier.city,
  })
  return (
    <AdminSection title="Delivery" description={order.status === 'cancelled' ? 'Cancelled before it left the atelier.' : headline}>
      <div className={styles.split}>
        <KeyValue
          items={[
            { label: 'Method', value: order.deliveryMethod === 'express' ? 'Express' : 'Standard', hint: order.deliveryFee ? formatINR(order.deliveryFee) : 'Free' },
            { label: 'Delivery date', value: arrivalLabel(order.estimatedDelivery) },
            { label: 'Courier', value: shipment?.carrier ?? null },
            { label: 'AWB', value: shipment ? <span className="num">{shipment.awb}</span> : null },
            {
              label: 'Delivery code',
              value: shipment?.deliveryCode ? <span className="num">{shipment.deliveryCode}</span> : null,
              hint: shipment?.deliveryCode ? 'Sent to the customer’s mobile. The courier asks for it at the door.' : undefined,
            },
          ]}
          empty="Not yet"
        />
        <div>
          <p className={styles.address}>
            <strong>Deliver to</strong>
            <AddressLines address={order.shippingAddress} />
          </p>
        </div>
      </div>
      {timeline ? (
        <div className={styles.tracking}>
          <TrackingTimeline events={timeline.events} upcoming={timeline.upcoming} heading="Tracking, as the customer sees it" headingLevel={3} now={now} />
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
  started: 'Waiting for the customer',
  captured: 'Paid',
  failed: 'Declined',
  cancelled: 'Withdrawn',
  expired: 'Timed out',
  refund_due: 'Refund due',
}

const STARTED: Record<string, string> = {
  collect: 'A request was sent to the customer’s UPI app.',
  qr: 'A QR code was shown.',
  redirect: 'The customer was sent to the payment page.',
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
    <AdminSection title="Payment and refunds" description={order.paymentMethod ? `Chosen at checkout: ${paymentMethodDetail({ method: order.paymentMethod })}` : undefined}>
      <KeyValue
        columns={2}
        items={[
          { label: 'Paid', value: <Amount value={money.paid} />, hint: order.paymentMethod === 'cod' && order.status !== 'delivered' ? 'Cash is collected on delivery.' : undefined },
          { label: 'Refunded', value: <Amount value={money.processed} />, hint: money.pending ? `And ${formatINR(money.pending)} recorded, still to pay back` : undefined },
          { label: 'Can still be refunded', value: <Amount value={money.refundable} /> },
          { label: 'Total of the order', value: <Amount value={order.total} /> },
        ]}
      />

      {pending.length ? (
        <div className={styles.owed}>
          {pending.map((refund, index) => (
            <Notice key={refund.id} tone="error" title="Refund to pay.">
              <Amount value={refund.amount} /> recorded {inSentence(formatStamp(refund.createdAt, now))} by {refund.staffName} ({refund.reasonLabel.toLowerCase()}) has not been paid back yet.{' '}
              {manager ? null : 'A manager or owner pays it.'}
              {manager ? (
                <span className={styles.noticeAction}>
                  <ConfirmDialog
                    trigger={{ label: `Pay ${formatINR(refund.amount)} back`, variant: index === 0 ? payVariant : 'secondary' }}
                    title={`Pay ${formatINR(refund.amount)} back?`}
                    confirmLabel={`Pay ${formatINR(refund.amount)} back`}
                    pendingLabel="Paying the refund"
                    hidden={{ refundId: refund.id }}
                    action={payRefundAction}
                    fields={[
                      {
                        name: 'reference',
                        label: 'Refund reference',
                        optional: true,
                        hint: 'Only if you have already made this refund in the payment provider’s dashboard. It is then recorded as paid, and the provider is not asked again.',
                        autoComplete: 'off',
                        maxLength: 64,
                      },
                    ]}
                  >
                    <p>
                      The money goes back to {refundBackTo(detail.payments.find((p) => p.id === refund.paymentId) ?? ownPayment(detail))} through the payment provider. The customer is told
                      how much and when to expect it.
                    </p>
                  </ConfirmDialog>
                </span>
              ) : null}
            </Notice>
          ))}
        </div>
      ) : null}

      <h3 className={styles.subheading}>Payment attempts</h3>
      {payments.length === 0 ? <p className={styles.muted}>No payment yet.</p> : null}
      <ol className={styles.attempts}>
        {payments.map((payment) => {
          const due = paymentRefundDue(payment)
          const owed = money.payments.find((p) => p.id === payment.id)?.owed ?? 0
          return (
            <li key={payment.id} className={styles.attempt}>
              <p className={styles.attemptHead}>
                <StatusChip kind="attempt" status={payment.status} />
                {due ? <StatusChip kind="attempt" status={owed > 0 ? 'refund_due' : 'captured'} /> : null}
                <span>{paymentMethodDetail(payment)}</span>
                <Amount value={payment.amount} />
                {payment.providerRef ? <span className={styles.muted}>Reference {payment.providerRef}</span> : null}
              </p>
              {due && owed > 0 ? (
                <div className={styles.dueNote}>
                  <p>
                    This payment was taken after the order had closed: <Amount value={owed} /> is owed back to the customer.
                  </p>
                  {manager ? (
                    <RefundDialog
                      title="Refund a late payment"
                      confirmLabel={`Refund ${formatINR(owed)}`}
                      trigger={{ label: `Refund ${formatINR(owed)}`, variant: 'secondary' }}
                      hidden={{ number: order.number, paymentId: payment.id }}
                      action={issueRefundAction}
                      amount={owed}
                      max={owed}
                      maxNote="Taken after the order had closed."
                      paidBy={payment.method}
                      original={`${paymentMethodDetail(payment)}, through the payment provider`}
                      reasons={REFUND_REASONS.filter((r) => r.value === 'duplicate_payment' || r.value === 'cancelled' || r.value === 'other')}
                    />
                  ) : (
                    <p className={styles.muted}>A manager or owner refunds it.</p>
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
          caption={`Refunds on order ${order.number}`}
          rows={refunds}
          rowKey={(r) => r.id}
          columns={[
            { key: 'amount', header: 'Amount', phone: 'title', cell: (r) => <Amount value={r.amount} /> },
            { key: 'status', header: 'Status', phone: 'title', cell: (r) => <StatusChip kind="refund" status={r.status} /> },
            { key: 'to', header: 'To', cell: (r) => refundRouteForStaff(r.method, r.payee) },
            { key: 'why', header: 'Reason', cell: (r) => (r.returnNumber ? <Link href={`/admin/returns/${r.returnNumber}`}>Return {r.returnNumber}</Link> : r.reasonLabel) },
            { key: 'recorded', header: 'Recorded', cell: (r) => `${formatStamp(r.createdAt, now)} by ${r.staffName}` },
            {
              key: 'paid',
              header: 'Paid back',
              cell: (r) => (r.processedAt ? `${formatStamp(r.processedAt, now)}${r.providerRef ? `, reference ${r.providerRef}` : ''}` : 'Not yet'),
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
        caption={`Returns of order ${detail.order.number}`}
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
          { key: 'type', header: 'For', cell: (r) => (r.resolution === 'exchange' ? 'Exchange' : 'Refund') },
          { key: 'items', header: 'Items', align: 'end', cell: (r) => <span className="num">{r.items}</span> },
          { key: 'value', header: 'To refund', align: 'end', cell: (r) => <Amount value={r.refundAmount} /> },
          { key: 'requested', header: 'Requested', cell: (r) => formatStamp(r.createdAt, now) },
        ]}
      />
    </AdminSection>
  )
}

/* ───────────────────────── Customer and notes ───────────────────────── */

export function CustomerSection({ detail }: { detail: OrderDetail }) {
  const { order, account } = detail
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
          { label: 'Updates', value: order.whatsappUpdates ? 'Email and WhatsApp' : 'Email and SMS' },
          {
            label: 'Account',
            value: account ? <Link href={`/admin/customers/${account.id}`}>{account.name ?? account.email ?? 'View the customer'}</Link> : 'Checked out as a guest',
            hint: account ? countLabel(account.orders, 'order') : undefined,
          },
          {
            label: 'Billing',
            value: billing ? (
              <span className={styles.addressLines}>
                <AddressLines address={billing} gstin={order.gstin} />
              </span>
            ) : (
              `Same as the delivery address${order.gstin ? `, GSTIN ${order.gstin}` : ''}`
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

export function MessagesSection({ messages, now }: { messages: readonly MessageRow[]; now: Date }) {
  return (
    <AdminSection title="Messages to the customer" description="What the customer was sent about this order, newest first.">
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
    <AdminSection title="History" description="Every change made in the office, newest first.">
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
