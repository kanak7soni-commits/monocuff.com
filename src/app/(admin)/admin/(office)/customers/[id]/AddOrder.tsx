'use client'

import { useId, useState } from 'react'
import { addOrderToCustomerAction, findOrderToAddAction } from '@/app/actions/admin/customers'
import type { AdminResult } from '@/lib/admin-result'
import { formatFullDate } from '@/lib/dates'
import { EXAMPLE_ORDER_NUMBER } from '@/lib/ids'
import { formatINR } from '@/lib/money'
import { FormDialog } from '@/ui/admin/FormDialog'
import { KeyValue } from '@/ui/admin/KeyValue'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './customer.module.css'

type Found = Extract<Awaited<ReturnType<typeof findOrderToAddAction>>, { ok: true }>['order']

/**
 * Add an order to this account: one placed without signing in, by its number. The first press finds it
 * and shows whose it is, when it was placed and its total; the second adds it.
 */
export function AddOrder({ customer }: { customer: string }) {
  const field = useId()
  const [found, setFound] = useState<Found | null>(null)

  async function act(previous: AdminResult | null, form: FormData): Promise<AdminResult> {
    if (found) return addOrderToCustomerAction(previous, form)
    const result = await findOrderToAddAction(customer, String(form.get('number') ?? ''))
    if (!result.ok) return result
    setFound(result.order)
    // The dialog stays open, with the order to check in place of a problem.
    return { ok: false, message: '' }
  }

  return (
    <FormDialog
      title="Add an order to this account"
      confirmLabel={found ? `Add order ${found.number}` : 'Find order'}
      pendingLabel={found ? 'Adding the order' : 'Finding the order'}
      trigger={{ label: 'Add an order', variant: 'secondary', hiddenText: ' to this account' }}
      hidden={{ customer }}
      action={act}
      fieldNames={['number']}
      onDone={(result) => {
        setFound(null)
        if (result.message) toast({ message: result.message })
      }}
      intro={<p>For an order placed without signing in, with the customer’s mobile number or email address. The customer can then follow it and request a return in their account.</p>}
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${field}-number`} label="Order number" error={errors.number}>
            {(p) => <TextInput {...p} name="number" defaultValue={found?.number} placeholder={EXAMPLE_ORDER_NUMBER} maxLength={12} autoComplete="off" readOnly={pending} onChange={() => setFound(null)} data-autofocus />}
          </Field>
          {found ? (
            <div role="status" className={styles.found}>
              <KeyValue
                items={[
                  { label: 'Name', value: found.name },
                  { label: 'Placed', value: formatFullDate(found.placedAt) },
                  { label: 'Total', value: <span className="price">{formatINR(found.total)}</span> },
                ]}
              />
              <p>Please check these with the customer before you add the order.</p>
            </div>
          ) : null}
        </>
      )}
    </FormDialog>
  )
}
