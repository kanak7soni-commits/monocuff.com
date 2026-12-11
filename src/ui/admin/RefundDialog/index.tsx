'use client'

import { useId, useState } from 'react'
import { rupeesInput } from '@/lib/refunds'
import { formatINR, type Paise } from '@/lib/money'
import type { PaymentMethod } from '@/lib/order-summary'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Field } from '@/ui/Field'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import styles from './RefundDialog.module.css'

export interface RefundDialogProps {
  /** The dialog's heading: "Issue a refund". */
  title: string
  /** The confirming button names what it does: "Refund order MC-0421". */
  confirmLabel: string
  trigger: { label: string; variant?: 'primary' | 'secondary' | 'text' }
  /** { number: 'MC-0421' }, or with `paymentId` for a payment marked refund due. */
  hidden: Record<string, string>
  action: ConfirmAction
  /** The amount offered, in paise (what is left to refund, or the return's value). */
  amount: Paise
  /** The most that can be refunded here, for the hint. */
  max: Paise
  /** "₹68,500 was paid; ₹12,800 has been refunded." */
  maxNote: string
  /** How the customer paid: cash on delivery cannot go back the way it came. */
  paidBy: PaymentMethod | null
  /** Where "the original payment" goes, in words: "Card ending 1111". */
  original: string
  /** Why the refund is given (an order's refund); left out for a return. */
  reasons?: readonly { value: string; label: string }[]
  /** A sentence or two above the fields. */
  intro?: string
}

const FIELD_NAMES = ['amount', 'method', 'upiId', 'accountName', 'accountNumber', 'ifsc', 'reference', 'reason', 'note'] as const

/**
 * Issue refund: the amount (never more than is left), where it goes (back the way the customer
 * paid, or for cash on delivery a UPI ID or a bank account with the transfer's reference), why,
 * and a note. The server checks everything again; its problems appear beside each field.
 */
export function RefundDialog({ title, confirmLabel, trigger, hidden, action, amount, max, maxNote, paidBy, original, reasons, intro }: RefundDialogProps) {
  const cash = paidBy === 'cod'
  const [method, setMethod] = useState<'original' | 'upi' | 'bank'>(cash ? 'upi' : 'original')
  const id = useId()
  return (
    <FormDialog
      title={title}
      confirmLabel={confirmLabel}
      pendingLabel="Refunding"
      trigger={trigger}
      hidden={hidden}
      action={action}
      fieldNames={FIELD_NAMES}
      intro={intro ? <p>{intro}</p> : undefined}
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${id}-amount`} label="Amount" hint={`Up to ${formatINR(max)}. ${maxNote}`} error={errors.amount}>
            {(p) => (
              <TextInput
                {...p}
                data-autofocus
                name="amount"
                prefix="₹"
                inputMode="decimal"
                autoComplete="off"
                defaultValue={rupeesInput(amount)}
                disabled={pending}
                className={styles.amount}
              />
            )}
          </Field>

          <RadioCardGroup legend="Refund to" error={errors.method}>
            <RadioCard
              name="method"
              value="original"
              checked={method === 'original'}
              onChange={() => setMethod('original')}
              disabled={cash || pending}
              disabledReason={cash ? 'Cash cannot go back the way it was paid.' : undefined}
              title="The original payment"
              description={original}
            />
            <RadioCard
              name="method"
              value="upi"
              checked={method === 'upi'}
              onChange={() => setMethod('upi')}
              disabled={pending}
              title="A UPI ID"
              description="In the customer’s name. Make the transfer first."
            >
              {method === 'upi' ? (
                <Field id={`${id}-upi`} label="Customer’s UPI ID" error={errors.upiId}>
                  {(p) => <TextInput {...p} name="upiId" autoComplete="off" spellCheck={false} disabled={pending} />}
                </Field>
              ) : null}
            </RadioCard>
            <RadioCard
              name="method"
              value="bank"
              checked={method === 'bank'}
              onChange={() => setMethod('bank')}
              disabled={pending}
              title="A bank account"
              description="In the customer’s name, by NEFT or IMPS. Make the transfer first."
            >
              {method === 'bank' ? (
                <div className={styles.bank}>
                  <Field id={`${id}-account-name`} label="Name on the account" error={errors.accountName}>
                    {(p) => <TextInput {...p} name="accountName" autoComplete="off" disabled={pending} />}
                  </Field>
                  <Field id={`${id}-account-number`} label="Account number" error={errors.accountNumber}>
                    {(p) => <TextInput {...p} name="accountNumber" inputMode="numeric" autoComplete="off" disabled={pending} />}
                  </Field>
                  <Field id={`${id}-ifsc`} label="IFSC" hint="11 characters, for example HDFC0000123" error={errors.ifsc}>
                    {(p) => <TextInput {...p} name="ifsc" autoComplete="off" spellCheck={false} className={styles.upper} disabled={pending} />}
                  </Field>
                </div>
              ) : null}
            </RadioCard>
          </RadioCardGroup>

          {method !== 'original' || errors.reference ? (
            <Field
              id={`${id}-reference`}
              label={method === 'original' ? 'Refund reference' : 'Transfer reference (UTR)'}
              hint={method === 'original' ? 'As the payment provider’s dashboard gives it.' : 'From the bank or UPI app, once the money has been sent.'}
              error={errors.reference}
            >
              {(p) => <TextInput {...p} name="reference" autoComplete="off" spellCheck={false} disabled={pending} />}
            </Field>
          ) : null}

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

          <Field id={`${id}-note`} label="Note" optional hint="Seen by staff only." error={errors.note}>
            {(p) => <Textarea {...p} name="note" maxLength={500} rows={2} disabled={pending} />}
          </Field>
        </>
      )}
    </FormDialog>
  )
}
