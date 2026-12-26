import {
  cancelReturnAction,
  changePickupAction,
  changeReturnItemAction,
  closeReturnAction,
  customerSendsAction,
  markExchangedAction,
  markPickedUpAction,
  markReceivedAction,
  refundReturnAction,
  reimburseCourierAction,
  sendBackRefusedAction,
  sendNewSizeAction,
  undoReceivedAction,
} from '@/app/actions/admin/returns'
import { countLabel, formatStamp } from '@/lib/admin-format'
import {
  beforeReceipt,
  canCancelReturn,
  carriers,
  courierToReimburse,
  exchangedOf,
  inReturn,
  inSentence,
  itemsToSendBack,
  lineTitle,
  newSizeGone,
  newSizeSentSince,
  newSizesToSend,
  nextReturnStep,
  receiptStays,
  RETURN_CANCEL_REASONS,
  RETURN_CLOSE_REASONS,
  type ReturnStatus,
} from '@/lib/admin-orders'
import { OWN_DELIVERY } from '@/lib/courier'
import { formatDate } from '@/lib/dates'
import { formatINR } from '@/lib/money'
import { itemNames, piecesInSentence } from '@/lib/order-summary'
import { accountInFull, feesBeside, feesInWords, maskedAccount, REFUND_BEING_PAID } from '@/lib/refunds'
import { isMessageOn, type MessageSettings } from '@/lib/site/messages'
import type { SiteSettings } from '@/lib/site/settings'
import { eachNewSize, forNewSize, newSizesNoun, ONE_SIZE } from '@/lib/sizes'
import { customerTold, isReached, refundTold, type Reach } from '@/lib/updates'
import { can, type StaffRole } from '@/server/admin/permissions'
import { hasAddress, itemSeen, pickupSeen, receiptSeen } from '@/server/admin/return-changes'
import { accountMark, newSizesSeen, outcomesSeen, type ReturnDetail, type ReturnLineView } from '@/server/admin/returns'
import { formatMobile } from '@/server/auth'
import { returnReach } from '@/server/customer-reach'
import { staffPickupDates } from '@/server/returns'
import { ActionButton } from '@/ui/admin/ActionButton'
import { ConfirmDialog, type ConfirmField } from '@/ui/admin/ConfirmDialog'
import { PayRefundDialog } from '@/ui/admin/OrderDialogs'
import { ReceiveReturnDialog } from '@/ui/admin/ReceiveReturnDialog'
import { RefundDialog } from '@/ui/admin/RefundDialog'
import { returnStatus } from '@/ui/admin/StatusChip'
import styles from '../../orders/[number]/order.module.css'

/** "Thursday 29 October" from a stored day. */
export const pickupDay = (date: string) => formatDate(new Date(`${date}T12:00:00+05:30`))

/** The courier and AWB of a parcel we send. */
function parcelFields(settings: SiteSettings): ConfirmField[] {
  const names = carriers(settings.delivery.couriers)
  return [
    { name: 'carrier', label: 'Courier', kind: 'select', options: names.map((c) => ({ value: c, label: c })), defaultValue: names[0] },
    { name: 'awb', label: 'AWB', hint: `The tracking number on the courier’s label. Leave blank for ${OWN_DELIVERY}.`, autoComplete: 'off', maxLength: 40 },
  ]
}

/** ", quantity 2": how many of an item came, for what is packed from the dialog. */
const howMany = (line: ReturnLineView) => {
  const quantity = line.receivedQuantity ?? line.quantity
  return quantity > 1 ? `, quantity ${quantity}` : ''
}

