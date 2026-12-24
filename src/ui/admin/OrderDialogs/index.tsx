'use client'

import { useId, useState, type ReactNode } from 'react'
import { cancelItemAction, correctOrderAction, payRefundAction } from '@/app/actions/admin/orders'
import { formatINR, type Paise } from '@/lib/money'
import { NOT_MADE_BY_PROVIDER } from '@/lib/refunds'
import { customerTold, isReached, type ByMobile } from '@/lib/updates'
import { FormDialog } from '@/ui/admin/FormDialog'
import { OfficeAddress, type AddressValue } from '@/ui/admin/OfficeAddress'
import { REFUND_ROUTE_FIELDS, RefundRoute, type RefundWay } from '@/ui/admin/RefundDialog'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import styles from './OrderDialogs.module.css'

/*
 * The steps on an order's page whose fields depend on each other: cancelling an item, correcting the
 * order's details and paying a refund. The simpler ones are ConfirmDialogs drawn by the page.
 */

export interface CancelItemDialogProps {
  number: string
  /** `seen`: the item as the page shows it (itemSeen), so it is never cancelled twice from two pages. */
  line: { id: number; title: string; quantity: number; seen: string }
  /** What will happen: the discount kept, the fees, and the refund or the cash to collect. */
  children: ReactNode
}

const REASONS = [
  { value: 'customer', label: 'Customer request' },
  { value: 'unavailable', label: 'Item unavailable' },
  { value: 'other', label: 'Other reason' },
] as const

/** Cancel an item, or some of its quantity: how many, why, and whether they go back into stock (not by default when the item is unavailable). */
export function CancelItemDialog({ number, line, children }: CancelItemDialogProps) {
  const id = useId()
  return (
    <FormDialog
      title={`Cancel ${line.title.replace(/^The /, 'the ')}?`}
      confirmLabel="Cancel item"
      pendingLabel="Cancelling item"
      cancelLabel="Keep item"
      trigger={{ label: 'Cancel item', variant: 'text', hiddenText: `: ${line.title}` }}
      hidden={{ number, line: String(line.id), seen: line.seen, ...(line.quantity === 1 ? { quantity: '1' } : {}) }}
      action={cancelItemAction}
      fieldNames={line.quantity > 1 ? ['quantity', 'reason'] : ['reason']}
      intro={children}
    >
      {({ errors, pending }) => <CancelItemFields id={id} quantity={line.quantity} errors={errors} pending={pending} />}
    </FormDialog>
  )
}

