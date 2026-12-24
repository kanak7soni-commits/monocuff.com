'use client'

import { useId, useState } from 'react'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { FormDialog } from '@/ui/admin/FormDialog'
import { AccountFields, ACCOUNT_FIELD_NAMES } from '@/ui/admin/RefundDialog/AccountFields'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'

/**
 * The UPI ID or bank account a customer gives for a return's refund, kept until the refund is paid.
 * Once saved it is shown masked, so replacing it starts from empty fields. `saved` says which one is kept now
 * (`accountMark`, src/server/admin/returns.ts), so that one the customer or a colleague gives meanwhile is never written over.
 */
export function RefundAccountDialog({ number, saved, action }: { number: string; saved: string | null; action: ConfirmAction }) {
  const id = useId()
  const [method, setMethod] = useState<'upi' | 'bank'>('upi')
  return (
    <FormDialog
      title="Refund account"
      confirmLabel="Save account"
      pendingLabel="Saving"
      trigger={{ label: saved ? 'Change account' : 'Add account', variant: 'secondary' }}
      hidden={{ number, seen: saved ?? '' }}
      action={action}
      fieldNames={ACCOUNT_FIELD_NAMES}
      onOpen={() => setMethod('upi')}
      intro={<p>The account must be in the customer’s name. It is offered when you issue the refund. Once saved, it is shown only in part.</p>}
    >
      {({ errors, pending }) => (
        <RadioCardGroup legend="Refund to" error={errors.method}>
          {(['upi', 'bank'] as const).map((kind, index) => (
            <RadioCard
              key={kind}
              {...(index === 0 ? { 'data-autofocus': true } : {})}
              name="method"
              value={kind}
              checked={method === kind}
              onChange={() => setMethod(kind)}
              disabled={pending}
              title={kind === 'upi' ? 'UPI ID' : 'Bank account'}
            >
              {method === kind ? <AccountFields kind={kind} id={id} errors={errors} pending={pending} /> : null}
            </RadioCard>
          ))}
        </RadioCardGroup>
      )}
    </FormDialog>
  )
}
