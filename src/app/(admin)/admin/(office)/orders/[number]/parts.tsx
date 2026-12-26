import Image from 'next/image'
import Link from 'next/link'
import { addNoteAction, issueRefundAction, removeNoteAction, withdrawRefundAction } from '@/app/actions/admin/orders'
import { sendMessageAction } from '@/app/actions/admin/messages'
import { streetLines, townAndState } from '@/lib/address'
import { customerRef, guestRef } from '@/lib/admin-customers'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { templateLabel, CHANNEL_LABELS, messageName, recipientLabel } from '@/lib/admin-messages'
import { auditDetail, canCancelOrder, inSentence, nextOrderStep, refundReasonLabel, refundReasonsFor, returnOutcome } from '@/lib/admin-orders'
import { OWN_DELIVERY } from '@/lib/courier'
import { shownCodeLine } from '@/lib/discounts'
import { isInterState, orderSeller } from '@/lib/invoice'
import { formatINR } from '@/lib/money'
import { collectedPhrase, freeOfCharge, handedOverAtStall, isReplacement } from '@/lib/office-orders'
import { billingShown, detailsSeen } from '@/lib/order-changes'
import { arrivalLabel, orderDiscountLabel, paymentChoice, paymentMethodDetail } from '@/lib/order-summary'
import { deliveryHeadline, isInTransit, packedOn, timelineFor } from '@/lib/order-status'
import { outForDeliveryOn } from '@/lib/parcels'
import { NOT_MADE_BY_PROVIDER, REFUND_BEING_PAID, refundRouteForStaff, whyRefundDue } from '@/lib/refunds'
import { keptFor } from '@/lib/retention'
import { stateByCode } from '@/lib/states'
import { isReached, refundTold } from '@/lib/updates'
import type { CustomerNote } from '@/server/admin/customers'
import type { MessageRow } from '@/server/admin/messages'
import { officeItems, otherSizes, type OfficeItem } from '@/server/admin/order-items'
import type { OrderDetail } from '@/server/admin/orders'
import { can, type StaffRole } from '@/server/admin/permissions'
import { paymentRefundDue, refundsBack } from '@/server/admin/refunds'
import { formatMobile } from '@/server/auth'
import type { AddressSnapshot, PaymentEvent } from '@/server/db/schema'
import { reaches } from '@/server/senders'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { MessageBody } from '@/ui/admin/MessageBody'
import { MessageTools, WriteToCustomer, type WriteToCustomerProps } from '@/ui/admin/CustomerMessage'
import { MessageStatus } from '@/ui/admin/MessageStatus'
import { NoteForm } from '@/ui/admin/NoteForm'
import { NoteList } from '@/ui/admin/NoteList'
import { EditDetailsDialog, PayRefundDialog } from '@/ui/admin/OrderDialogs'
import { RefundDialog } from '@/ui/admin/RefundDialog'
import { Chip, ReturnChip, StatusChip } from '@/ui/admin/StatusChip'
import { Timeline, TrackingTimeline } from '@/ui/admin/Timeline'
import { Notice } from '@/ui/Notice'
import { Typeset } from '@/ui/Typeset'
import { Amount, DeliverySteps, isCredited, itemsCanChange, ItemSteps, ownPayment, reachOf, refundReach } from './steps'
import styles from './order.module.css'

type Line = OrderDetail['lines'][number]

/** The GST inside a fee, at the rate it was charged at (the highest among the order's lines): "GST ₹3.76 at 5%". */
function FeeGst({ tax, rate }: { tax: number; rate: number }) {
  return (
    <span className={styles.muted}>
      GST <Amount value={tax} /> at {rate}%
    </span>
  )
}

/* ───────────────────────── Items ───────────────────────── */