/** Where the courier collects from, or the new size is sent, with what the return has of it. */
const addressFields = (address: ReturnDetail['ret']['pickupAddress']): ConfirmField[] => [
  { name: 'fullName', label: 'Name', defaultValue: address.fullName, maxLength: 80 },
  { name: 'mobile', label: 'Mobile number', inputMode: 'tel', defaultValue: formatMobile(address.mobile) },
  { name: 'line1', label: 'Flat or house number and building', defaultValue: address.line1, maxLength: 120 },
  { name: 'line2', label: 'Street, area or locality', defaultValue: address.line2, maxLength: 120 },
  { name: 'landmark', label: 'Landmark', optional: true, defaultValue: address.landmark ?? '', maxLength: 120 },
  { name: 'city', label: 'City', defaultValue: address.city, maxLength: 60 },
  { name: 'pin', label: 'PIN code', inputMode: 'numeric', defaultValue: address.pin },
]

/** Whether the customer is told once the parcel is checked: `on`, whether one that arrives complete is confirmed (Messages, Wording); one that does not always is. */
function receivedTold(reach: Reach, on: boolean): string {
  if (on) return customerTold(reach)
  if (isReached(reach)) return 'A message is queued for the customer only when an item is missing or not accepted.'
  return 'This order has no email address. If an item is missing or not accepted, please tell the customer by phone.'
}