function CancelItemFields({ id, quantity, errors, pending }: { id: string; quantity: number; errors: Record<string, string>; pending: boolean }) {
  const [reason, setReason] = useState<string>(REASONS[0].value)
  const [restock, setRestock] = useState(true)
  return (
    <>
      {quantity > 1 ? (
        <Field id={`${id}-quantity`} label="Quantity to cancel" hint={`The order has ${quantity}.`} error={errors.quantity}>
          {(p) => <TextInput {...p} data-autofocus name="quantity" type="number" inputMode="numeric" min={1} max={quantity} defaultValue="1" disabled={pending} className={styles.quantity} />}
        </Field>
      ) : null}
      <Field id={`${id}-reason`} label="Reason" error={errors.reason}>
        {(p) => (
          <Select
            {...p}
            {...(quantity > 1 ? {} : { 'data-autofocus': true })}
            name="reason"
            value={reason}
            disabled={pending}
            onChange={(event) => {
              const next = event.currentTarget.value
              if ((next === 'unavailable') !== (reason === 'unavailable')) setRestock(next !== 'unavailable')
              setReason(next)
            }}
          >
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Checkbox
        name="restock"
        label="Return to stock"
        hint="Only if it is on the shelf and can be sold."
        checked={restock}
        disabled={pending}
        onChange={(event) => setRestock(event.currentTarget.checked)}
      />
    </>
  )
}

export interface PayRefundDialogProps {
  refundId: string
  amount: Paise
  variant: 'primary' | 'secondary'
  /** Where "Original payment method" goes: "The card ending 1111, through the payment provider". */
  original: string
  /** Cash collected at the door went to no payment provider, and has no original payment method to go back to. */
  cashOnDelivery: boolean
  /** The office recorded the payment itself (UPI, a bank transfer or cash), so staff send it back themselves. */
  byHand: 'transfer' | 'cash' | null
  /** What the dialog says first: whether the customer is told, and what else happens. */
  intro: string
  /** The payment provider was asked to pay it and did not confirm it: another way needs a tick that it has not been made. */
  unconfirmed: boolean
}

/** Pay a refund recorded as due: back the way the customer paid, or to a UPI ID or bank account instead. */
export function PayRefundDialog({ refundId, amount, variant, original, cashOnDelivery, byHand, intro, unconfirmed }: PayRefundDialogProps) {
  const id = useId()
  const first = cashOnDelivery ? 'upi' : 'original'
  const [way, setWay] = useState<RefundWay>(first)
  return (
    <FormDialog
      title="Pay this refund?"
      confirmLabel={`Pay refund of ${formatINR(amount)}`}
      pendingLabel="Paying refund"
      trigger={{ label: `Pay refund of ${formatINR(amount)}`, variant }}
      hidden={{ refundId }}
      action={payRefundAction}
      fieldNames={REFUND_ROUTE_FIELDS}
      onOpen={() => setWay(first)}
      intro={
        <>
          <p>{intro}</p>
          {unconfirmed ? <p>The payment provider was asked to pay this refund and did not confirm it. To pay it to the original payment method again is safe, as the provider makes each refund only once.</p> : null}
        </>
      }
    >
      {({ errors, pending }) => (
        <>
          <RefundRoute id={id} way={way} onWay={setWay} original={original} cashOnDelivery={cashOnDelivery} byHand={byHand} dashboardReference errors={errors} pending={pending} />
          {unconfirmed && way !== 'original' ? <Checkbox {...NOT_MADE_BY_PROVIDER} disabled={pending} /> : null}
        </>
      )}
    </FormDialog>
  )
}

export interface EditDetailsDialogProps {
  number: string
  /** The details as the page shows them (detailsSeen), so a colleague's change is never written over. */
  seen: string
  address: AddressValue
  /** "98200 41873" */
  mobile: string
  email: string
  /** Whether the shop's emails are sent, and how its messages reach the customer's mobile number (src/server/customer-reach.ts). */
  emails: boolean
  byMobile: ByMobile
  /** Blank while the invoice is made out to the delivery name and address (billingShown). */
  billingName: string
  /** The billing address, when it is another one than the delivery address: shown, not changed here. */
  billingAddress: string | null
  /** The GST invoice has gone to the customer, with a parcel that came back or was lost: it stays as it is. */
  invoiceSent: boolean
  gstin: string
  /** The delivery date promised now ("2026-10-31"). */
  arrives: string
}

const DETAIL_FIELDS = ['fullName', 'pin', 'line1', 'line2', 'landmark', 'city', 'stateCode', 'mobile', 'email', 'billingName', 'gstin', 'arrives'] as const

/** Edit details: what can be corrected on an order until it is dispatched, and whether the customer is told. */
export function EditDetailsDialog({ number, seen, address, ...details }: EditDetailsDialogProps) {
  return (
    <FormDialog
      title={`Edit details of order ${number}`}
      confirmLabel="Save details"
      pendingLabel="Saving"
      trigger={{ label: 'Edit details' }}
      hidden={{ number, seen }}
      action={correctOrderAction}
      fieldNames={DETAIL_FIELDS}
      intro={
        <p>
          The prices and fees stay as charged.{' '}
          {details.invoiceSent
            ? 'The GST invoice for this order has been sent and stays as it is, so the state, billing name and GSTIN can no longer be changed.'
            : 'If the state changes, the GST is worked out again for it.'}
        </p>
      }
    >
      {({ errors, pending }) => <DetailFields address={address} {...details} errors={errors} pending={pending} />}
    </FormDialog>
  )
}

function DetailFields({
  address,
  mobile,
  email: emailWas,
  emails,
  byMobile,
  billingName,
  billingAddress,
  invoiceSent,
  gstin,
  arrives,
  errors,
  pending,
}: Omit<EditDetailsDialogProps, 'number' | 'seen'> & { errors: Record<string, string>; pending: boolean }) {
  const id = useId()
  const billedTo = billingAddress ? `The billing address is ${billingAddress}.` : ''
  const blank = invoiceSent ? '' : `Leave blank to use the name ${billingAddress ? 'and address ' : ''}above.`
  const [value, setValue] = useState(address)
  // An address typed here is the one the message goes to.
  const [email, setEmail] = useState(emailWas)
  const reach = { email: emails && email.trim() !== '', mobile: byMobile }
  return (
    <>
      <OfficeAddress idPrefix={`${id}-address`} value={value} onChange={(patch) => setValue((now) => ({ ...now, ...patch }))} errors={errors} />
      <Field id={`${id}-mobile`} label="Mobile number" error={errors.mobile}>
        {(p) => <TextInput {...p} name="mobile" type="tel" inputMode="tel" autoComplete="off" defaultValue={mobile} disabled={pending} />}
      </Field>
      <Field id={`${id}-email`} label="Email" error={errors.email}>
        {(p) => <TextInput {...p} name="email" type="email" inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.currentTarget.value)} disabled={pending} />}
      </Field>
      <Field id={`${id}-billing`} label="Billing name" optional hint={[billedTo, blank].filter(Boolean).join(' ') || undefined} error={errors.billingName}>
        {(p) => <TextInput {...p} name="billingName" autoComplete="off" maxLength={80} defaultValue={billingName} disabled={pending} />}
      </Field>
      <Field id={`${id}-gstin`} label="GSTIN" optional error={errors.gstin}>
        {(p) => <TextInput {...p} name="gstin" autoComplete="off" spellCheck={false} maxLength={15} defaultValue={gstin} disabled={pending} />}
      </Field>
      <Field id={`${id}-arrives`} label="Delivery date" error={errors.arrives}>
        {(p) => <TextInput {...p} name="arrives" type="date" defaultValue={arrives} disabled={pending} />}
      </Field>
      {isReached(reach) ? <Checkbox name="tell" label="Notify the customer" hint={customerTold(reach, ['the changes'])} defaultChecked disabled={pending} /> : <p>{customerTold(reach)}</p>}
    </>
  )
}
