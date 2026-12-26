import {
  cancelOrderAction,
  addTrackingAction,
  changeItemSizeAction,
  changeParcelAction,
  holdOrderAction,
  issueRefundAction,
  markDeliveredAction,
  markPackedAction,
  markPaidAnotherWayAction,
  markReturnedToUsAction,
  recordAttemptAction,
  releaseHoldAction,
  removeTrackingAction,
  reportLostAction,
  shipOrderAction,
  undoDeliveredAction,
  undoPackedAction,
} from '@/app/actions/admin/orders'
import {
  canCancelOrder,
  cancelReasonsFor,
  canMarkDelivered,
  carriers,
  daysBetween,
  istDateValue,
  lineTitle,
  nextOrderStep,
  nothingToRefund,
  refundBackTo,
  refundReasonsFor,
  TRACKING_KINDS,
} from '@/lib/admin-orders'
import { asSeen } from '@/lib/admin-products'
import { OWN_DELIVERY } from '@/lib/courier'
import { formatINR } from '@/lib/money'
import { cashToCollect, COLLECTED_AS, hasInvoice, hrefForOrders, OFFICE_PAYMENTS } from '@/lib/office-orders'
import { itemSeen, itemsSeen, parcelSeen } from '@/lib/order-changes'
import { arrivalLabel } from '@/lib/order-summary'
import { isDispatched } from '@/lib/order-status'
import { ATTEMPT_REASONS, dateToPutBack, deliveryStays, removableScan, stateAfter } from '@/lib/parcels'
import { listed } from '@/lib/pay-methods'
import { rupeesInput } from '@/lib/refunds'
import { isMessageOn } from '@/lib/site/messages'
import { customerTold, isReached, refundTold, type Reach } from '@/lib/updates'
import type { OrderDetail } from '@/server/admin/orders'
import type { OfficeItem } from '@/server/admin/order-items'
import { can, type StaffRole } from '@/server/admin/permissions'
import { paymentRefundDue, paymentTook, refundsBack } from '@/server/admin/refunds'
import { customerReach } from '@/server/customer-reach'
import { getMessageSettings, getSettings } from '@/server/site'
import { ActionButton } from '@/ui/admin/ActionButton'
import { CancelOrderDialog } from '@/ui/admin/CancelOrderDialog'
import { ConfirmDialog, type ConfirmField } from '@/ui/admin/ConfirmDialog'
import { CancelItemDialog } from '@/ui/admin/OrderDialogs'
import { PrintMenu } from '@/ui/admin/PrintMenu'
import { RefundDialog } from '@/ui/admin/RefundDialog'
import { ReleaseOrderDialog } from '@/ui/admin/ReleaseOrderDialog'
import { Button } from '@/ui/Button'
import { Typeset } from '@/ui/Typeset'
import styles from './order.module.css'

/*
 * What staff can do with an order, by its state: the next step and the common ones under the page's
 * heading (OrderActions), and the rest beside what they change: the parcel's under Delivery
 * (DeliverySteps) and an item's in its row (ItemSteps). The server checks each again. Whether the
 * customer is told is always said by `customerTold` (src/lib/updates.ts).
 */

type Payment = OrderDetail['payments'][number]
type Line = OrderDetail['lines'][number]

/** An amount in a sentence or cell, in the shop font (never "Free" for nothing). */
export function Amount({ value }: { value: number }) {
  return <span className="price">{formatINR(value)}</span>
}

export function ownPayment(detail: OrderDetail): Payment | null {
  return detail.payments.find((p) => paymentTook(p) && !paymentRefundDue(p)) ?? null
}