/** The return's steps, by its state: the next one as the primary button. */
export function ReturnActions({ detail, role, settings, messages, now }: { detail: ReturnDetail; role: StaffRole; settings: SiteSettings; messages: MessageSettings; now: Date }) {
  const { ret, order, money, lines } = detail
  const reach = returnReach(order, settings)
  const facts = { ...ret, lines }
  const step = nextReturnStep(facts)
  const n = ret.number
  // A refund the payment provider did not answer is paid as it stands, never recorded a second time.
  const waiting = detail.refunds.find((r) => r.status === 'pending') ?? null
  const exchanges = lines.filter((l) => l.exchangeSize)
  const exchanged = exchangedOf(lines)
  const newSizes = newSizesNoun(exchanged)
  // The pickup is the end of an exchange whose new sizes the courier hands over.
  const completes = exchanges.length === lines.length && ret.exchangeAt === 'pickup'
  // A second payment owed back is not the return's to refund.
  const left = money.refundable - money.due
  const amount = Math.min(ret.refundAmount, left)
  // An item changed to a refund after the others were refunded: the return fee was taken then.
  const refundedBefore = detail.refunds.some((r) => r.status === 'processed')
  const max = Math.min(ret.refundAmount + (refundedBefore ? 0 : ret.fee), left)
  const refundFirst = step === 'refund' ? 'primary' : 'secondary'
  const fees = feesBeside(order.fees, amount, left)
  const feeWords = feesInWords(fees)
  const fault = lines.some((l) => l.ourFault && !l.exchangeSize && inReturn(l))
  const { courierCharge } = detail
  const reimbursed = courierCharge.fault || courierCharge.cap > 0
  const notAccepted = lines
    .filter((l) => l.accepted === false)
    .map((l) => `${lineTitle(l)}${howMany(l)}`)
    .join('; ')
  return (
    <>
      {step === 'pick_up' ? (
        <ConfirmDialog
          trigger={{ label: 'Mark as picked up', variant: 'primary' }}
          title={`Mark return ${n} as picked up?`}
          confirmLabel={`Mark return ${n} as picked up`}
          pendingLabel="Saving"
          hidden={{ number: n, seen: newSizesSeen(ret, lines) }}
          action={markPickedUpAction}
          fields={[{ name: 'collectedOn', label: 'Date collected', kind: 'date', startsNow: true, hint: order.userId ? 'The customer sees this date in their account.' : undefined }]}
        >
          <p>
            Confirm only after the courier has collected the return.
            {exchanges.length && ret.exchangeAt === 'pickup'
              ? ` Stock is deducted for ${itemNames(eachNewSize(exchanged))}, delivered at pickup.`
              : ''}
            {isMessageOn(messages, completes ? 'exchange-completed' : 'return-picked-up') ? ` ${customerTold(reach)}` : ''}
          </p>
        </ConfirmDialog>
      ) : null}
      {step === 'receive' ? (
        <ReceiveReturnDialog
          number={n}
          told={receivedTold(reach, isMessageOn(messages, ret.refundAmount > 0 ? 'return-received' : 'exchange-received'))}
          action={markReceivedAction}
          lines={lines.map((l) => ({
            id: l.id,
            title: lineTitle(l),
            quantity: l.quantity,
            reason: l.reason,
            exchange: l.exchangeSize ? `${newSizeGone(ret) ? 'Exchanged' : 'Exchange'}${forNewSize(l.exchangeSize)}` : null,
            exchanged: Boolean(l.exchangeSize) && newSizeGone(ret),
          }))}
        />
      ) : null}
      {newSizesToSend(facts) ? (
        <ConfirmDialog
          trigger={{ label: `Send the ${newSizes}`, variant: step === 'send_new_size' ? 'primary' : 'secondary' }}
          title={`Send the ${newSizes}`}
          confirmLabel={`Mark the ${newSizes} as sent`}
          pendingLabel="Saving"
          hidden={{ number: n, seen: newSizesSeen(ret, lines) }}
          action={sendNewSizeAction}
          fields={[...parcelFields(settings), { name: 'sentOn', label: 'Date sent', kind: 'date', startsNow: true }]}
        >
          <p>
            {exchanges
              .filter(inReturn)
              .map((l) => `${l.name}${l.exchangeSize === ONE_SIZE ? '' : `, size ${l.exchangeSize}`}${howMany(l)}`)
              .join('; ')}
            . The stock is deducted. {customerTold(reach, ['the tracking details'], ['the tracking details'])}
          </p>
        </ConfirmDialog>
      ) : null}
      {ret.status === 'received' && ret.refundAmount > 0 ? (
        can(role, 'refunds.issue') ? (
          waiting?.asked === 'waiting' ? (
            <p className={styles.muted}>{REFUND_BEING_PAID}</p>
          ) : waiting ? (
            <PayRefundDialog
              refundId={waiting.id}
              amount={waiting.amount}
              variant={refundFirst}
              {...order.refundsBack}
              cashOnDelivery={order.paymentMethod === 'cod'}
              intro={`This refund was recorded ${inSentence(formatStamp(waiting.createdAt, now))}${waiting.asked ? '' : ' and has not been paid'}. Once it is paid, the return is marked as refunded. ${refundTold(reach, order.refundsBack.byHand)}`}
              unconfirmed={waiting.asked === 'unconfirmed'}
            />
          ) : left > 0 ? (
            <RefundDialog
              // What it starts with follows the return: an item changed, or an account saved, starts it again.
              key={`${amount} ${ret.refundAccount ? accountMark(ret.refundAccount) : ''}`}
              title="Refund return"
              confirmLabel={`Refund return ${n}`}
              trigger={{ label: `Refund ${formatINR(amount)}`, variant: refundFirst }}
              hidden={{ number: n, seen: outcomesSeen(lines), seenAmount: String(ret.refundAmount) }}
              action={refundReturnAction}
              amount={amount}
              max={max}
              maxNote={
                detail.limited
                  ? 'This is the amount available to refund on the order.'
                  : refundedBefore
                    ? 'This is what was paid for the items not refunded yet.'
                    : ret.fee
                      ? `The return fee of ${formatINR(ret.fee)} has been deducted from the amount.`
                      : 'This is what was paid for the items accepted.'
              }
              paidBy={order.paymentMethod}
              {...order.refundsBack}
              intro={`The return will be marked as refunded. ${refundTold(reach, order.refundsBack.byHand)}`}
              forReturn={{
                fees: feeWords ? { words: feeWords, amount: fees.delivery + fees.cod, due: fault } : null,
                courierCharge: ret.courierPaidAt || !reimbursed ? null : courierCharge,
                sentByCustomer: ret.sentBy === 'customer',
                // In full only here, for the staff who make the transfer; the return page shows it in part.
                savedAccount: ret.refundAccount ? { name: maskedAccount(ret.refundAccount), details: accountInFull(ret.refundAccount), mark: accountMark(ret.refundAccount) } : null,
              }}
            />
          ) : null
        ) : (
          <p className={styles.muted}>A manager or owner can issue this refund.</p>
        )
      ) : null}
      {courierToReimburse(ret) && reimbursed && can(role, 'refunds.issue') ? (
        <ConfirmDialog
          trigger={{ label: 'Reimburse the courier charge', variant: 'secondary' }}
          title="Reimburse the courier charge"
          confirmLabel="Record courier charge"
          pendingLabel="Saving"
          hidden={{ number: n }}
          action={reimburseCourierAction}
          fields={[
            { name: 'courierAmount', label: 'Courier charge', inputMode: 'decimal', hint: `In rupees, as on the courier’s receipt${courierCharge.fault ? '' : `. The maximum is ${formatINR(courierCharge.cap)}`}.` },
            { name: 'courierReference', label: 'Transfer reference (UTR)', hint: 'From your bank or UPI app, after the transfer.', maxLength: 64 },
          ]}
        >
          <p>
            Make the transfer first, to a UPI ID or bank account in the customer’s name. {courierCharge.fault ? 'The full charge is reimbursed, as the fault is ours. ' : ''}
            {order.userId ? 'The customer sees the amount in their account. No message is sent.' : 'No message is sent.'}
          </p>
        </ConfirmDialog>
      ) : null}
      {itemsToSendBack(facts) ? (
        <>
          <ConfirmDialog
            trigger={{ label: 'Send back to the customer', variant: step === 'send_back' ? 'primary' : 'secondary' }}
            title="Send back to the customer"
            confirmLabel="Mark as sent back"
            pendingLabel="Saving"
            hidden={{ number: n, seen: receiptSeen(ret) }}
            action={sendBackRefusedAction}
            fields={parcelFields(settings)}
          >
            <p>
              {notAccepted}. {customerTold(reach, ['the tracking details'], ['the tracking details'])}
            </p>
          </ConfirmDialog>
          {can(role, 'returns.cancel') ? (
            <ConfirmDialog
              trigger={{ label: 'The customer does not want them back', variant: 'text' }}
              title="The customer does not want the items back"
              confirmLabel="Do not send them back"
              pendingLabel="Saving"
              hidden={{ number: n, reason: 'not_wanted', seen: receiptSeen(ret) }}
              action={closeReturnAction}
              fields={[{ name: 'note', label: 'Note', kind: 'textarea', optional: true, hint: 'Visible to staff only.', maxLength: 500 }]}
            >
              <p>
                {notAccepted}. Items not accepted belong to the customer and are sent back, so use this only when the customer has told you that they do not want them. No message is sent.
                {step === 'send_back' ? ' The return is then complete.' : ' Everything else due for this return stays as it is.'}
              </p>
            </ConfirmDialog>
          ) : null}
        </>
      ) : null}
      {step === 'exchange' ? <ActionButton label="Mark as exchanged" pendingLabel="Marking as exchanged" action={markExchangedAction} hidden={{ number: n }} /> : null}
      {ret.status === 'received' && !waiting && !newSizesToSend(facts) && !itemsToSendBack(facts) && step !== 'exchange' && can(role, 'returns.cancel') ? (
        <ConfirmDialog
          trigger={{ label: 'Close without a refund', variant: step === 'close' ? 'primary' : 'secondary' }}
          title={`Close return ${n} without a refund?`}
          confirmLabel={`Close return ${n}`}
          pendingLabel="Closing return"
          hidden={{ number: n, seen: receiptSeen(ret) }}
          action={closeReturnAction}
          fields={[
            { name: 'reason', label: 'Reason', kind: 'select', options: RETURN_CLOSE_REASONS.filter((r) => r.value !== 'not_wanted'), defaultValue: ret.refundAmount > 0 || detail.limited || order.replaces ? 'refunded' : 'other' },
            { name: 'note', label: 'Note', kind: 'textarea', optional: true, hint: 'Visible to staff only.', maxLength: 500 },
          ]}
        >
          <p>No money is refunded and no message is sent. Use this when the items were refunded from the order, or no refund is due.</p>
        </ConfirmDialog>
      ) : null}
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
          <p>
            {ret.sentBy === 'pickup' ? 'The pickup is cancelled. ' : ''}
            {customerTold(reach)} A new return can be requested within the return window.
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  )
}