export async function ItemsSection({ detail, role }: { detail: OrderDetail; role: StaffRole }) {
  const { order, lines, skus } = detail
  const credited = itemsCanChange(detail) && isCredited(detail)
  // The other sizes an item could change to, while the order has never been dispatched.
  const changeable = itemsCanChange(detail) && !credited && can(role, 'orders.edit')
  const current = changeable ? await officeItems(lines.flatMap((l) => (l.variantId ? [l.variantId] : []))) : new Map<number, OfficeItem>()
  const reach = await reachOf(order)
  const sizes = new Map(await Promise.all(lines.map(async (l) => [l.id, l.variantId && current.has(l.variantId) ? await otherSizes(current.get(l.variantId)!) : []] as const)))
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
                  <ItemSteps detail={detail} line={l} sizes={sizes.get(l.id) ?? []} role={role} reach={reach} />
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
      {credited && can(role, 'orders.edit') ? (
        <p className={styles.why}>A credit note has been issued for this order, so its items can no longer be changed. To change them, cancel the order and place a new one.</p>
      ) : null}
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
            {order.deliveryDiscount && order.discountLabel ? (
              <span className={styles.muted}>
                <Typeset text={order.discountCode ? shownCodeLine({ code: order.discountCode, label: order.discountLabel }) : order.discountLabel} />
              </span>
            ) : null}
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

/** `told`: the customer has been told that the order was delivered, since it was last marked so. */
export async function DeliverySection({ detail, role, told, now }: { detail: OrderDetail; role: StaffRole; told: boolean; now: Date }) {
  const { order, shipment } = detail
  const codeSent = isReached(await reachOf(order))
  const delivered = shipment?.events.find((e) => e.label === 'Delivered')
  const parcel = shipment?.state ?? null
  const atStall = handedOverAtStall({ ...order, shipment })
  const headline = deliveryHeadline({ status: order.status, parcel, estimatedDelivery: order.estimatedDelivery, deliveredAt: delivered ? new Date(delivered.at) : null, outOn: outForDeliveryOn(shipment?.events) }, now)
  const where = parcel === 'back' && order.status === 'packed' ? 'The parcel has been returned to us. Send the order again, or cancel it.' : parcel === 'coming_back' ? 'The parcel is being returned to us.' : headline
  const timeline = timelineFor({
    status: order.status,
    placedAt: order.placedAt,
    createdAt: order.createdAt,
    estimatedDelivery: order.estimatedDelivery,
    shipmentEvents: shipment?.events,
    packedAt: packedOn(order),
    parcel,
  })
  return (
    <AdminSection title="Delivery" description={order.status === 'cancelled' ? (shipment ? 'Cancelled after dispatch.' : 'Cancelled before dispatch.') : where}>
      <div className={styles.split}>
        {atStall ? (
          <KeyValue items={[{ label: 'Method', value: 'Handed over at a stall' }]} />
        ) : (
          <KeyValue
            items={[
              { label: 'Method', value: order.deliveryMethod === 'express' ? 'Express' : 'Standard', hint: order.deliveryFee ? formatINR(order.deliveryFee) : 'Free' },
              { label: 'Delivery date', value: arrivalLabel(order.estimatedDelivery) },
              { label: 'Courier', value: shipment?.carrier ?? null },
              { label: 'AWB', value: shipment?.awb ? <span className="num">{shipment.awb}</span> : null },
              {
                label: 'Delivery code',
                value: shipment?.deliveryCode ? <span className="num">{shipment.deliveryCode}</span> : null,
                hint: !shipment?.deliveryCode
                  ? undefined
                  : codeSent
                    ? 'In the customer’s dispatch message, for the courier to verify on delivery.'
                    : isInTransit(order.status)
                      ? 'Please give it to the customer by phone. The courier asks for it on delivery.'
                      : 'For the courier to verify on delivery.',
              },
              ...(shipment?.earlier.length
                ? [
                    {
                      label: 'Earlier parcels',
                      value: (
                        <span className={styles.addressLines}>
                          {shipment.earlier.map((e) => (
                            <span key={e.at}>
                              {e.carrier}
                              {e.awb ? (
                                <>
                                  , AWB <span className="num">{e.awb}</span>
                                </>
                              ) : null}
                              , {e.end === 'lost' ? 'lost by the courier' : 'returned to us'}
                            </span>
                          ))}
                        </span>
                      ),
                    },
                  ]
                : []),
            ]}
            empty={shipment || order.status === 'cancelled' ? 'None' : order.status === 'delivered' ? 'Not recorded' : 'Not yet available'}
          />
        )}
        <div>
          <p className={styles.address}>
            <strong>{atStall ? 'Sold to' : 'Deliver to'}</strong>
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
      <DeliverySteps detail={detail} role={role} told={told} now={now} />
    </AdminSection>
  )
}

function AddressLines({ address, gstin }: { address: AddressSnapshot; gstin?: string | null }) {
  return (
    <>
      <span>{address.fullName}</span>
      {streetLines(address).map((line) => (
        <span key={line}>{line}</span>
      ))}
      {address.landmark ? <span>Landmark: {address.landmark}</span> : null}
      <span>
        {townAndState(address)} {address.pin ? <span className="num">{address.pin}</span> : null}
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

/** Where a cash on delivery order's money is: to collect, with the courier, or with the shop. */
function codHint({ order, payments, shipment, courierPayment }: OrderDetail): string | undefined {
  if (order.paymentMethod !== 'cod' || order.status === 'cancelled' || !order.total) return undefined
  const paid = payments.find((p) => p.method === 'cod' && p.status === 'captured')
  if (!paid) return 'To be collected on delivery.'
  if (courierPayment) return `Paid to the shop by the courier on ${arrivalLabel(courierPayment.paidOn)}, reference ${courierPayment.reference}.`
  if (!paid.collectedAs) return undefined
  const waiting = paid.collectedAs === 'upi_shop' || shipment?.carrier === OWN_DELIVERY ? '' : ' Not yet paid to the shop by the courier.'
  return `Collected ${collectedPhrase(paid.collectedAs)}.${waiting}`
}

export async function PaymentSection({ detail, role, now }: { detail: OrderDetail; role: StaffRole; now: Date }) {
  const { order, payments, refunds, creditNotes, money } = detail
  const manager = can(role, 'refunds.issue')
  const pending = refunds.filter((r) => r.status === 'pending')
  const reach = await refundReach(order)
  const goesBack = (refund: (typeof refunds)[number]) => refundsBack(payments.find((p) => p.id === refund.paymentId) ?? ownPayment(detail))
  // Of a payment to give back: how it came, and what can be recorded as the reason (a duplicate only when the order was placed without it).
  const placed = order.placedAt !== null
  const why = whyRefundDue(placed)
  const dueReasons = refundReasonsFor(order).filter((r) => (r.value === 'duplicate_payment' && placed) || r.value === 'cancelled' || r.value === 'other')
  // One primary button per view: paying a refund leads only when the order has no next step.
  const payVariant = nextOrderStep(order.status) ? 'secondary' : 'primary'
  return (
    <AdminSection title="Payment and refunds" description={order.paymentMethod ? `Payment method: ${paymentChoice(order.paymentMethod)}` : undefined}>
      <KeyValue
        columns={2}
        items={[
          { label: 'Paid', value: <Amount value={money.paid} />, hint: codHint(detail) },
          { label: 'Refunded', value: <Amount value={money.processed} />, hint: money.pending ? `${formatINR(money.pending)} refund due` : undefined },
          { label: 'Available to refund', value: <Amount value={money.refundable} /> },
          { label: 'Order total', value: <Amount value={order.total} /> },
        ]}
      />

      {pending.length ? (
        <div className={styles.owed}>
          {pending.map((refund, index) => (
            <Notice key={refund.id} tone="error" title="Refund due.">
              <Amount value={refund.amount} /> recorded {inSentence(formatStamp(refund.createdAt, now))} by {refund.staffName} ({refund.reasonLabel.toLowerCase()}).{' '}
              {refund.asked === 'waiting' ? REFUND_BEING_PAID : refund.asked ? 'The payment provider did not confirm it.' : 'Not yet paid.'} {manager ? null : 'A manager or owner can pay this refund.'}
              {manager && refund.asked !== 'waiting' ? (
                <span className={styles.noticeAction}>
                  <PayRefundDialog
                    refundId={refund.id}
                    amount={refund.amount}
                    variant={index === 0 ? payVariant : 'secondary'}
                    {...goesBack(refund)}
                    cashOnDelivery={order.paymentMethod === 'cod' && !refund.paymentId}
                    intro={refundTold(reach, goesBack(refund).byHand)}
                    unconfirmed={refund.asked === 'unconfirmed'}
                  />
                  <ConfirmDialog
                    trigger={{ label: 'Withdraw refund', variant: 'text', hiddenText: ` of ${formatINR(refund.amount)}` }}
                    title="Withdraw this refund?"
                    confirmLabel={`Withdraw refund of ${formatINR(refund.amount)}`}
                    pendingLabel="Withdrawing"
                    hidden={{ refundId: refund.id }}
                    action={withdrawRefundAction}
                    fields={[
                      { name: 'reason', label: 'Reason', kind: 'textarea', hint: 'Kept in the order’s history. Visible to staff only.', maxLength: 300 },
                      ...(refund.asked ? [{ ...NOT_MADE_BY_PROVIDER, kind: 'checkbox' as const }] : []),
                    ]}
                  >
                    <p>
                      <Amount value={refund.amount} /> will no longer be due to the customer.{' '}
                      {refund.asked ? 'The payment provider was asked to pay this refund and did not confirm it.' : 'Check first that it has not already been refunded in the payment provider’s dashboard.'} No message is sent
                      to the customer.
                    </p>
                  </ConfirmDialog>
                </span>
              ) : null}
            </Notice>
          ))}
        </div>
      ) : null}

      <h3 className={styles.subheading}>Payment attempts</h3>
      {payments.length === 0 ? <p className={styles.muted}>{freeOfCharge(order) ? 'This order is free of charge, so no payment is due.' : 'No payments yet.'}</p> : null}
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
                    This payment was received {why}. <Amount value={owed} /> is due to the customer.
                  </p>
                  {manager ? (
                    <RefundDialog
                      title="Refund this payment"
                      confirmLabel={`Refund ${formatINR(owed)}`}
                      trigger={{ label: `Refund ${formatINR(owed)}`, variant: 'secondary' }}
                      hidden={{ number: order.number, paymentId: payment.id }}
                      action={issueRefundAction}
                      amount={owed}
                      max={owed}
                      maxNote={`Received ${why}.`}
                      paidBy={payment.method}
                      {...refundsBack(payment)}
                      reasons={dueReasons}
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

      {creditNotes.length ? (
        <>
          <h3 className={styles.subheading}>Credit notes</h3>
          <DataTable
            caption={`Credit notes for order ${order.number}`}
            rows={creditNotes}
            rowKey={(note) => note.id}
            columns={[
              { key: 'number', header: 'Credit note', phone: 'title', cell: (note) => <Link href={`/admin/orders/${order.number}/credit-notes/${note.id}`}>{note.number}</Link> },
              { key: 'amount', header: 'Amount', phone: 'title', cell: (note) => <Amount value={note.amount} /> },
              { key: 'reason', header: 'Reason', cell: (note) => refundReasonLabel(note.reason) },
              { key: 'issued', header: 'Issued', cell: (note) => formatStamp(note.issuedAt, now) },
            ]}
          />
        </>
      ) : null}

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
            { key: 'why', header: 'Reason', cell: (r) => (r.returnNumber ? <Link href={`/admin/returns/${r.returnNumber}`}>Return <span className="unbroken">{r.returnNumber}</span></Link> : r.reasonLabel) },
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
          { key: 'status', header: 'Status', phone: 'title', cell: (r) => <ReturnChip ret={r} /> },
          { key: 'type', header: 'Outcome', cell: returnOutcome },
          { key: 'items', header: 'Items', align: 'end', cell: (r) => <span className="num">{r.items}</span> },
          { key: 'value', header: 'Refund amount', align: 'end', cell: (r) => <Amount value={r.refundAmount} /> },
          { key: 'requested', header: 'Requested', cell: (r) => formatStamp(r.createdAt, now) },
        ]}
      />
    </AdminSection>
  )
}

/* ───────────────────────── Customer and notes ───────────────────────── */

export async function CustomerSection({ detail, role }: { detail: OrderDetail; role: StaffRole }) {
  const { order, account } = detail
  const reach = await reachOf(order)
  const updates = [reach.email ? 'Email' : null, reach.mobile?.replace(/^(on|by) /, '') ?? null].filter((way) => way !== null)
  const editable = canCancelOrder(order.status) && can(role, 'orders.edit')
  const billing = order.billingAddress
  const billed = billingShown(order)
  const supply = stateByCode(order.placeOfSupply)
  return (
    <AdminSection
      title="Customer"
      actions={
        editable ? (
          <EditDetailsDialog
            number={order.number}
            seen={detailsSeen(order)}
            address={{ ...order.shippingAddress, landmark: order.shippingAddress.landmark ?? '' }}
            mobile={formatMobile(order.mobile)}
            email={order.email}
            emails={reaches('email')}
            byMobile={reach.mobile}
            billingName={billed.name}
            billingAddress={billed.address}
            invoiceSent={detail.shipment !== null && !isReplacement(order)}
            gstin={order.gstin ?? ''}
            arrives={order.estimatedDelivery}
          />
        ) : undefined
      }
    >
      <KeyValue
        layout="stacked"
        items={[
          { label: 'Name', value: order.shippingAddress.fullName },
          { label: 'Email', value: order.email ? <a href={`mailto:${order.email}`}>{order.email}</a> : null },
          { label: 'Mobile', value: <a href={`tel:${order.mobile}`} className="num">{formatMobile(order.mobile)}</a> },
          { label: 'Order updates', value: updates.length ? updates.join(' and ') : 'Not sent', hint: updates.length || !editable ? undefined : 'Add an email address to send order updates.' },
          {
            label: 'Account',
            value: account ? (
              <Link href={`/admin/customers/${account.id}`}>{account.name ?? account.email ?? 'View customer'}</Link>
            ) : order.customerErasedAt ? (
              'Personal data erased'
            ) : customerRef(guestRef(order.mobile)) ? (
              <Link href={`/admin/customers/${guestRef(order.mobile)}`}>Guest checkout</Link>
            ) : (
              'Guest checkout'
            ),
            hint: account ? countLabel(account.orders, 'order') : order.customerErasedAt ? formatStamp(order.customerErasedAt) : undefined,
          },
          {
            label: 'Billing address',
            value: billing ? (
              <span className={styles.addressLines}>
                <AddressLines address={billing} gstin={order.gstin} />
              </span>
            ) : (
              `${handedOverAtStall({ ...order, shipment: detail.shipment }) ? 'Not taken' : 'Same as delivery address'}${order.gstin ? `, GSTIN ${order.gstin}` : ''}`
            ),
          },
          { label: 'Place of supply', value: `${supply?.name ?? order.shippingAddress.stateName}, code ${order.placeOfSupply}` },
        ]}
      />
    </AdminSection>
  )
}

/** The order's notes and, under them, those on the customer (Shop, Customers), which show on each of their orders. */
export function NotesSection({ detail, customerNotes, role, staffId, now }: { detail: OrderDetail; customerNotes: readonly CustomerNote[]; role: StaffRole; staffId: string; now: Date }) {
  return (
    <AdminSection title="Internal notes" description="Never shown to the customer.">
      {detail.notes.length ? (
        <NoteList
          notes={detail.notes}
          now={now}
          actions={(note) =>
            can(role, 'orders.note') && (note.staffId === staffId || can(role, 'orders.edit')) ? (
              <ConfirmDialog
                trigger={{ label: 'Remove', variant: 'text', hiddenText: ` the note of ${formatStamp(note.createdAt, now)}` }}
                title="Remove this note?"
                confirmLabel="Remove note"
                pendingLabel="Removing"
                hidden={{ number: detail.order.number, note: String(note.id) }}
                action={removeNoteAction}
                fields={[{ name: 'reason', label: 'Reason', hint: 'Kept in the order’s history, without the note’s words.', maxLength: 300 }]}
              />
            ) : null
          }
        />
      ) : (
        <p className={styles.muted}>No notes yet.</p>
      )}
      {customerNotes.length ? (
        <div className={styles.customerNotes}>
          <h3 className={styles.messageTitle}>About the customer</h3>
          <NoteList notes={customerNotes} now={now} />
        </div>
      ) : null}
      {can(role, 'orders.note') ? <NoteForm number={detail.order.number} action={addNoteAction} /> : null}
    </AdminSection>
  )
}

/* ───────────────────────── Messages and history ───────────────────────── */

export function MessagesSection({
  messages,
  role,
  now,
  about = 'order',
  reference,
  email,
  mobile,
}: { messages: readonly MessageRow[]; role: StaffRole; now: Date } & Partial<Pick<WriteToCustomerProps, 'about'>> & Omit<WriteToCustomerProps, 'about' | 'subject'>) {
  const send = can(role, 'messages.send') ? sendMessageAction : undefined
  return (
    <AdminSection
      title="Messages to the customer"
      description={`Messages about this ${about}, newest first. They are kept for ${keptFor('messages')}.`}
      actions={send ? <WriteToCustomer about={about} reference={reference} email={email} mobile={mobile} subject={`Your ${about} ${reference}`} /> : null}
    >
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
              <MessageTools text={m.body} name={messageName(m)} mobile={mobile} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>No messages.</p>
      )}
    </AdminSection>
  )
}

export function HistorySection({ detail, now }: { detail: OrderDetail; now: Date }) {
  return (
    <AdminSection title="History" description="Changes made to this order, newest first.">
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
