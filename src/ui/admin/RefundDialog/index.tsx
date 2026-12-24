'use client'

import { useId, useState } from 'react'
import { parseRupees, rupeesInput } from '@/lib/refunds'
import { formatINR, type Paise } from '@/lib/money'
import type { PaymentMethod } from '@/lib/order-summary'
import type { CourierCharge } from '@/lib/return-terms'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { FormDialog } from '@/ui/admin/FormDialog'
import { ACCOUNT_FIELD_NAMES, AccountFields } from './AccountFields'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { Typeset } from '@/ui/Typeset'
import styles from './RefundDialog.module.css'

export interface RefundDialogProps {
  /** The dialog's heading: "Issue refund". */
  title: string
  /** The confirming button names what it does: "Refund order SF-0421". */
  confirmLabel: string
  trigger: { label: string; variant?: 'primary' | 'secondary' | 'text' }
  /** { number: 'SF-0421' }, or with `paymentId` for a payment marked refund due. */
  hidden: Record<string, string>
  action: ConfirmAction
  /** The amount offered, in paise (what is left to refund, or the return's value). */
  amount: Paise
  /** The most that can be refunded here, for the hint. */
  max: Paise
  /** "₹68,500 paid; ₹12,800 refunded." */
  maxNote: string
  /** How the customer paid: cash on delivery cannot be refunded to the original payment method. */
  paidBy: PaymentMethod | null
  /** Where "Original payment method" goes, in words: "The card ending 1111". */
  original: string
  /** The office recorded the payment itself, so no provider can send it back: staff make the transfer, or hand the cash back. */
  byHand?: 'transfer' | 'cash' | null
  /** Why the refund is given (an order's refund); left out for a return. */
  reasons?: readonly { value: string; label: string }[]
  /** What follows from the refund, above the fields, after how it is made: "The return will be marked as refunded." */
  intro?: string
  /** The refund of a return: the order's fees, the customer's courier charge, and why the amount is lower. */
  forReturn?: RefundOfReturn
}

export interface RefundOfReturn {
  /** The order's fees not yet refunded, in words, and whether they start ticked (the fault is ours); null for none. */
  fees: { words: string; amount: Paise; due: boolean } | null
  /** What is paid back of the customer's own courier; null when nothing is, or once it has been. */
  courierCharge: CourierCharge | null
  /** The customer sent the parcel themselves. */
  sentByCustomer: boolean
  savedAccount: SavedAccount | null
}

/** The account kept with a return. */
export interface SavedAccount {
  /** Masked: "UPI ID an••••@okaxis". */
  name: string
  /** In full, for the transfer. */
  details: string
  /** Says which account staff saw (`accountMark`, src/server/admin/returns.ts). */
  mark: string
}

/** The fields RefundRoute draws, in order. */
export const REFUND_ROUTE_FIELDS = [...ACCOUNT_FIELD_NAMES, 'reference'] as const
const FIELD_NAMES = ['amount', ...REFUND_ROUTE_FIELDS, 'reason', 'lowerBecause', 'courierAmount', 'courierReference', 'note'] as const

/** `saved`: the account kept with a return. */
export type RefundWay = 'original' | 'saved' | 'upi' | 'bank'

/** How a refund is made, by the way chosen: by the payment provider at once, or by staff, who then record it. */
const madeBy = (way: RefundWay, byHand: 'transfer' | 'cash' | null) =>
  way === 'original' && !byHand
    ? 'The refund is processed immediately.'
    : way === 'original' && byHand === 'cash'
      ? 'Return the cash to the customer first, then record the refund here.'
      : 'Transfer the money from your bank or UPI app first, then record the refund here.'

/**
 * Issue refund: the amount (never more than is left), where it goes (the original payment method,
 * or for cash on delivery a UPI ID or a bank account with the transfer's reference), why,
 * and a note. The server checks everything again; its problems appear beside each field.
 */
