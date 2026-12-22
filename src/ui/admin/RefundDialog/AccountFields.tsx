'use client'

import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import styles from './RefundDialog.module.css'

export const ACCOUNT_FIELD_NAMES = ['method', 'upiId', 'accountName', 'accountNumber', 'ifsc'] as const

/** The customer's UPI ID, or their bank account's details. */
export function AccountFields({ kind, id, errors, pending }: { kind: 'upi' | 'bank'; id: string; errors: Record<string, string>; pending: boolean }) {
  if (kind === 'upi') {
    return (
      <Field id={`${id}-upi`} label="Customer’s UPI ID" error={errors.upiId}>
        {(p) => <TextInput {...p} name="upiId" autoComplete="off" spellCheck={false} disabled={pending} />}
      </Field>
    )
  }
  return (
    <div className={styles.bank}>
      <Field id={`${id}-account-name`} label="Account holder’s name" error={errors.accountName}>
        {(p) => <TextInput {...p} name="accountName" autoComplete="off" disabled={pending} />}
      </Field>
      <Field id={`${id}-account-number`} label="Account number" error={errors.accountNumber}>
        {(p) => <TextInput {...p} name="accountNumber" inputMode="numeric" autoComplete="off" disabled={pending} />}
      </Field>
      <Field id={`${id}-ifsc`} label="IFSC" hint="11 characters, for example HDFC0000123" error={errors.ifsc}>
        {(p) => <TextInput {...p} name="ifsc" autoComplete="off" spellCheck={false} className={styles.upper} disabled={pending} />}
      </Field>
    </div>
  )
}