/**
 * Change outcome: an item is to be refunded, or exchanged for a size in stock (`options`). A return without an
 * address refunds every item, so any change to it sends a new size, and the dialog asks where to.
 */
export function ChangeItem({ line, options, detail, settings }: { line: ReturnLineView; options: NonNullable<ConfirmField['options']>; detail: ReturnDetail; settings: SiteSettings }) {
  const { ret } = detail
  const toSend = hasAddress(ret.pickupAddress) ? null : newSizesNoun([{ size: options[0]!.value }])
  return (
    <ConfirmDialog
      trigger={{ label: 'Change', variant: 'text', hiddenText: ` the outcome of ${piecesInSentence([line.name])}` }}
      title="Change outcome"
      confirmLabel="Change outcome"
      pendingLabel="Saving"
      hidden={{ number: ret.number, lineId: String(line.id), seen: itemSeen(ret, line) }}
      action={changeReturnItemAction}
      fields={[{ name: 'outcome', label: 'Outcome', kind: 'select', options }, ...(toSend ? addressFields(ret.pickupAddress) : [])]}
    >
      <p>
        {lineTitle(line)}
        {howMany(line)}. {customerTold(returnReach(detail.order, settings))}
        {ret.status === 'refunded' ? ' The refund already paid does not change. If you change this item to a refund, only the amount for this item is due.' : ''}
      </p>
      {toSend ? <p>This order was handed over at a stall, so it has no address. Enter the delivery address for the {toSend}.</p> : null}
    </ConfirmDialog>
  )
}