/** What can be printed for an order now. A replacement has a delivery note in place of an invoice; an order handed over in person needs no label. */
function papersFor({ order }: OrderDetail): { label: string; href: string }[] {
  const at = `/admin/orders/${order.number}`
  const replacement = order.source === 'replacement'
  const live = order.status !== 'cancelled' && order.status !== 'pending_payment'
  return [
    hasInvoice(order) ? { label: 'GST invoice', href: `${at}/invoice` } : null,
    live && replacement ? { label: 'Delivery note', href: `${at}/delivery-note` } : null,
    live ? { label: 'Packing slip', href: hrefForOrders('/admin/orders/packing-slips', [order.number]) } : null,
    live && order.shippingAddress.line1 ? { label: 'Address label', href: hrefForOrders('/admin/orders/labels', [order.number]) } : null,
  ].filter((paper) => paper !== null)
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

const reason = (hint?: string): ConfirmField => ({ name: 'reason', label: 'Reason', kind: 'textarea', maxLength: 300, hint: hint ?? 'Kept in the order’s history. Visible to staff only.' })

/** Which of the order's messages reach its customer. */
export async function reachOf({ email, whatsappUpdates }: OrderDetail['order']): Promise<Reach> {
  return customerReach({ email, whatsapp: whatsappUpdates }, await getSettings())
}

/** What the customer receives when the order is marked as dispatched, and how; or what staff are to give them by phone. */
function dispatchMessage(reach: Reach, { invoice, code }: { invoice: boolean; code: boolean }): string {
  const { email, mobile } = reach
  if (!isReached(reach)) return customerTold(reach, [], ['the tracking number', ...(code ? ['the delivery code'] : [])])
  const written = ['the tracking number', invoice && email ? 'the GST invoice' : null, code && !(email && mobile) ? 'the delivery code' : null].filter((part) => part !== null)
  return `The customer receives ${listed(written, 'and')} ${email ? 'by email' : mobile}${code && email && mobile ? `, and the delivery code ${mobile}` : ''}.`
}

/** The tick for a message staff may leave out; none while no message can reach the customer. */
function notify(reach: Reach, message?: readonly string[]): ConfirmField[] {
  return isReached(reach) ? [{ name: 'tell', label: 'Notify the customer', hint: customerTold(reach, message), kind: 'checkbox', defaultValue: 'on' }] : []
}

/** Which messages about a refund reach the customer: they go by email and SMS, never on WhatsApp. */
export const refundReach = (order: OrderDetail['order']) => reachOf({ ...order, whatsappUpdates: false })

/* ───────────────────────── Under the heading ───────────────────────── */

/**
 * The order's steps, by its state: the next one as the primary button, the others outlined.
 * Cancelling and refunding appear for managers and owners only (the server checks again).
 */
export async function OrderActions({ detail, role, now }: { detail: OrderDetail; role: StaffRole; now: Date }) {
  const [{ delivery: { couriers, deliveryCode } }, messages] = await Promise.all([getSettings(), getMessageSettings()])
  const { order, money, shipment } = detail
  const n = order.number
  const held = order.heldAt !== null
  const back = shipment?.state === 'back' && order.status === 'packed'
  const comingBack = shipment?.state === 'coming_back' && canMarkDelivered(order.status)
  const step = held ? null : nextOrderStep(order.status)
  const refund = refundsBack(ownPayment(detail))
  const papers = papersFor(detail)
  const reach = await reachOf(order)
  const reached = isReached(reach)

  return (
    <>
      {order.status === 'pending_payment' ? (
        <>
          {can(role, 'orders.edit') ? (
            <ConfirmDialog
              trigger={{ label: 'Mark as paid', variant: 'primary' }}
              title="Mark as paid"
              confirmLabel={`Mark order ${n} as paid`}
              pendingLabel="Saving"
              hidden={{ number: n }}
              action={markPaidAnotherWayAction}
              fields={[
                { name: 'paidBy', label: 'Paid by', kind: 'select', options: OFFICE_PAYMENTS, defaultValue: 'upi' },
                { name: 'reference', label: 'Payment reference (UTR)', hint: 'From your bank or UPI app. Leave blank for cash.', maxLength: 64 },
              ]}
            >
              <p>
                Check that <Amount value={order.total} /> has reached the shop. The order is then confirmed, and the payment started at checkout is closed. {customerTold(reach)}
              </p>
            </ConfirmDialog>
          ) : null}
          {can(role, 'orders.cancel') ? <ReleaseOrderDialog number={n} payable={order.paymentDueBy !== null && order.paymentDueBy > now} variant="secondary" /> : null}
        </>
      ) : null}

      {held && can(role, 'orders.fulfil') ? <ActionButton label="Release from hold" pendingLabel="Releasing" action={releaseHoldAction} hidden={{ number: n }} /> : null}

      {step === 'pack' ? <ActionButton label="Mark as packed" pendingLabel="Marking as packed" action={markPackedAction} hidden={{ number: n, seenParcel: parcelSeen(order, detail.lines) }} /> : null}

      {step === 'ship' ? (
        <ConfirmDialog
          trigger={{ label: back ? 'Send again' : 'Mark as dispatched', variant: 'primary' }}
          title={back ? 'Send again' : 'Mark as dispatched'}
          confirmLabel={`Mark order ${n} as dispatched`}
          pendingLabel="Saving"
          hidden={{ number: n, seen: order.estimatedDelivery, seenParcel: parcelSeen(order, detail.lines) }}
          action={shipOrderAction}
          fields={[
            { name: 'carrier', label: 'Courier', kind: 'select', options: carriers(couriers).map((c) => ({ value: c, label: c })), defaultValue: carriers(couriers)[0] },
            { name: 'awb', label: back ? 'New AWB' : 'AWB', hint: `The tracking number on the courier’s label. Leave blank for ${OWN_DELIVERY}.`, autoComplete: 'off', maxLength: 40 },
            ...(deliveryCode === 'courier'
              ? [{ name: 'code', label: 'Delivery code', optional: true, hint: `Enter only if the courier has provided one. ${!reached ? 'Please give it to the customer by phone.' : `It is sent to the customer ${reach.mobile ? `${reach.mobile} only` : 'by email'}.`}`, autoComplete: 'off', maxLength: 10 } as const]
              : []),
            {
              name: 'arrives',
              label: 'Delivery date',
              kind: 'date',
              defaultValue: order.estimatedDelivery,
              fromToday: true,
              hint: `The customer was given ${arrivalLabel(order.estimatedDelivery)}. ${reached ? 'The dispatch message states the date entered here.' : 'Please tell them by phone if it changes.'}`,
            },
            { name: 'collectedAt', label: 'Collected at', kind: 'datetime-local', optional: true, hint: 'When the courier collected it. Leave blank to use the current time.' },
          ]}
        >
          <p>
            {dispatchMessage(reach, { invoice: order.source !== 'replacement', code: deliveryCode !== 'none' })}
          </p>
        </ConfirmDialog>
      ) : null}

      {canMarkDelivered(order.status) ? (
        <>
          {comingBack ? <ReturnedToUs number={n} primary /> : null}
          <ConfirmDialog
            trigger={{ label: 'Add tracking update', variant: step === 'track' && !comingBack ? 'primary' : 'secondary' }}
            title="Add tracking update"
            confirmLabel="Add tracking update"
            pendingLabel="Saving"
            hidden={{ number: n }}
            action={addTrackingAction}
            fields={[
              { name: 'kind', label: 'Status', kind: 'select', options: TRACKING_KINDS, defaultValue: 'in_transit' },
              { name: 'place', label: 'Location', hint: `As shown in the courier’s tracking. For Out for delivery, leave blank to show ${order.shippingAddress.city}.`, maxLength: 80 },
              { name: 'at', label: 'Date and time', kind: 'datetime-local', optional: true, hint: 'Leave blank to use the current time. The order’s status follows the latest update.' },
              { name: 'arrives', label: 'New delivery date', kind: 'date', optional: true, hint: `Enter only if the date has changed.${reached ? ` ${customerTold(reach)}` : ''}` },
            ]}
          >
            <p>
              The update appears in the customer’s order tracking.
              {isMessageOn(messages, 'out-for-delivery') ? ` ${reached ? `When the parcel is out for delivery today, the customer is also sent a message${shipment?.deliveryCode ? ' with their delivery code' : ''}.` : customerTold(reach)}` : ''}
            </p>
          </ConfirmDialog>
          <ConfirmDialog
            trigger={{ label: 'Mark as delivered', variant: step === 'deliver' && !comingBack ? 'primary' : 'secondary' }}
            title="Mark as delivered"
            confirmLabel={`Mark order ${n} as delivered`}
            pendingLabel="Saving"
            hidden={{ number: n }}
            action={markDeliveredAction}
            fields={[
              { name: 'at', label: 'Delivered at', kind: 'datetime-local', optional: true, hint: 'As confirmed by the courier. Leave blank to use the current time.' },
              ...(cashToCollect(order)
                ? ([
                    { name: 'collectedAs', label: 'Payment collected', kind: 'select', options: COLLECTED_AS, defaultValue: 'cash' },
                    { name: 'collected', label: 'Amount collected', inputMode: 'decimal', defaultValue: rupeesInput(order.total), hint: `In rupees. The order total is ${formatINR(order.total)}.` },
                  ] as const)
                : []),
            ]}
          >
            {isMessageOn(messages, 'order-delivered') ? <p>{customerTold(reach, ['the last date for returns'])}</p> : null}
          </ConfirmDialog>
        </>
      ) : null}

      {!held && canCancelOrder(order.status) && can(role, 'orders.fulfil') ? (
        <ConfirmDialog
          trigger={{ label: 'Put on hold', variant: 'secondary' }}
          title={`Put order ${n} on hold?`}
          confirmLabel="Put on hold"
          pendingLabel="Saving"
          hidden={{ number: n }}
          action={holdOrderAction}
          fields={[reason('For example, “Customer is confirming the address”.')]}
        >
          <p>The order cannot be packed or dispatched until it is released. No message is sent to the customer.</p>
        </ConfirmDialog>
      ) : null}

      {can(role, 'orders.cancel') && canCancelOrder(order.status) ? (
        <CancelOrderDialog
          number={n}
          action={cancelOrderAction}
          reasons={cancelReasonsFor({ parcel: shipment?.state ?? null })}
          lines={detail.lines.map((l) => ({ id: l.id, title: lineTitle(l), quantity: l.quantity }))}
          seen={itemsSeen(detail.lines)}
        >
          <p>
            {money.refundable > 0 ? (
              <>
                A refund of <Amount value={money.refundable} />
                {order.deliveryFee || order.codFee ? ', including all fees,' : ''} will be due to {refundBackTo(ownPayment(detail))}.
              </>
            ) : (
              <Typeset text={nothingToRefund(money)} />
            )}
          </p>
          <p>This cannot be undone. {customerTold(reach, ['the reason'])}</p>
        </CancelOrderDialog>
      ) : null}

      {can(role, 'refunds.issue') && money.refundable > 0 && order.status !== 'pending_payment' ? (
        <RefundDialog
          title="Issue refund"
          confirmLabel={`Refund order ${n}`}
          trigger={{ label: 'Issue refund', variant: 'secondary' }}
          hidden={{ number: n, seen: String(money.refundable) }}
          action={issueRefundAction}
          amount={Math.max(0, money.refundable - money.due)}
          max={money.refundable}
          maxNote={paidNote(detail)}
          paidBy={ownPayment(detail)?.method ?? order.paymentMethod}
          original={refund.original}
          byHand={refund.byHand}
          reasons={refundReasonsFor(order)}
          intro={refundTold(await refundReach(order), refund.byHand)}
        />
      ) : null}

      {order.status === 'delivered' && can(role, 'returns.process') ? (
        <Button href={`/admin/orders/${n}/return`} variant="secondary">
          Book a return
        </Button>
      ) : null}

      {papers.length ? <PrintMenu papers={papers} /> : null}
    </>
  )
}

function ReturnedToUs({ number, primary = false }: { number: string; primary?: boolean }) {
  return (
    <ConfirmDialog
      trigger={{ label: 'Mark as returned to us', variant: primary ? 'primary' : 'secondary' }}
      title="Mark as returned to us"
      confirmLabel={`Mark order ${number} as returned to us`}
      pendingLabel="Saving"
      hidden={{ number }}
      action={markReturnedToUsAction}
      fields={[{ name: 'at', label: 'Received at', kind: 'datetime-local', optional: true, hint: 'Leave blank to use the current time.' }]}
    >
      <p>Check the items when the parcel arrives. You can then send the order again with a new AWB, or cancel it and choose which items return to stock.</p>
    </ConfirmDialog>
  )
}

/* ───────────────────────── The parcel ───────────────────────── */

/** What else can happen to the parcel, and putting a step right, under Delivery (`told`: the customer has been told of the delivery). Null when there is nothing. */
export async function DeliverySteps({ detail, role, told, now }: { detail: OrderDetail; role: StaffRole; told: boolean; now: Date }) {
  const { order, shipment, money } = detail
  const n = order.number
  const { couriers } = (await getSettings()).delivery
  const reach = await reachOf(order)
  const onItsWay = canMarkDelivered(order.status) && shipment !== null
  const back = order.status === 'packed' && shipment?.state === 'back'
  const last = shipment && (onItsWay || back) ? removableScan(shipment.events) : null
  const dateBack = last ? dateToPutBack(last, order.estimatedDelivery) : null
  // One handed over at a stall never had a parcel.
  const delivered = order.status === 'delivered' && shipment !== null && can(role, 'orders.edit')
  const stays = delivered
    ? deliveryStays(
        {
          number: n,
          markedAt: detail.history.find((h) => h.action === 'order.delivered')?.createdAt ?? null,
          refundedAt: detail.refunds.map((r) => r.createdAt),
          returnNumber: detail.returns.find((r) => r.status !== 'cancelled')?.number ?? null,
          courierPaid: detail.courierPayment !== null,
        },
        now,
      )
    : null
  // Where its parcel is again once Delivered is undone.
  const comingBack = delivered && stateAfter(shipment.events.filter((e) => e.label !== 'Delivered')).parcel === 'coming_back'
  const today = istDateValue(now)
  // A courier since switched off in Settings is still the one this parcel is with.
  const options = [...new Set([...(shipment ? [shipment.carrier] : []), ...carriers(couriers)])]

  const steps = [
    onItsWay && can(role, 'orders.fulfil') ? (
      <ConfirmDialog
        key="attempt"
        trigger={{ label: 'Record failed delivery', variant: 'secondary' }}
        title="Record a failed delivery attempt"
        confirmLabel="Record the attempt"
        pendingLabel="Saving"
        hidden={{ number: n }}
        action={recordAttemptAction}
        fields={[
          { name: 'reason', label: 'Reason', kind: 'select', options: ATTEMPT_REASONS },
          {
            name: 'next',
            label: 'What happens next',
            kind: 'select',
            options: [
              { value: 'again', label: 'The courier will try again' },
              { value: 'back', label: 'The parcel is being returned to us' },
            ],
          },
          { name: 'at', label: 'Attempted at', kind: 'datetime-local', optional: true, hint: 'Leave blank to use the current time.' },
          { name: 'arrives', label: 'New delivery date', kind: 'date', optional: true, hint: 'Enter the date if the courier has given one.' },
        ]}
      >
        <p>
          The attempt and its reason appear in the customer’s order tracking. {customerTold(reach)}
          {last ? ' If the attempt was made before the latest update and the courier will try again, the status and the delivery date do not change and no message is sent.' : ''}
        </p>
      </ConfirmDialog>
    ) : null,
    onItsWay && shipment.state !== 'coming_back' && can(role, 'orders.fulfil') ? <ReturnedToUs key="back" number={n} /> : null,
    onItsWay && can(role, 'orders.cancel') ? (
      <ConfirmDialog
        key="lost"
        trigger={{ label: 'Record parcel as lost', variant: 'secondary' }}
        title="Record the parcel as lost"
        confirmLabel="Record the parcel as lost"
        pendingLabel="Saving"
        hidden={{ number: n, seen: order.estimatedDelivery }}
        action={reportLostAction}
        fields={[
          {
            name: 'next',
            label: 'What happens next',
            kind: 'select',
            options: [
              { value: 'again', label: 'Send the same items again' },
              { value: 'refund', label: money.refundable > 0 ? 'Cancel and refund the order' : 'Cancel the order' },
            ],
          },
          { name: 'arrives', label: 'New delivery date', kind: 'date', hint: 'If the items are sent again.', defaultValue: daysBetween(today, order.estimatedDelivery) > 0 ? order.estimatedDelivery : undefined },
          { name: 'note', label: 'Note', kind: 'textarea', optional: true, hint: 'Visible to staff only.', maxLength: 500 },
        ]}
      >
        <p>
          Sending again takes the items from stock and puts the order back in To pack, at no charge to the customer.{' '}
          {money.refundable > 0 ? (
            <>
              Cancelling makes a refund of <Amount value={money.refundable} /> due.
            </>
          ) : (
            <>
              Cancelling closes the order. <Typeset text={nothingToRefund(money)} />
            </>
          )}{' '}
          {customerTold(reach)}
        </p>
      </ConfirmDialog>
    ) : null,
    onItsWay && can(role, 'orders.fulfil') ? (
      <ConfirmDialog
        key="parcel"
        trigger={{ label: 'Change courier or AWB', variant: 'secondary' }}
        title="Change courier or AWB"
        confirmLabel="Save"
        pendingLabel="Saving"
        hidden={{ number: n, seen: asSeen(shipment.carrier, shipment.awb) }}
        action={changeParcelAction}
        fields={[
          { name: 'carrier', label: 'Courier', kind: 'select', options: options.map((c) => ({ value: c, label: c })), defaultValue: shipment.carrier },
          { name: 'awb', label: 'AWB', hint: `Leave blank for ${OWN_DELIVERY}.`, defaultValue: shipment.awb ?? '', maxLength: 40 },
          reason(),
          ...notify(reach, ['the new tracking number']),
        ]}
      >
        {isReached(reach) ? null : <p>{customerTold(reach, [], ['the new tracking number'])}</p>}
      </ConfirmDialog>
    ) : null,
    last && !order.heldAt && can(role, 'orders.fulfil') ? (
      <ConfirmDialog
        key="scan"
        trigger={{ label: 'Remove latest update', variant: 'secondary' }}
        title="Remove the latest update?"
        confirmLabel="Remove update"
        pendingLabel="Removing"
        hidden={{ number: n, at: last.at, label: last.label }}
        action={removeTrackingAction}
        fields={[reason()]}
      >
        <p>
          “{last.label}
          {last.location ? `, ${last.location}` : ''}” is removed from the customer’s order tracking.
          {dateBack ? ` The delivery date is ${arrivalLabel(dateBack)} again.` : ''} Messages already sent are not withdrawn.
        </p>
      </ConfirmDialog>
    ) : null,
    order.status === 'packed' && !back && can(role, 'orders.fulfil') ? (
      <ConfirmDialog
        key="unpack"
        trigger={{ label: 'Move back to To pack', variant: 'secondary' }}
        title={`Move order ${n} back to To pack?`}
        confirmLabel="Move back to To pack"
        pendingLabel="Saving"
        hidden={{ number: n }}
        action={undoPackedAction}
        fields={[reason()]}
      >
        <p>No message is sent to the customer.</p>
      </ConfirmDialog>
    ) : null,
    delivered && !stays ? (
      <ConfirmDialog
        key="delivered"
        trigger={{ label: 'Undo Delivered', variant: 'secondary' }}
        title="Undo Delivered?"
        confirmLabel="Undo Delivered"
        pendingLabel="Saving"
        hidden={{ number: n }}
        action={undoDeliveredAction}
        fields={[reason(), ...(told ? notify(reach) : [])]}
      >
        <p>
          The order is marked as {comingBack ? 'being returned to us' : 'on its way'} again{order.paymentMethod === 'cod' && order.total ? ', and its payment as still to be collected' : ''}. This can be done within a day of marking it as delivered.
          {!isReached(reach) ? ` ${customerTold(reach)}` : told ? '' : ' No message is sent to the customer.'}
        </p>
      </ConfirmDialog>
    ) : null,
    isDispatched(order.status) && can(role, 'orders.edit') ? (
      <Button key="replace" href={`/admin/orders/new?replaces=${n}`} variant="secondary">
        Send a replacement
      </Button>
    ) : null,
  ].filter((s) => s !== null)
  const why = stays ?? (last && order.heldAt && can(role, 'orders.fulfil') ? `Order ${n} is on hold. To remove its latest update, release the order from hold first.` : null)
  return steps.length || why ? (
    <>
      {steps.length ? <div className={styles.steps}>{steps}</div> : null}
      {why ? <p className={styles.why}>{why}</p> : null}
    </>
  ) : null
}

/* ───────────────────────── An item ───────────────────────── */

/** A credit note has been issued against the order's invoice, so its items stay as they are (src/server/admin/order-changes.ts). */
export const isCredited = ({ order, creditNotes }: OrderDetail): boolean => order.invoiceNumber !== null && creditNotes.length > 0

/** Its items can be cancelled and change size: until it is dispatched for the first time. */
export const itemsCanChange = (detail: OrderDetail): boolean => canCancelOrder(detail.order.status) && !detail.shipment

/** Cancel an item and change its size, in the item's row, while the order's items can change. */
export function ItemSteps({ detail, line, sizes, role, reach }: { detail: OrderDetail; line: Line; sizes: readonly OfficeItem[]; role: StaffRole; reach: Reach }) {
  const { order, money } = detail
  if (!itemsCanChange(detail) || isCredited(detail)) return null
  const only = detail.lines.length === 1 && line.quantity === 1
  const others = sizes.filter((s) => s.variantId !== line.variantId)
  const available = others.filter((s) => s.stock > 0)
  return (
    <span className={styles.itemSteps}>
      {can(role, 'orders.edit') && others.length ? (
        <ConfirmDialog
          trigger={{ label: 'Change size', variant: 'text', hiddenText: `: ${lineTitle(line)}`, disabled: available.length === 0 }}
          title="Change size"
          confirmLabel="Change size"
          pendingLabel="Changing size"
          hidden={{ number: order.number, line: String(line.id), seen: itemSeen(line), ...(line.quantity === 1 ? { quantity: '1' } : {}) }}
          action={changeItemSizeAction}
          fields={[
            { name: 'variant', label: 'New size', kind: 'select', options: available.map((s) => ({ value: String(s.variantId), label: `${s.sizeLabel}, ${s.stock} in stock` })) },
            ...(line.quantity > 1 ? ([{ name: 'quantity', label: 'Quantity to change', kind: 'number', inputMode: 'numeric', defaultValue: String(line.quantity), hint: `The order has ${line.quantity}.` }] as const) : []),
            { name: 'restock', label: `Return size ${line.size} to stock`, hint: 'Only if it is on the shelf and can be sold.', kind: 'checkbox', defaultValue: 'on' },
          ]}
        >
          <p>
            {lineTitle(line)}. The price stays the same.{order.status === 'packed' ? ' The order goes back to To pack.' : ''} {customerTold(reach)}
          </p>
        </ConfirmDialog>
      ) : null}
      {can(role, 'orders.cancel') && !only ? (
        <CancelItemDialog number={order.number} line={{ id: line.id, title: lineTitle(line), quantity: line.quantity, seen: itemSeen(line) }}>
          <p>
            {order.discount ? 'The items that stay keep their share of the discount already given, even if the order no longer meets its conditions. ' : ''}
            {order.deliveryFee || order.codFee ? 'The fees stay as charged. ' : ''}
            {money.payments.some((p) => p.refundable > 0 && !p.refundDue) ? (
              `What was paid for the item${order.discount ? ', after its share of the discount,' : ''} is then due as a refund.`
            ) : order.paymentMethod === 'cod' ? (
              'The amount to collect on delivery is reduced.'
            ) : (
              <Typeset text={nothingToRefund(money)} />
            )}
          </p>
          <p>
            This cannot be undone.{order.status === 'packed' ? ' The order goes back to To pack.' : ''} {customerTold(reach)}
          </p>
        </CancelItemDialog>
      ) : null}
    </span>
  )
}