export function RefundDialog({ title, confirmLabel, trigger, hidden, action, amount, max, maxNote, paidBy, original, byHand = null, reasons, intro, forReturn }: RefundDialogProps) {
  const cash = paidBy === 'cod'
  const saved = forReturn?.savedAccount ?? null
  const [method, setMethod] = useState<RefundWay>(saved ? 'saved' : cash ? 'upi' : 'original')
  const [typed, setTyped] = useState(rupeesInput(amount))
  const [fees, setFees] = useState(Boolean(forReturn?.fees?.due))
  const [courier, setCourier] = useState(false)
  const paise = parseRupees(typed)
  const lower = Boolean(forReturn) && paise !== null && paise < amount
  const total = (paise ?? 0) + (fees ? (forReturn?.fees?.amount ?? 0) : 0)
  const id = useId()
  return (
    <FormDialog
      title={title}
      confirmLabel={confirmLabel}
      pendingLabel="Issuing refund"
      trigger={trigger}
      hidden={hidden}
      action={action}
      fieldNames={FIELD_NAMES}
      onOpen={() => {
        setMethod(saved ? 'saved' : cash ? 'upi' : 'original')
        setTyped(rupeesInput(amount))
        setFees(Boolean(forReturn?.fees?.due))
        setCourier(false)
      }}
      intro={
        <p>
          {madeBy(method, byHand)} {intro}
        </p>
      }
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${id}-amount`} label={forReturn ? 'Amount for the items' : 'Amount'} hint={`Maximum ${formatINR(max)}. ${maxNote}`} error={errors.amount}>
            {(p) => (
              <TextInput
                {...p}
                data-autofocus
                name="amount"
                prefix="₹"
                inputMode="decimal"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.currentTarget.value)}
                disabled={pending}
                className={styles.amount}
              />
            )}
          </Field>

          {lower || errors.lowerBecause ? (
            <Field id={`${id}-lower`} label="Reason for the lower amount" hint="Included in the message to the customer. For example, “A button is missing”." error={errors.lowerBecause}>
              {(p) => <TextInput {...p} name="lowerBecause" maxLength={200} autoComplete="off" disabled={pending} />}
            </Field>
          ) : null}

          {forReturn?.fees ? (
            <Checkbox
              name="fees"
              label={
                <>
                  Also refund <Typeset text={forReturn.fees.words} />
                </>
              }
              hint={
                <>
                  Due when the fault is ours. Total refund: <span className="price">{formatINR(total)}</span>.
                </>
              }
              checked={fees}
              onChange={(e) => setFees(e.currentTarget.checked)}
              disabled={pending}
            />
          ) : null}

          <RefundRoute id={id} way={method} onWay={setMethod} original={original} saved={saved} cashOnDelivery={cash} byHand={byHand} errors={errors} pending={pending} />

          {reasons?.length ? (
            <Field id={`${id}-reason`} label="Reason" error={errors.reason}>
              {(p) => (
                <Select {...p} name="reason" defaultValue={reasons[0]!.value} disabled={pending}>
                  {reasons.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}

          {forReturn?.courierCharge ? (
            <Checkbox
              name="courierPaid"
              label="Reimburse a courier charge"
              hint={
                <>
                  {forReturn.sentByCustomer ? 'The customer sent this parcel themselves. ' : ''}
                  {forReturn.courierCharge.fault ? (
                    'The full charge, as the fault is ours'
                  ) : (
                    <>
                      Up to <span className="price">{formatINR(forReturn.courierCharge.cap)}</span>
                    </>
                  )}
                  , paid separately and not part of the refund.
                </>
              }
              checked={courier}
              onChange={(e) => setCourier(e.currentTarget.checked)}
              disabled={pending}
            />
          ) : null}
          {courier ? (
            <>
              <Field id={`${id}-courier-amount`} label="Courier charge" error={errors.courierAmount}>
                {(p) => <TextInput {...p} name="courierAmount" prefix="₹" inputMode="decimal" autoComplete="off" disabled={pending} className={styles.amount} />}
              </Field>
              <Field id={`${id}-courier-reference`} label="Transfer reference for the courier charge" hint="From your bank or UPI app, after the transfer." error={errors.courierReference}>
                {(p) => <TextInput {...p} name="courierReference" autoComplete="off" spellCheck={false} disabled={pending} />}
              </Field>
            </>
          ) : null}

          <Field id={`${id}-note`} label="Note" optional hint="Visible to staff only." error={errors.note}>
            {(p) => <Textarea {...p} name="note" maxLength={500} rows={2} disabled={pending} />}
          </Field>
        </>
      )}
    </FormDialog>
  )
}

export interface RefundRouteProps {
  /** Starts each field's id. */
  id: string
  way: RefundWay
  onWay: (way: RefundWay) => void
  /** Where "Original payment method" goes, in words: "The card ending 1111". */
  original: string
  /** The account kept with a return, when there is one. */
  saved?: SavedAccount | null
  cashOnDelivery: boolean
  /** The office recorded the payment itself, so staff send it back themselves: by a transfer, or in cash. */
  byHand: 'transfer' | 'cash' | null
  /** Offer a reference for a refund already made in the payment provider's dashboard. */
  dashboardReference?: boolean
  errors: Record<string, string>
  pending: boolean
}

/**
 * Where a refund goes: the original payment method, the account kept with a return, or a UPI ID or
 * bank account in the customer's name, with the reference of a transfer staff make themselves. Drawn
 * in Issue refund and Pay refund.
 */
export function RefundRoute({ id, way, onWay, original, saved = null, cashOnDelivery, byHand, dashboardReference = false, errors, pending }: RefundRouteProps) {
  const transfer = way !== 'original' || byHand === 'transfer'
  const showReference = transfer || Boolean(errors.reference) || (dashboardReference && byHand === null)
  return (
    <>
      <RadioCardGroup legend="Refund to" error={errors.method}>
        <RadioCard
          name="method"
          value="original"
          checked={way === 'original'}
          onChange={() => onWay('original')}
          disabled={cashOnDelivery || pending}
          disabledReason={cashOnDelivery ? 'Not available for cash on delivery orders.' : undefined}
          title="Original payment method"
          description={byHand === 'transfer' ? `${original}. Make the transfer first.` : byHand === 'cash' ? `${original}. Return the cash first.` : original}
        />
        {saved ? (
          <RadioCard
            name="method"
            value="saved"
            checked={way === 'saved'}
            onChange={() => onWay('saved')}
            disabled={pending}
            title={saved.name}
            description="The account saved with this return. Make the transfer first."
          >
            {way === 'saved' ? (
              <>
                <input type="hidden" name="account" value={saved.mark} />
                <p className={styles.savedAccount}>{saved.details}</p>
              </>
            ) : null}
          </RadioCard>
        ) : null}
        <RadioCard
          name="method"
          value="upi"
          checked={way === 'upi'}
          onChange={() => onWay('upi')}
          disabled={pending}
          title="UPI ID"
          description="Make the transfer first. The UPI ID must be in the customer’s name."
        >
          {way === 'upi' ? <AccountFields kind="upi" id={id} errors={errors} pending={pending} /> : null}
        </RadioCard>
        <RadioCard
          name="method"
          value="bank"
          checked={way === 'bank'}
          onChange={() => onWay('bank')}
          disabled={pending}
          title="Bank account"
          description="Make the transfer first, by NEFT or IMPS. The account must be in the customer’s name."
        >
          {way === 'bank' ? <AccountFields kind="bank" id={id} errors={errors} pending={pending} /> : null}
        </RadioCard>
      </RadioCardGroup>

      {showReference ? (
        <Field
          id={`${id}-reference`}
          label={transfer ? 'Transfer reference (UTR)' : 'Refund reference'}
          optional={!transfer && !errors.reference}
          hint={
            transfer
              ? 'From your bank or UPI app, after the transfer.'
              : dashboardReference
                ? 'Enter only if you have already made this refund in the payment provider’s dashboard. It will be recorded as paid.'
                : 'From the payment provider’s dashboard.'
          }
          error={errors.reference}
        >
          {(p) => <TextInput {...p} name="reference" autoComplete="off" spellCheck={false} disabled={pending} />}
        </Field>
      ) : null}
    </>
  )
}