/**
 * Undo Received, for a return marked by mistake, and Check items again, for a parcel that is here; or why it stays as it is
 * once something has followed. The customer is offered a correction only when a message has told them of the parcel (`told`).
 */
export function ReceiptSteps({ detail, told, settings }: { detail: ReturnDetail; told: boolean; settings: SiteSettings }) {
  const { ret, order, lines } = detail
  const stays = receiptStays(ret, { refund: detail.refunds.length > 0, newSize: newSizeSentSince(detail.history) })
  if (stays) return <p className={styles.why}>{stays}</p>
  const reach = returnReach(order, settings)
  const restocked = lines.reduce((n, l) => n + (l.received?.restocked ?? 0), 0)
  const standing = (status: ReturnStatus) => returnStatus({ status, sentBy: ret.sentBy }).label
  const reason: ConfirmField = { name: 'reason', label: 'Reason', kind: 'textarea', maxLength: 300, hint: 'Kept in the return’s history. Visible to staff only.' }
  return (
    <div className={styles.steps}>
      <ConfirmDialog
        trigger={{ label: 'Undo Received', variant: 'secondary' }}
        title="Undo Received?"
        confirmLabel="Undo Received"
        pendingLabel="Saving"
        hidden={{ number: ret.number, seen: receiptSeen(ret) }}
        action={undoReceivedAction}
        fields={[
          reason,
          ...(told && isReached(reach) ? [{ name: 'tell', label: 'Notify the customer', hint: 'The message says that the parcel has not reached us yet.', kind: 'checkbox' as const, defaultValue: 'on' }] : []),
        ]}
      >
        <p>
          Use this when return {ret.number} was marked as received by mistake and its parcel has not reached us. Its status changes back to {standing(beforeReceipt(ret))}
          {restocked ? `, and ${countLabel(restocked, 'item')} returned to stock ${restocked === 1 ? 'is' : 'are'} taken out, unless the stock has been counted since` : ''}.
          {!isReached(reach) ? ` ${customerTold(reach)}` : told ? '' : ' No message is sent to the customer.'}
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        trigger={{ label: 'Check items again', variant: 'secondary' }}
        title="Check items again?"
        confirmLabel="Check items again"
        pendingLabel="Saving"
        hidden={{ number: ret.number, seen: receiptSeen(ret), again: 'on' }}
        action={undoReceivedAction}
        fields={[reason]}
      >
        <p>
          Use this when the parcel of return {ret.number} is here, but its items were not checked correctly. Its status is {standing('picked_up')} until you mark it as received again.
          {restocked ? ` ${countLabel(restocked, 'item')} returned to stock ${restocked === 1 ? 'stays' : 'stay'} there, and the new check corrects the number.` : ''} No message is sent to the customer until then.
        </p>
      </ConfirmDialog>
    </div>
  )
}

/** Change pickup, and The customer sends it: before the parcel has left the customer. */
export function PickupActions({ detail, settings, now }: { detail: ReturnDetail; settings: SiteSettings; now: Date }) {
  const { ret } = detail
  const customer = ret.sentBy === 'customer'
  const exchanged = exchangedOf(detail.lines)
  const reach = returnReach(detail.order, settings)
  const offered = staffPickupDates(settings, now)
  const days = [...new Set([...(ret.pickupDate ? [ret.pickupDate] : []), ...offered.pickupDates])].sort()
  return (
    <div className={styles.account}>
      <ConfirmDialog
        trigger={{ label: customer ? 'Book a pickup' : 'Change pickup', variant: 'secondary' }}
        title={customer ? 'Book a pickup' : 'Change pickup'}
        confirmLabel="Save pickup"
        pendingLabel="Saving"
        hidden={{ number: ret.number, seen: pickupSeen(ret) }}
        action={changePickupAction}
        fields={[
          { name: 'pickupDate', label: 'Pickup date', kind: 'select', options: days.map((day) => ({ value: day, label: pickupDay(day) })), defaultValue: ret.pickupDate ?? offered.firstPickup },
          { name: 'carrier', label: 'Courier', optional: true, defaultValue: customer ? '' : (ret.carrier ?? ''), maxLength: 60 },
          { name: 'awb', label: 'AWB', optional: true, hint: 'The courier’s number for this pickup.', defaultValue: customer ? '' : (ret.awb ?? ''), maxLength: 40 },
          ...addressFields(ret.pickupAddress),
        ]}
      >
        <p>
          {isReached(reach) ? 'A message is queued for the customer when the day or the address changes.' : 'This order has no email address. If the day or the address changes, please tell the customer by phone.'} The courier and AWB are for staff.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        trigger={{ label: customer ? 'Change parcel details' : 'The customer sends it', variant: 'text' }}
        title={customer ? 'Parcel from the customer' : 'The customer sends it'}
        confirmLabel="Save"
        pendingLabel="Saving"
        hidden={{ number: ret.number, seen: pickupSeen(ret) }}
        action={customerSendsAction}
        fields={[
          { name: 'carrier', label: 'Customer’s courier', optional: true, hint: 'Leave blank if the parcel has not been sent yet.', defaultValue: customer ? (ret.carrier ?? '') : '', maxLength: 60 },
          { name: 'awb', label: 'AWB', optional: true, hint: 'From the customer’s courier receipt.', defaultValue: customer ? (ret.awb ?? '') : '', maxLength: 40 },
        ]}
      >
        <p>
          {customer ? customerTold(reach) : `There is no pickup. ${isReached(reach) ? 'A message is queued for the customer, with the address for the parcel, or to confirm the courier if it has been sent.' : customerTold(reach, [], ['the address for the parcel'])}`}
          {exchanged.length && !customer ? ` Send the ${newSizesNoun(exchanged)} once the parcel has been received.` : ''}
        </p>
      </ConfirmDialog>
    </div>
  )
}
